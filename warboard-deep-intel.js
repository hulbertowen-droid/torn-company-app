/* ══════════════════════════════════════════════════════════════════════════════
   FACTIONOS LIVE WARBOARD — DEEP FACTION & MEMBER INTELLIGENCE ENGINE
   (warboard-deep-intel.js)
   100% Automatic Zero-Input Pre-War & Live Matchup Analyzer:
   - Faction Basic + Ranked War History + Immutable RankedWarReport per-member carries
   - Full Roster Profile & PersonalStats Scanner (Networth, Xanax, Refills, SEs, Cans,
     ELO, Attacks/Defends, RW Hits, Max Life, Property, Company Perks, Activity/Day)
   - Cross-Roster Fair Fight Matrix, Win Probability & 48h Projected War Trajectory
   ══════════════════════════════════════════════════════════════════════════════ */
'use strict';

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, 'data');
const DEEP_CACHE_FILE = path.join(DATA_DIR, 'warboard_deep_intel.json');

const PLAYER_TTL_MS = 6 * 3600 * 1000;      // 6 hours per player profile+personalstats
const FACTION_TTL_MS = 30 * 60 * 1000;      // 30 minutes for faction basic + rankedwars list
const BATCH_SIZE = 4;                        // 4 players per micro-batch
const BATCH_INTERVAL_MS = 3000;              // ~80 players scanned in ~60s across key pool, then 0 req/min

const COMPANY_TYPES = {
    1: { name: 'Hair Salon', perk: 'Debate / Cutthroat' },
    2: { name: 'Law Firm', perk: ' Bust / Stealth' },
    3: { name: 'Flower Shop', perk: 'Drug / Travel Flowers' },
    4: { name: 'Car Dealership', perk: 'Racing / Escape' },
    5: { name: 'Clothing Store', perk: '+25% Dexterity / Armor Mug Prot' },
    6: { name: 'Gun Shop', perk: '+Damage / Ammo & Primary Mastery' },
    7: { name: 'Game Shop', perk: 'Happy / Nerve Recharge' },
    8: { name: 'Candle Shop', perk: '+Energy (~50E/day Job Points)' },
    9: { name: 'Toy Shop', perk: 'Plushie Travel Capacity' },
    10: { name: 'Adult Novelties', perk: '2x EDVD Happy / +Speed' },
    11: { name: 'Cyber Cafe', perk: 'Virus / Hacking' },
    12: { name: 'Grocery Store', perk: 'Can / Consumable Boost' },
    13: { name: 'Theater', perk: 'Disguise / Stealth' },
    14: { name: 'Sweet Shop', perk: 'Candy / Energy Can Exchange' },
    15: { name: 'Cruise Line', perk: 'Travel / Casino' },
    16: { name: 'TV Network', perk: 'Respect / Propaganda' },
    18: { name: 'Zoo', perk: '+Hunting / Rehab' },
    19: { name: 'Firework Stand', perk: 'Pyro / Nerve' },
    20: { name: 'Property Broker', perk: 'Anon / Property Cost' },
    21: { name: 'Fitness Center', perk: '+3% Gym Gains / -50% Loss Rehab' },
    22: { name: 'Gas Station', perk: 'Molotov / +25% Defense Healing' },
    23: { name: 'Music Store', perk: '+Gym Unlock / Stealth' },
    24: { name: 'Nightclub', perk: '-50% Drug OD Chance / Passive Suppression' },
    25: { name: 'Pub', perk: '+Energy / Drunken Melee +10%' },
    26: { name: 'Gents Strip Club', perk: '+25% Dexterity Passive / +10% Def Gym' },
    27: { name: 'Restaurant', perk: '+3E Meal / +25% Life & Flamethrower' },
    28: { name: 'Oil Rig', perk: 'High Cash / Bank Investment Cap' },
    29: { name: 'Ladies Strip Club', perk: '+25% Defense Passive / +10% Dex Gym' },
    30: { name: 'Mechanic Shop', perk: '+Armor Mitigation / Racing' },
    31: { name: 'Amusement Park', perk: '+250 Nerve / Adrenaline' },
    32: { name: 'Lingerie Store', perk: 'Free Business Class Travel / +50% Spd+Dex No Armor' },
    33: { name: 'Meat Warehouse', perk: 'Bloodlust Life Regen / Melee' },
    34: { name: 'Farm', perk: '+7E Job Points (~70E/day)' },
    35: { name: 'Software Corp', perk: 'Cyber / Stealth' },
    36: { name: 'Ladies/Gents Club', perk: 'Combat Passive' },
    37: { name: 'Private Security Firm', perk: '+25% Full Set Armor /Mercenary' },
    38: { name: 'Mining Corp', perk: '+Defense / Salt / Hydration' },
    39: { name: 'Detective Agency', perk: 'Friend/Enemy Watchlist / Arrest Radar' },
    40: { name: 'Logistics Management', perk: 'Travel Speed / Contraband' }
};

let cache = {
    version: 1,
    players: {},     // playerId -> { fetchedAt, ... }
    factions: {},    // facId -> { fetchedAt, basic, rankedWars, summary }
    warReports: {}   // warId -> immutable parsed rankedwarreport
};

let savePending = null;
let isSaving = false;
let scanQueue = [];         // [{ id, priority }]
let queuedSet = new Set();
let scanTimer = null;
let isBatchRunning = false;
let keyGetterFn = null;
let recordCallFn = null;

function loadCacheFromDisk() {
    try {
        if (fs.existsSync(DEEP_CACHE_FILE)) {
            const raw = fs.readFileSync(DEEP_CACHE_FILE, 'utf8');
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
                cache.players = parsed.players || {};
                cache.factions = parsed.factions || {};
                cache.warReports = parsed.warReports || {};
                console.log(`[DeepIntel] Restored ${Object.keys(cache.players).length} player dossiers & ${Object.keys(cache.warReports).length} war reports.`);
            }
        }
    } catch (err) {
        console.error('[DeepIntel] Disk load error:', err.message);
    }
}
loadCacheFromDisk();

function scheduleSave() {
    if (savePending) clearTimeout(savePending);
    savePending = setTimeout(async () => {
        if (isSaving) return;
        isSaving = true;
        try {
            if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
            const json = JSON.stringify(cache);
            await fs.promises.writeFile(DEEP_CACHE_FILE, json, 'utf8');
        } catch (err) {
            console.error('[DeepIntel] Async save error:', err.message);
        } finally {
            isSaving = false;
        }
    }, 4000);
}

function configure({ getApiKey, recordTornCall }) {
    if (typeof getApiKey === 'function') keyGetterFn = getApiKey;
    if (typeof recordTornCall === 'function') recordCallFn = recordTornCall;
}

function nextKey(fallbackKey) {
    const k = (typeof keyGetterFn === 'function' ? keyGetterFn() : '') || fallbackKey || '';
    return String(k).trim();
}

// ─── Fetch & Parse Single Player Profile + PersonalStats ──────────────────────
async function fetchPlayerDeep(playerId, apiKey) {
    const id = String(playerId || '').trim();
    if (!id || !apiKey) return null;
    try {
        if (recordCallFn) recordCallFn('deep_user_profile');
        const url = `https://api.torn.com/user/${encodeURIComponent(id)}?selections=profile,personalstats&key=${encodeURIComponent(apiKey)}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
        if (!res.ok) return null;
        const j = await res.json();
        if (!j || j.error) return null;

        const ps = j.personalstats || {};
        const age = Math.max(1, Number(j.age || 1));
        const jobObj = j.job || {};
        const cType = Number(jobObj.company_type || 0);
        const cMeta = COMPANY_TYPES[cType] || null;

        const atkWon = Number(ps.attackswon || 0);
        const atkLost = Number(ps.attackslost || 0);
        const defWon = Number(ps.defendswon || 0);
        const defLost = Number(ps.defendslost || 0);
        const hits = Number(ps.attackhits || 0);
        const misses = Number(ps.attackmisses || 0);

        const rec = {
            id,
            fetchedAt: Date.now(),
            name: j.name || '',
            level: Number(j.level || 0),
            age,
            rank: j.rank || '',
            donator: Number(j.donator || 0),
            property: j.property || 'None',
            hasPI: String(j.property || '').toLowerCase().includes('private island'),
            lifeMax: Number(j.life?.maximum || 0),
            revivable: Number(j.revivable || 0) === 1,
            jobPosition: jobObj.position || jobObj.job || 'None',
            companyName: jobObj.company_name || '',
            companyType: cType,
            companyTypeName: cMeta ? cMeta.name : (jobObj.job && jobObj.job !== 'None' ? jobObj.job : ''),
            companyPerk: cMeta ? cMeta.perk : '',

            // Economy
            networth: Number(ps.networth || 0),

            // Drugs, Energy & Enhancers
            xantaken: Number(ps.xantaken || 0),
            xanPerDay: Number((Number(ps.xantaken || 0) / age).toFixed(2)),
            overdosed: Number(ps.overdosed || 0),
            refills: Number(ps.refills || 0),
            refillsPerDay: Number((Number(ps.refills || 0) / age).toFixed(2)),
            cansUsed: Number(ps.energydrinkused || 0),
            seUsed: Number(ps.statenhancersused || 0),
            boostersUsed: Number(ps.boostersused || 0),
            alcoholUsed: Number(ps.alcoholused || 0),
            candyUsed: Number(ps.candyused || 0),
            medsUsed: Number(ps.medicalitemsused || 0),

            // Combat Pedigree
            elo: Number(ps.elo || 1200),
            attacksWon: atkWon,
            attacksLost: atkLost,
            attackWinPct: (atkWon + atkLost) > 0 ? Number(((atkWon / (atkWon + atkLost)) * 100).toFixed(1)) : 0,
            attacksAssisted: Number(ps.attacksassisted || 0),
            defendsWon: defWon,
            defendsLost: defLost,
            defendWinPct: (defWon + defLost) > 0 ? Number(((defWon / (defWon + defLost)) * 100).toFixed(1)) : 0,
            oneHitKills: Number(ps.onehitkills || 0),
            bestDamage: Number(ps.bestdamage || 0),
            accuracyPct: (hits + misses) > 0 ? Number(((hits / (hits + misses)) * 100).toFixed(1)) : 0,
            rankedWarHits: Number(ps.rankedwarhits || 0),
            retals: Number(ps.retals || 0),
            respectForFaction: Number(ps.respectforfaction || 0),
            bountiesCollected: Number(ps.bountiescollected || 0),
            bountiesReceived: Number(ps.bountiesreceived || 0),
            revivesDone: Number(ps.revives || 0),
            revivesReceived: Number(ps.revivesreceived || 0),
            hospCount: Number(ps.hospital || 0),
            travelTimes: Number(ps.traveltimes || 0),

            // Activity
            timePlayedHrs: Math.round(Number(ps.useractivity || 0) / 3600),
            hrsPerDay: Number(((Number(ps.useractivity || 0) / 3600) / age).toFixed(2)),
            activeStreak: Number(ps.activestreak || 0),
            bestActiveStreak: Number(ps.bestactivestreak || 0),
            awards: Number(ps.awards || 0),
            daysDonator: Number(ps.daysbeendonator || 0)
        };

        cache.players[id] = rec;
        return rec;
    } catch (_) {
        return null;
    }
}

function enqueuePlayersForScan(enemyIds = [], friendlyIds = [], fallbackKey = '') {
    const now = Date.now();
    const pushIfStale = (id, priority) => {
        const pid = String(id || '').trim();
        if (!pid || queuedSet.has(pid)) return;
        const existing = cache.players[pid];
        if (existing && (now - (existing.fetchedAt || 0)) < PLAYER_TTL_MS) return;
        queuedSet.add(pid);
        scanQueue.push({ id: pid, priority, fallbackKey });
    };
    enemyIds.forEach(id => pushIfStale(id, 1));
    friendlyIds.forEach(id => pushIfStale(id, 2));
    scanQueue.sort((a, b) => a.priority - b.priority);
    ensureScannerLoop();
}

function ensureScannerLoop() {
    if (scanTimer || scanQueue.length === 0) return;
    const runStep = async () => {
        if (isBatchRunning) return;
        if (scanQueue.length === 0) {
            clearInterval(scanTimer);
            scanTimer = null;
            scheduleSave();
            return;
        }
        isBatchRunning = true;
        try {
            const batch = scanQueue.splice(0, BATCH_SIZE);
            await Promise.all(batch.map(async (item) => {
                const key = nextKey(item.fallbackKey);
                if (key) await fetchPlayerDeep(item.id, key);
                queuedSet.delete(item.id);
            }));
            scheduleSave();
        } catch (_) {
        } finally {
            isBatchRunning = false;
        }
    };
    // Kick first batch immediately so initial visitors get rich data within seconds
    setImmediate(runStep);
    scanTimer = setInterval(runStep, BATCH_INTERVAL_MS);
}

// ─── Fetch & Analyze Faction Basic + Full Ranked War History + War Reports ────
async function fetchWarReportImmutable(warId, apiKey) {
    const wid = String(warId || '').trim();
    if (!wid) return null;
    if (cache.warReports[wid]) return cache.warReports[wid];
    if (!apiKey) return null;
    try {
        if (recordCallFn) recordCallFn('v1_rankedwarreport');
        const url = `https://api.torn.com/torn/${encodeURIComponent(wid)}?selections=rankedwarreport&key=${encodeURIComponent(apiKey)}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
        if (!res.ok) return null;
        const j = await res.json();
        const rep = j?.rankedwarreport;
        if (!rep || !rep.factions) return null;

        const parsedFactions = {};
        for (const [fid, fObj] of Object.entries(rep.factions)) {
            const membersMap = {};
            let topMemberName = '—', topMemberScore = -1, activeParticipants = 0;
            const mEntries = Object.entries(fObj.members || {});
            for (const [mid, m] of mEntries) {
                const atks = Number(m.attacks || 0);
                const sc = Number(m.score || 0);
                if (atks > 0) activeParticipants++;
                if (sc > topMemberScore) { topMemberScore = sc; topMemberName = m.name || mid; }
                membersMap[String(mid)] = {
                    name: m.name || '',
                    level: Number(m.level || 0),
                    attacks: atks,
                    score: sc
                };
            }
            parsedFactions[String(fid)] = {
                id: String(fid),
                name: fObj.name || '',
                score: Number(fObj.score || 0),
                attacks: Number(fObj.attacks || 0),
                rosterCount: mEntries.length,
                activeParticipants,
                topCarryName: topMemberName,
                topCarryScore: Math.max(0, Number(topMemberScore.toFixed(1))),
                members: membersMap
            };
        }

        const out = {
            warId: wid,
            start: Number(rep.war?.start || 0),
            end: Number(rep.war?.end || 0),
            winner: String(rep.war?.winner || ''),
            factions: parsedFactions
        };
        if (out.end > 0) {
            cache.warReports[wid] = out;
            scheduleSave();
        }
        return out;
    } catch (_) {
        return null;
    }
}

async function fetchFactionDeep(facId, fallbackKey = '') {
    const id = String(facId || '').trim();
    if (!id) return null;
    const existing = cache.factions[id];
    if (existing && (Date.now() - (existing.fetchedAt || 0)) < FACTION_TTL_MS) {
        return existing;
    }
    const key = nextKey(fallbackKey);
    if (!key) return existing || null;

    try {
        if (recordCallFn) recordCallFn('v2_faction_deep');
        const [basicRes, rwRes] = await Promise.all([
            fetch(`https://api.torn.com/v2/faction/${encodeURIComponent(id)}/basic?key=${encodeURIComponent(nextKey(key))}`, { signal: AbortSignal.timeout(7000) }).catch(() => null),
            fetch(`https://api.torn.com/v2/faction/${encodeURIComponent(id)}/rankedwars?key=${encodeURIComponent(nextKey(key))}`, { signal: AbortSignal.timeout(7000) }).catch(() => null)
        ]);

        const basicJson = basicRes && basicRes.ok ? await basicRes.json() : null;
        const rwJson = rwRes && rwRes.ok ? await rwRes.json() : null;
        const b = basicJson?.basic || existing?.basic || {};
        const rawWars = Array.isArray(rwJson?.rankedwars) ? rwJson.rankedwars : (existing?.rawWars || []);

        const completed = rawWars
            .filter(w => w && Number(w.end || 0) > 0 && w.winner)
            .sort((a, b) => (b.start || 0) - (a.start || 0));

        // Fetch immutable rankedwarreport for last 6 completed wars (cached forever once fetched!)
        const top6 = completed.slice(0, 6);
        const reports = await Promise.all(top6.map(w => fetchWarReportImmutable(w.id, nextKey(key))));
        const reportMap = new Map();
        reports.forEach(r => { if (r) reportMap.set(String(r.warId), r); });

        let wins = 0, losses = 0, streakCount = 0, streakType = '';
        let sumDuration = 0, sumScore = 0, sumOppScore = 0, maxScore = 0;
        let fastestWinH = null, longestWarH = 0;
        let repWarCount = 0, sumAttacks = 0, sumPtsPerHr = 0, sumHitsPerHr = 0, sumResPerHit = 0, sumPartPct = 0;
        const perMemberAgg = {}; // memberId -> { name, wars, hits, score, maxScore }

        const recentWars = completed.slice(0, 12).map((w, idx) => {
            const facs = Array.isArray(w.factions) ? w.factions : Object.values(w.factions || {});
            const usF = facs.find(f => String(f.id) === id) || facs[0] || {};
            const oppF = facs.find(f => String(f.id) !== id) || facs[1] || {};
            const won = String(w.winner) === id;
            const durH = Math.max(0.25, ((w.end || 0) - (w.start || 0)) / 3600);
            const ourSc = Number(usF.score || 0);
            const oppSc = Number(oppF.score || 0);

            const rep = reportMap.get(String(w.id));
            const repSide = rep?.factions?.[id];
            const attacks = repSide ? repSide.attacks : Number(usF.attacks || 0);
            const ptsPerHr = Number((ourSc / durH).toFixed(1));
            const hitsPerHr = attacks > 0 ? Number((attacks / durH).toFixed(1)) : null;
            const resPerHit = attacks > 0 ? Number((ourSc / attacks).toFixed(2)) : null;
            const partPct = (repSide && repSide.rosterCount > 0)
                ? Math.round((repSide.activeParticipants / repSide.rosterCount) * 100)
                : null;

            if (repSide && repSide.members) {
                repWarCount++;
                sumAttacks += attacks;
                sumPtsPerHr += ptsPerHr;
                if (hitsPerHr !== null) sumHitsPerHr += hitsPerHr;
                if (resPerHit !== null) sumResPerHit += resPerHit;
                if (partPct !== null) sumPartPct += partPct;

                for (const [mid, mObj] of Object.entries(repSide.members)) {
                    if (!perMemberAgg[mid]) {
                        perMemberAgg[mid] = { id: mid, name: mObj.name, wars: 0, activeWars: 0, hits: 0, score: 0, maxScore: 0 };
                    }
                    perMemberAgg[mid].wars += 1;
                    if (mObj.attacks > 0) perMemberAgg[mid].activeWars += 1;
                    perMemberAgg[mid].hits += mObj.attacks;
                    perMemberAgg[mid].score += mObj.score;
                    if (mObj.score > perMemberAgg[mid].maxScore) perMemberAgg[mid].maxScore = mObj.score;
                }
            }

            return {
                warId: String(w.id),
                date: w.start ? new Date(w.start * 1000).toISOString().split('T')[0] : '',
                start: w.start,
                end: w.end,
                durationHours: Number(durH.toFixed(1)),
                target: Number(w.target || 0),
                won,
                ourScore: ourSc,
                oppScore: oppSc,
                oppName: oppF.name || 'Opponent',
                oppId: String(oppF.id || ''),
                attacks: attacks || null,
                ptsPerHr,
                hitsPerHr,
                respectPerHit: resPerHit,
                participationPct: partPct,
                topCarryName: repSide?.topCarryName || null,
                topCarryScore: repSide?.topCarryScore || null
            };
        });

        completed.forEach((w, idx) => {
            const facs = Array.isArray(w.factions) ? w.factions : Object.values(w.factions || {});
            const usF = facs.find(f => String(f.id) === id) || {};
            const oppF = facs.find(f => String(f.id) !== id) || {};
            const won = String(w.winner) === id;
            const durH = Math.max(0.25, ((w.end || 0) - (w.start || 0)) / 3600);
            if (won) {
                wins++;
                if (fastestWinH === null || durH < fastestWinH) fastestWinH = Number(durH.toFixed(1));
            } else {
                losses++;
            }
            if (durH > longestWarH) longestWarH = Number(durH.toFixed(1));
            if (idx === 0) { streakType = won ? 'W' : 'L'; streakCount = 1; }
            else if ((won && streakType === 'W') || (!won && streakType === 'L')) streakCount++;
            else if (streakType && idx === streakCount) { /* streak ended */ }

            const sc = Number(usF.score || 0);
            sumScore += sc;
            sumOppScore += Number(oppF.score || 0);
            sumDuration += durH;
            if (sc > maxScore) maxScore = sc;
        });

        // Recompute exact current streak cleanly
        streakCount = 0;
        streakType = completed.length > 0 ? (String(completed[0].winner) === id ? 'W' : 'L') : '—';
        for (const w of completed) {
            const won = String(w.winner) === id;
            if ((won && streakType === 'W') || (!won && streakType === 'L')) streakCount++;
            else break;
        }

        const totalWars = completed.length;
        const avgDurationHours = totalWars > 0 ? Number((sumDuration / totalWars).toFixed(1)) : 0;
        const avgPtsPerHr = repWarCount > 0
            ? Number((sumPtsPerHr / repWarCount).toFixed(1))
            : (totalWars > 0 && sumDuration > 0 ? Number((sumScore / sumDuration).toFixed(1)) : 0);

        const memberWarList = Object.values(perMemberAgg)
            .map(m => ({
                ...m,
                avgHitsPerWar: Number((m.hits / Math.max(1, m.wars)).toFixed(1)),
                avgScorePerWar: Number((m.score / Math.max(1, m.wars)).toFixed(1))
            }))
            .sort((a, b) => b.avgScorePerWar - a.avgScorePerWar);

        const totalRecentMemberScore = Math.max(1, memberWarList.reduce((s, m) => s + m.score, 0));
        const top5CarrySharePct = Math.round((memberWarList.slice(0, 5).reduce((s, m) => s + m.score, 0) / totalRecentMemberScore) * 100);

        let doctrine = 'Balanced Ranked War Faction';
        if (totalWars === 0) doctrine = 'Unproven / No Past Ranked Wars';
        else if (avgDurationHours <= 14 && avgPtsPerHr >= 380) doctrine = 'Blitzkrieg Opening Rushers';
        else if (avgDurationHours >= 32) doctrine = 'Attrition / 24h+ Decay Grinders';
        else if (top5CarrySharePct >= 55) doctrine = 'Top-Heavy Carry Reliant';
        else if ((wins / Math.max(1, totalWars)) >= 0.75) doctrine = 'High-Discipline Coordinated Pushers';

        const entry = {
            fetchedAt: Date.now(),
            basic: {
                id,
                name: b.name || '',
                tag: b.tag || '',
                respect: Number(b.respect || 0),
                daysOld: Number(b.days_old || 0),
                capacity: Number(b.capacity || 0),
                members: Number(b.members || 0),
                leaderId: String(b.leader_id || ''),
                coLeaderId: String(b.co_leader_id || ''),
                rankName: b.rank?.name || 'Unranked',
                rankDivision: b.rank?.division || '',
                rankLevel: Number(b.rank?.level || 0),
                rankedWarWins: Number(b.rank?.wins || wins),
                bestChain: Number(b.best_chain || 0)
            },
            warSummary: {
                totalWars,
                wins,
                losses,
                winRate: totalWars > 0 ? Math.round((wins / totalWars) * 100) : 0,
                streak: totalWars > 0 ? `${streakType}${streakCount}` : '—',
                avgScore: totalWars > 0 ? Math.round(sumScore / totalWars) : 0,
                avgOppScore: totalWars > 0 ? Math.round(sumOppScore / totalWars) : 0,
                maxScore: Math.round(maxScore),
                avgDurationHours,
                fastestWinHours: fastestWinH,
                longestWarHours: longestWarH,
                avgPtsPerHr,
                avgAttacksPerWar: repWarCount > 0 ? Math.round(sumAttacks / repWarCount) : null,
                avgHitsPerHr: repWarCount > 0 ? Number((sumHitsPerHr / repWarCount).toFixed(1)) : null,
                avgRespectPerHit: repWarCount > 0 ? Number((sumResPerHit / repWarCount).toFixed(2)) : null,
                avgParticipationPct: repWarCount > 0 ? Math.round(sumPartPct / repWarCount) : null,
                top5CarrySharePct,
                doctrine
            },
            perMemberWarAvg: perMemberAgg,
            topWarCarries: memberWarList.slice(0, 12),
            recentWars,
            rawWars: rawWars.slice(0, 20)
        };

        cache.factions[id] = entry;
        scheduleSave();
        return entry;
    } catch (err) {
        console.error('[DeepIntel] fetchFactionDeep error:', err?.message || err);
        return existing || null;
    }
}

// ─── Roster Aggregation & Cross-Roster Matchup Math ──────────────────────────
function median(nums) {
    if (!nums || nums.length === 0) return 0;
    const s = [...nums].sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 === 0 ? Math.round((s[mid - 1] + s[mid]) / 2) : Math.round(s[mid]);
}

function calcFF(targetStats, attackerStats) {
    const t = Number(targetStats);
    const a = Number(attackerStats);
    if (!t || !a || a <= 0) return 1.0;
    return Math.min(3.0, Math.max(1.0, parseFloat((1 + (8 / 3) * (t / a)).toFixed(2))));
}

function aggregateRosterSide(roster, warAvgMap = {}) {
    const members = Array.isArray(roster) ? roster : [];
    let scannedCount = 0;
    const enriched = members.map(m => {
        const id = String(m.id || '');
        const deep = cache.players[id] || null;
        if (deep) scannedCount++;
        const wAvg = warAvgMap[id] || null;
        const bStats = typeof m.estStats === 'number' && m.estStats > 0 ? m.estStats : 0;

        return {
            id,
            name: m.name || deep?.name || `Player ${id}`,
            level: Number(m.level || deep?.level || 0),
            position: m.position || '',
            daysInFaction: Number(m.daysInFaction || 0),
            onlineStatus: m.onlineStatus || 'Offline',
            state: m.state || 'Okay',
            estStats: bStats,
            statSource: m.isConfirmed ? 'Confirmed' : (m.isManual ? 'Spy/DB' : (bStats > 0 ? 'FF Scouter' : 'Pending')),
            revivable: m.revivable !== undefined ? !!m.revivable : !!deep?.revivable,
            hasEarlyDischarge: !!m.hasEarlyDischarge,
            isInOc: !!m.isInOc,

            // Deep Profile & PersonalStats
            hasDeep: !!deep,
            age: deep?.age || 0,
            networth: deep?.networth || 0,
            hasPI: !!deep?.hasPI,
            property: deep?.property || '—',
            donator: deep?.donator || 0,
            lifeMax: deep?.lifeMax || 0,
            xantaken: deep?.xantaken || 0,
            xanPerDay: deep?.xanPerDay || 0,
            overdosed: deep?.overdosed || 0,
            refills: deep?.refills || 0,
            refillsPerDay: deep?.refillsPerDay || 0,
            cansUsed: deep?.cansUsed || 0,
            seUsed: deep?.seUsed || 0,
            boostersUsed: deep?.boostersUsed || 0,
            medsUsed: deep?.medsUsed || 0,
            elo: deep?.elo || 0,
            attacksWon: deep?.attacksWon || 0,
            attacksLost: deep?.attacksLost || 0,
            attackWinPct: deep?.attackWinPct || 0,
            attacksAssisted: deep?.attacksAssisted || 0,
            defendsWon: deep?.defendsWon || 0,
            defendsLost: deep?.defendsLost || 0,
            oneHitKills: deep?.oneHitKills || 0,
            bestDamage: deep?.bestDamage || 0,
            accuracyPct: deep?.accuracyPct || 0,
            rankedWarHits: deep?.rankedWarHits || 0,
            retals: deep?.retals || 0,
            respectForFaction: deep?.respectForFaction || 0,
            revivesDone: deep?.revivesDone || 0,
            revivesReceived: deep?.revivesReceived || 0,
            hrsPerDay: deep?.hrsPerDay || 0,
            activeStreak: deep?.activeStreak || 0,
            awards: deep?.awards || 0,
            companyName: deep?.companyName || '',
            companyTypeName: deep?.companyTypeName || '',
            companyPerk: deep?.companyPerk || '',

            // Past 6 Ranked Wars Averages
            pastWarsCount: wAvg?.wars || 0,
            avgWarHits: wAvg ? Number((wAvg.hits / Math.max(1, wAvg.wars)).toFixed(1)) : 0,
            avgWarScore: wAvg ? Number((wAvg.score / Math.max(1, wAvg.wars)).toFixed(1)) : 0,
            totalRecentWarScore: wAvg ? Math.round(wAvg.score) : 0
        };
    });

    const validStats = enriched.map(x => x.estStats).filter(v => v > 0).sort((a, b) => b - a);
    const deepMembers = enriched.filter(x => x.hasDeep);
    const dCount = Math.max(1, deepMembers.length);
    const mCount = Math.max(1, enriched.length);

    // 6 Stat Brackets: <5M, 5M-50M, 50M-250M, 250M-1B, 1B-5B, 5B+
    const brackets = [0, 0, 0, 0, 0, 0];
    validStats.forEach(s => {
        if (s < 5e6) brackets[0]++;
        else if (s < 50e6) brackets[1]++;
        else if (s < 250e6) brackets[2]++;
        else if (s < 1e9) brackets[3]++;
        else if (s < 5e9) brackets[4]++;
        else brackets[5]++;
    });

    const sum = (arr, fn) => arr.reduce((acc, item) => acc + Number(fn(item) || 0), 0);
    const companyCounts = {};
    deepMembers.forEach(m => {
        if (m.companyTypeName) {
            const k = m.companyPerk ? `${m.companyTypeName} (${m.companyPerk})` : m.companyTypeName;
            companyCounts[k] = (companyCounts[k] || 0) + 1;
        }
    });

    const totalStats = sum(enriched, x => x.estStats);
    const top5Stats = validStats.slice(0, 5);
    const top15Stats = validStats.slice(0, 15);
    const bottomHalf = validStats.slice(Math.floor(validStats.length / 2));

    const totalNetworth = sum(deepMembers, x => x.networth);
    const nwSorted = deepMembers.map(x => x.networth).filter(v => v > 0).sort((a, b) => b - a);

    return {
        rosterCount: enriched.length,
        scannedCount,
        statsResolvedCount: validStats.length,
        members: enriched,

        // Battle Stats Totals
        totalBattleStats: Math.round(totalStats),
        avgBattleStats: validStats.length > 0 ? Math.round(totalStats / validStats.length) : 0,
        medianBattleStats: median(validStats),
        maxBattleStats: validStats[0] || 0,
        top5AvgStats: top5Stats.length > 0 ? Math.round(sum(top5Stats, v => v) / top5Stats.length) : 0,
        top15AvgStats: top15Stats.length > 0 ? Math.round(sum(top15Stats, v => v) / top15Stats.length) : 0,
        bottomHalfAvgStats: bottomHalf.length > 0 ? Math.round(sum(bottomHalf, v => v) / bottomHalf.length) : 0,
        statBrackets: brackets,

        // Networth & Wealth
        totalNetworth: Math.round(totalNetworth),
        avgNetworth: deepMembers.length > 0 ? Math.round(totalNetworth / dCount) : 0,
        medianNetworth: median(nwSorted),
        billionairesCount: deepMembers.filter(x => x.networth >= 1e9).length,
        whales5BCount: deepMembers.filter(x => x.networth >= 5e9).length,
        piOwnersCount: deepMembers.filter(x => x.hasPI).length,
        piOwnersPct: deepMembers.length > 0 ? Math.round((deepMembers.filter(x => x.hasPI).length / dCount) * 100) : 0,
        donatorsCount: deepMembers.filter(x => x.donator > 0).length,

        // Drugs, Energy & Enhancers
        totalXanax: sum(deepMembers, x => x.xantaken),
        avgXanax: deepMembers.length > 0 ? Math.round(sum(deepMembers, x => x.xantaken) / dCount) : 0,
        avgXanPerDay: deepMembers.length > 0 ? Number((sum(deepMembers, x => x.xanPerDay) / dCount).toFixed(2)) : 0,
        grinders2XanDay: deepMembers.filter(x => x.xanPerDay >= 2.0).length,
        totalRefills: sum(deepMembers, x => x.refills),
        avgRefills: deepMembers.length > 0 ? Math.round(sum(deepMembers, x => x.refills) / dCount) : 0,
        totalCans: sum(deepMembers, x => x.cansUsed),
        avgCans: deepMembers.length > 0 ? Math.round(sum(deepMembers, x => x.cansUsed) / dCount) : 0,
        totalSEs: sum(deepMembers, x => x.seUsed),
        seUsersCount: deepMembers.filter(x => x.seUsed > 0).length,
        totalBoosters: sum(deepMembers, x => x.boostersUsed),
        totalMeds: sum(deepMembers, x => x.medsUsed),

        // Combat Pedigree
        avgLevel: Math.round(sum(enriched, x => x.level) / mCount),
        avgAgeDays: deepMembers.length > 0 ? Math.round(sum(deepMembers, x => x.age) / dCount) : 0,
        avgLifeMax: deepMembers.length > 0 ? Math.round(sum(deepMembers, x => x.lifeMax) / dCount) : 0,
        avgElo: deepMembers.length > 0 ? Math.round(sum(deepMembers, x => x.elo) / dCount) : 0,
        maxElo: deepMembers.reduce((mx, x) => Math.max(mx, x.elo || 0), 0),
        totalAttacksWon: sum(deepMembers, x => x.attacksWon),
        avgAttacksWon: deepMembers.length > 0 ? Math.round(sum(deepMembers, x => x.attacksWon) / dCount) : 0,
        totalDefendsWon: sum(deepMembers, x => x.defendsWon),
        avgDefendsWon: deepMembers.length > 0 ? Math.round(sum(deepMembers, x => x.defendsWon) / dCount) : 0,
        totalAssists: sum(deepMembers, x => x.attacksAssisted),
        totalRankedWarHits: sum(deepMembers, x => x.rankedWarHits),
        avgRankedWarHits: deepMembers.length > 0 ? Math.round(sum(deepMembers, x => x.rankedWarHits) / dCount) : 0,
        totalRespectEarned: Math.round(sum(deepMembers, x => x.respectForFaction)),
        totalRetals: sum(deepMembers, x => x.retals),

        // Activity & Vulnerabilities
        avgHrsPerDay: deepMembers.length > 0 ? Number((sum(deepMembers, x => x.hrsPerDay) / dCount).toFixed(2)) : 0,
        avgActiveStreak: deepMembers.length > 0 ? Math.round(sum(deepMembers, x => x.activeStreak) / dCount) : 0,
        revivableOpenCount: enriched.filter(x => x.revivable).length,
        inOcCount: enriched.filter(x => x.isInOc).length,
        earlyDischargeCount: enriched.filter(x => x.hasEarlyDischarge).length,
        topCompanies: Object.entries(companyCounts).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([label, count]) => ({ label, count }))
    };
}

// ─── Cross-Roster Matchup, Win Probability & 48h Projected Trajectory ────────
function computeMatchupAndForecast({ ourSide, enemySide, ourFacDeep, enemyFacDeep, warContext, presence }) {
    const fStats = ourSide.members.filter(m => m.estStats > 0);
    const eStats = enemySide.members.filter(m => m.estStats > 0);
    const ourTopStat = ourSide.maxBattleStats || 1;
    const theirTopStat = enemySide.maxBattleStats || 1;

    // Annotate each enemy member with how many friendly members get Optimal FF (2.5-3.0x) & can beat them
    let ourOptimalPairs = 0, theirOptimalPairs = 0;
    let ourFarmableEnemies = 0, theirFarmableFriendlies = 0;

    enemySide.members.forEach(e => {
        if (!e.estStats) {
            e.winnableByUsCount = 0;
            e.optimalFfForUsCount = 0;
            return;
        }
        let winByUs = 0, optByUs = 0;
        for (const f of fStats) {
            if (f.estStats >= e.estStats * 0.85) winByUs++;
            const ff = calcFF(e.estStats, f.estStats);
            if (ff >= 2.45 && f.estStats >= e.estStats * 0.8) {
                optByUs++;
                ourOptimalPairs++;
            }
        }
        e.winnableByUsCount = winByUs;
        e.optimalFfForUsCount = optByUs;
        if (optByUs >= 3 || winByUs >= Math.max(5, Math.floor(fStats.length * 0.35))) ourFarmableEnemies++;

        // Composite Threat Rating (0-100) combining stats, past war output, xanax/day, ELO
        const statThreat = Math.min(40, Math.log10(Math.max(1e5, e.estStats)) * 4.2);
        const warThreat = Math.min(35, (e.avgWarScore || 0) / 8 + (e.rankedWarHits || 0) / 80);
        const grindThreat = Math.min(25, (e.xanPerDay || 0) * 8 + Math.max(0, ((e.elo || 1200) - 1200) / 40));
        e.threatRating = Math.min(99, Math.max(5, Math.round(statThreat + warThreat + grindThreat)));
    });

    ourSide.members.forEach(f => {
        if (!f.estStats) return;
        let optByThem = 0, winByThem = 0;
        for (const e of eStats) {
            if (e.estStats >= f.estStats * 0.85) winByThem++;
            const ff = calcFF(f.estStats, e.estStats);
            if (ff >= 2.45 && e.estStats >= f.estStats * 0.8) {
                optByThem++;
                theirOptimalPairs++;
            }
        }
        if (optByThem >= 3 || winByThem >= Math.max(5, Math.floor(eStats.length * 0.35))) theirFarmableFriendlies++;
    });

    const theirUnbreakableWalls = enemySide.members.filter(e => e.estStats > ourTopStat * 1.15).length;
    const ourUnbreakableWalls = ourSide.members.filter(f => f.estStats > theirTopStat * 1.15).length;

    // 6-Pillar Win Probability Model
    const ratioScore = (usVal, themVal) => {
        const a = Math.max(0.01, Number(usVal || 0));
        const b = Math.max(0.01, Number(themVal || 0));
        return (a / (a + b)) * 100;
    };

    const ourWs = ourFacDeep?.warSummary || {};
    const theirWs = enemyFacDeep?.warSummary || {};

    const pStats = (ratioScore(ourSide.medianBattleStats || 1, enemySide.medianBattleStats || 1) * 0.55)
        + (ratioScore(ourSide.top15AvgStats || 1, enemySide.top15AvgStats || 1) * 0.45);
    const pWarPace = (ratioScore(ourWs.avgPtsPerHr || 220, theirWs.avgPtsPerHr || 220) * 0.65)
        + (ratioScore((ourWs.winRate || 50) + 15, (theirWs.winRate || 50) + 15) * 0.35);
    const pMatchup = ratioScore(ourOptimalPairs + 5, theirOptimalPairs + 5);
    const pParticipation = ratioScore(
        (ourSide.rosterCount || 35) * ((ourWs.avgParticipationPct || 75) / 100),
        (enemySide.rosterCount || 35) * ((theirWs.avgParticipationPct || 75) / 100)
    );
    const pGrind = (ratioScore((ourSide.avgXanPerDay || 0.8) + 0.2, (enemySide.avgXanPerDay || 0.8) + 0.2) * 0.6)
        + (ratioScore((ourSide.avgRefills || 50) + 10, (enemySide.avgRefills || 50) + 10) * 0.4);
    const pWealth = ratioScore((ourSide.medianNetworth || 5e8) + 1e8, (enemySide.medianNetworth || 5e8) + 1e8);

    const rawWinProb = (pStats * 0.30) + (pWarPace * 0.25) + (pMatchup * 0.16) + (pParticipation * 0.12) + (pGrind * 0.10) + (pWealth * 0.07);
    let adjustedWinProb = rawWinProb;
    if (warContext.mode === 'ACTIVE_WAR') {
        const baseT = Number(warContext.target || 4700);
        const startT = Number(warContext.start || Math.floor(Date.now() / 1000));
        const elapH = Math.max(0, (Math.floor(Date.now() / 1000) - startT) / 3600);
        const decH = elapH > 24 ? Math.floor(elapH - 24) : 0;
        const decayedT = Math.max(Math.round(baseT * 0.01), Math.round(baseT * Math.max(0.01, 1 - decH * 0.01)));
        const liveLead = Number(warContext.ourScore || 0) - Number(warContext.theirScore || 0);
        const leadRatio = liveLead / Math.max(250, decayedT);
        const liveShift = Math.max(-42, Math.min(42, leadRatio * 55));
        adjustedWinProb = rawWinProb + liveShift;
    }
    const winProbPct = Math.min(95, Math.max(5, Math.round(adjustedWinProb)));

    // Estimate realistic hourly scoring velocities for this specific war
    const baseOurPtsHr = Math.max(95, Math.round(
        ((ourWs.avgPtsPerHr || 230) * 0.6) + ((pMatchup / 50) * 110)
    ));
    const baseTheirPtsHr = Math.max(95, Math.round(
        ((theirWs.avgPtsPerHr || 230) * 0.6) + (((100 - pMatchup) / 50) * 110)
    ));

    // Simulate 48h Projected Score, Lead & Decay Target Curve
    const baseTarget = Number(warContext.target || 4700);
    const startTs = Number(warContext.start || Math.floor(Date.now() / 1000));
    const startOurScore = Number(warContext.ourScore || 0);
    const startTheirScore = Number(warContext.theirScore || 0);

    const projectedCurve = [];
    let simUs = startOurScore;
    let simThem = startTheirScore;
    let projectedWinHour = null;
    let projectedWinner = null;

    const oursPres = presence?.ours || [];
    const theirsPres = presence?.theirs || [];

    for (let h = 0; h <= 48; h++) {
        const ts = startTs + h * 3600;
        const utcHr = new Date(ts * 1000).getUTCHours();
        const decayH = h > 24 ? (h - 24) : 0;
        const tgt = Math.max(Math.round(baseTarget * 0.01), Math.round(baseTarget * Math.max(0.01, 1 - decayH * 0.01)));

        if (h > 0) {
            const rushMult = h === 1 ? 1.65 : (h <= 3 ? 1.25 : 1.0);
            const oAct = (oursPres[utcHr]?.avgOnlinePct || 25) / 25;
            const tAct = (theirsPres[utcHr]?.avgOnlinePct || 25) / 25;
            const oMod = Math.min(1.45, Math.max(0.65, 0.75 + oAct * 0.25));
            const tMod = Math.min(1.45, Math.max(0.65, 0.75 + tAct * 0.25));

            simUs += Math.round(baseOurPtsHr * rushMult * oMod);
            simThem += Math.round(baseTheirPtsHr * rushMult * tMod);
        }

        const lead = simUs - simThem;
        projectedCurve.push({
            hourOffset: h,
            ts,
            label: `T+${h}h`,
            ourScore: simUs,
            theirScore: simThem,
            lead,
            absMargin: Math.abs(lead),
            target: tgt
        });

        if (projectedWinHour === null && Math.abs(lead) >= tgt) {
            projectedWinHour = h;
            projectedWinner = lead >= 0 ? 'us' : 'them';
        }
    }

    if (!projectedWinner) {
        const endPt = projectedCurve[projectedCurve.length - 1];
        projectedWinner = endPt.lead >= 0 ? 'us' : 'them';
    }

    // Generate Tactical Exploits & Findings automatically from data
    const insights = [];
    if (enemyFacDeep?.warSummary?.top5CarrySharePct >= 45) {
        const carries = (enemyFacDeep.topWarCarries || []).slice(0, 3).map(c => `${c.name} (${c.avgHitsPerWar} hits/war)`).join(', ');
        insights.push({
            severity: 'high',
            title: `Top-Heavy Carry Dependency (${enemyFacDeep.warSummary.top5CarrySharePct}% from Top 5)`,
            detail: `Suppressing their primary shooters (${carries || 'top 5'}) cuts nearly half their historical war scoring.`
        });
    }
    if (ourSide.medianBattleStats > enemySide.medianBattleStats * 1.15) {
        insights.push({
            severity: 'good',
            title: `Mid-Roster Stat Superiority (${formatShort(ourSide.medianBattleStats)} vs ${formatShort(enemySide.medianBattleStats)} Median)`,
            detail: `Our middle roster outweighs theirs, giving us ${ourOptimalPairs} optimal 2.5x–3.0x Fair Fight pairings across their lineup.`
        });
    } else if (enemySide.medianBattleStats > ourSide.medianBattleStats * 1.15) {
        insights.push({
            severity: 'warn',
            title: `Enemy Holds Median Stat Edge (${formatShort(enemySide.medianBattleStats)} vs ${formatShort(ourSide.medianBattleStats)})`,
            detail: `Avoid solo hits into their top half; farm their ${ourFarmableEnemies} lower-tier members on hospital pop & coordinate assists on carries.`
        });
    }
    if (theirWs.winRate >= 70 && theirWs.totalWars >= 5) {
        insights.push({
            severity: 'warn',
            title: `Proven Opponent (${theirWs.wins}W-${theirWs.losses}L • ${theirWs.winRate}% Win Rate • Streak ${theirWs.streak})`,
            detail: `They average ${theirWs.avgPtsPerHr} pts/hr over ${theirWs.avgDurationHours}h wars (${theirWs.avgRespectPerHit || '—'} respect/hit). Strict self-hosp discipline required.`
        });
    }
    if (enemySide.revivableOpenCount >= 8) {
        insights.push({
            severity: 'good',
            title: `${enemySide.revivableOpenCount} Enemy Members Have Revives Enabled`,
            detail: `${enemySide.revivableOpenCount} of ${enemySide.rosterCount} opponents leave revives open — watch for mercenary revives during chains.`
        });
    }
    const avgHitRespect = ourWs.avgRespectPerHit || 7.2;
    const estHitsForTarget = Math.ceil(baseTarget / Math.max(3.5, avgHitRespect));
    insights.push({
        severity: 'info',
        title: `Target ${baseTarget.toLocaleString()} Math (~${estHitsForTarget} Clean War Hits)`,
        detail: `At ${avgHitRespect} respect/hit (2x war + FF + chain), ${baseTarget.toLocaleString()} net lead equals ~${estHitsForTarget} unanswered war hits (${Math.ceil(estHitsForTarget * 25 / 150)} Xanax of energy across the faction).`
    });

    return {
        winProbPct,
        pillars: {
            battleStats: Math.round(pStats),
            warHistoryPace: Math.round(pWarPace),
            ffMatchups: Math.round(pMatchup),
            participation: Math.round(pParticipation),
            grindDiscipline: Math.round(pGrind),
            wealthDepth: Math.round(pWealth)
        },
        matrix: {
            ourOptimalPairs,
            theirOptimalPairs,
            ourFarmableEnemies,
            theirFarmableFriendlies,
            ourUnbreakableWalls,
            theirUnbreakableWalls
        },
        projection: {
            baseOurPtsHr,
            baseTheirPtsHr,
            netPtsHr: baseOurPtsHr - baseTheirPtsHr,
            projectedWinner,
            projectedWinHour,
            projectedEndTs: projectedWinHour !== null ? (startTs + projectedWinHour * 3600) : null,
            curve: projectedCurve
        },
        insights
    };
}

function formatShort(n) {
    const v = Number(n || 0);
    if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
    if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
    if (v >= 1e3) return `${(v / 1e3).toFixed(0)}K`;
    return String(Math.round(v));
}

// ─── Main Entry: Build Complete Deep Matchup Payload ─────────────────────────
async function getDeepMatchupPayload({ facId, payload, apiKey, presence }) {
    const wi = payload?.warInfo || {};
    const myFacId = String(wi.myFaction?.id || facId || '52355');
    const enemyId = String(
        wi.enemyFaction?.id ||
        wi.upcomingWar?.enemyFaction?.id ||
        payload?.detectedEnemyId ||
        wi.recentWar?.enemyId ||
        ''
    );

    const friendlyRoster = payload?.friendly || [];
    const enemyRoster = payload?.enemy || [];

    // Trigger progressive background member scan immediately (non-blocking)
    enqueuePlayersForScan(
        enemyRoster.map(e => e.id),
        friendlyRoster.map(f => f.id),
        apiKey
    );

    // Fetch faction-level basic + rankedwars + immutable top-6 war reports (fast & cached 30m / forever)
    const [ourFacDeep, enemyFacDeep] = await Promise.all([
        fetchFactionDeep(myFacId, apiKey),
        enemyId ? fetchFactionDeep(enemyId, apiKey) : Promise.resolve(null)
    ]);

    const ourSide = aggregateRosterSide(friendlyRoster, ourFacDeep?.perMemberWarAvg || {});
    const enemySide = aggregateRosterSide(enemyRoster, enemyFacDeep?.perMemberWarAvg || {});

    const nowSec = Math.floor(Date.now() / 1000);
    const warContext = wi.active ? {
        mode: 'ACTIVE_WAR',
        warId: wi.warId || null,
        start: wi.start || nowSec,
        startsInSec: 0,
        target: wi.target || 15000,
        ourScore: Number(wi.myFaction?.score || 0),
        theirScore: Number(wi.enemyFaction?.score || 0)
    } : (wi.upcomingWar ? {
        mode: 'UPCOMING_WAR',
        warId: wi.upcomingWar.id || null,
        start: wi.upcomingWar.start || nowSec,
        startsInSec: Math.max(0, (wi.upcomingWar.start || 0) - nowSec),
        target: wi.upcomingWar.target || 5000,
        ourScore: 0,
        theirScore: 0
    } : {
        mode: 'SCOUT_MATCHUP',
        warId: wi.recentWar?.id || null,
        start: nowSec,
        startsInSec: 0,
        target: wi.recentWar?.target || 5000,
        ourScore: 0,
        theirScore: 0
    });

    const matchup = computeMatchupAndForecast({
        ourSide,
        enemySide,
        ourFacDeep,
        enemyFacDeep,
        warContext,
        presence
    });

    return {
        success: true,
        generatedAt: Date.now(),
        scanStatus: {
            enemyScanned: enemySide.scannedCount,
            enemyTotal: enemySide.rosterCount,
            friendlyScanned: ourSide.scannedCount,
            friendlyTotal: ourSide.rosterCount,
            queueRemaining: scanQueue.length,
            isScanning: scanQueue.length > 0 || isBatchRunning
        },
        warContext,
        ourFaction: {
            ...(ourFacDeep?.basic || { id: myFacId, name: wi.myFaction?.name || 'Spider-Verse' }),
            warSummary: ourFacDeep?.warSummary || {},
            topWarCarries: ourFacDeep?.topWarCarries || [],
            recentWars: ourFacDeep?.recentWars || [],
            rosterAnalytics: { ...ourSide, members: undefined },
            members: ourSide.members
        },
        enemyFaction: {
            ...(enemyFacDeep?.basic || { id: enemyId, name: wi.enemyFaction?.name || wi.upcomingWar?.enemyFaction?.name || 'Opponent' }),
            warSummary: enemyFacDeep?.warSummary || {},
            topWarCarries: enemyFacDeep?.topWarCarries || [],
            recentWars: enemyFacDeep?.recentWars || [],
            rosterAnalytics: { ...enemySide, members: undefined },
            members: enemySide.members
        },
        matchup
    };
}

function getCachedPlayerDeep(playerId) {
    return cache.players[String(playerId || '')] || null;
}

module.exports = {
    configure,
    enqueuePlayersForScan,
    getDeepMatchupPayload,
    getCachedPlayerDeep
};
