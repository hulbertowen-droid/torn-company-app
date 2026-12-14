'use strict';

/**
 * Faction Gym & Battle Stat Tracker — Backend Route & Analytics Engine
 *
 * Design principles:
 * - Strict server-side privacy enforcement (masked values & rawStats NEVER sent to unauthorized callers)
 * - New/unset members default to 'gains_only' privacy; opt-in to 'full' or 'leadership_only'
 * - Authenticated caller resolution (never trusts spoofable client x-player-id headers)
 * - Verified Torn API v1/v2 field names with explicit "N/A" (null) when data is unavailable
 * - Accurate Fair Fight (BS = sum(sqrt(stat)), FF = min(3.0, 1 + 8/3 * Def_BS / Atk_BS))
 * - Real 30-day growth aggregation + membership join/leave annotations
 */

const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const tornKnowledge = require('../torn-knowledge');

let userKeys = null;
try { userKeys = require('../user-keys'); } catch (_) {}

const DATA_DIR = path.join(__dirname, '..', 'data');
const BATTLESTATS_FILE = path.join(DATA_DIR, 'battlestats_history.json');
const PRIVACY_FILE = path.join(DATA_DIR, 'gym_privacy_prefs.json');
const COMPETITIONS_FILE = path.join(DATA_DIR, 'gym_competitions.json');
const GOALS_FILE = path.join(DATA_DIR, 'gym_goals.json');
const WARBOARD_FILE = path.join(DATA_DIR, 'last_warboard.json');
const ROSTER_CACHE_FILE = (fid) => path.join(DATA_DIR, `faction_roster_${fid}.json`);

let privacyPrefs = {};
let competitions = [];
let memberGoals = {};

// In-memory TTL caches to respect Torn per-key rate limits
const keyOwnerCache = new Map();       // sha256(key) -> { playerId, playerName, accessLevel, fetchedAt }
const inMemoryRosterCache = {};        // fid -> { timestamp, rosterMap, activeWar, upcomingWar }
const gymsCatalogCache = { data: null, fetchedAt: 0 };
const membershipNewsCache = new Map(); // fid -> { events, fetchedAt }
const histPsCache = new Map();         // `${playerId}_${days}` -> { data, fetchedAt }
const fullLogCache = new Map();        // `${playerId}` -> { data, fetchedAt }

function ensureDataDir() {
    try {
        if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    } catch (_) {}
}

function loadData() {
    try {
        if (fs.existsSync(PRIVACY_FILE)) {
            const parsed = JSON.parse(fs.readFileSync(PRIVACY_FILE, 'utf8'));
            if (parsed && typeof parsed === 'object') {
                // Clean any legacy "0" key left from unauthenticated requests
                if (Object.prototype.hasOwnProperty.call(parsed, '0')) {
                    delete parsed['0'];
                }
                privacyPrefs = parsed;
            }
        }
    } catch (e) { console.warn('[GymTracker] Error loading privacy prefs:', e.message); }

    try {
        if (fs.existsSync(COMPETITIONS_FILE)) {
            const parsed = JSON.parse(fs.readFileSync(COMPETITIONS_FILE, 'utf8'));
            if (Array.isArray(parsed)) competitions = parsed;
        }
    } catch (e) { console.warn('[GymTracker] Error loading competitions:', e.message); }

    try {
        if (fs.existsSync(GOALS_FILE)) {
            const parsed = JSON.parse(fs.readFileSync(GOALS_FILE, 'utf8'));
            if (parsed && typeof parsed === 'object') memberGoals = parsed;
        }
    } catch (e) { console.warn('[GymTracker] Error loading goals:', e.message); }
}
loadData();

function savePrivacyPrefs() {
    try {
        ensureDataDir();
        fs.writeFileSync(PRIVACY_FILE, JSON.stringify(privacyPrefs, null, 2), 'utf8');
    } catch (e) { console.error('[GymTracker] Error saving privacy prefs:', e.message); }
}

function saveCompetitions() {
    try {
        ensureDataDir();
        fs.writeFileSync(COMPETITIONS_FILE, JSON.stringify(competitions, null, 2), 'utf8');
    } catch (e) { console.error('[GymTracker] Error saving competitions:', e.message); }
}

function saveGoals() {
    try {
        ensureDataDir();
        fs.writeFileSync(GOALS_FILE, JSON.stringify(memberGoals, null, 2), 'utf8');
    } catch (e) { console.error('[GymTracker] Error saving goals:', e.message); }
}

function readBattleStatsHistory() {
    if (typeof global.getBattleStatsHistoryRef === 'function') {
        const ref = global.getBattleStatsHistoryRef();
        if (ref && typeof ref === 'object') return ref;
    }
    try {
        if (fs.existsSync(BATTLESTATS_FILE)) {
            return JSON.parse(fs.readFileSync(BATTLESTATS_FILE, 'utf8'));
        }
    } catch (_) {}
    return {};
}

// Strict privacy default: gains_only unless the member explicitly opted in to full or leadership_only
function getMemberPrivacyTier(playerId) {
    const k = String(playerId || '').trim();
    const val = privacyPrefs[k];
    if (val === 'full' || val === 'gains_only' || val === 'leadership_only') return val;
    return 'gains_only';
}

function canCallerViewMemberStats(privacyTier, isSelf, isLeadership) {
    if (isSelf) return true;
    if (privacyTier === 'full') return true;
    if (privacyTier === 'leadership_only') return Boolean(isLeadership);
    return false; // gains_only or unknown
}

function resolveRawCallerKey(req) {
    const candidates = [req.userTornKey, req.headers?.['x-api-key'], req.query?.apiKey];
    for (const c of candidates) {
        if (c && c !== 'null' && c !== 'undefined') {
            const clean = String(c).trim();
            if (clean.length >= 16) return clean;
        }
    }
    return null;
}

function resolveFaction(req) {
    const sess = req.userSession || {};
    let facId = req.query?.factionId || req.query?.faction_id || req.headers?.['x-faction-id'] || sess.factionId;
    if (!facId || String(facId) === '0' || String(facId) === 'null' || String(facId) === 'undefined') {
        facId = (global.discordConfig && global.discordConfig.factionId) || '52355';
    }
    return String(facId).trim();
}

function resolveOpsApiKey(req) {
    const key = resolveRawCallerKey(req);
    if (key) return key;
    if (global.discordConfig && global.discordConfig.apiKey) return global.discordConfig.apiKey;
    if (global.ADMIN_API_KEY) return global.ADMIN_API_KEY;
    return null;
}

/**
 * Authenticate the requester strictly via server session OR verified API key lookup.
 * NEVER trusts unverified client headers like x-player-id.
 */
async function resolveRequester(req, rosterMap = null) {
    const sess = req.userSession || {};
    let callerId = Number(sess.playerId || 0);
    let callerName = sess.playerName || null;
    const rawKey = resolveRawCallerKey(req);
    let callerKey = rawKey || null;
    let accessLevel = null;

    // 1. If session has callerId but no inline key, check vault key
    if (callerId && !callerKey && userKeys && typeof userKeys.resolveUserApiKeyByTornId === 'function') {
        const rec = userKeys.resolveUserApiKeyByTornId(callerId);
        if (rec && rec.key) callerKey = rec.key;
    }

    // 2. If caller sent a raw Torn key (and no session yet), verify identity via Torn API (cached 60s)
    if (!callerId && rawKey) {
        const kh = crypto.createHash('sha256').update(rawKey).digest('hex');
        const cached = keyOwnerCache.get(kh);
        if (cached && (Date.now() - cached.fetchedAt) < 60000) {
            callerId = cached.playerId;
            callerName = cached.playerName;
            accessLevel = cached.accessLevel;
        } else {
            try {
                const [uRes, kRes] = await Promise.allSettled([
                    fetch(`https://api.torn.com/user/?selections=basic&key=${encodeURIComponent(rawKey)}`, { signal: AbortSignal.timeout(6000) }).then(r => r.json()),
                    fetch(`https://api.torn.com/key/?selections=info&key=${encodeURIComponent(rawKey)}`, { signal: AbortSignal.timeout(6000) }).then(r => r.json())
                ]);
                const u = uRes.status === 'fulfilled' ? uRes.value : null;
                const k = kRes.status === 'fulfilled' ? kRes.value : null;
                if (u && !u.error && u.player_id) {
                    callerId = Number(u.player_id);
                    callerName = u.name || null;
                    accessLevel = Number(k?.access_level || 3);
                    keyOwnerCache.set(kh, { playerId: callerId, playerName: callerName, accessLevel, fetchedAt: Date.now() });
                }
            } catch (_) {}
        }
    } else if (callerKey && accessLevel === null) {
        const kh = crypto.createHash('sha256').update(callerKey).digest('hex');
        const cached = keyOwnerCache.get(kh);
        if (cached && (Date.now() - cached.fetchedAt) < 300000) {
            accessLevel = cached.accessLevel;
        }
    }

    const isOwner = Boolean(sess.isSpiderVerse || sess.isOwner || callerId === 3776908);
    const sessRole = String(sess.role || '').toLowerCase();
    const rosterPos = String(rosterMap?.get?.(callerId)?.position || '').toLowerCase();
    const isLeadership = isOwner ||
        /leader|co-leader|officer|warlord|council/.test(sessRole) ||
        /leader|co-leader|officer|warlord|council/.test(rosterPos);

    return { callerId, callerName, callerKey, accessLevel, isLeadership, isOwner };
}

async function resolveKeyAccessLevel(apiKey) {
    if (!apiKey) return null;
    const kh = crypto.createHash('sha256').update(apiKey).digest('hex');
    const cached = keyOwnerCache.get(kh);
    if (cached && (Date.now() - cached.fetchedAt) < 300000 && cached.accessLevel) {
        return cached.accessLevel;
    }
    try {
        const res = await fetch(`https://api.torn.com/key/?selections=info&key=${encodeURIComponent(apiKey)}`, { signal: AbortSignal.timeout(6000) });
        const data = await res.json();
        if (data && !data.error && typeof data.access_level === 'number') {
            const existing = keyOwnerCache.get(kh) || {};
            keyOwnerCache.set(kh, { ...existing, accessLevel: data.access_level, fetchedAt: Date.now() });
            return data.access_level;
        }
    } catch (_) {}
    return null;
}

// ─────────────────────────────────────────────────────────────
// TORN MECHANICS HELPERS (ARCHETYPES, FAIR FIGHT, PERKS, TARGET)
// ─────────────────────────────────────────────────────────────

const ARCHETYPE_LABELS = {
    Unlinked: 'Unlinked / No Data',
    Hidden: 'Hidden (Privacy)',
    Balanced: 'Balanced (1:1:1:1)',
    BaldrsRatio: "Baldr's Ratio (2-Gym Specialist)",
    HanksRatio: "Hank's Ratio (3-Gym Specialist)",
    DefTank: 'Defense Tank',
    DexEvader: 'Dexterity Evader',
    StrBreaker: 'Strength Specialist',
    SpdSpecialist: 'Speed Specialist',
    GlassCannon: 'Glass Cannon (Str+Spd)',
    Hybrid: 'Custom Hybrid'
};

/**
 * Verify stat ratio build against verified Torn community definitions:
 * - Balanced: ~1:1:1:1 (George's Ready, spread < 10%)
 * - Baldr's Ratio: ~1.25:1:0.75:0.75 (~33%/27%/20%/20%, no dumped stat, lowest two stats roughly equal)
 * - Hank's Ratio: ~1.25:1:1:0 (~35%+/28%/28%/<10%, intentionally dumps 4th stat <= 11%)
 */
function determineArchetype(str, spd, def, dex, total) {
    if (!total || total <= 0) return 'Unlinked';
    const pcts = [
        { k: 'strength', pct: (str / total) * 100 },
        { k: 'speed', pct: (spd / total) * 100 },
        { k: 'defense', pct: (def / total) * 100 },
        { k: 'dexterity', pct: (dex / total) * 100 }
    ].sort((a, b) => b.pct - a.pct);

    const [first, second, third, fourth] = pcts;
    const spread = first.pct - fourth.pct;

    if (spread < 9.5) return 'Balanced';

    // Extreme single-stat specialization (>=46%) or pure offensive Glass Cannon
    if (first.pct >= 46) {
        if (first.k === 'defense') return 'DefTank';
        if (first.k === 'dexterity') return 'DexEvader';
        if (first.k === 'strength') return 'StrBreaker';
        if (first.k === 'speed') return 'SpdSpecialist';
    }
    if (((str + spd) / total) * 100 >= 68 && def < total * 0.2 && dex < total * 0.2) {
        return 'GlassCannon';
    }

    // Hank's Ratio (3 specialist gyms, 1 dumped stat <= 11%)
    if (fourth.pct <= 11 && third.pct >= 18 && first.pct >= 29 && (first.pct >= third.pct * 1.10)) {
        return 'HanksRatio';
    }

    // Baldr's Ratio (2 specialist gyms: 1 single + 1 combo, remaining 2 stats kept even, no dump)
    if (fourth.pct > 11 && first.pct >= 28 && first.pct <= 44 && second.pct >= 21 && Math.abs(third.pct - fourth.pct) <= 8) {
        return 'BaldrsRatio';
    }

    return 'Hybrid';
}

function getStatBracket(total) {
    const t = Number(total || 0);
    if (t <= 0) return 'unlinked';
    if (t < 10_000_000) return '<10M';
    if (t < 50_000_000) return '10M-50M';
    if (t < 250_000_000) return '50M-250M';
    if (t < 1_000_000_000) return '250M-1B';
    if (t < 5_000_000_000) return '1B-5B';
    return '5B+';
}

/**
 * Verified Torn City Wiki Battle Stat Score & Fair Fight formula:
 * BS = sqrt(Str) + sqrt(Spd) + sqrt(Def) + sqrt(Dex)
 * FF = min(3.00, max(1.00, 1 + (8/3) * (Defender_BS / Attacker_BS)))
 * 3.00x is reached when Defender_BS >= 0.75 * Attacker_BS (max respect).
 */
function computeBattleScore(stats) {
    const s = Number(stats?.strength || 0);
    const sp = Number(stats?.speed || 0);
    const d = Number(stats?.defense || 0);
    const dx = Number(stats?.dexterity || 0);
    if (s > 0 || sp > 0 || d > 0 || dx > 0) {
        return Math.sqrt(Math.max(0, s)) + Math.sqrt(Math.max(0, sp)) + Math.sqrt(Math.max(0, d)) + Math.sqrt(Math.max(0, dx));
    }
    const tot = Math.max(0, Number(stats?.total || 0));
    if (tot <= 0) return 0;
    // Balanced 4-stat fallback when only total stats are known (4 * sqrt(tot / 4) = 2 * sqrt(tot))
    return 2 * Math.sqrt(tot);
}

function calculateFairFight(attackerStats, defenderStats) {
    const atkBs = computeBattleScore(attackerStats);
    const defBs = computeBattleScore(defenderStats);
    if (atkBs <= 0 || defBs <= 0) {
        return { fairFightMultiplier: 1.0, uncappedFairFight: 1.0, attackerBs: atkBs, defenderBs: defBs };
    }
    const uncapped = 1.0 + (8 / 3) * (defBs / atkBs);
    return {
        fairFightMultiplier: Math.min(3.0, Math.max(1.0, Number(uncapped.toFixed(2)))),
        uncappedFairFight: Number(uncapped.toFixed(2)),
        attackerBs: Math.round(atkBs),
        defenderBs: Math.round(defBs)
    };
}

function evaluateCombatMatchup(attacker, defender) {
    const aTotal = Number(attacker.total || 0);
    const dTotal = Number(defender.total || 0);
    const ffRes = calculateFairFight(attacker, defender);
    const ff = ffRes.fairFightMultiplier;

    const aStr = Number(attacker.strength || aTotal * 0.25);
    const aSpd = Number(attacker.speed || aTotal * 0.25);
    const dDef = Number(defender.defense || dTotal * 0.25);
    const dDex = Number(defender.dexterity || dTotal * 0.25);

    const warnings = [];
    const advantages = [];

    if (dDef > 0) {
        const strDefRatio = aStr / dDef;
        if (strDefRatio < 0.45) warnings.push('Defense Wall (low damage expected)');
        else if (strDefRatio < 0.8) warnings.push('High Defender DEF');
        else if (strDefRatio > 2.0) advantages.push('Crushes Armor (STR > 2x DEF)');
    }
    if (dDex > 0) {
        const spdDexRatio = aSpd / dDex;
        if (spdDexRatio < 0.45) warnings.push('High Evasion Target (DEX wall)');
        else if (spdDexRatio < 0.8) warnings.push('Moderate Miss Risk');
        else if (spdDexRatio > 2.0) advantages.push('Reliable Hit (SPD > 2x DEX)');
    }
    if (ffRes.uncappedFairFight > 3.67) {
        // Defender_BS > Attacker_BS (uncapped FF > 1 + 8/3 = 3.67) means defender has higher battle score
        warnings.push('Target Stronger (Fight Carefully)');
    }

    let tacticalRating = 'Low Respect (<2.0x)';
    if (ffRes.uncappedFairFight > 4.2 && warnings.length > 0) {
        tacticalRating = 'Outmatched Risk (3.00x FF)';
    } else if (warnings.length === 0 && ff >= 2.95) {
        tacticalRating = 'Max Respect Optimal (3.00x FF)';
    } else if (warnings.length === 0 && ff >= 2.2) {
        tacticalRating = `Solid Respect (${ff.toFixed(2)}x FF)`;
    } else if (warnings.length > 0) {
        tacticalRating = `Risky Matchup (${ff.toFixed(2)}x FF)`;
    } else {
        tacticalRating = `Easy Hit (${ff.toFixed(2)}x FF)`;
    }

    return {
        fairFightMultiplier: ff,
        uncappedFairFight: ffRes.uncappedFairFight,
        tacticalRating,
        warnings,
        advantages,
        hasDefenseWall: warnings.some(w => w.includes('Defense Wall')),
        hasDexEvasion: warnings.some(w => w.includes('Evasion'))
    };
}

/**
 * Parse Torn API `perks` selection arrays into multiplicative compound gym multipliers.
 * Verified Torn API strings look like:
 * - "+ 5% strength gym gains"
 * - "+ 2% gym gains" (applies to all 4 stats)
 * - "+ 10% gym gains" / "+ 30% gym gains" (company / book / property / education / faction steadfast)
 */
function parseGymPerksMultiplier(perksObj) {
    if (!perksObj || typeof perksObj !== 'object') return null;

    const categoryLabels = {
        faction_perks: 'Faction Steadfast',
        property_perks: 'Property',
        education_perks: 'Education',
        job_perks: 'Company / Job',
        book_perks: 'Book',
        merit_perks: 'Merits',
        enhancer_perks: 'Enhancer',
        stock_perks: 'Stock Benefit'
    };

    const mult = { strength: 1, speed: 1, defense: 1, dexterity: 1 };
    const sources = [];
    let foundAnyArray = false;

    for (const [catKey, label] of Object.entries(categoryLabels)) {
        const arr = perksObj[catKey];
        if (!Array.isArray(arr)) continue;
        foundAnyArray = true;
        for (const text of arr) {
            const s = String(text || '').trim();
            const specific = s.match(/^\+?\s*(\d+(?:\.\d+)?)%\s+(strength|speed|defense|dexterity)\s+gym\s+gains?/i);
            if (specific) {
                const pct = Number(specific[1]);
                const stat = specific[2].toLowerCase();
                if (pct > 0 && mult[stat] !== undefined) {
                    mult[stat] *= (1 + pct / 100);
                    sources.push({ category: label, text: s, pct, stat });
                }
                continue;
            }
            const general = s.match(/^\+?\s*(\d+(?:\.\d+)?)%\s+gym\s+gains?/i);
            if (general) {
                const pct = Number(general[1]);
                if (pct > 0) {
                    const factor = 1 + pct / 100;
                    mult.strength *= factor;
                    mult.speed *= factor;
                    mult.defense *= factor;
                    mult.dexterity *= factor;
                    sources.push({ category: label, text: s, pct, stat: 'all' });
                }
            }
        }
    }

    if (!foundAnyArray) return null;

    const toBonusPct = (m) => Number(((m - 1) * 100).toFixed(2));
    return {
        strengthMultiplier: Number(mult.strength.toFixed(4)),
        speedMultiplier: Number(mult.speed.toFixed(4)),
        defenseMultiplier: Number(mult.defense.toFixed(4)),
        dexterityMultiplier: Number(mult.dexterity.toFixed(4)),
        strengthPct: toBonusPct(mult.strength),
        speedPct: toBonusPct(mult.speed),
        defensePct: toBonusPct(mult.defense),
        dexterityPct: toBonusPct(mult.dexterity),
        sources
    };
}

const TARGET_BUILD_PRESETS = {
    even: {
        id: 'even',
        label: "Balanced / George's (1:1:1:1)",
        ratios: { strength: 25, speed: 25, defense: 25, dexterity: 25 }
    },
    baldr_def: {
        id: 'baldr_def',
        label: "Baldr's Ratio — Defense Primary",
        ratios: { strength: 20, speed: 27, defense: 33, dexterity: 20 }
    },
    baldr_dex: {
        id: 'baldr_dex',
        label: "Baldr's Ratio — Dexterity Primary",
        ratios: { strength: 27, speed: 20, defense: 20, dexterity: 33 }
    },
    baldr_str: {
        id: 'baldr_str',
        label: "Baldr's Ratio — Strength Primary",
        ratios: { strength: 33, speed: 27, defense: 20, dexterity: 20 }
    },
    hank_def: {
        id: 'hank_def',
        label: "Hank's Ratio — Def Primary (Dump Dex)",
        ratios: { strength: 28, speed: 28, defense: 36, dexterity: 8 }
    },
    hank_dex: {
        id: 'hank_dex',
        label: "Hank's Ratio — Dex Primary (Dump Def)",
        ratios: { strength: 28, speed: 28, defense: 8, dexterity: 36 }
    }
};

function computeTargetBuildAdvice(stats, savedGoal = null) {
    const presetKey = savedGoal?.preset && TARGET_BUILD_PRESETS[savedGoal.preset]
        ? savedGoal.preset
        : (savedGoal?.preset === 'custom' ? 'custom' : 'even');
    const rawRatios = presetKey === 'custom' && savedGoal?.ratios
        ? savedGoal.ratios
        : TARGET_BUILD_PRESETS[presetKey].ratios;

    const rSum = ['strength', 'speed', 'defense', 'dexterity']
        .reduce((acc, k) => acc + Math.max(0, Number(rawRatios?.[k] || 0)), 0) || 100;

    const weights = {};
    for (const k of ['strength', 'speed', 'defense', 'dexterity']) {
        weights[k] = Number(((Math.max(0, Number(rawRatios?.[k] || 0)) / rSum) * 100).toFixed(1));
    }

    const cur = {
        strength: Number(stats?.strength || 0),
        speed: Number(stats?.speed || 0),
        defense: Number(stats?.defense || 0),
        dexterity: Number(stats?.dexterity || 0)
    };
    const total = cur.strength + cur.speed + cur.defense + cur.dexterity;
    const goalTotal = Number(savedGoal?.targetTotal || 0);

    // Anchor: highest current stat relative to its target share so we compute how much other stats must catch up
    let anchorRatio = 0;
    for (const k of ['strength', 'speed', 'defense', 'dexterity']) {
        if (weights[k] > 0) {
            anchorRatio = Math.max(anchorRatio, cur[k] / (weights[k] / 100));
        }
    }
    const effectiveTargetTotal = Math.max(total, goalTotal, Math.round(anchorRatio));

    const perStat = {};
    let trainNextStat = 'strength';
    let maxNeedScore = -Infinity;

    for (const k of ['strength', 'speed', 'defense', 'dexterity']) {
        const currentSharePct = total > 0 ? Number(((cur[k] / total) * 100).toFixed(1)) : 0;
        const targetSharePct = weights[k];
        const desiredAtAlignment = Math.round(effectiveTargetTotal * (targetSharePct / 100));
        const gap = Math.max(0, desiredAtAlignment - cur[k]);
        const shareDeficit = targetSharePct - currentSharePct;
        const alignmentPct = desiredAtAlignment > 0
            ? Math.min(100, Number(((cur[k] / desiredAtAlignment) * 100).toFixed(1)))
            : 100;

        perStat[k] = {
            current: cur[k],
            currentPct: currentSharePct,
            targetPct: targetSharePct,
            targetValue: desiredAtAlignment,
            gap,
            shareDeficit: Number(shareDeficit.toFixed(1)),
            alignmentPct
        };

        // Prioritize the stat most behind its target ratio weight (when weights[k] > 0)
        if (targetSharePct > 0) {
            const needScore = (shareDeficit * 1000000) + gap;
            if (needScore > maxNeedScore) {
                maxNeedScore = needScore;
                trainNextStat = k;
            }
        }
    }

    const statDisplay = { strength: 'Strength', speed: 'Speed', defense: 'Defense', dexterity: 'Dexterity' };
    const overallProgressPct = goalTotal > 0 && total >= 0
        ? Math.min(100, Number(((total / goalTotal) * 100).toFixed(1)))
        : Math.min(100, Number((100 - Math.max(0, perStat[trainNextStat].shareDeficit)).toFixed(1)));

    return {
        preset: presetKey,
        label: presetKey === 'custom' ? (savedGoal?.label || 'Custom Build') : TARGET_BUILD_PRESETS[presetKey].label,
        targetTotal: goalTotal > 0 ? goalTotal : null,
        totalStats: total,
        overallProgressPct,
        trainNextStat,
        trainNextLabel: statDisplay[trainNextStat],
        trainNextReason: perStat[trainNextStat].gap > 0
            ? `${statDisplay[trainNextStat]} is ${perStat[trainNextStat].currentPct}% vs ${perStat[trainNextStat].targetPct}% target (${perStat[trainNextStat].gap.toLocaleString()} behind alignment)`
            : `On ratio — continue primary stat (${statDisplay[trainNextStat]})`,
        perStat,
        presets: Object.values(TARGET_BUILD_PRESETS)
    };
}

// ─────────────────────────────────────────────────────────────
// TORN API HELPERS (CACHED & RATE-LIMIT SAFE)
// ─────────────────────────────────────────────────────────────

async function fetchTornGymsCatalog(apiKey) {
    const now = Date.now();
    if (gymsCatalogCache.data && (now - gymsCatalogCache.fetchedAt) < 6 * 3600 * 1000) {
        return gymsCatalogCache.data;
    }
    if (!apiKey) return gymsCatalogCache.data;
    try {
        const res = await fetch(`https://api.torn.com/torn/?selections=gyms&key=${encodeURIComponent(apiKey)}`, { signal: AbortSignal.timeout(8000) });
        const json = await res.json();
        if (json && json.gyms && typeof json.gyms === 'object') {
            gymsCatalogCache.data = json.gyms;
            gymsCatalogCache.fetchedAt = now;
            return json.gyms;
        }
    } catch (_) {}
    return gymsCatalogCache.data;
}

async function fetchMembershipNews(factionId, apiKey) {
    const fid = String(factionId || '52355').trim();
    const cached = membershipNewsCache.get(fid);
    if (cached && (Date.now() - cached.fetchedAt) < 15 * 60 * 1000) {
        return cached.events;
    }
    if (!apiKey) return cached?.events || [];
    try {
        const res = await fetch(`https://api.torn.com/faction/${fid}?selections=membershipnews&key=${encodeURIComponent(apiKey)}`, { signal: AbortSignal.timeout(8000) });
        const data = await res.json();
        if (data && data.membershipnews && typeof data.membershipnews === 'object') {
            const events = [];
            for (const item of Object.values(data.membershipnews)) {
                const ts = Number(item?.timestamp || 0);
                const rawNews = String(item?.news || '');
                const clean = rawNews.replace(/<[^>]+>/g, '').trim();
                const lower = clean.toLowerCase();
                let type = null;
                if (lower.includes('joined the faction')) type = 'join';
                else if (lower.includes('left the faction') || lower.includes('kicked') || lower.includes('dismissed')) type = 'leave';
                if (type && ts > 0) {
                    events.push({
                        date: new Date(ts * 1000).toISOString().slice(0, 10),
                        timestamp: ts * 1000,
                        type,
                        text: clean
                    });
                }
            }
            events.sort((a, b) => a.timestamp - b.timestamp);
            membershipNewsCache.set(fid, { events, fetchedAt: Date.now() });
            return events;
        }
    } catch (_) {}
    return cached?.events || [];
}

async function fetchHistoricalPersonalStats(playerId, apiKey, daysAgo) {
    if (!playerId || !apiKey) return null;
    const key = `${playerId}_${daysAgo}`;
    const cached = histPsCache.get(key);
    if (cached && (Date.now() - cached.fetchedAt) < 6 * 3600 * 1000) {
        return cached.data;
    }
    try {
        const ts = Math.floor(Date.now() / 1000) - daysAgo * 86400;
        const url = `https://api.torn.com/user/${playerId}?selections=personalstats&stat=xantaken,refills,statenhancersused,energydrinkused&timestamp=${ts}&key=${encodeURIComponent(apiKey)}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
        const data = await res.json();
        if (data && !data.error && data.personalstats) {
            histPsCache.set(key, { data: data.personalstats, fetchedAt: Date.now() });
            return data.personalstats;
        }
    } catch (_) {}
    return null;
}

async function fetchFullKeyGymLogs(playerId, apiKey) {
    if (!playerId || !apiKey) return null;
    const cacheKey = String(playerId);
    const cached = fullLogCache.get(cacheKey);
    if (cached && (Date.now() - cached.fetchedAt) < 60 * 1000) {
        return cached.data;
    }
    try {
        // Cat 53 = Gym training logs in Torn API v1 (requires Full Access or Custom Log permission)
        const res = await fetch(`https://api.torn.com/user/?selections=log&cat=53&key=${encodeURIComponent(apiKey)}`, { signal: AbortSignal.timeout(7000) });
        const data = await res.json();
        if (data && !data.error && data.log && typeof data.log === 'object') {
            const entries = Object.values(data.log);
            const todayTct = new Date().toISOString().slice(0, 10);
            let trainsToday = 0;
            let energyToday = 0;
            let statGainToday = 0;
            for (const entry of entries) {
                const ts = Number(entry?.timestamp || 0) * 1000;
                if (!ts) continue;
                const dStr = new Date(ts).toISOString().slice(0, 10);
                const d = entry?.data || {};
                const eUsed = Number(d.energy_used || d.energy || 0);
                const sGain = Number(d.strength_increased || 0) + Number(d.speed_increased || 0) + Number(d.defense_increased || 0) + Number(d.dexterity_increased || 0);
                if (dStr === todayTct) {
                    trainsToday++;
                    energyToday += eUsed;
                    statGainToday += sGain;
                }
            }
            const parsed = {
                available: true,
                totalLogsFetched: entries.length,
                trainsToday,
                energyToday: energyToday > 0 ? energyToday : null,
                statGainToday: statGainToday > 0 ? Number(statGainToday.toFixed(2)) : null
            };
            fullLogCache.set(cacheKey, { data: parsed, fetchedAt: Date.now() });
            return parsed;
        }
        const unavailable = { available: false, errorCode: data?.error?.code || null };
        fullLogCache.set(cacheKey, { data: unavailable, fetchedAt: Date.now() });
        return unavailable;
    } catch (_) {
        return { available: false };
    }
}

function parseWarState(rankedwarsObj, myFactionId) {
    if (!rankedwarsObj || typeof rankedwarsObj !== 'object') {
        return { activeWar: false, upcomingWar: null, activeWarInfo: null };
    }
    const nowSec = Math.floor(Date.now() / 1000);
    let upcoming = null;
    let active = null;
    for (const [warId, w] of Object.entries(rankedwarsObj)) {
        if (!w || !w.war) continue;
        const ended = Boolean(w.war.winner && w.war.winner !== 0) || Boolean(w.war.end && w.war.end !== 0);
        if (ended) continue;
        let enemyName = null;
        let enemyId = null;
        let myScore = 0;
        let enemyScore = 0;
        if (w.factions) {
            for (const [fId, fObj] of Object.entries(w.factions)) {
                if (String(fId) !== String(myFactionId)) {
                    enemyId = String(fId);
                    enemyName = fObj?.name || `Faction [${fId}]`;
                    enemyScore = Number(fObj?.score || 0);
                } else {
                    myScore = Number(fObj?.score || 0);
                }
            }
        }
        const start = Number(w.war.start || 0);
        const item = { warId: String(warId), start, target: Number(w.war.target || 0), enemyId, enemyName, myScore, enemyScore };
        if (start > nowSec) {
            if (!upcoming || start < upcoming.start) upcoming = item;
        } else if (start > 0 && start <= nowSec) {
            active = item;
        }
    }
    return {
        activeWar: Boolean(active),
        upcomingWar: upcoming,
        activeWarInfo: active
    };
}

async function getUnifiedFactionRoster(targetFacId = '52355', userKey = null) {
    const fid = String(targetFacId || (global.discordConfig && global.discordConfig.factionId) || '52355').trim();
    const now = Date.now();

    if (inMemoryRosterCache[fid] && (now - inMemoryRosterCache[fid].timestamp < 5 * 60 * 1000)) {
        if (inMemoryRosterCache[fid].rosterMap && inMemoryRosterCache[fid].rosterMap.size > 0) {
            return inMemoryRosterCache[fid];
        }
    }

    const effectiveKey = userKey || (global.discordConfig && global.discordConfig.apiKey) || global.ADMIN_API_KEY || null;
    if (effectiveKey) {
        try {
            const url = `https://api.torn.com/faction/${fid}?selections=basic,rankedwars&key=${encodeURIComponent(effectiveKey)}`;
            const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
            const data = await res.json();
            if (data && data.members && typeof data.members === 'object') {
                const map = new Map();
                for (const [mId, mInfo] of Object.entries(data.members)) {
                    const id = Number(mId);
                    if (!id) continue;
                    let ts = Number(mInfo.last_action?.timestamp || 0);
                    if (ts > 100000000000) ts = Math.floor(ts / 1000);
                    const statusObj = mInfo.status || { state: mInfo.state || 'Okay', description: mInfo.statusDescription || 'Okay', until: mInfo.until || 0 };
                    map.set(id, {
                        id,
                        name: mInfo.name || `Player [${id}]`,
                        level: Number(mInfo.level || 1),
                        position: mInfo.position || 'Member',
                        days_in_faction: Number(mInfo.days_in_faction || 0),
                        lastActionTimestamp: ts || Math.floor(now / 1000),
                        onlineStatus: (mInfo.last_action?.status || 'offline').toLowerCase(),
                        status: statusObj
                    });
                }
                const warMeta = parseWarState(data.rankedwars, fid);
                const bundle = {
                    timestamp: now,
                    factionName: data.name || null,
                    rosterMap: map,
                    activeWar: warMeta.activeWar,
                    upcomingWar: warMeta.upcomingWar,
                    activeWarInfo: warMeta.activeWarInfo
                };
                inMemoryRosterCache[fid] = bundle;
                try {
                    ensureDataDir();
                    fs.writeFileSync(ROSTER_CACHE_FILE(fid), JSON.stringify({
                        timestamp: now,
                        factionName: bundle.factionName,
                        activeWar: bundle.activeWar,
                        upcomingWar: bundle.upcomingWar,
                        activeWarInfo: bundle.activeWarInfo,
                        members: Array.from(map.values())
                    }, null, 2), 'utf8');
                } catch (_) {}
                return bundle;
            }
        } catch (e) {
            console.warn('[GymTracker] Live API roster fetch error:', e.message);
        }
    }

    // Disk cache fallback (auto-load cached roster without requiring manual sync)
    try {
        const cachePath = ROSTER_CACHE_FILE(fid);
        if (fs.existsSync(cachePath)) {
            const parsed = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
            if (parsed && Array.isArray(parsed.members) && parsed.members.length > 0) {
                const map = new Map();
                parsed.members.forEach(m => map.set(Number(m.id), m));
                const bundle = {
                    timestamp: parsed.timestamp || now,
                    factionName: parsed.factionName || null,
                    rosterMap: map,
                    activeWar: Boolean(parsed.activeWar),
                    upcomingWar: parsed.upcomingWar || null,
                    activeWarInfo: parsed.activeWarInfo || null
                };
                inMemoryRosterCache[fid] = bundle;
                return bundle;
            }
        }
    } catch (_) {}

    // Warboard last-resort fallback
    const fallbackMap = new Map();
    if (fid === '52355' && fs.existsSync(WARBOARD_FILE)) {
        try {
            const wb = JSON.parse(fs.readFileSync(WARBOARD_FILE, 'utf8'));
            const friendly = Array.isArray(wb.friendly) ? wb.friendly : (wb.friendly?.members ? Object.values(wb.friendly.members) : []);
            friendly.forEach(m => {
                const id = Number(m.id || m.playerId);
                if (!id) return;
                let ts = Number(m.lastActionTimestamp || 0);
                if (ts > 100000000000) ts = Math.floor(ts / 1000);
                fallbackMap.set(id, {
                    id,
                    name: m.name || m.playerName || `Player [${id}]`,
                    level: Number(m.level || 1),
                    position: m.position || 'Member',
                    days_in_faction: Number(m.daysInFaction || m.days_in_faction || 0),
                    lastActionTimestamp: ts,
                    onlineStatus: (m.onlineStatus || 'offline').toLowerCase(),
                    status: m.status || { state: m.state || 'Okay', description: m.statusDescription || 'Okay', until: m.until || 0 }
                });
            });
        } catch (_) {}
    }

    return { timestamp: now, factionName: null, rosterMap: fallbackMap, activeWar: false, upcomingWar: null, activeWarInfo: null };
}

// ─────────────────────────────────────────────────────────────
// WINDOW INTERPOLATION & VLADAR ENERGY ESTIMATION
// ─────────────────────────────────────────────────────────────

function getWindowBaseline(history, curPoint, cutoff) {
    const valid = (Array.isArray(history) ? history : []).filter(h => (h.total || 0) > 0 && (h.timestamp || 0) > 0);
    const pts = curPoint && (curPoint.total || 0) > 0 ? [...valid, curPoint] : [...valid];
    if (pts.length === 0) return { snap: null, spanDays: 1, interpolated: false };

    pts.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
    if (cutoff <= 0) {
        const snap = pts[0];
        const spanDays = Math.max(0.25, ((curPoint?.timestamp || pts[pts.length - 1].timestamp) - snap.timestamp) / 86400000);
        return { snap, spanDays, interpolated: false };
    }

    let before = null;
    let after = null;
    for (const p of pts) {
        if ((p.timestamp || 0) <= cutoff) before = p;
        else if (!after) after = p;
    }

    const endTs = curPoint?.timestamp || pts[pts.length - 1].timestamp;
    if (!before) {
        const snap = pts[0];
        const spanDays = Math.max(0.25, (endTs - snap.timestamp) / 86400000);
        return { snap, spanDays, interpolated: false };
    }

    if (!after || after.timestamp <= before.timestamp || before.timestamp === cutoff) {
        const spanDays = Math.max(0.25, (endTs - before.timestamp) / 86400000);
        return { snap: before, spanDays, interpolated: false };
    }

    const t = Math.max(0, Math.min(1, (cutoff - before.timestamp) / (after.timestamp - before.timestamp)));
    const lerpStat = (k) => Math.round(Number(before[k] || 0) + t * (Number(after[k] || 0) - Number(before[k] || 0)));
    const lerpOpt = (k) => (typeof before[k] === 'number' && typeof after[k] === 'number')
        ? (Number(before[k]) + t * (Number(after[k]) - Number(before[k])))
        : null;

    return {
        snap: {
            timestamp: cutoff,
            strength: lerpStat('strength'),
            speed: lerpStat('speed'),
            defense: lerpStat('defense'),
            dexterity: lerpStat('dexterity'),
            total: lerpStat('total'),
            xantaken: lerpOpt('xantaken'),
            refills: lerpOpt('refills'),
            energydrinkused: lerpOpt('energydrinkused'),
            statenhancersused: lerpOpt('statenhancersused')
        },
        spanDays: Math.max(0.25, (endTs - cutoff) / 86400000),
        interpolated: true
    };
}

function getBaselineSnapshot(history, cutoff) {
    if (!Array.isArray(history) || history.length === 0) return null;
    const sorted = [...history].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    if (cutoff <= 0) return sorted[sorted.length - 1];
    return sorted.find(h => (h.timestamp || 0) <= cutoff && (h.total || 0) > 0) || sorted[sorted.length - 1];
}

function computeDelta(curStats, baseStats) {
    const curTotal = Number(curStats?.total || 0);
    const baseTotal = Number(baseStats?.total || curTotal);
    const gainStr = Number(curStats?.strength || 0) - Number(baseStats?.strength || curStats?.strength || 0);
    const gainSpd = Number(curStats?.speed || 0) - Number(baseStats?.speed || curStats?.speed || 0);
    const gainDef = Number(curStats?.defense || 0) - Number(baseStats?.defense || curStats?.defense || 0);
    const gainDex = Number(curStats?.dexterity || 0) - Number(baseStats?.dexterity || curStats?.dexterity || 0);
    const gainTotal = curTotal - baseTotal;
    const pct = baseTotal > 0 ? Number(((gainTotal / baseTotal) * 100).toFixed(2)) : 0;
    return { strength: gainStr, speed: gainSpd, defense: gainDef, dexterity: gainDex, total: gainTotal, pct };
}

const VLADAR_STAT_PARAMS = {
    strength:  { A: 1600, B: 1700, perkKey: 'strengthGymBonus' },
    speed:     { A: 1600, B: 2000, perkKey: 'speedGymBonus' },
    defense:   { A: 2100, B: -600, perkKey: 'defenseGymBonus' },
    dexterity: { A: 1800, B: 1500, perkKey: 'dexterityGymBonus' }
};

function applyStatSoftCap(statVal) {
    const s = Number(statVal || 0);
    if (s <= 50000000) return s;
    return 50000000 + (s - 50000000) / (8.77635 * Math.log10(s));
}

function estimateGymDots(totalStats) {
    const t = Number(totalStats || 0);
    if (t < 100000) return 3.8;
    if (t < 1000000) return 5.3;
    if (t < 15000000) return 6.6;
    if (t < 80000000) return 7.5;
    return 8.0;
}

function vladarGainPerEnergy(statVal, gymDots, happy, steadFastPct, statKey) {
    const sEff = applyStatSoftCap(statVal);
    const h = Math.max(100, Number(happy || 5025));
    const round4 = (n) => Math.round(n * 10000) / 10000;
    const happyMult = round4(1 + 0.07 * round4(Math.log(1 + h / 250)));
    const { A, B } = VLADAR_STAT_PARAMS[statKey] || VLADAR_STAT_PARAMS.strength;
    const happyTail = 8 * Math.pow(h, 1.05) + (1 - Math.pow(h / 99999, 2)) * A + B;
    const baseGain = (sEff * happyMult + happyTail) / 200000;
    const perksMult = 1.05 * (1 + Math.max(0, Number(steadFastPct || 0)) / 100);
    return Math.max(0.01, baseGain * gymDots * perksMult);
}

function solveEnergyAtHappy(gainObj, curStats, baseStats, perks, happyVal) {
    const totalCur = Number(curStats?.total || 0);
    const gymDots = estimateGymDots(totalCur);
    const netTotal = Math.max(0, Number(gainObj?.total || 0));
    let estEnergySum = 0;
    let positiveDeltaSum = 0;

    for (const k of ['strength', 'speed', 'defense', 'dexterity']) {
        const delta = Math.max(0, Number(gainObj?.[k] || 0));
        if (delta <= 0) continue;
        positiveDeltaSum += delta;
        const curK = Math.max(0, Number(curStats?.[k] || 0));
        const baseK = Number(baseStats?.[k] || 0) > 0 ? Number(baseStats[k]) : Math.max(0, curK - delta);
        const midS = Math.max(100, (curK + baseK) / 2);
        const sfPct = Number(perks?.[VLADAR_STAT_PARAMS[k].perkKey] || 0);
        estEnergySum += delta / vladarGainPerEnergy(midS, gymDots, happyVal, sfPct, k);
    }

    if (estEnergySum <= 0 && netTotal > 0) {
        const avgS = Math.max(100, totalCur / 4);
        const avgSf = (Number(perks?.strengthGymBonus || 0) + Number(perks?.speedGymBonus || 0) + Number(perks?.defenseGymBonus || 0) + Number(perks?.dexterityGymBonus || 0)) / 4;
        estEnergySum = netTotal / vladarGainPerEnergy(avgS, gymDots, happyVal, avgSf, 'strength');
    } else if (positiveDeltaSum > netTotal && netTotal > 0) {
        estEnergySum = estEnergySum * (netTotal / positiveDeltaSum);
    }
    return estEnergySum;
}

function estimateWindowEnergy(gainObj, curStats, baseStats, perks, windowDays, xanDeltaInWindow, refillDeltaInWindow = 0, canDeltaInWindow = 0, actualSpanDays = windowDays) {
    const netTotal = Math.max(0, Number(gainObj?.total || 0));
    const theoreticalMaxEnergy = Math.max(1400, Math.round(windowDays * 1400));

    if (netTotal <= 0) {
        return {
            energySpentEst: 0,
            efficiencyScore: 0,
            theoreticalMaxEnergy,
            xanaxInWindow: xanDeltaInWindow,
            isEstimate: true,
            estimateReason: 'No net stat gain recorded in this window.'
        };
    }

    const totalCur = Number(curStats?.total || 0);
    const spanNorm = (actualSpanDays > windowDays * 1.1) ? (windowDays / actualSpanDays) : 1;
    let estEnergy = solveEnergyAtHappy(gainObj, curStats, baseStats, perks, 5025) * spanNorm;

    const xanNumRaw = (typeof xanDeltaInWindow === 'number' && !Number.isNaN(xanDeltaInWindow) && xanDeltaInWindow >= 0) ? xanDeltaInWindow : null;
    const xanPerWindow = xanNumRaw !== null ? (xanNumRaw * spanNorm) : null;
    const refillEnergy = Math.max(0, Number(refillDeltaInWindow || 0)) * spanNorm * 150;
    const canEnergy = Math.max(0, Number(canDeltaInWindow || 0)) * spanNorm * 25;

    const naturalCap = windowDays * 650;
    const physicalBudget = xanPerWindow !== null
        ? Math.min(theoreticalMaxEnergy + refillEnergy + canEnergy, Math.round(xanPerWindow * 250 + naturalCap + refillEnergy + canEnergy))
        : (theoreticalMaxEnergy + refillEnergy + canEnergy);

    const jumpThreshold = (windowDays <= 1.1 && totalCur < 5000000) ? Math.min(900, physicalBudget) : physicalBudget;
    if (totalCur < 5000000 && estEnergy > jumpThreshold) {
        for (const jumpH of [12000, 25000, 45000, 75000, 99999]) {
            const solved = solveEnergyAtHappy(gainObj, curStats, baseStats, perks, jumpH) * spanNorm;
            estEnergy = solved;
            if (solved <= jumpThreshold) break;
        }
    }

    const hardCap = xanPerWindow !== null
        ? (xanPerWindow <= 1.2 && refillEnergy === 0 && canEnergy === 0 && windowDays <= 1.1 ? Math.min(950, physicalBudget) : physicalBudget)
        : (windowDays <= 1.1 && totalCur < 5000000 ? 950 : physicalBudget);

    const energySpentEst = Math.max(5, Math.round(Math.min(estEnergy, hardCap, theoreticalMaxEnergy + refillEnergy + canEnergy)));
    const efficiencyScore = Math.min(100, Math.max(1, Math.round((energySpentEst / theoreticalMaxEnergy) * 100)));

    return {
        energySpentEst,
        efficiencyScore,
        theoreticalMaxEnergy,
        xanaxInWindow: xanPerWindow !== null ? Number(xanPerWindow.toFixed(1)) : null,
        isEstimate: true,
        estimateReason: 'Estimate: Limited Access Torn API keys do not allow user gym train logs (Error 16). Energy is estimated using the Vladar gym formula bounded by verified personalstats deltas (Xanax ×250e, Refills ×150e, Cans) and natural regen.'
    };
}

function computeCounterDelta(curVal, hasCounter, baseSnap, key, fallbackVal = null) {
    if (!hasCounter) return fallbackVal;
    if (baseSnap && typeof baseSnap[key] === 'number' && !Number.isNaN(baseSnap[key]) && baseSnap[key] >= 0) {
        return Math.max(0, Number(curVal) - Number(baseSnap[key]));
    }
    return fallbackVal;
}

// ─────────────────────────────────────────────────────────────
// MEMBER RECORD BUILDER (SERVER-SIDE PRIVACY ENFORCEMENT)
// ─────────────────────────────────────────────────────────────

function buildMemberRecord(pId, bRec, info, callerId, isLeadership, customStart = null, customEnd = null, perks = null, activeTimeframe = '7d', activeWar = false) {
    const now = Date.now();
    const curStats = bRec?.stats || (bRec?.history?.[0]) || { strength: 0, speed: 0, defense: 0, dexterity: 0, total: 0 };
    const curStr = Number(curStats.strength || 0);
    const curSpd = Number(curStats.speed || 0);
    const curDef = Number(curStats.defense || 0);
    const curDex = Number(curStats.dexterity || 0);
    const curTotal = Number(curStats.total || (curStr + curSpd + curDef + curDex));

    const history = Array.isArray(bRec?.history) ? bRec.history : [];
    const hasApiKey = Boolean(userKeys && typeof userKeys.hasLinkedKey === 'function' && (userKeys.hasLinkedKey(pId) || userKeys.hasLinkedKey('torn:' + pId)));
    const hasHistory = Boolean(bRec && ((bRec.stats && Number(bRec.stats.total || 0) > 0) || (bRec.history && bRec.history.length > 0 && Number(bRec.history[0].total || 0) > 0)));
    const isConfirmed = Boolean(hasApiKey || hasHistory);

    const privacy = getMemberPrivacyTier(pId);
    const isSelf = Number(callerId) > 0 && Number(callerId) === Number(pId);
    const canViewStats = canCallerViewMemberStats(privacy, isSelf, isLeadership);

    const pStats = bRec?.personalStats || {};
    const totalXanTaken = Number(pStats.xantaken ?? bRec?.xanaxDaily?.currentXanax ?? bRec?.stats?.xanax ?? 0);
    const hasExactXanax = Boolean(pStats.xantaken !== undefined || bRec?.xanaxDaily?.currentXanax !== undefined || Number(bRec?.stats?.xanax || 0) > 0);
    const totalRefills = Number(pStats.refills ?? bRec?.stats?.refills ?? 0);
    const hasRefills = pStats.refills !== undefined;
    const totalCans = Number(pStats.energydrinkused ?? 0);
    const hasCans = pStats.energydrinkused !== undefined;
    const totalEnhancers = Number(pStats.statenhancersused ?? 0);
    const hasEnhancers = pStats.statenhancersused !== undefined;

    const lastSyncedAt = bRec?.lastBackgroundSync || bRec?.lastUpdated || bRec?.liveEnergy?.lastCheckedAt || null;
    const dataAgeSec = lastSyncedAt ? Math.max(0, Math.floor((now - lastSyncedAt) / 1000)) : null;

    const curPoint = {
        timestamp: lastSyncedAt || now,
        strength: curStr,
        speed: curSpd,
        defense: curDef,
        dexterity: curDex,
        total: curTotal,
        ...(hasExactXanax ? { xantaken: totalXanTaken } : {}),
        ...(hasRefills ? { refills: totalRefills } : {}),
        ...(hasCans ? { energydrinkused: totalCans } : {}),
        ...(hasEnhancers ? { statenhancersused: totalEnhancers } : {})
    };

    const win24h = getWindowBaseline(history, curPoint, now - 86400000);
    const win7d = getWindowBaseline(history, curPoint, now - 7 * 86400000);
    const win30d = getWindowBaseline(history, curPoint, now - 30 * 86400000);

    const curStatsObj = { strength: curStr, speed: curSpd, defense: curDef, dexterity: curDex, total: curTotal };
    const gain24hFull = computeDelta(curStatsObj, win24h.snap);
    const gain7dFull = computeDelta(curStatsObj, win7d.snap);
    const gain30dFull = computeDelta(curStatsObj, win30d.snap);

    let customGainFull = null;
    if (customStart) {
        const baseCustom = getBaselineSnapshot(history, customStart);
        const endCustom = customEnd ? getBaselineSnapshot(history, customEnd) : curStatsObj;
        customGainFull = computeDelta(endCustom, baseCustom);
    }

    const archetypeInternal = determineArchetype(curStr, curSpd, curDef, curDex, curTotal);
    const statBracketInternal = getStatBracket(curTotal);

    const todayTctStr = new Date(now).toISOString().slice(0, 10);
    const xDaily = bRec?.xanaxDaily || null;
    let takenTodayTct = null;
    let baselineAtTct = null;
    if (hasExactXanax && xDaily && xDaily.tctDate === todayTctStr && xDaily.baselineXanax !== undefined) {
        baselineAtTct = Number(xDaily.baselineXanax);
        takenTodayTct = Math.max(0, totalXanTaken - baselineAtTct);
    }

    const drugCooldownView = (typeof global.computeLiveDrugCooldownView === 'function')
        ? global.computeLiveDrugCooldownView(bRec, now)
        : { tracked: false, active: false, remainingSec: null, cooldownEndsAt: null, inactiveHours: null, lastCheckedAt: null };

    const liveEnergyView = (typeof global.computeLiveEnergyView === 'function')
        ? global.computeLiveEnergyView(bRec, now)
        : { tracked: false, current: null, maximum: null, boosterCdSec: null, lastCheckedAt: null };

    const activePerks = perks || tornKnowledge.liveFactionPerks || {};
    const customDays = (customStart && customEnd && customEnd > customStart)
        ? Math.max(1, Math.round((customEnd - customStart) / 86400000))
        : (customStart ? Math.max(1, Math.round((now - customStart) / 86400000)) : 7);
    const baseCustomSnap = customStart ? getBaselineSnapshot(history, customStart) : null;

    const xan24h = computeCounterDelta(totalXanTaken, hasExactXanax, win24h.snap, 'xantaken', takenTodayTct);
    const xan7d = computeCounterDelta(totalXanTaken, hasExactXanax, win7d.snap, 'xantaken', null);
    const xan30d = computeCounterDelta(totalXanTaken, hasExactXanax, win30d.snap, 'xantaken', null);
    const xanCustom = customStart ? computeCounterDelta(totalXanTaken, hasExactXanax, baseCustomSnap, 'xantaken', null) : null;

    const ref24h = computeCounterDelta(totalRefills, hasRefills, win24h.snap, 'refills', 0);
    const ref7d = computeCounterDelta(totalRefills, hasRefills, win7d.snap, 'refills', 0);
    const ref30d = computeCounterDelta(totalRefills, hasRefills, win30d.snap, 'refills', 0);
    const refCustom = customStart ? computeCounterDelta(totalRefills, hasRefills, baseCustomSnap, 'refills', 0) : 0;

    const can24h = computeCounterDelta(totalCans, hasCans, win24h.snap, 'energydrinkused', 0);
    const can7d = computeCounterDelta(totalCans, hasCans, win7d.snap, 'energydrinkused', 0);
    const can30d = computeCounterDelta(totalCans, hasCans, win30d.snap, 'energydrinkused', 0);
    const canCustom = customStart ? computeCounterDelta(totalCans, hasCans, baseCustomSnap, 'energydrinkused', 0) : 0;

    const enh24h = computeCounterDelta(totalEnhancers, hasEnhancers, win24h.snap, 'statenhancersused', 0);
    const enh7d = computeCounterDelta(totalEnhancers, hasEnhancers, win7d.snap, 'statenhancersused', 0);
    const enh30d = computeCounterDelta(totalEnhancers, hasEnhancers, win30d.snap, 'statenhancersused', 0);
    const enhCustom = customStart ? computeCounterDelta(totalEnhancers, hasEnhancers, baseCustomSnap, 'statenhancersused', 0) : 0;

    const e24h = curTotal > 0 ? estimateWindowEnergy(gain24hFull, curStatsObj, win24h.snap, activePerks, 1, xan24h, ref24h, can24h, win24h.spanDays) : { energySpentEst: 0, efficiencyScore: 0, theoreticalMaxEnergy: 1400, xanaxInWindow: null, isEstimate: true };
    const e7d = curTotal > 0 ? estimateWindowEnergy(gain7dFull, curStatsObj, win7d.snap, activePerks, 7, xan7d, ref7d, can7d, Math.max(7, win7d.spanDays)) : { energySpentEst: 0, efficiencyScore: 0, theoreticalMaxEnergy: 9800, xanaxInWindow: null, isEstimate: true };
    const e30d = curTotal > 0 ? estimateWindowEnergy(gain30dFull, curStatsObj, win30d.snap, activePerks, 30, xan30d, ref30d, can30d, Math.max(30, win30d.spanDays)) : { energySpentEst: 0, efficiencyScore: 0, theoreticalMaxEnergy: 42000, xanaxInWindow: null, isEstimate: true };
    const eCustom = (customGainFull && curTotal > 0) ? estimateWindowEnergy(customGainFull, curStatsObj, baseCustomSnap, activePerks, customDays, xanCustom, refCustom, canCustom, customDays) : null;

    const attachRate = (gObj, eObj, enhDelta) => {
        const gTot = Math.max(0, Number(gObj?.total || 0));
        const eUsed = Number(eObj?.energySpentEst || 0);
        const enhUsed = Math.max(0, Number(enhDelta || 0));
        const gainSource = !isConfirmed ? 'unknown' : (enhUsed > 0 ? 'gym_and_enhancers' : (gTot > 0 ? 'gym' : 'none'));
        const gainSourceLabel = gainSource === 'gym_and_enhancers'
            ? `Gym + ${enhUsed} Enhancer${enhUsed > 1 ? 's' : ''}`
            : (gainSource === 'gym' ? 'Gym Training' : (gainSource === 'none' ? 'No Gains' : 'N/A'));
        return {
            ...eObj,
            enhancersUsedInWindow: hasEnhancers ? enhUsed : null,
            gainSource,
            gainSourceLabel,
            gainPer100Energy: (isConfirmed && eUsed > 0 && gTot > 0) ? Math.round((gTot / eUsed) * 100) : null
        };
    };

    const energyByWindow = {
        '24h': attachRate(gain24hFull, e24h, enh24h),
        '7d': attachRate(gain7dFull, e7d, enh7d),
        '30d': attachRate(gain30dFull, e30d, enh30d),
        'stats': attachRate(gain7dFull, e7d, enh7d),
        ...(eCustom ? { custom: attachRate(customGainFull, eCustom, enhCustom) } : {})
    };
    const activeEnergy = energyByWindow[activeTimeframe] || energyByWindow['7d'];

    // Normalize Last Action Timestamp (SECONDS)
    let lastActiveSec = Number(info?.lastActionTimestamp || info?.last_action?.timestamp || 0);
    if (!lastActiveSec && lastSyncedAt) lastActiveSec = Math.floor(lastSyncedAt / 1000);
    if (lastActiveSec > 100000000000) lastActiveSec = Math.floor(lastActiveSec / 1000);
    if (!lastActiveSec) lastActiveSec = Math.floor(now / 1000);
    const hoursSinceActive = Math.floor(Math.max(0, Math.floor(now / 1000 - lastActiveSec)) / 3600);

    // Exemptions for "Needs attention" (war, hospital, abroad/traveling, jail, new <7d, on leave)
    const state = String(info?.status?.state || info?.state || 'Okay').trim();
    const statusDesc = String(info?.status?.description || info?.statusDescription || '').trim();
    const position = String(info?.position || bRec?.position || 'Member').trim();
    const daysInFaction = Number(info?.days_in_faction || info?.daysInFaction || bRec?.daysInFaction || 0);
    const untilSec = Number(info?.status?.until || info?.until || 0);
    const descLower = statusDesc.toLowerCase();
    const posLower = position.toLowerCase();

    let isExempt = false;
    let exemptReason = '';
    if (activeWar || info?.is_on_wall) {
        isExempt = true;
        exemptReason = 'In Active War';
    } else if (state === 'Federal' || descLower.includes('federal')) {
        isExempt = true;
        exemptReason = 'In Federal Jail';
    } else if (state === 'Jail' || descLower.includes('jail')) {
        isExempt = true;
        exemptReason = 'In Jail';
    } else if (state === 'Traveling' || descLower.includes('traveling') || descLower.includes('returning to torn')) {
        isExempt = true;
        exemptReason = 'Traveling';
    } else if (state === 'Abroad' || /\b(?:abroad|islands|switzerland|japan|argentina|china|mexico|canada|hawaii|united kingdom|south africa|uae)\b/.test(descLower)) {
        isExempt = true;
        exemptReason = 'Abroad';
    } else if (state === 'Hospital' || descLower.includes('hospital')) {
        isExempt = true;
        exemptReason = 'In Hospital';
    } else if (daysInFaction < 7) {
        isExempt = true;
        exemptReason = 'New Recruit (<7 days)';
    } else if (/leave|vacation|hiatus|inactiv|exempt/.test(descLower) || /leave|vacation|hiatus|inactiv|exempt/.test(posLower)) {
        isExempt = true;
        exemptReason = 'On Leave';
    }

    const trainedToday = isConfirmed && (gain24hFull.total > 0);
    let category = 'unlinked';
    if (!isConfirmed) {
        category = 'unlinked';
    } else if (trainedToday) {
        category = 'active';
    } else if (isExempt) {
        category = 'exempt';
    } else {
        category = 'needs_attention';
    }

    const attentionReasons = [];
    if (category === 'needs_attention') {
        if (hoursSinceActive < 4) attentionReasons.push('Online/active recently with 0 stat gains in 24h');
        else if (hoursSinceActive >= 48) attentionReasons.push(`Inactive on Torn for ${hoursSinceActive}h`);
        else attentionReasons.push('0 stat gains recorded in last 24h');
        if (energyByWindow['7d'].energySpentEst < 1500 && hoursSinceActive < 48) {
            attentionReasons.push(`Est. 7d energy below 1,500e (${energyByWindow['7d'].energySpentEst}e)`);
        }
    }

    const daysTracked = Math.max(1, Math.round((now - (history[history.length - 1]?.timestamp || now)) / 86400000));
    const dailyAverageGain = isConfirmed ? Math.round(gain30dFull.total / Math.min(30, daysTracked)) : 0;

    // Enforce privacy strictly: masked fields MUST NEVER contain raw stat numbers or stat %
    const sanitizeGain = (g) => {
        if (!g) return null;
        if (!isConfirmed) return { strength: null, speed: null, defense: null, dexterity: null, total: null, pct: null };
        if (canViewStats) return g;
        return { strength: null, speed: null, defense: null, dexterity: null, total: g.total, pct: null };
    };

    const balance = (canViewStats && curTotal > 0) ? {
        strengthPct: Number(((curStr / curTotal) * 100).toFixed(1)),
        speedPct: Number(((curSpd / curTotal) * 100).toFixed(1)),
        defensePct: Number(((curDef / curTotal) * 100).toFixed(1)),
        dexterityPct: Number(((curDex / curTotal) * 100).toFixed(1))
    } : null;

    const targetBuild = (canViewStats && curTotal > 0)
        ? computeTargetBuildAdvice(curStatsObj, memberGoals[String(pId)])
        : null;

    const visibleStats = canViewStats ? {
        strength: isConfirmed ? curStr : null,
        speed: isConfirmed ? curSpd : null,
        defense: isConfirmed ? curDef : null,
        dexterity: isConfirmed ? curDex : null,
        total: isConfirmed ? curTotal : null,
        masked: false
    } : {
        strength: null,
        speed: null,
        defense: null,
        dexterity: null,
        total: null,
        masked: true
    };

    const record = {
        playerId: Number(pId),
        playerName: info?.name || bRec?.playerName || `Player [${pId}]`,
        level: Number(info?.level || bRec?.level || 1),
        role: position,
        daysInFaction,
        onlineStatus: info?.onlineStatus || 'offline',
        lastActionTimestamp: lastActiveSec,
        lastSyncedAt,
        dataAgeSec,
        status: { state, description: statusDesc, until: untilSec },
        exempt: { isExempt, reason: exemptReason },
        category,
        stats: visibleStats,
        modifiers: canViewStats ? (bRec?.stats?.modifiers || null) : null,
        archetype: canViewStats ? archetypeInternal : 'Hidden',
        archetypeLabel: canViewStats ? (ARCHETYPE_LABELS[archetypeInternal] || archetypeInternal) : 'Hidden (Gains Only)',
        statBracket: canViewStats ? statBracketInternal : 'Hidden',
        balance,
        targetBuild,
        tbsPercentile: null,      // Filled server-side across linked roster without leaking TBS
        tbsPercentileLabel: null,
        gains: {
            gain24h: sanitizeGain(gain24hFull),
            gain7d: sanitizeGain(gain7dFull),
            gain30d: sanitizeGain(gain30dFull),
            customGain: customGainFull ? sanitizeGain(customGainFull) : null,
            dailyAverageGain
        },
        energy: {
            energySpentEst: activeEnergy.energySpentEst,
            gainPer100Energy: activeEnergy.gainPer100Energy,
            gainSource: activeEnergy.gainSource,
            gainSourceLabel: activeEnergy.gainSourceLabel,
            isEstimate: true,
            estimateReason: activeEnergy.estimateReason,
            xanaxTakenCount: takenTodayTct,
            totalXanaxRecorded: hasExactXanax ? totalXanTaken : null,
            efficiencyScore: activeEnergy.efficiencyScore,
            theoreticalMaxEnergy: activeEnergy.theoreticalMaxEnergy,
            byWindow: energyByWindow
        },
        energyByWindow,
        xanax: isConfirmed ? {
            exactTotal: hasExactXanax ? totalXanTaken : null,
            hasExactTotal: hasExactXanax,
            takenTodayTct,
            baselineAtTct,
            baselineTctDate: xDaily?.tctDate || todayTctStr,
            lastDoseAt: xDaily?.lastDoseAt || null,
            lastCheckedAt: xDaily?.lastXanaxAt || lastSyncedAt
        } : {
            exactTotal: null, hasExactTotal: false, takenTodayTct: null, baselineAtTct: null, lastCheckedAt: null
        },
        drugCooldown: drugCooldownView,
        liveEnergy: liveEnergyView,
        needsAttention: {
            flagged: category === 'needs_attention',
            reasons: attentionReasons
        },
        privacy,
        isSelf,
        verified: isConfirmed,
        hasApiKey,
        historyCount: history.length
    };

    // Internal non-serialized metadata attached via non-enumerable symbol/property? No — return a tuple helper so JSON.stringify can NEVER leak internals
    return {
        publicRecord: record,
        internal: {
            total: isConfirmed ? curTotal : 0,
            gain24hTotal: isConfirmed ? gain24hFull.total : 0,
            gain7dTotal: isConfirmed ? gain7dFull.total : 0,
            gain30dTotal: isConfirmed ? gain30dFull.total : 0,
            canViewStats,
            isConfirmed
        }
    };
}

function fmtOrdinal(n) {
    const v = Math.abs(Math.floor(n));
    const mod100 = v % 100;
    if (mod100 >= 11 && mod100 <= 13) return `${v}th`;
    const mod10 = v % 10;
    if (mod10 === 1) return `${v}st`;
    if (mod10 === 2) return `${v}nd`;
    if (mod10 === 3) return `${v}rd`;
    return `${v}th`;
}

function attachTbsPercentiles(builtPairs) {
    // Rank ALL confirmed members with known total stats server-side, expose ONLY percentile rank (never raw TBS)
    const ranked = builtPairs
        .filter(p => p.internal.isConfirmed && p.internal.total > 0)
        .sort((a, b) => a.internal.total - b.internal.total);
    const n = ranked.length;
    if (n === 0) return;

    ranked.forEach((p, idx) => {
        const pct = n === 1 ? 100 : Math.max(1, Math.min(99, Math.round(((idx + 1) / n) * 100)));
        const topPct = Math.max(1, 100 - pct);
        p.publicRecord.tbsPercentile = pct;
        p.publicRecord.tbsPercentileLabel = pct >= 50 ? `Top ${topPct}% (${fmtOrdinal(pct)} pct)` : `${fmtOrdinal(pct)} pct`;
    });
}

function computeMedian(values) {
    if (!Array.isArray(values) || values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    if (sorted.length % 2 === 1) return Math.round(sorted[mid]);
    return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

/**
 * Build real 30-day faction growth & join/leave annotations from stored snapshots + membership news.
 */
function buildRealGrowthSeries(rosterMap, battleStats, membershipEvents = []) {
    const now = Date.now();
    const dates = [];
    for (let i = 29; i >= 0; i--) {
        dates.push(new Date(now - i * 86400000).toISOString().slice(0, 10));
    }

    const newsByDate = new Map();
    for (const ev of (membershipEvents || [])) {
        if (!dates.includes(ev.date)) continue;
        if (!newsByDate.has(ev.date)) newsByDate.set(ev.date, { joins: [], leaves: [] });
        const bucket = newsByDate.get(ev.date);
        if (ev.type === 'join') bucket.joins.push(ev.text);
        else if (ev.type === 'leave') bucket.leaves.push(ev.text);
    }

    // Track per-member daily latest snapshot on or before each date
    const memberIds = Array.from(rosterMap.keys()).map(id => String(id));
    const memberHistories = new Map();
    for (const sid of memberIds) {
        const bRec = battleStats[sid];
        if (!bRec) continue;
        const pts = [];
        for (const h of (bRec.history || [])) {
            if (h && Number(h.total || 0) > 0 && Number(h.timestamp || 0) > 0) {
                pts.push({ ts: Number(h.timestamp), date: new Date(Number(h.timestamp)).toISOString().slice(0, 10), total: Number(h.total) });
            }
        }
        if (bRec.stats && Number(bRec.stats.total || 0) > 0 && Number(bRec.lastUpdated || 0) > 0) {
            const ts = Number(bRec.lastUpdated);
            pts.push({ ts, date: new Date(ts).toISOString().slice(0, 10), total: Number(bRec.stats.total) });
        }
        if (pts.length > 0) {
            pts.sort((a, b) => a.ts - b.ts);
            memberHistories.set(sid, pts);
        }
    }

    const factionTotals = [];
    const dailyGains = [];
    const trackedCounts = [];
    const annotations = [];

    let prevTrackedCount = null;
    for (let idx = 0; idx < dates.length; idx++) {
        const dStr = dates[idx];
        const dayEndMs = Date.parse(`${dStr}T23:59:59.999Z`);
        const prevDayEndMs = dayEndMs - 86400000;

        let totalSum = 0;
        let gainSum = 0;
        let countOnDay = 0;

        for (const pts of memberHistories.values()) {
            // Only count member once their earliest snapshot exists (<= dayEndMs)
            if (pts[0].ts > dayEndMs) continue;
            let curSnap = null;
            let prevSnap = null;
            for (const p of pts) {
                if (p.ts <= dayEndMs) curSnap = p;
                if (p.ts <= prevDayEndMs) prevSnap = p;
            }
            if (curSnap) {
                totalSum += curSnap.total;
                countOnDay++;
                if (prevSnap && curSnap.total >= prevSnap.total) {
                    gainSum += (curSnap.total - prevSnap.total);
                }
            }
        }

        factionTotals.push(countOnDay > 0 ? totalSum : null);
        dailyGains.push(countOnDay > 0 ? gainSum : null);
        trackedCounts.push(countOnDay);

        const evBucket = newsByDate.get(dStr) || { joins: [], leaves: [] };
        const trackedDelta = (prevTrackedCount !== null && countOnDay !== prevTrackedCount) ? (countOnDay - prevTrackedCount) : 0;
        if (evBucket.joins.length > 0 || evBucket.leaves.length > 0 || trackedDelta !== 0) {
            annotations.push({
                date: dStr,
                index: idx,
                joins: evBucket.joins,
                leaves: evBucket.leaves,
                trackedDelta,
                trackedCount: countOnDay
            });
        }
        if (countOnDay > 0) prevTrackedCount = countOnDay;
    }

    return { dates, factionTotals, dailyGains, trackedCounts, annotations };
}

// ─────────────────────────────────────────────────────────────
// ENDPOINTS
// ─────────────────────────────────────────────────────────────

/**
 * GET /api/gym-tracker/me
 * Personal "My Training" telemetry — auto-loads cached data & refreshes own key cleanly.
 */
router.get('/me', async (req, res) => {
    try {
        const targetFacId = resolveFaction(req);
        const opsKey = resolveOpsApiKey(req);
        const rosterBundle = await getUnifiedFactionRoster(targetFacId, opsKey);
        const { callerId, callerName, callerKey, accessLevel, isLeadership } = await resolveRequester(req, rosterBundle.rosterMap);

        if (!callerId) {
            return res.json({
                success: true,
                authenticated: false,
                linked: false,
                isLeadership: false,
                factionId: Number(targetFacId) || 52355,
                factionName: rosterBundle.factionName || 'Spider-Verse',
                message: 'Connect with your Limited Access Torn API key to track your private battle stats and training.'
            });
        }

        const hasKeyInVault = Boolean(callerKey);
        const forceRefresh = req.query.refresh === '1' || req.query.force === '1';
        const battleStats = readBattleStatsHistory();
        let bRec = battleStats[String(callerId)] || null;
        const cachedAgeMs = bRec?.lastBackgroundSync ? (Date.now() - bRec.lastBackgroundSync) : Infinity;

        // Refresh own key automatically if stale (>30s) or forced
        if (callerKey && (forceRefresh || cachedAgeMs > 30000) && typeof userKeys?.fetchUserBarsOrFull === 'function' && typeof global.applyConnectedMemberPollResult === 'function') {
            try {
                const liveRes = await userKeys.fetchUserBarsOrFull(callerKey, 'basic,profile,bars,cooldowns,perks,battlestats,personalstats,refills,gym');
                const mutated = global.applyConnectedMemberPollResult({ tornId: callerId, playerName: callerName }, liveRes, Date.now());
                if (mutated && typeof global.saveBattleStatsHistory === 'function') {
                    global.saveBattleStatsHistory();
                }
                bRec = readBattleStatsHistory()[String(callerId)] || bRec;
            } catch (_) {}
        }

        if (!bRec && !hasKeyInVault) {
            return res.json({
                success: true,
                authenticated: true,
                linked: false,
                isLeadership,
                playerId: callerId,
                playerName: callerName || rosterBundle.rosterMap.get(callerId)?.name || `Operative [${callerId}]`,
                privacyTier: getMemberPrivacyTier(callerId),
                factionId: Number(targetFacId) || 52355,
                factionName: rosterBundle.factionName || 'Spider-Verse'
            });
        }

        const rInfo = rosterBundle.rosterMap.get(callerId) || {};
        const perks = await tornKnowledge.fetchFactionPerks(callerKey || opsKey, targetFacId);
        const built = buildMemberRecord(callerId, bRec, rInfo, callerId, true, null, null, perks, '24h', rosterBundle.activeWar);
        const rec = built.publicRecord;

        // Auto-calculated personal gym multiplier from perks selection
        const gymMultiplier = parseGymPerksMultiplier(bRec?.perks || null);

        // Active gym info from Torn catalog
        const gymsCatalog = await fetchTornGymsCatalog(callerKey || opsKey);
        const activeGymId = bRec?.liveBars?.activeGym || null;
        const activeGymObj = (activeGymId && gymsCatalog?.[String(activeGymId)]) ? {
            id: Number(activeGymId),
            name: gymsCatalog[String(activeGymId)].name,
            stage: gymsCatalog[String(activeGymId)].stage,
            energyPerTrain: gymsCatalog[String(activeGymId)].energy,
            dots: {
                strength: Number((Number(gymsCatalog[String(activeGymId)].strength || 0) / 10).toFixed(1)),
                speed: Number((Number(gymsCatalog[String(activeGymId)].speed || 0) / 10).toFixed(1)),
                defense: Number((Number(gymsCatalog[String(activeGymId)].defense || 0) / 10).toFixed(1)),
                dexterity: Number((Number(gymsCatalog[String(activeGymId)].dexterity || 0) / 10).toFixed(1))
            }
        } : null;

        // Per-stat 50M soft cap progress (Vladar formula soft cap applies to EACH stat individually)
        const softCap50M = {};
        for (const k of ['strength', 'speed', 'defense', 'dexterity']) {
            const val = Number(rec.stats?.[k] || 0);
            softCap50M[k] = {
                current: val,
                target: 50_000_000,
                pct: Math.min(100, Number(((val / 50_000_000) * 100).toFixed(1))),
                reached: val >= 50_000_000
            };
        }

        // Native historical personalstats fallback when local snapshot history < 7d / 30d
        const psHist7d = (callerKey && rec.historyCount < 7) ? await fetchHistoricalPersonalStats(callerId, callerKey, 7) : null;
        const psNow = bRec?.personalStats || {};
        const verifiedXanax7d = (psHist7d && typeof psHist7d.xantaken === 'number' && typeof psNow.xantaken === 'number')
            ? Math.max(0, psNow.xantaken - psHist7d.xantaken)
            : (rec.energyByWindow['7d']?.xanaxInWindow ?? null);

        // Optional exact gym logs if caller linked a Full Access key (access_level >= 4)
        const effLevel = accessLevel || (callerKey ? await resolveKeyAccessLevel(callerKey) : null);
        let gymLogs = null;
        if (callerKey && effLevel && effLevel >= 4) {
            gymLogs = await fetchFullKeyGymLogs(callerId, callerKey);
        }

        // Build 30-day chart points aggregated cleanly per UTC date from caller snapshots
        const history = Array.isArray(bRec?.history) ? [...bRec.history].filter(h => (h.total || 0) > 0 && (h.timestamp || 0) > 0) : [];
        if (bRec?.stats?.total > 0 && bRec?.lastUpdated) {
            history.push({ timestamp: bRec.lastUpdated, ...bRec.stats });
        }
        history.sort((a, b) => a.timestamp - b.timestamp);

        const byDate = new Map();
        for (const h of history) {
            const dStr = new Date(h.timestamp).toISOString().slice(0, 10);
            byDate.set(dStr, h);
        }

        const nowMs = Date.now();
        const chartDates = [];
        const chartDailyGains = [];
        const chartByStat = { strength: [], speed: [], defense: [], dexterity: [] };
        let prevSnap = null;
        for (let i = 29; i >= 0; i--) {
            const dStr = new Date(nowMs - i * 86400000).toISOString().slice(0, 10);
            chartDates.push(dStr);
            const snap = byDate.get(dStr) || null;
            if (snap && prevSnap && snap.total >= prevSnap.total) {
                chartDailyGains.push(snap.total - prevSnap.total);
                chartByStat.strength.push(Math.max(0, Number(snap.strength || 0) - Number(prevSnap.strength || 0)));
                chartByStat.speed.push(Math.max(0, Number(snap.speed || 0) - Number(prevSnap.speed || 0)));
                chartByStat.defense.push(Math.max(0, Number(snap.defense || 0) - Number(prevSnap.defense || 0)));
                chartByStat.dexterity.push(Math.max(0, Number(snap.dexterity || 0) - Number(prevSnap.dexterity || 0)));
            } else {
                chartDailyGains.push(null);
                chartByStat.strength.push(null);
                chartByStat.speed.push(null);
                chartByStat.defense.push(null);
                chartByStat.dexterity.push(null);
            }
            if (snap) prevSnap = snap;
        }

        const drugCd = rec.drugCooldown || {};
        const nextXanaxAt = (drugCd.tracked && drugCd.active && drugCd.cooldownEndsAt) ? drugCd.cooldownEndsAt : null;

        res.json({
            success: true,
            authenticated: true,
            linked: hasKeyInVault || rec.verified,
            isLeadership,
            playerId: callerId,
            playerName: rec.playerName,
            level: rec.level,
            privacyTier: rec.privacy,
            keyAccessLevel: effLevel,
            lastSyncedAt: rec.lastSyncedAt,
            dataAgeSec: rec.dataAgeSec,
            stats: rec.stats,
            softCap50M,
            bars: {
                energy: rec.liveEnergy?.tracked ? { current: rec.liveEnergy.current, maximum: rec.liveEnergy.maximum, fulltimeSeconds: rec.liveEnergy.fulltimeSeconds, refillUsed: rec.liveEnergy.refillUsed } : null,
                happy: bRec?.liveBars?.happyCurrent != null ? { current: bRec.liveBars.happyCurrent, maximum: bRec.liveBars.happyMax } : null,
                life: bRec?.liveBars?.lifeCurrent != null ? { current: bRec.liveBars.lifeCurrent, maximum: bRec.liveBars.lifeMax } : null
            },
            cooldowns: {
                drugSec: drugCd.tracked ? drugCd.remainingSec : null,
                drugReady: drugCd.tracked ? !drugCd.active : null,
                nextXanaxAt,
                xanaxTakenTodayTct: rec.xanax?.takenTodayTct ?? null,
                xanax7d: verifiedXanax7d,
                boosterSec: rec.liveEnergy?.boosterCdSec ?? null,
                medicalSec: bRec?.liveBars?.medicalCooldownEndsAt
                    ? (bRec.liveBars.medicalCooldownEndsAt > nowMs ? Math.ceil((bRec.liveBars.medicalCooldownEndsAt - nowMs) / 1000) : 0)
                    : (bRec?.liveBars?.medicalCooldownSec ?? null)
            },
            gains: rec.gains,
            energyByWindow: rec.energyByWindow,
            gymLogs,
            gymMultiplier,
            activeGym: activeGymObj,
            targetBuild: rec.targetBuild || computeTargetBuildAdvice(rec.stats, memberGoals[String(callerId)]),
            chart30d: {
                dates: chartDates,
                dailyTotalGains: chartDailyGains,
                byStat: chartByStat,
                snapshotsAvailable: byDate.size
            }
        });
    } catch (err) {
        console.error('[GymTracker /me] Error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

/**
 * POST /api/gym-tracker/target-build
 * Persist caller's personal target build preset or custom weights + optional target total.
 */
router.post('/target-build', async (req, res) => {
    try {
        const targetFacId = resolveFaction(req);
        const rosterBundle = await getUnifiedFactionRoster(targetFacId, resolveOpsApiKey(req));
        const { callerId } = await resolveRequester(req, rosterBundle.rosterMap);
        if (!callerId) {
            return res.status(401).json({ success: false, error: 'Sign in with your Torn API key to save a target build.' });
        }

        const preset = String(req.body?.preset || 'even');
        const ratios = req.body?.ratios || null;
        const targetTotal = Math.max(0, Number(req.body?.targetTotal || 0));
        const label = req.body?.label ? String(req.body.label).slice(0, 60) : null;

        memberGoals[String(callerId)] = {
            preset: TARGET_BUILD_PRESETS[preset] ? preset : 'custom',
            ratios: ratios || TARGET_BUILD_PRESETS[preset]?.ratios || TARGET_BUILD_PRESETS.even.ratios,
            targetTotal: targetTotal > 0 ? targetTotal : null,
            label,
            updatedAt: Date.now()
        };
        saveGoals();

        const bRec = readBattleStatsHistory()[String(callerId)] || {};
        const curStats = bRec.stats || { strength: 0, speed: 0, defense: 0, dexterity: 0, total: 0 };
        const advice = computeTargetBuildAdvice(curStats, memberGoals[String(callerId)]);

        res.json({ success: true, targetBuild: advice });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

/**
 * GET /api/gym-tracker/dashboard
 * Faction KPIs (key coverage, median + avg, active war, TCT reset), histogram & annotated growth chart.
 */
router.get('/dashboard', async (req, res) => {
    try {
        if (req.userSession && (!req.userSession.hasFactionApiAccess || String(req.userSession.factionId || '0') === '0')) {
            return res.status(403).json({
                success: false,
                factionApiDenied: true,
                hasFactionApiAccess: false,
                factionId: req.userSession.factionId || '0',
                factionName: req.userSession.factionName || 'Factionless',
                error: 'Faction API (AA) access required for Faction Gym Dashboard.'
            });
        }
        const targetFacId = resolveFaction(req);
        const opsKey = resolveOpsApiKey(req);
        const rosterBundle = await getUnifiedFactionRoster(targetFacId, opsKey);
        const { callerId, isLeadership } = await resolveRequester(req, rosterBundle.rosterMap);

        if (typeof global.pollConnectedXanaxAndCooldowns === 'function') {
            try {
                await Promise.race([
                    global.pollConnectedXanaxAndCooldowns({ maxAgeMs: 60000 }),
                    new Promise(resolve => setTimeout(resolve, 2500))
                ]);
            } catch (_) {}
        }

        const battleStats = readBattleStatsHistory();
        const perks = await tornKnowledge.fetchFactionPerks(opsKey, targetFacId);
        const factionName = rosterBundle.factionName || ((targetFacId === '52355' || !targetFacId) ? 'Spider-Verse' : 'Faction');

        const builtPairs = [];
        for (const [id, rInfo] of rosterBundle.rosterMap.entries()) {
            const bRec = battleStats[String(id)] || null;
            builtPairs.push(buildMemberRecord(id, bRec, rInfo, callerId, isLeadership, null, null, perks, '7d', rosterBundle.activeWar));
        }
        attachTbsPercentiles(builtPairs);

        const memberList = builtPairs.map(p => p.publicRecord);
        const linkedCount = builtPairs.filter(p => p.publicRecord.hasApiKey).length;
        const confirmedCount = builtPairs.filter(p => p.internal.isConfirmed).length;

        // Visible TBS totals + median (respects caller visibility for raw TBS metrics)
        const viewableTotals = builtPairs.filter(p => p.internal.canViewStats && p.internal.total > 0).map(p => p.internal.total);
        const totalTBS = viewableTotals.reduce((a, b) => a + b, 0);
        const avgTBS = viewableTotals.length > 0 ? Math.round(totalTBS / viewableTotals.length) : 0;
        const medianTBS = computeMedian(viewableTotals);

        // Gains aggregates (Gains-only members still contribute gains!)
        const gains24hArr = builtPairs.filter(p => p.internal.isConfirmed).map(p => Math.max(0, p.internal.gain24hTotal));
        const gains7dArr = builtPairs.filter(p => p.internal.isConfirmed).map(p => Math.max(0, p.internal.gain7dTotal));
        const gains30dArr = builtPairs.filter(p => p.internal.isConfirmed).map(p => Math.max(0, p.internal.gain30dTotal));

        const totalGains24h = gains24hArr.reduce((a, b) => a + b, 0);
        const totalGains7d = gains7dArr.reduce((a, b) => a + b, 0);
        const totalGains30d = gains30dArr.reduce((a, b) => a + b, 0);
        const avgGain24h = gains24hArr.length > 0 ? Math.round(totalGains24h / gains24hArr.length) : 0;
        const medianGain24h = computeMedian(gains24hArr);
        const avgGain7d = gains7dArr.length > 0 ? Math.round(totalGains7d / gains7dArr.length) : 0;
        const medianGain7d = computeMedian(gains7dArr);

        // Stat-bracket histogram (Privacy safe: only counts visible members in buckets, tallies hidden separately)
        const brackets = [
            { key: '<10M', label: '< 10M', count: 0 },
            { key: '10M-50M', label: '10M – 50M', count: 0 },
            { key: '50M-250M', label: '50M – 250M', count: 0 },
            { key: '250M-1B', label: '250M – 1B', count: 0 },
            { key: '1B-5B', label: '1B – 5B', count: 0 },
            { key: '5B+', label: '5B+', count: 0 }
        ];
        let maskedByPrivacyCount = 0;
        let unlinkedCount = 0;
        for (const m of memberList) {
            if (!m.verified) {
                unlinkedCount++;
            } else if (m.stats?.masked) {
                maskedByPrivacyCount++;
            } else {
                const b = brackets.find(x => x.key === m.statBracket);
                if (b) b.count++;
            }
        }

        const membershipEvents = await fetchMembershipNews(targetFacId, opsKey);
        const growthChart = buildRealGrowthSeries(rosterBundle.rosterMap, battleStats, membershipEvents);

        // Transition any expired active contests honestly (never auto-extend!)
        const nowMs = Date.now();
        let compChanged = false;
        for (const c of competitions) {
            if (c.status === 'active' && Number(c.endTime || 0) <= nowMs) {
                c.status = 'completed';
                compChanged = true;
            }
        }
        if (compChanged) saveCompetitions();
        const activeContests = competitions.filter(c => c.status === 'active');

        const needsAttentionList = memberList.filter(m => m.category === 'needs_attention');
        const exemptList = memberList.filter(m => m.category === 'exempt');

        res.json({
            success: true,
            isLeadership,
            callerId: callerId || null,
            factionId: Number(targetFacId) || 52355,
            factionName,
            lastUpdated: nowMs,
            activeWar: rosterBundle.activeWar,
            upcomingWar: rosterBundle.upcomingWar,
            kpis: {
                linkedMembersCount: linkedCount,
                confirmedMembersCount: confirmedCount,
                totalMembersCount: memberList.length,
                keyCoverageLabel: `${linkedCount}/${memberList.length} linked`,
                totalBattleStats: totalTBS,
                averageBattleStats: avgTBS,
                medianBattleStats: medianTBS,
                totalGains24h,
                avgGain24h,
                medianGain24h,
                totalGains7d,
                avgGain7d,
                medianGain7d,
                totalGains30d,
                needsAttentionCount: needsAttentionList.length,
                exemptCount: exemptList.length
            },
            steadfast: {
                strengthBonusPct: Number(perks.strengthGymBonus || 0),
                speedBonusPct: Number(perks.speedGymBonus || 0),
                defenseBonusPct: Number(perks.defenseGymBonus || 0),
                dexterityBonusPct: Number(perks.dexterityGymBonus || 0)
            },
            statBracketHistogram: {
                buckets: brackets,
                maskedByPrivacyCount,
                unlinkedCount
            },
            growthChart,
            activeContests: isLeadership ? activeContests : [],
            needsAttention: needsAttentionList.map(s => ({
                id: s.playerId,
                name: s.playerName,
                reasons: s.needsAttention.reasons,
                lastAction: s.lastActionTimestamp,
                lastSyncedAt: s.lastSyncedAt
            })),
            exempts: exemptList.map(e => ({
                id: e.playerId,
                name: e.playerName,
                reason: e.exempt.reason,
                state: e.status?.state || 'Exempt',
                lastAction: e.lastActionTimestamp
            }))
        });
    } catch (err) {
        console.error('[GymTracker] Dashboard Error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

/**
 * GET /api/gym-tracker/roster
 */
router.get('/roster', async (req, res) => {
    try {
        if (req.userSession && (!req.userSession.hasFactionApiAccess || String(req.userSession.factionId || '0') === '0')) {
            return res.status(403).json({
                success: false,
                factionApiDenied: true,
                hasFactionApiAccess: false,
                factionId: req.userSession.factionId || '0',
                factionName: req.userSession.factionName || 'Factionless',
                error: 'Faction API (AA) access required for Faction Roster.'
            });
        }
        const targetFacId = resolveFaction(req);
        const opsKey = resolveOpsApiKey(req);
        const rosterBundle = await getUnifiedFactionRoster(targetFacId, opsKey);
        const { callerId, isLeadership } = await resolveRequester(req, rosterBundle.rosterMap);
        const timeframe = req.query.timeframe || '7d';
        const forceRefresh = req.query.refresh === '1' || req.query.force === '1';

        if (typeof global.pollConnectedXanaxAndCooldowns === 'function') {
            try {
                await Promise.race([
                    global.pollConnectedXanaxAndCooldowns({ maxAgeMs: forceRefresh ? 0 : 45000, force: forceRefresh }),
                    new Promise(resolve => setTimeout(resolve, 3500))
                ]);
            } catch (_) {}
        }

        const battleStats = readBattleStatsHistory();
        const perks = await tornKnowledge.fetchFactionPerks(opsKey, targetFacId);

        const builtPairs = [];
        for (const [id, rInfo] of rosterBundle.rosterMap.entries()) {
            const bRec = battleStats[String(id)] || null;
            builtPairs.push(buildMemberRecord(id, bRec, rInfo, callerId, isLeadership, null, null, perks, timeframe, rosterBundle.activeWar));
        }
        attachTbsPercentiles(builtPairs);

        const members = builtPairs.map(p => p.publicRecord);
        members.sort((a, b) => {
            if (timeframe === 'stats') {
                const ta = typeof a.stats.total === 'number' ? a.stats.total : (a.tbsPercentile || -1);
                const tb = typeof b.stats.total === 'number' ? b.stats.total : (b.tbsPercentile || -1);
                return tb - ta;
            }
            const gKey = timeframe === '24h' ? 'gain24h' : (timeframe === '30d' ? 'gain30d' : 'gain7d');
            return Number(b.gains[gKey]?.total ?? -1) - Number(a.gains[gKey]?.total ?? -1);
        });

        res.json({
            success: true,
            isLeadership,
            timeframe,
            members,
            totalMembers: members.length,
            linkedCount: members.filter(m => m.hasApiKey).length
        });
    } catch (err) {
        console.error('[GymTracker] Roster Error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

/**
 * GET /api/gym-tracker/member/:playerId
 * Strictly enforces privacy: masked members do NOT expose raw stats, pct, or 30d stat timelines.
 */
router.get('/member/:playerId', async (req, res) => {
    try {
        const pId = Number(req.params.playerId);
        if (!pId) return res.status(400).json({ success: false, error: 'Invalid player ID' });

        const targetFacId = resolveFaction(req);
        const opsKey = resolveOpsApiKey(req);
        const rosterBundle = await getUnifiedFactionRoster(targetFacId, opsKey);
        const { callerId, isLeadership } = await resolveRequester(req, rosterBundle.rosterMap);

        if (typeof global.refreshConnectedMemberBars === 'function') {
            try {
                await Promise.race([
                    global.refreshConnectedMemberBars(pId, 15000),
                    new Promise(resolve => setTimeout(resolve, 2000))
                ]);
            } catch (_) {}
        }

        const battleStats = readBattleStatsHistory();
        const perks = await tornKnowledge.fetchFactionPerks(opsKey, targetFacId);
        const rInfo = rosterBundle.rosterMap.get(pId) || {};
        const bRec = battleStats[String(pId)] || { playerName: rInfo.name || `Player [${pId}]`, history: [] };

        const builtPairs = [];
        for (const [id, info] of rosterBundle.rosterMap.entries()) {
            builtPairs.push(buildMemberRecord(id, battleStats[String(id)] || null, info, callerId, isLeadership, null, null, perks, '7d', rosterBundle.activeWar));
        }
        attachTbsPercentiles(builtPairs);
        const match = builtPairs.find(p => p.publicRecord.playerId === pId) || buildMemberRecord(pId, bRec, rInfo, callerId, isLeadership, null, null, perks, '7d', rosterBundle.activeWar);
        const member = match.publicRecord;
        const canViewStats = !member.stats?.masked;

        const history = Array.isArray(bRec.history) ? [...bRec.history].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)) : [];
        const timeline30d = history.slice(0, 30).map((h, i) => {
            const next = history[i + 1] || h;
            const dObj = computeDelta(h, next);
            const daysSpan = (h.timestamp && next.timestamp && h.timestamp > next.timestamp)
                ? Math.max(0.25, Math.min(7, (h.timestamp - next.timestamp) / 86400000))
                : 1;
            const xDelta = (typeof h.xantaken === 'number' && typeof next.xantaken === 'number') ? Math.max(0, h.xantaken - next.xantaken) : null;
            const rDelta = (typeof h.refills === 'number' && typeof next.refills === 'number') ? Math.max(0, h.refills - next.refills) : 0;
            const cDelta = (typeof h.energydrinkused === 'number' && typeof next.energydrinkused === 'number') ? Math.max(0, h.energydrinkused - next.energydrinkused) : 0;
            const est = estimateWindowEnergy(dObj, h, next, perks, Math.max(1, daysSpan), xDelta, rDelta, cDelta, Math.max(1, daysSpan));
            return {
                date: new Date(h.timestamp).toISOString().split('T')[0],
                timestamp: h.timestamp,
                strength: canViewStats ? h.strength : null,
                speed: canViewStats ? h.speed : null,
                defense: canViewStats ? h.defense : null,
                dexterity: canViewStats ? h.dexterity : null,
                total: canViewStats ? h.total : null,
                gain: dObj.total > 0 ? dObj.total : 0,
                energySpentEst: est.energySpentEst
            };
        });

        const softCap50M = canViewStats ? {
            strength: { current: Number(member.stats.strength || 0), pct: Math.min(100, Number((((member.stats.strength || 0) / 50_000_000) * 100).toFixed(1))) },
            speed: { current: Number(member.stats.speed || 0), pct: Math.min(100, Number((((member.stats.speed || 0) / 50_000_000) * 100).toFixed(1))) },
            defense: { current: Number(member.stats.defense || 0), pct: Math.min(100, Number((((member.stats.defense || 0) / 50_000_000) * 100).toFixed(1))) },
            dexterity: { current: Number(member.stats.dexterity || 0), pct: Math.min(100, Number((((member.stats.dexterity || 0) / 50_000_000) * 100).toFixed(1))) }
        } : null;

        res.json({
            success: true,
            member,
            softCap50M,
            timeline30d
        });
    } catch (err) {
        console.error('[GymTracker] Member Error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

/**
 * GET & POST /api/gym-tracker/privacy
 */
router.get('/privacy', async (req, res) => {
    const { callerId } = await resolveRequester(req);
    const pId = callerId || 0;
    const tier = pId ? getMemberPrivacyTier(pId) : 'gains_only';
    res.json({ success: true, playerId: pId, tier });
});

router.post('/privacy', async (req, res) => {
    try {
        const targetFacId = resolveFaction(req);
        const rosterBundle = await getUnifiedFactionRoster(targetFacId, resolveOpsApiKey(req));
        const { callerId, isLeadership } = await resolveRequester(req, rosterBundle.rosterMap);
        if (!callerId) {
            return res.status(401).json({ success: false, error: 'Sign in with your Torn API key before changing privacy settings.' });
        }

        let targetId = Number(req.body?.playerId || callerId);
        if (targetId !== callerId && !isLeadership) targetId = callerId;

        const tier = req.body?.tier;
        if (!['full', 'gains_only', 'leadership_only'].includes(tier)) {
            return res.status(400).json({ success: false, error: 'Privacy tier must be full, gains_only, or leadership_only.' });
        }

        privacyPrefs[String(targetId)] = tier;
        savePrivacyPrefs();
        res.json({ success: true, playerId: targetId, tier, message: `Privacy tier updated to ${tier}.` });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

/**
 * DELETE /api/gym-tracker/my-data
 * Purges caller's gym snapshots, target build, privacy pref, and unlinks their encrypted Torn API key.
 */
router.delete('/my-data', async (req, res) => {
    try {
        const targetFacId = resolveFaction(req);
        const rosterBundle = await getUnifiedFactionRoster(targetFacId, resolveOpsApiKey(req));
        const { callerId } = await resolveRequester(req, rosterBundle.rosterMap);
        if (!callerId) {
            return res.status(401).json({ success: false, error: 'Authentication required to delete your stored data.' });
        }

        const keyStr = String(callerId);
        const removedSnapshots = typeof global.deleteMemberBattleStats === 'function'
            ? global.deleteMemberBattleStats(callerId)
            : false;

        delete privacyPrefs[keyStr];
        savePrivacyPrefs();

        delete memberGoals[keyStr];
        saveGoals();

        let keyUnlinked = false;
        if (userKeys) {
            if (typeof userKeys.unlinkUserApiKeyByTornId === 'function' && userKeys.unlinkUserApiKeyByTornId(callerId)) {
                keyUnlinked = true;
            }
            if (req.userSession?.discordId && typeof userKeys.unlinkUserApiKey === 'function' && userKeys.unlinkUserApiKey(req.userSession.discordId)) {
                keyUnlinked = true;
            }
        }

        res.json({
            success: true,
            deletedPlayerId: callerId,
            removedSnapshots,
            keyUnlinked,
            message: 'Your gym history snapshots, target build, preferences, and stored API key have been permanently deleted.'
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

/**
 * Competitions (Leader-only active card on Faction Roster; only active contests returned)
 */
router.get('/competitions', async (req, res) => {
    try {
        const targetFacId = resolveFaction(req);
        const opsKey = resolveOpsApiKey(req);
        const rosterBundle = await getUnifiedFactionRoster(targetFacId, opsKey);
        const { callerId, isLeadership } = await resolveRequester(req, rosterBundle.rosterMap);
        const battleStats = readBattleStatsHistory();
        const nowMs = Date.now();

        let dirty = false;
        for (const c of competitions) {
            if (c.status === 'active' && Number(c.endTime || 0) <= nowMs) {
                c.status = 'completed';
                dirty = true;
            }
        }
        if (dirty) saveCompetitions();

        const activeOnly = competitions.filter(c => c.status === 'active');
        const enriched = activeOnly.map(c => {
            const leaderboard = [];
            for (const [id, rInfo] of rosterBundle.rosterMap.entries()) {
                const rec = battleStats[String(id)] || {};
                const pId = Number(id);
                const privacy = getMemberPrivacyTier(pId);
                const canView = canCallerViewMemberStats(privacy, pId === callerId, isLeadership);
                const curStats = rec.stats || rec.history?.[0] || {};
                const baseSnapshot = getBaselineSnapshot(rec.history, c.startTime);

                if (c.targetType === 'pct_gain' && !canView) continue;

                let score = 0;
                let scoreFormatted = '0';
                if (c.targetType === 'stat_gain' && c.targetStat && canView) {
                    const cur = Number(curStats[c.targetStat] || 0);
                    const base = Number(baseSnapshot?.[c.targetStat] || cur);
                    score = Math.max(0, cur - base);
                    scoreFormatted = `+${score.toLocaleString()} ${c.targetStat.toUpperCase()}`;
                } else if (c.targetType === 'total_gain') {
                    const cur = Number(curStats.total || 0);
                    const base = Number(baseSnapshot?.total || cur);
                    score = Math.max(0, cur - base);
                    scoreFormatted = `+${score.toLocaleString()} TBS`;
                } else if (c.targetType === 'pct_gain' && canView) {
                    const cur = Number(curStats.total || 0);
                    const base = Number(baseSnapshot?.total || cur);
                    score = base > 0 ? Number((((cur - base) / base) * 100).toFixed(2)) : 0;
                    scoreFormatted = `+${score}%`;
                } else if (c.targetType === 'energy_spent') {
                    const cur = Number(curStats.total || 0);
                    const base = Number(baseSnapshot?.total || cur);
                    const gainObj = { total: Math.max(0, cur - base) };
                    const est = cur > 0 ? estimateWindowEnergy(gainObj, curStats, baseSnapshot, {}, Math.max(1, (nowMs - c.startTime) / 86400000), null) : { energySpentEst: 0 };
                    score = est.energySpentEst;
                    scoreFormatted = `~${score.toLocaleString()}e Est.`;
                } else {
                    continue;
                }

                leaderboard.push({
                    rank: 0,
                    playerId: pId,
                    playerName: rInfo.name || rec.playerName || `Player [${pId}]`,
                    score,
                    scoreFormatted,
                    progressPct: 0
                });
            }

            leaderboard.sort((a, b) => b.score - a.score);
            const topScore = leaderboard[0]?.score || 1;
            leaderboard.forEach((item, index) => {
                item.rank = index + 1;
                item.progressPct = topScore > 0 ? Math.min(100, Math.round((item.score / topScore) * 100)) : 0;
            });

            return { ...c, leaderboard };
        });

        res.json({ success: true, isLeadership, competitions: isLeadership ? enriched : [] });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

router.post('/competitions', async (req, res) => {
    try {
        const targetFacId = resolveFaction(req);
        const rosterBundle = await getUnifiedFactionRoster(targetFacId, resolveOpsApiKey(req));
        const { callerId, callerName, isLeadership } = await resolveRequester(req, rosterBundle.rosterMap);
        if (!isLeadership) {
            return res.status(403).json({ success: false, error: 'Only faction leadership can create competitions.' });
        }

        const { title, description, targetType, targetStat, durationDays, prizePool } = req.body || {};
        if (!title || typeof title !== 'string' || title.trim().length < 3) {
            return res.status(400).json({ success: false, error: 'Contest title must be at least 3 characters.' });
        }
        if (!targetType) {
            return res.status(400).json({ success: false, error: 'targetType is required.' });
        }

        const rawPool = parseInt(String(prizePool || '0').replace(/[^0-9]/g, ''), 10) || 0;
        const cappedPool = Math.min(10_000_000_000, Math.max(0, rawPool));
        const now = Date.now();
        const days = Math.min(30, Math.max(1, Number(durationDays || 7)));
        const newContest = {
            id: `contest-${now}`,
            title: title.trim(),
            description: description?.trim() || 'Faction Gym Contest',
            targetType,
            targetStat: targetStat || null,
            startTime: now,
            endTime: now + days * 86400000,
            prizePool: cappedPool,
            prizeDescription: `$${cappedPool.toLocaleString()} Prize Pool`,
            creatorId: callerId,
            creatorName: callerName || 'Faction Leadership',
            status: 'active'
        };

        competitions.unshift(newContest);
        saveCompetitions();
        res.json({ success: true, competition: newContest });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

router.post('/competitions/:id/cancel', async (req, res) => {
    try {
        const targetFacId = resolveFaction(req);
        const rosterBundle = await getUnifiedFactionRoster(targetFacId, resolveOpsApiKey(req));
        const { callerId, isLeadership, isOwner } = await resolveRequester(req, rosterBundle.rosterMap);
        const contest = competitions.find(c => c.id === req.params.id);
        if (!contest) return res.status(404).json({ success: false, error: 'Competition not found.' });

        const isCreator = callerId && Number(contest.creatorId) === Number(callerId);
        if (!isLeadership && !isOwner && !isCreator) {
            return res.status(403).json({ success: false, error: 'Only leadership or the contest creator can cancel this competition.' });
        }

        competitions = competitions.filter(c => c.id !== req.params.id);
        saveCompetitions();
        res.json({ success: true, message: `Competition "${contest.title}" cancelled.` });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

/**
 * GET /api/gym-tracker/war-readiness
 * Fair Fight Target Matcher with verified Torn Wiki BSs & FF = min(3.0, 1 + 8/3 * Def_BS / Atk_BS)
 * Strictly respects privacy tiers (masked members excluded rather than leaked via inverse math).
 */
router.get('/war-readiness', async (req, res) => {
    try {
        if (req.userSession && (!req.userSession.hasFactionApiAccess || String(req.userSession.factionId || '0') === '0')) {
            return res.status(403).json({
                success: false,
                factionApiDenied: true,
                hasFactionApiAccess: false,
                factionId: req.userSession.factionId || '0',
                factionName: req.userSession.factionName || 'Factionless',
                error: 'Faction API (AA) access required for War Readiness.'
            });
        }
        const targetFacId = resolveFaction(req);
        const opsKey = resolveOpsApiKey(req);
        const rosterBundle = await getUnifiedFactionRoster(targetFacId, opsKey);
        const { callerId, isLeadership } = await resolveRequester(req, rosterBundle.rosterMap);
        const battleStats = readBattleStatsHistory();

        const targetPlayerId = Number(req.query.targetPlayerId || 0);
        let enemyTargetStats = Number(req.query.targetStats || 0);
        let enemyStr = Number(req.query.targetStr || 0);
        let enemySpd = Number(req.query.targetSpd || 0);
        let enemyDef = Number(req.query.targetDef || 0);
        let enemyDex = Number(req.query.targetDex || 0);
        let enemySource = null;
        let foundSpy = true;

        if (targetPlayerId > 0) {
            const spyDb = typeof global.getSpyDatabase === 'function' ? (global.getSpyDatabase() || {}) : {};
            const spyRec = spyDb[String(targetPlayerId)] || null;
            if (spyRec && (spyRec.total > 0 || spyRec.strength > 0)) {
                enemyTargetStats = Number(spyRec.total || (Number(spyRec.strength || 0) + Number(spyRec.speed || 0) + Number(spyRec.defense || 0) + Number(spyRec.dexterity || 0)));
                enemyStr = Number(spyRec.strength || 0);
                enemySpd = Number(spyRec.speed || 0);
                enemyDef = Number(spyRec.defense || 0);
                enemyDex = Number(spyRec.dexterity || 0);
                enemySource = {
                    type: spyRec.source === 'ffscouter' ? 'ffscouter' : 'spy_db',
                    label: spyRec.source === 'ffscouter'
                        ? `FFScouter Estimate (Player [${targetPlayerId}])`
                        : `Saved Spy Report (Player [${targetPlayerId}])`,
                    targetPlayerId,
                    timestamp: spyRec.timestamp || null
                };
            } else if (typeof global.getPlayerStatsFromFFScouter === 'function') {
                const ffRec = await global.getPlayerStatsFromFFScouter(targetPlayerId);
                if (ffRec && Number(ffRec.total || 0) > 0) {
                    enemyTargetStats = Number(ffRec.total);
                    enemySource = {
                        type: 'ffscouter',
                        label: `FFScouter Live Estimate (${ffRec.source || 'FFScouter'} — Player [${targetPlayerId}])`,
                        targetPlayerId,
                        timestamp: Date.now()
                    };
                } else {
                    foundSpy = false;
                    enemySource = {
                        type: 'unavailable',
                        label: `N/A — No spy or FFScouter estimate for [${targetPlayerId}]; enter enemy stats manually`,
                        targetPlayerId
                    };
                }
            } else {
                foundSpy = false;
                enemySource = {
                    type: 'unavailable',
                    label: `N/A — No spy record for [${targetPlayerId}]; enter enemy stats manually`,
                    targetPlayerId
                };
            }
        }

        if (!enemySource) {
            const hasManualSplit = (enemyStr > 0 || enemySpd > 0 || enemyDef > 0 || enemyDex > 0);
            if (hasManualSplit && enemyTargetStats <= 0) {
                enemyTargetStats = enemyStr + enemySpd + enemyDef + enemyDex;
            }
            if (enemyTargetStats <= 0) enemyTargetStats = 10_000_000;
            enemySource = {
                type: hasManualSplit ? 'manual_4stat' : 'manual_total',
                label: hasManualSplit ? 'Manual 4-Stat Entry (Exact Battle Score)' : 'Manual Total BS Entry (Assumes balanced 25/25/25/25 split)',
                targetPlayerId: null
            };
        }

        const defender = {
            total: enemyTargetStats,
            strength: enemyStr > 0 ? enemyStr : enemyTargetStats * 0.25,
            speed: enemySpd > 0 ? enemySpd : enemyTargetStats * 0.25,
            defense: enemyDef > 0 ? enemyDef : enemyTargetStats * 0.25,
            dexterity: enemyDex > 0 ? enemyDex : enemyTargetStats * 0.25
        };

        const attackers = [];
        let hiddenByPrivacyCount = 0;

        for (const [id, rInfo] of rosterBundle.rosterMap.entries()) {
            const pId = Number(id);
            const rec = battleStats[String(id)] || {};
            const curStats = rec.stats || rec.history?.[0] || { strength: 0, speed: 0, defense: 0, dexterity: 0, total: 0 };
            const total = Number(curStats.total || 0);
            if (total <= 0) continue;

            const privacy = getMemberPrivacyTier(pId);
            const canView = canCallerViewMemberStats(privacy, pId === callerId, isLeadership);
            if (!canView) {
                hiddenByPrivacyCount++;
                continue;
            }

            const str = Number(curStats.strength || 0);
            const spd = Number(curStats.speed || 0);
            const def = Number(curStats.defense || 0);
            const dex = Number(curStats.dexterity || 0);
            const archetype = determineArchetype(str, spd, def, dex, total);
            const matchEval = evaluateCombatMatchup({ total, strength: str, speed: spd, defense: def, dexterity: dex }, defender);

            attackers.push({
                playerId: pId,
                playerName: rInfo.name || rec.playerName || `Player [${pId}]`,
                level: rInfo.level || 1,
                totalStats: total,
                archetype,
                archetypeLabel: ARCHETYPE_LABELS[archetype] || archetype,
                fairFightMultiplier: matchEval.fairFightMultiplier,
                uncappedFairFight: matchEval.uncappedFairFight,
                tacticalRating: matchEval.tacticalRating,
                warnings: matchEval.warnings,
                advantages: matchEval.advantages,
                hasDefenseWall: matchEval.hasDefenseWall,
                hasDexEvasion: matchEval.hasDexEvasion
            });
        }

        // Prioritize 3.00x max respect with zero stat walls and not severely outmatched
        attackers.sort((a, b) => {
            const aDanger = a.warnings.length > 0 ? 1 : 0;
            const bDanger = b.warnings.length > 0 ? 1 : 0;
            if (aDanger !== bDanger) return aDanger - bDanger;
            if (b.fairFightMultiplier !== a.fairFightMultiplier) return b.fairFightMultiplier - a.fairFightMultiplier;
            return b.totalStats - a.totalStats;
        });

        res.json({
            success: true,
            foundSpy,
            targetQueried: enemyTargetStats,
            enemySource,
            hiddenByPrivacyCount,
            formulaNote: 'Torn Wiki FF = min(3.00, 1 + 8/3 × Defender_BS / Attacker_BS), where BS = √Str + √Spd + √Def + √Dex. 3.00x is maximum respect.',
            recommendedAttackers: attackers.slice(0, 20)
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

/**
 * Discord Sentinel integration for War Readiness (leader-only manual trigger + scheduled pre-war toggle)
 */
router.get('/war-alert-status', async (req, res) => {
    const { isLeadership } = await resolveRequester(req);
    const status = typeof global.getPreWarAlertStatus === 'function'
        ? global.getPreWarAlertStatus()
        : { enabled: false, channelConfigured: false };
    res.json({ success: true, isLeadership, ...status });
});

router.post('/war-alert', async (req, res) => {
    try {
        const targetFacId = resolveFaction(req);
        const rosterBundle = await getUnifiedFactionRoster(targetFacId, resolveOpsApiKey(req));
        const { callerName, isLeadership } = await resolveRequester(req, rosterBundle.rosterMap);
        if (!isLeadership) {
            return res.status(403).json({ success: false, error: 'Only faction leadership can dispatch or configure War Readiness Discord Sentinel alerts.' });
        }

        const action = String(req.body?.action || 'send_now');
        if (action === 'toggle_schedule') {
            if (typeof global.updatePreWarAlertSchedule !== 'function') {
                return res.status(500).json({ success: false, error: 'Pre-war scheduler unavailable.' });
            }
            const updated = global.updatePreWarAlertSchedule({ enabled: Boolean(req.body?.enabled) });
            return res.json({ success: true, ...updated });
        }

        if (typeof global.dispatchWarReadinessDiscordAlert !== 'function') {
            return res.status(500).json({ success: false, error: 'Discord Sentinel dispatcher unavailable.' });
        }
        const result = await global.dispatchWarReadinessDiscordAlert({
            factionId: targetFacId,
            targetEnergy: Number(req.body?.targetEnergy || 750),
            actorName: callerName || 'Leadership',
            refreshBars: Boolean(req.body?.refresh)
        });
        if (!result.success) {
            return res.status(400).json({ success: false, error: result.error || 'Failed to send Discord Sentinel alert.' });
        }
        res.json({ success: true, message: 'Pre-War Readiness alert dispatched via Discord Sentinel.' });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

module.exports = router;
