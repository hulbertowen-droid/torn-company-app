/* ══════════════════════════════════════════════════════════════════════════════
   FACTIONOS LIVE WARBOARD — SERVER WAR-ROOM ENGINE (warboard-room-engine.js)
   Handles Snapshot Recorder (<24h full + >24h 5m downsample), Attack Ledger,
   Lead Swing Detector, 14-day Rolling Presence Sampler, Cached Torn v2 Enrichments,
   Orders Board, Tactical Target Notes/Tags, User Prefs, Archives & Discord Relay.
   ══════════════════════════════════════════════════════════════════════════════ */
'use strict';

const fs = require('fs');
const path = require('path');
const express = require('express');
const deepIntel = require('./warboard-deep-intel');

const DATA_DIR = path.join(__dirname, 'data');
const STATE_FILE = path.join(DATA_DIR, 'warboard_room_state.json');

const V2_MEMBERS_TTL_MS = 300 * 1000;      // 5 minutes -> +0.20 req/min max
const V2_RANKEDWARS_TTL_MS = 1800 * 1000;  // 30 minutes -> on-demand Opponent Playbook
const SNAPSHOT_MIN_INTERVAL_SEC = 40;
const FULL_RES_WINDOW_SEC = 24 * 3600;
const DOWNSAMPLE_BUCKET_SEC = 300;         // 5-min buckets for snapshots older than 24h
const MAX_ATTACKS_PER_FACTION = 2500;
const MAX_SNAPSHOTS_PER_WAR = 1600;
const DISCORD_RULE_COOLDOWN_MS = 5 * 60 * 1000;

let store = {
    version: 1,
    factions: {}
};

// In-memory runtime caches (not persisted)
const v2MembersCache = new Map();     // enemyId -> { fetchedAt, data, map }
const v2RankedWarsCache = new Map();  // enemyId -> { fetchedAt, data, summary }
const tornCallLog = [];               // [{ ts, tag }] rolling 60m
const discordCooldowns = new Map();   // `${facId}:${ruleKey}` -> lastSentMs
let saveTimer = null;

function ensureFactionBucket(facId) {
    const id = String(facId || '52355');
    if (!store.factions[id]) {
        store.factions[id] = {
            wars: {},
            attacks: [],
            presence: {
                ours: createEmptyPresence(),
                theirs: createEmptyPresence(),
                perEnemy24h: {},
                lastSampleTs: 0
            },
            orders: [],
            notes: {},
            prefs: {},
            archives: [],
            meta: {}
        };
    }
    const b = store.factions[id];
    if (!b.wars) b.wars = {};
    if (!Array.isArray(b.attacks)) b.attacks = [];
    if (!b.presence) b.presence = { ours: createEmptyPresence(), theirs: createEmptyPresence(), perEnemy24h: {}, lastSampleTs: 0 };
    if (!b.presence.ours) b.presence.ours = createEmptyPresence();
    if (!b.presence.theirs) b.presence.theirs = createEmptyPresence();
    if (!b.presence.perEnemy24h) b.presence.perEnemy24h = {};
    if (!Array.isArray(b.orders)) b.orders = [];
    if (!b.notes) b.notes = {};
    if (!b.prefs) b.prefs = {};
    if (!Array.isArray(b.archives)) b.archives = [];
    if (!b.meta) b.meta = {};
    return b;
}

function createEmptyPresence() {
    return {
        hours: Array.from({ length: 24 }, () => ({ samples: 0, sumOnline: 0, sumIdle: 0, sumTotal: 0 }))
    };
}

function scheduleSave() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
        try {
            if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
            fs.promises.writeFile(STATE_FILE, JSON.stringify(store)).catch(err => {
                console.error('[WarboardRoom] Disk save error:', err.message);
            });
        } catch (err) {
            console.error('[WarboardRoom] Disk save error:', err.message);
        }
    }, 3000);
}

function getPresenceNormalized(facId) {
    const bucket = ensureFactionBucket(facId);
    const norm = (pObj) => (pObj?.hours || []).map((h, hour) => ({
        hour,
        samples: h.samples || 0,
        avgOnlinePct: h.sumTotal > 0 ? Math.round((h.sumOnline / h.sumTotal) * 100) : 0,
        avgActivePct: h.sumTotal > 0 ? Math.round(((h.sumOnline + h.sumIdle) / h.sumTotal) * 100) : 0
    }));
    return { ours: norm(bucket.presence.ours), theirs: norm(bucket.presence.theirs) };
}

function loadFromDisk() {
    try {
        if (fs.existsSync(STATE_FILE)) {
            const raw = fs.readFileSync(STATE_FILE, 'utf8');
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object' && parsed.factions) {
                store = parsed;
                console.log(`[WarboardRoom] Loaded room telemetry state (${Object.keys(store.factions).length} faction(s)).`);
            }
        }
    } catch (err) {
        console.error('[WarboardRoom] Disk load error:', err.message);
    }
}
loadFromDisk();

function exportState() {
    try {
        return JSON.parse(JSON.stringify(store));
    } catch (_) {
        return { version: 1, factions: {} };
    }
}

function importState(saved) {
    if (!saved || typeof saved !== 'object' || !saved.factions) return;
    for (const [facId, incoming] of Object.entries(saved.factions)) {
        if (!incoming || typeof incoming !== 'object') continue;
        const cur = ensureFactionBucket(facId);
        // Merge wars without losing fresher local snapshots
        if (incoming.wars) {
            for (const [wKey, wVal] of Object.entries(incoming.wars)) {
                if (!cur.wars[wKey] || (wVal.snapshots?.length || 0) > (cur.wars[wKey].snapshots?.length || 0)) {
                    cur.wars[wKey] = wVal;
                }
            }
        }
        if (Array.isArray(incoming.attacks) && incoming.attacks.length > cur.attacks.length) {
            cur.attacks = incoming.attacks.slice(0, MAX_ATTACKS_PER_FACTION);
        }
        if (incoming.presence && (incoming.presence.lastSampleTs || 0) > (cur.presence.lastSampleTs || 0)) {
            cur.presence = incoming.presence;
        }
        if (Array.isArray(incoming.orders) && incoming.orders.length > cur.orders.length) cur.orders = incoming.orders;
        if (incoming.notes) cur.notes = { ...incoming.notes, ...cur.notes };
        if (incoming.prefs) cur.prefs = { ...incoming.prefs, ...cur.prefs };
        if (Array.isArray(incoming.archives)) {
            const seen = new Set(cur.archives.map(a => String(a.id || `${a.date}_${a.enemyName}`)));
            for (const a of incoming.archives) {
                const k = String(a.id || `${a.date}_${a.enemyName}`);
                if (!seen.has(k)) {
                    cur.archives.push(a);
                    seen.add(k);
                }
            }
        }
    }
    scheduleSave();
}

// ─── Torn API Call Rate Telemetry ────────────────────────────────────────────
function recordTornCall(tag = 'warboard') {
    const now = Date.now();
    tornCallLog.push({ ts: now, tag });
    const cutoff = now - 3600 * 1000;
    while (tornCallLog.length > 0 && tornCallLog[0].ts < cutoff) tornCallLog.shift();
}

function getApiCallStats() {
    const now = Date.now();
    const last1m = tornCallLog.filter(c => now - c.ts <= 60 * 1000).length;
    const last5m = tornCallLog.filter(c => now - c.ts <= 5 * 60 * 1000);
    const breakdown = {};
    for (const c of last5m) breakdown[c.tag] = (breakdown[c.tag] || 0) + 1;
    return {
        callsLast1Min: last1m,
        callsLast5Min: last5m.length,
        reqPerMin5m: Number((last5m.length / 5).toFixed(2)),
        breakdown
    };
}

// ─── Cached Torn API v2 Member Enrichments (300s TTL) ────────────────────────
async function fetchEnemyV2MembersCached(enemyId, apiKey) {
    const id = String(enemyId || '').trim();
    if (!id || !apiKey) return null;
    const cached = v2MembersCache.get(id);
    if (cached && (Date.now() - cached.fetchedAt) < V2_MEMBERS_TTL_MS) {
        return cached.map;
    }
    try {
        recordTornCall('v2_enemy_members');
        const url = `https://api.torn.com/v2/faction/${encodeURIComponent(id)}/members?key=${encodeURIComponent(apiKey)}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
        if (!res.ok) return cached?.map || null;
        const json = await res.json();
        if (!json || json.error || !Array.isArray(json.members)) return cached?.map || null;
        const map = {};
        for (const m of json.members) {
            if (!m || !m.id) continue;
            map[String(m.id)] = {
                isRevivable: m.is_revivable !== undefined ? !!m.is_revivable : (m.revive_setting === 'Everyone'),
                reviveSetting: m.revive_setting || '',
                hasEarlyDischarge: !!m.has_early_discharge,
                isInOc: !!m.is_in_oc,
                isOnWall: !!m.is_on_wall
            };
        }
        v2MembersCache.set(id, { fetchedAt: Date.now(), data: json.members, map });
        return map;
    } catch (_) {
        return cached?.map || null;
    }
}

function getCachedEnemyV2Members(enemyId) {
    const id = String(enemyId || '').trim();
    return v2MembersCache.get(id)?.map || {};
}

// ─── Cached Torn API v2 Ranked Wars / Playbook (1800s TTL) ───────────────────
async function fetchEnemyRankedWarsCached(enemyId, apiKey) {
    const id = String(enemyId || '').trim();
    if (!id || !apiKey) return null;
    const cached = v2RankedWarsCache.get(id);
    if (cached && (Date.now() - cached.fetchedAt) < V2_RANKEDWARS_TTL_MS) {
        return cached.summary;
    }
    try {
        recordTornCall('v2_enemy_rankedwars');
        const url = `https://api.torn.com/v2/faction/${encodeURIComponent(id)}/rankedwars?key=${encodeURIComponent(apiKey)}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
        if (!res.ok) return cached?.summary || null;
        const json = await res.json();
        if (!json || json.error || !Array.isArray(json.rankedwars)) return cached?.summary || null;

        const completed = json.rankedwars
            .filter(w => w && w.end > 0 && w.winner)
            .sort((a, b) => (b.start || 0) - (a.start || 0));

        let wins = 0, losses = 0, totalDurationH = 0, totalMargin = 0, totalHits = 0;
        const recentWars = completed.slice(0, 8).map(w => {
            const facs = Array.isArray(w.factions) ? w.factions : Object.values(w.factions || {});
            const them = facs.find(f => String(f.id) === id) || facs[0] || {};
            const opp = facs.find(f => String(f.id) !== id) || facs[1] || {};
            const won = String(w.winner) === id;
            if (won) wins++; else losses++;
            const durH = w.end && w.start ? Math.max(0.5, (w.end - w.start) / 3600) : 0;
            totalDurationH += durH;
            totalMargin += Math.abs((them.score || 0) - (opp.score || 0));
            totalHits += (them.attacks || 0);
            return {
                id: w.id,
                start: w.start,
                end: w.end,
                durationHours: Number(durH.toFixed(1)),
                target: w.target || 0,
                won,
                theirScore: them.score || 0,
                oppScore: opp.score || 0,
                theirAttacks: them.attacks || 0,
                oppName: opp.name || 'Opponent',
                oppId: opp.id || ''
            };
        });

        const cnt = recentWars.length;
        const avgDurationHours = cnt > 0 ? Number((totalDurationH / cnt).toFixed(1)) : 0;
        const avgAttacks = cnt > 0 ? Math.round(totalHits / cnt) : 0;
        let aggressionStyle = 'Balanced';
        if (cnt === 0) aggressionStyle = 'No Completed Ranked Wars Logged';
        else if (avgDurationHours <= 14 && avgAttacks >= 400) aggressionStyle = 'Early-Burst Rushers';
        else if (avgDurationHours >= 36) aggressionStyle = 'Turtle / Endurance Grinders';
        else if (wins / Math.max(1, cnt) >= 0.7) aggressionStyle = 'Disciplined Finishers';

        const summary = {
            enemyId: id,
            totalCompleted: completed.length,
            wins,
            losses,
            winRate: cnt > 0 ? Math.round((wins / cnt) * 100) : 0,
            avgDurationHours,
            avgMargin: cnt > 0 ? Math.round(totalMargin / cnt) : 0,
            avgAttacks,
            aggressionStyle,
            recentWars,
            fetchedAt: Date.now()
        };
        v2RankedWarsCache.set(id, { fetchedAt: Date.now(), data: json.rankedwars, summary });
        return summary;
    } catch (_) {
        return cached?.summary || null;
    }
}

// ─── Payload Enrichment (Non-Destructive) ────────────────────────────────────
function enrichPayload(facId, payload) {
    if (!payload) return payload;
    const bucket = ensureFactionBucket(facId);
    const enemyId = payload.detectedEnemyId || payload.warInfo?.enemyFaction?.id || '';
    const v2EnemyMap = getCachedEnemyV2Members(enemyId);
    const v2FriendlyMap = getCachedEnemyV2Members(facId);

    if (Array.isArray(payload.friendly)) {
        for (const f of payload.friendly) {
            const fid = String(f.id || '');
            const v2 = v2FriendlyMap[fid];
            const dp = deepIntel.getCachedPlayerDeep(fid);
            if (v2) {
                f.revivable = v2.isRevivable;
                f.reviveSetting = v2.reviveSetting;
                f.hasEarlyDischarge = v2.hasEarlyDischarge;
                f.isInOc = v2.isInOc;
                f.isOnWall = v2.isOnWall;
            } else if (dp && dp.revivable !== undefined) {
                f.revivable = !!dp.revivable;
            } else if (f.revivable === undefined) {
                f.revivable = null;
            }
            if (dp) {
                if (f.xanPerDay === undefined) f.xanPerDay = dp.xanPerDay;
                if (f.refills === undefined) f.refills = dp.refills;
                if (f.lifeMax === undefined) f.lifeMax = dp.lifeMax;
            }
        }
    }

    if (!Array.isArray(payload.enemy)) return payload;
    for (const e of payload.enemy) {
        const eid = String(e.id || '');
        const v2 = v2EnemyMap[eid];
        if (v2) {
            e.revivable = v2.isRevivable;
            e.reviveSetting = v2.reviveSetting;
            e.hasEarlyDischarge = v2.hasEarlyDischarge;
            e.isInOc = v2.isInOc;
            e.isOnWall = v2.isOnWall;
        }
        const noteObj = bucket.notes[eid];
        if (noteObj) {
            e.tacticalNote = noteObj.note || '';
            e.tacticalTags = Array.isArray(noteObj.tags) ? noteObj.tags : [];
        }
        const dp = deepIntel.getCachedPlayerDeep(eid);
        if (dp) {
            e.networth = dp.networth;
            e.xantaken = dp.xantaken;
            e.xanPerDay = dp.xanPerDay;
            e.refills = dp.refills;
            e.cansUsed = dp.cansUsed;
            e.seUsed = dp.seUsed;
            e.elo = dp.elo;
            e.rankedWarHits = dp.rankedWarHits;
            e.attacksWon = dp.attacksWon;
            e.defendsWon = dp.defendsWon;
            e.lifeMax = dp.lifeMax;
            e.hasPI = dp.hasPI;
            e.property = dp.property;
            e.companyName = dp.companyName;
            e.companyTypeName = dp.companyTypeName;
            e.companyPerk = dp.companyPerk;
            e.hrsPerDay = dp.hrsPerDay;
            e.activeStreak = dp.activeStreak;
            e.age = dp.age;
        }
    }
    return payload;
}

// ─── Target Decay Formula (Matches Client Exactly) ───────────────────────────
function calcCurrentTarget(startTs, baseTarget, nowSec) {
    const base = Number(baseTarget) || 15000;
    if (!startTs || startTs <= 0) return base;
    const elapsedHours = Math.max(0, (nowSec - startTs) / 3600);
    if (elapsedHours <= 24) return base;
    const decayHours = Math.floor(elapsedHours - 24);
    return Math.max(Math.round(base * 0.01), Math.round(base * Math.max(0.01, 1 - decayHours * 0.01)));
}

// ─── Snapshot Recorder + Downsampling ────────────────────────────────────────
function downsampleSnapshots(snaps, nowSec) {
    if (!Array.isArray(snaps) || snaps.length <= 120) return snaps || [];
    const cutoffFull = nowSec - FULL_RES_WINDOW_SEC;
    const older = [];
    const recent = [];
    for (const s of snaps) {
        if (s.ts < cutoffFull) older.push(s);
        else recent.push(s);
    }
    const buckets = new Map();
    for (const s of older) {
        const bKey = Math.floor(s.ts / DOWNSAMPLE_BUCKET_SEC) * DOWNSAMPLE_BUCKET_SEC;
        buckets.set(bKey, s); // keep latest snapshot inside each 5-min window
    }
    const merged = [...Array.from(buckets.values()), ...recent];
    if (merged.length > MAX_SNAPSHOTS_PER_WAR) {
        return merged.slice(merged.length - MAX_SNAPSHOTS_PER_WAR);
    }
    return merged;
}

function getWarKey(warInfo, detectedEnemyId) {
    if (warInfo?.warId) return `rw_${warInfo.warId}`;
    if (warInfo?.start && (warInfo?.enemyFaction?.id || detectedEnemyId)) {
        return `rw_${warInfo.start}_${warInfo.enemyFaction?.id || detectedEnemyId}`;
    }
    return `standby_${warInfo?.enemyFaction?.id || detectedEnemyId || 'none'}`;
}

function recordWarboardTick(facId, payload, rawAttacksObj = null) {
    if (!payload) return;
    const bucket = ensureFactionBucket(facId);
    const nowSec = Math.floor(Date.now() / 1000);
    const wi = payload.warInfo || {};
    const friendly = payload.friendly || [];
    const enemy = payload.enemy || [];

    // 0. Kick progressive background deep-intel scanner automatically (respects 6h per-player TTL)
    try {
        deepIntel.enqueuePlayersForScan(
            enemy.map(e => e.id),
            friendly.map(f => f.id)
        );
    } catch (_) {}

    // 1. Update 14-day Rolling Presence Sampler (at most once every 40s)
    if (nowSec - (bucket.presence.lastSampleTs || 0) >= 40) {
        bucket.presence.lastSampleTs = nowSec;
        const utcHour = new Date().getUTCHours();

        const sampleSide = (arr, targetBucket) => {
            if (!arr || arr.length === 0) return;
            const onl = arr.filter(m => m.onlineStatus === 'Online').length;
            const idl = arr.filter(m => m.onlineStatus === 'Idle').length;
            const slot = targetBucket.hours[utcHour];
            // Cap sample weight around ~30,000 samples (~14 days of 45s ticks) using rolling decay
            if (slot.samples >= 28000) {
                const factor = 0.9;
                slot.samples = Math.round(slot.samples * factor);
                slot.sumOnline = Math.round(slot.sumOnline * factor);
                slot.sumIdle = Math.round(slot.sumIdle * factor);
                slot.sumTotal = Math.round(slot.sumTotal * factor);
            }
            slot.samples += 1;
            slot.sumOnline += onl;
            slot.sumIdle += idl;
            slot.sumTotal += arr.length;
        };

        sampleSide(friendly, bucket.presence.ours);
        sampleSide(enemy, bucket.presence.theirs);

        for (const e of enemy) {
            if (e.onlineStatus === 'Online' || e.onlineStatus === 'Idle') {
                const eid = String(e.id);
                if (!bucket.presence.perEnemy24h[eid]) {
                    bucket.presence.perEnemy24h[eid] = { hours: new Array(24).fill(0) };
                }
                const hArr = bucket.presence.perEnemy24h[eid].hours;
                hArr[utcHour] = Math.min(500, (hArr[utcHour] || 0) + (e.onlineStatus === 'Online' ? 2 : 1));
            }
        }
    }

    // 2. Record Snapshot if active war (or standby every 3m if sparse)
    const wKey = getWarKey(wi, payload.detectedEnemyId);
    if (!bucket.wars[wKey]) {
        bucket.wars[wKey] = {
            warKey: wKey,
            warId: wi.warId || null,
            active: !!wi.active,
            start: wi.start || 0,
            end: wi.end || 0,
            target: wi.target || 15000,
            enemyId: wi.enemyFaction?.id || payload.detectedEnemyId || '',
            enemyName: wi.enemyFaction?.name || 'Opponent',
            snapshots: [],
            swings: [],
            updatedAt: nowSec
        };
    }
    const warEntry = bucket.wars[wKey];
    warEntry.active = !!wi.active;
    if (wi.start) warEntry.start = wi.start;
    if (wi.target) warEntry.target = wi.target;
    if (wi.enemyFaction?.name) warEntry.enemyName = wi.enemyFaction.name;
    warEntry.updatedAt = nowSec;

    const lastSnap = warEntry.snapshots[warEntry.snapshots.length - 1];
    const minGap = wi.active ? SNAPSHOT_MIN_INTERVAL_SEC : 180;
    if (!lastSnap || (nowSec - lastSnap.ts >= minGap)) {
        const ourScore = Number(wi.myFaction?.score || 0);
        const theirScore = Number(wi.enemyFaction?.score || 0);
        const snap = {
            ts: nowSec,
            ourScore,
            theirScore,
            lead: ourScore - theirScore,
            currentTarget: wi.active ? calcCurrentTarget(wi.start, wi.target, nowSec) : (wi.target || 15000),
            ourChain: Number(wi.myFaction?.chain || 0),
            theirChain: Number(wi.enemyFaction?.chain || 0),
            ourOnline: friendly.filter(m => m.onlineStatus === 'Online').length,
            theirOnline: enemy.filter(m => m.onlineStatus === 'Online').length,
            ourHosp: friendly.filter(m => m.state === 'Hospital').length,
            theirHosp: enemy.filter(m => m.state === 'Hospital').length,
            theirTraveling: enemy.filter(m => m.state === 'Traveling' || m.state === 'Abroad').length
        };
        warEntry.snapshots.push(snap);
        warEntry.snapshots = downsampleSnapshots(warEntry.snapshots, nowSec);
        detectLeadSwings(warEntry, bucket);
    }

    // 3. Ingest recent attacks if passed
    const atkList = rawAttacksObj
        ? Object.values(rawAttacksObj)
        : (Array.isArray(payload.recentAttacks) ? payload.recentAttacks : []);
    if (atkList.length > 0) {
        const enemyId = wi.enemyFaction?.id || payload.detectedEnemyId || '';
        for (const atk of atkList) {
            ingestAttack(facId, atk, facId, enemyId, wi.start || 0, wi.end || 0);
        }
    }

    scheduleSave();
}

function ingestAttack(facId, atk, myFactionId, enemyFactionId, warStart = 0, warEnd = 0) {
    if (!atk) return;
    const bucket = ensureFactionBucket(facId);
    const ts = Number(atk.timestamp_ended || atk.timestamp_started || 0);
    if (!ts) return;
    if (warStart && ts < warStart) return;
    if (warEnd && warEnd > 0 && ts > warEnd) return;

    const code = String(atk.code || atk.id || `${atk.attacker_id || 0}_${atk.defender_id || 0}_${ts}`);
    const codeSet = getCodeSet(facId, bucket);
    if (codeSet.has(code)) return;

    const aFac = String(atk.attacker_faction || '0');
    const dFac = String(atk.defender_faction || '0');
    const myFac = String(myFactionId || facId);
    const enFac = String(enemyFactionId || '');
    const mods = atk.modifiers || {};

    const isWar = Boolean(mods.war > 1 || atk.ranked_war || (enFac && ((aFac === myFac && dFac === enFac) || (aFac === enFac && dFac === myFac))));
    const chain = Number(atk.chain || 0);
    const isBonus = Boolean(mods.chain_bonus || [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000].includes(chain));
    const isRetal = Boolean(mods.retaliation && Number(mods.retaliation) > 1);
    const respect = Number(atk.respect_gain ?? atk.respect ?? 0);

    bucket.attacks.push({
        code,
        ts,
        attackerId: String(atk.attacker_id || ''),
        attackerName: atk.attacker_name || 'Unknown',
        attackerFac: aFac,
        defenderId: String(atk.defender_id || ''),
        defenderName: atk.defender_name || 'Unknown',
        defenderFac: dFac,
        respect,
        fairFight: Number(mods.fair_fight || 0),
        chain,
        isWar,
        isBonus,
        isRetal,
        result: atk.result || 'Attacked'
    });
    codeSet.add(code);
    attacksDirty.add(String(facId));
    scheduleAttackCompaction();
}

// Deferred, batched sort + trim (avoids O(n^2 log n) event-loop stalls during backfills)
const attackCodeSets = new Map();
const attacksDirty = new Set();
let compactTimer = null;
function getCodeSet(facId, bucket) {
    const k = String(facId);
    let s = attackCodeSets.get(k);
    if (!s) {
        s = new Set(bucket.attacks.map(a => a.code));
        attackCodeSets.set(k, s);
    }
    return s;
}
function scheduleAttackCompaction() {
    if (compactTimer) return;
    compactTimer = setTimeout(() => {
        compactTimer = null;
        for (const fid of attacksDirty) {
            const b = store.factions[fid];
            if (!b) continue;
            b.attacks.sort((x, y) => y.ts - x.ts);
            if (b.attacks.length > MAX_ATTACKS_PER_FACTION) {
                b.attacks.length = MAX_ATTACKS_PER_FACTION;
                attackCodeSets.set(fid, new Set(b.attacks.map(a => a.code)));
            }
        }
        attacksDirty.clear();
        scheduleSave();
    }, 1500);
}

// ─── Swing Event Detection ───────────────────────────────────────────────────
function detectLeadSwings(warEntry, bucket) {
    const snaps = warEntry.snapshots || [];
    if (snaps.length < 3) return;
    const latest = snaps[snaps.length - 1];
    const windowStart = latest.ts - 15 * 60;
    const base = snaps.find(s => s.ts >= windowStart) || snaps[Math.max(0, snaps.length - 15)];
    if (!base || base === latest) return;

    const deltaLead = latest.lead - base.lead;
    const existing = warEntry.swings || [];
    const lastSwing = existing[existing.length - 1];

    if (Math.abs(deltaLead) >= 250 && (!lastSwing || latest.ts - lastSwing.ts >= 600 || Math.abs(deltaLead - lastSwing.deltaLead) >= 300)) {
        existing.push({
            id: `sw_${latest.ts}`,
            ts: latest.ts,
            type: deltaLead > 0 ? 'friendly_surge' : 'enemy_surge',
            deltaLead,
            ourScore: latest.ourScore,
            theirScore: latest.theirScore,
            label: deltaLead > 0
                ? `+${Math.round(deltaLead)} pt friendly surge over 15m`
                : `${Math.round(deltaLead)} pt enemy push over 15m`
        });
    }

    // Also inspect recent bonus hits >=100
    for (const atk of (bucket.attacks || []).slice(0, 40)) {
        if (atk.ts < warEntry.start || !atk.isBonus || atk.chain < 100) continue;
        const swId = `bon_${atk.code}`;
        if (!existing.some(s => s.id === swId)) {
            const byUs = atk.attackerFac && (!warEntry.enemyId || atk.attackerFac !== String(warEntry.enemyId));
            existing.push({
                id: swId,
                ts: atk.ts,
                type: byUs ? 'friendly_bonus' : 'enemy_bonus',
                deltaLead: Math.round((byUs ? 1 : -1) * atk.respect),
                ourScore: latest.ourScore,
                theirScore: latest.theirScore,
                label: `${byUs ? 'Friendly' : 'Enemy'} Bonus #${atk.chain} (${atk.attackerName} +${atk.respect.toFixed(1)})`
            });
        }
    }

    existing.sort((a, b) => b.ts - a.ts);
    warEntry.swings = existing.slice(0, 120);
}

// ─── Momentum, Pace & Decay-Adjusted Win Clock ───────────────────────────────
function computeMomentumAndForecast(bucket, warEntry, payload, nowSec) {
    const wi = payload?.warInfo || {};
    const myFacId = String(wi.myFaction?.id || '');
    const enemyId = String(wi.enemyFaction?.id || warEntry?.enemyId || '');
    const snaps = warEntry?.snapshots || [];
    const attacks = bucket?.attacks || [];

    const calcRateFromWindow = (minutes) => {
        const cutoff = nowSec - minutes * 60;
        // Prefer attack ledger when populated for the war
        const winAtks = attacks.filter(a => a.ts >= cutoff && (!warEntry?.start || a.ts >= warEntry.start));
        const hours = Math.max(minutes / 60, 0.25);
        if (winAtks.length > 0) {
            let ourRes = 0, theirRes = 0, ourHits = 0, theirHits = 0;
            for (const a of winAtks) {
                if (myFacId && a.attackerFac === myFacId) {
                    ourHits++;
                    ourRes += Number(a.respect || 0);
                } else if (enemyId && a.attackerFac === enemyId) {
                    theirHits++;
                    theirRes += Number(a.respect || 0);
                }
            }
            return {
                windowMinutes: minutes,
                ourRespectPerHr: Math.round(ourRes / hours),
                theirRespectPerHr: Math.round(theirRes / hours),
                netLeadPerHr: Math.round((ourRes - theirRes) / hours),
                ourHitsPerHr: Math.round(ourHits / hours),
                theirHitsPerHr: Math.round(theirHits / hours)
            };
        }
        // Fallback to snapshot difference
        const inWin = snaps.filter(s => s.ts >= cutoff);
        if (inWin.length >= 2) {
            const first = inWin[0];
            const last = inWin[inWin.length - 1];
            const dtH = Math.max(0.05, (last.ts - first.ts) / 3600);
            const ourDelta = Math.max(0, last.ourScore - first.ourScore);
            const theirDelta = Math.max(0, last.theirScore - first.theirScore);
            return {
                windowMinutes: minutes,
                ourRespectPerHr: Math.round(ourDelta / dtH),
                theirRespectPerHr: Math.round(theirDelta / dtH),
                netLeadPerHr: Math.round((last.lead - first.lead) / dtH),
                ourHitsPerHr: Math.round(ourDelta / 4.2 / dtH),
                theirHitsPerHr: Math.round(theirDelta / 4.2 / dtH)
            };
        }
        return { windowMinutes: minutes, ourRespectPerHr: 0, theirRespectPerHr: 0, netLeadPerHr: 0, ourHitsPerHr: 0, theirHitsPerHr: 0 };
    };

    const m15 = calcRateFromWindow(15);
    const m30 = calcRateFromWindow(30);
    const m60 = calcRateFromWindow(60);
    const m360 = calcRateFromWindow(360);

    const startTs = Number(wi.start || warEntry?.start || 0);
    const baseTarget = Number(wi.target || warEntry?.target || 15000);
    const ourScore = Number(wi.myFaction?.score || 0);
    const theirScore = Number(wi.enemyFaction?.score || 0);
    const currentLead = ourScore - theirScore;
    const currentTarget = calcCurrentTarget(startTs, baseTarget, nowSec);
    const decayRate = Math.max(1, Math.round(baseTarget * 0.01));

    const simulateWinHours = (netRatePerHr) => {
        if (currentLead >= currentTarget) return { hours: 0, status: 'won' };
        // Step hour-by-hour up to 168h taking 24h decay transition cleanly into account
        let lead = currentLead;
        for (let stepH = 0; stepH < 168; stepH++) {
            const simTs = nowSec + stepH * 3600;
            const tgt = calcCurrentTarget(startTs, baseTarget, simTs);
            if (lead >= tgt) {
                return { hours: Number(stepH.toFixed(1)), etaTs: simTs, status: 'projected_win' };
            }
            const nextSimTs = nowSec + (stepH + 1) * 3600;
            const nextTgt = calcCurrentTarget(startTs, baseTarget, nextSimTs);
            const nextLead = lead + netRatePerHr;
            if (nextLead >= nextTgt) {
                const gapStart = Math.max(0, tgt - lead);
                const closingPerHr = Math.max(1, netRatePerHr + (tgt - nextTgt));
                const frac = Math.min(1, gapStart / closingPerHr);
                const totH = stepH + frac;
                return { hours: Number(totH.toFixed(1)), etaTs: Math.round(nowSec + totH * 3600), status: 'projected_win' };
            }
            lead = nextLead;
            if (lead <= -nextTgt) {
                const totH = stepH + 1;
                return { hours: Number(totH.toFixed(1)), etaTs: nextSimTs, status: 'projected_loss' };
            }
        }
        return { hours: null, etaTs: null, status: netRatePerHr >= 0 ? 'decay_win_gt_7d' : 'stalled' };
    };

    return {
        windows: { m15, m30, m60, m360 },
        currentTarget,
        decayRatePerHr: decayRate,
        decayActive: startTs > 0 && (nowSec - startTs) >= 24 * 3600,
        forecasts: {
            at15mPace: simulateWinHours(m15.netLeadPerHr),
            at1hPace: simulateWinHours(m60.netLeadPerHr),
            at6hPace: simulateWinHours(m360.netLeadPerHr),
            decayOnly: simulateWinHours(0)
        }
    };
}

function buildHourlyRespectBreakdown(bucket, warEntry, myFacId, enemyId) {
    const startTs = Number(warEntry?.start || 0);
    const attacks = (bucket?.attacks || []).filter(a => (!startTs || a.ts >= startTs) && a.isWar);
    if (attacks.length === 0) return [];
    const byHour = new Map();
    for (const a of attacks) {
        const hTs = Math.floor(a.ts / 3600) * 3600;
        if (!byHour.has(hTs)) byHour.set(hTs, { ts: hTs, ourRespect: 0, theirRespect: 0, ourHits: 0, theirHits: 0 });
        const slot = byHour.get(hTs);
        if (String(a.attackerFac) === String(myFacId)) {
            slot.ourHits++;
            slot.ourRespect += Number(a.respect || 0);
        } else if (!enemyId || String(a.attackerFac) === String(enemyId)) {
            slot.theirHits++;
            slot.theirRespect += Number(a.respect || 0);
        }
    }
    return Array.from(byHour.values())
        .sort((a, b) => a.ts - b.ts)
        .map(h => ({
            ...h,
            ourRespect: Number(h.ourRespect.toFixed(1)),
            theirRespect: Number(h.theirRespect.toFixed(1)),
            netRespect: Number((h.ourRespect - h.theirRespect).toFixed(1))
        }));
}

// ─── Express Router Factory ──────────────────────────────────────────────────
function createRouter(deps) {
    const router = express.Router();
    const {
        resolveFactionId,
        getApiKeyForReq,
        warboardBroadcaster,
        sendChannelMessage,
        getDiscordConfig,
        getWarAuditArchive,
        saveWarAuditArchive,
        getLastWarboardPayload,
        saveToMongo
    } = deps;

    function getReqFacId(req) {
        const f = typeof resolveFactionId === 'function' ? resolveFactionId(req) : null;
        return String(f || req.headers['x-faction-id'] || req.query.factionId || '52355');
    }

    router.get('/room', (req, res) => {
        try {
            const facId = getReqFacId(req);
            const bucket = ensureFactionBucket(facId);
            const nowSec = Math.floor(Date.now() / 1000);
            const payload = typeof getLastWarboardPayload === 'function' ? getLastWarboardPayload(facId) : null;
            const wi = payload?.warInfo || {};
            const activeKey = getWarKey(wi, payload?.detectedEnemyId);
            const warEntry = bucket.wars[activeKey] || Object.values(bucket.wars).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0] || null;

            const momentum = computeMomentumAndForecast(bucket, warEntry, payload, nowSec);
            const myFacId = String(wi.myFaction?.id || facId);
            const enemyId = String(wi.enemyFaction?.id || payload?.detectedEnemyId || warEntry?.enemyId || '');
            const hourlyRespect = buildHourlyRespectBreakdown(bucket, warEntry, myFacId, enemyId);

            // Normalize presence hourly % curves
            const normPresence = (pObj) => (pObj?.hours || []).map((h, hour) => ({
                hour,
                samples: h.samples || 0,
                avgOnlinePct: h.sumTotal > 0 ? Math.round((h.sumOnline / h.sumTotal) * 100) : 0,
                avgActivePct: h.sumTotal > 0 ? Math.round(((h.sumOnline + h.sumIdle) / h.sumTotal) * 100) : 0
            }));

            res.json({
                success: true,
                factionId: facId,
                activeWar: warEntry ? {
                    warKey: warEntry.warKey,
                    warId: warEntry.warId,
                    active: !!wi.active,
                    start: warEntry.start,
                    target: warEntry.target,
                    enemyId: warEntry.enemyId,
                    enemyName: warEntry.enemyName
                } : null,
                snapshots: warEntry?.snapshots || [],
                swings: warEntry?.swings || [],
                momentum,
                hourlyRespect,
                attacks: bucket.attacks.slice(0, 600),
                presence: {
                    ours: normPresence(bucket.presence.ours),
                    theirs: normPresence(bucket.presence.theirs),
                    perEnemy24h: bucket.presence.perEnemy24h || {}
                },
                orders: bucket.orders || [],
                notes: bucket.notes || {},
                archives: bucket.archives || [],
                v2EnemyMeta: getCachedEnemyV2Members(enemyId),
                apiStats: getApiCallStats()
            });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    router.get('/playbook', async (req, res) => {
        try {
            const facId = getReqFacId(req);
            const payload = typeof getLastWarboardPayload === 'function' ? getLastWarboardPayload(facId) : null;
            const enemyId = String(req.query.enemyId || payload?.warInfo?.enemyFaction?.id || payload?.detectedEnemyId || '');
            const apiKey = typeof getApiKeyForReq === 'function' ? getApiKeyForReq(req, facId) : '';
            if (!enemyId) return res.json({ success: true, playbook: null });
            const summary = await fetchEnemyRankedWarsCached(enemyId, apiKey);
            res.json({ success: true, playbook: summary });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    router.get('/orders', (req, res) => {
        const facId = getReqFacId(req);
        const bucket = ensureFactionBucket(facId);
        res.json({ success: true, orders: bucket.orders || [] });
    });

    router.post('/orders', (req, res) => {
        const facId = getReqFacId(req);
        const bucket = ensureFactionBucket(facId);
        const text = String(req.body?.text || '').trim().slice(0, 280);
        const pinned = req.body?.pinned !== false;
        const author = String(req.body?.author || 'Commander').trim().slice(0, 40);
        if (!text) return res.status(400).json({ success: false, error: 'Order text required' });

        const order = {
            id: `ord_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            text,
            pinned,
            author,
            createdAt: Math.floor(Date.now() / 1000)
        };
        bucket.orders.unshift(order);
        if (bucket.orders.length > 40) bucket.orders.length = 40;
        scheduleSave();
        if (typeof saveToMongo === 'function') saveToMongo();
        if (warboardBroadcaster) {
            try { warboardBroadcaster.broadcast('orders_update', { factionId: facId, orders: bucket.orders }); } catch (_) {}
        }
        res.json({ success: true, order, orders: bucket.orders });
    });

    router.patch('/orders/:orderId', (req, res) => {
        const facId = getReqFacId(req);
        const bucket = ensureFactionBucket(facId);
        const target = bucket.orders.find(o => o.id === req.params.orderId);
        if (!target) return res.status(404).json({ success: false, error: 'Order not found' });
        if (typeof req.body?.pinned === 'boolean') target.pinned = req.body.pinned;
        scheduleSave();
        if (warboardBroadcaster) {
            try { warboardBroadcaster.broadcast('orders_update', { factionId: facId, orders: bucket.orders }); } catch (_) {}
        }
        res.json({ success: true, orders: bucket.orders });
    });

    router.delete('/orders/:orderId', (req, res) => {
        const facId = getReqFacId(req);
        const bucket = ensureFactionBucket(facId);
        bucket.orders = bucket.orders.filter(o => o.id !== req.params.orderId);
        scheduleSave();
        if (typeof saveToMongo === 'function') saveToMongo();
        if (warboardBroadcaster) {
            try { warboardBroadcaster.broadcast('orders_update', { factionId: facId, orders: bucket.orders }); } catch (_) {}
        }
        res.json({ success: true, orders: bucket.orders });
    });

    router.post('/notes', (req, res) => {
        const facId = getReqFacId(req);
        const bucket = ensureFactionBucket(facId);
        const targetId = String(req.body?.targetId || '').trim();
        if (!targetId) return res.status(400).json({ success: false, error: 'targetId required' });
        const note = String(req.body?.note || '').trim().slice(0, 400);
        const tags = Array.isArray(req.body?.tags) ? req.body.tags.map(t => String(t).trim()).filter(Boolean).slice(0, 8) : [];
        const updatedBy = String(req.body?.updatedBy || 'Agent').trim().slice(0, 40);

        bucket.notes[targetId] = { note, tags, updatedBy, updatedAt: Math.floor(Date.now() / 1000) };
        scheduleSave();
        if (typeof saveToMongo === 'function') saveToMongo();
        res.json({ success: true, entry: bucket.notes[targetId] });
    });

    router.get('/prefs', (req, res) => {
        const facId = getReqFacId(req);
        const bucket = ensureFactionBucket(facId);
        const pKey = String(req.query.playerKey || 'default');
        res.json({ success: true, prefs: bucket.prefs[pKey] || null });
    });

    router.post('/prefs', (req, res) => {
        const facId = getReqFacId(req);
        const bucket = ensureFactionBucket(facId);
        const pKey = String(req.body?.playerKey || 'default').slice(0, 64);
        bucket.prefs[pKey] = {
            ...(bucket.prefs[pKey] || {}),
            ...(req.body?.prefs || {}),
            updatedAt: Math.floor(Date.now() / 1000)
        };
        scheduleSave();
        res.json({ success: true, prefs: bucket.prefs[pKey] });
    });

    router.get('/archives', (req, res) => {
        const facId = getReqFacId(req);
        const bucket = ensureFactionBucket(facId);
        const auditRaw = typeof getWarAuditArchive === 'function' ? getWarAuditArchive() : null;
        const merged = [...(bucket.archives || [])];
        if (auditRaw && typeof auditRaw === 'object') {
            for (const [k, w] of Object.entries(auditRaw)) {
                if (!w || merged.some(a => String(a.warId) === String(w.warId || k))) continue;
                merged.push({
                    id: `aud_${k}`,
                    warId: w.warId || k,
                    enemyId: w.enemyId || '',
                    enemyName: w.enemyName || 'Archived Opponent',
                    date: w.date || (w.endedAt ? new Date(w.endedAt * 1000).toISOString().split('T')[0] : ''),
                    ourScore: Number(w.ourScore || 0),
                    theirScore: Number(w.theirScore || 0),
                    result: (Number(w.ourScore || 0) >= Number(w.theirScore || 0)) ? 'Victory' : 'Defeat',
                    mvp: w.mvp || '—',
                    snapshots: Array.isArray(w.snapshots) ? w.snapshots : [],
                    source: 'warAuditArchive'
                });
            }
        }
        merged.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
        res.json({ success: true, archives: merged });
    });

    const handleSaveWar = (req, res) => {
        const facId = getReqFacId(req);
        const bucket = ensureFactionBucket(facId);
        const b = req.body || {};
        const payload = typeof getLastWarboardPayload === 'function' ? getLastWarboardPayload(facId) : null;
        const wi = payload?.warInfo || {};
        const activeKey = getWarKey(wi, payload?.detectedEnemyId || b.enemyId);
        const warEntry = bucket.wars[activeKey];

        const ourScore = Number(b.ourScore ?? wi.myFaction?.score ?? 0);
        const theirScore = Number(b.theirScore ?? wi.enemyFaction?.score ?? 0);
        const entry = {
            id: `war_${Date.now()}`,
            warId: String(b.warId || wi.warId || ''),
            enemyId: String(b.enemyId || wi.enemyFaction?.id || ''),
            enemyName: String(b.enemyName || wi.enemyFaction?.name || 'Opponent').trim(),
            date: String(b.date || new Date().toISOString().split('T')[0]),
            ourScore,
            theirScore,
            result: String(b.result || (ourScore >= theirScore ? 'Victory' : 'Defeat')),
            mvp: String(b.mvp || '—').trim(),
            start: warEntry?.start || wi.start || 0,
            target: warEntry?.target || wi.target || 15000,
            snapshots: (warEntry?.snapshots || []).slice(-400),
            createdAt: Math.floor(Date.now() / 1000)
        };
        bucket.archives.unshift(entry);
        if (bucket.archives.length > 50) bucket.archives.length = 50;
        if (typeof saveWarAuditArchive === 'function' && entry.warId) {
            saveWarAuditArchive(entry.warId, entry);
        }
        scheduleSave();
        if (typeof saveToMongo === 'function') saveToMongo();
        res.json({ success: true, archive: entry, archives: bucket.archives });
    };

    router.post('/save-war', handleSaveWar);

    router.post('/discord-alert', async (req, res) => {
        try {
            const facId = getReqFacId(req);
            const ruleKey = String(req.body?.ruleKey || 'warboard_manual');
            const title = String(req.body?.title || 'Warboard Tactical Alert').slice(0, 120);
            const message = String(req.body?.message || '').slice(0, 1500);
            const force = !!req.body?.force;
            if (!message) return res.status(400).json({ success: false, error: 'Alert message required' });

            const cdKey = `${facId}:${ruleKey}`;
            const lastMs = discordCooldowns.get(cdKey) || 0;
            if (!force && (Date.now() - lastMs) < DISCORD_RULE_COOLDOWN_MS) {
                return res.json({ success: true, throttled: true });
            }

            const dc = typeof getDiscordConfig === 'function' ? getDiscordConfig() : {};
            const chanId = dc.warChannelId || dc.chainChannelId || dc.alertChannelId || dc.channelId;
            if (!dc.globalBotToken || !chanId || typeof sendChannelMessage !== 'function') {
                return res.status(400).json({ success: false, error: 'Discord bot or war channel not configured in Server Config.' });
            }
            discordCooldowns.set(cdKey, Date.now());
            const embed = {
                title: `⚔️ ${title}`,
                description: message,
                color: 0x3b82f6,
                timestamp: new Date().toISOString()
            };
            await sendChannelMessage(dc.globalBotToken, chanId, embed, '', false);
            res.json({ success: true, sent: true });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    router._handleSaveWar = handleSaveWar;
    return router;
}

module.exports = {
    getPresenceNormalized,
    recordWarboardTick,
    ingestAttack,
    enrichPayload,
    fetchEnemyV2MembersCached,
    getCachedEnemyV2Members,
    fetchEnemyRankedWarsCached,
    recordTornCall,
    getApiCallStats,
    exportState,
    importState,
    createRouter
};
