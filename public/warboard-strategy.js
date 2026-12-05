/* ══════════════════════════════════════════════════════════════════════════════
   FACTIONOS LIVE WARBOARD — PHASE 3: HIT SCORE, STRATEGY LAB, ORDERS & ALERTS
   Strict isolation: loaded only by public/index.html.
   ══════════════════════════════════════════════════════════════════════════════ */
(function () {
    'use strict';

    const DEFAULT_WEIGHTS = { ff: 38, avail: 28, unclaimed: 14, stealth: 12, winEase: 8 };
    const WEIGHTS_KEY = 'wb_hit_score_weights_v1';
    const ALERTS_PREF_KEY = 'wb_smart_alerts_prefs_v1';

    function esc(s) {
        return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }
    function fmtCompact(n) {
        const v = Number(n);
        if (!v || isNaN(v)) return '—';
        if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
        if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
        if (v >= 1e3) return `${(v / 1e3).toFixed(0)}K`;
        return String(Math.round(v));
    }
    function getAuthHeaders() {
        const h = { 'Content-Type': 'application/json' };
        const key = typeof window.getApiKey === 'function' ? window.getApiKey() : (localStorage.getItem('warboard_apikey') || '');
        const facId = typeof window.getMyCurrentFactionId === 'function' ? window.getMyCurrentFactionId() : '';
        if (key) h['x-api-key'] = key;
        if (facId) h['x-faction-id'] = facId;
        return h;
    }

    function getWeights() {
        if (window.wbState?.hitScoreWeights) return window.wbState.hitScoreWeights;
        try {
            const raw = JSON.parse(localStorage.getItem(WEIGHTS_KEY) || 'null');
            if (raw && typeof raw === 'object') {
                window.wbState.hitScoreWeights = { ...DEFAULT_WEIGHTS, ...raw };
                return window.wbState.hitScoreWeights;
            }
        } catch (_) {}
        window.wbState.hitScoreWeights = { ...DEFAULT_WEIGHTS };
        return window.wbState.hitScoreWeights;
    }

    function getPersonalStats() {
        const stored = Number(localStorage.getItem('warboard_my_stats') || 0);
        if (stored > 0) return stored;
        const friendlies = window.currentFriendlyData || [];
        const iamId = window.wbState?.iamId || window.currentUser?.playerId || '';
        const me = friendlies.find(f => String(f.id) === String(iamId))
            || friendlies.find(f => f.name && window.myName && f.name.toLowerCase() === String(window.myName).toLowerCase());
        if (me && typeof me.estStats === 'number' && me.estStats > 0) return me.estStats;
        return 50000000;
    }

    // Exact Fair Fight matching Torn / existing Warboard math
    function calcFF(targetStats, attackerStats) {
        const t = Number(targetStats);
        const a = Number(attackerStats || getPersonalStats());
        if (!t || !a || isNaN(t) || isNaN(a) || a <= 0) return null;
        return Math.min(3.0, Math.max(1.0, parseFloat((1 + (8 / 3) * (t / a)).toFixed(2))));
    }

    // ─── Transparent Composite Hit Score Engine (0..100) ──────────────────────
    window.wbComputeHitScore = function (enemy, attackerStatsOverride) {
        const w = getWeights();
        const totalW = Math.max(1, (w.ff || 0) + (w.avail || 0) + (w.unclaimed || 0) + (w.stealth || 0) + (w.winEase || 0));
        const myStats = Number(attackerStatsOverride || getPersonalStats());
        const tStats = typeof enemy.estStats === 'number' ? enemy.estStats : null;
        const ff = tStats ? calcFF(tStats, myStats) : 1.75;
        const now = Math.floor(Date.now() / 1000);

        // 1. FF proximity to 3.00x (peaks 2.85..3.00, penalizes unwinnable >1.4x stronger)
        let ffComp = 0.45;
        if (ff !== null) {
            if (ff >= 2.85) ffComp = 1.0;
            else if (ff >= 2.5) ffComp = 0.88;
            else if (ff >= 2.0) ffComp = 0.68;
            else if (ff >= 1.5) ffComp = 0.42;
            else ffComp = 0.18;
            if (tStats && myStats && tStats > myStats * 1.25) ffComp *= 0.45;
        }

        // 2. Availability component
        let availComp = 0.12;
        if (enemy.state === 'Okay') availComp = 1.0;
        else if (enemy.state === 'Hospital' && enemy.until) {
            const rem = enemy.until - now;
            if (rem <= 0) availComp = 0.96;
            else if (rem <= 60) availComp = 0.86;
            else if (rem <= 180) availComp = 0.64;
            else if (rem <= 420) availComp = 0.32;
            else availComp = 0.08;
        } else if (enemy.state === 'Abroad') availComp = 0.42;
        else if (enemy.state === 'Traveling') availComp = 0.22;

        // 3. Unclaimed component
        const unclaimedComp = enemy.claimedBy ? 0.0 : 1.0;

        // 4. Online stealth component (Offline = safer counter / no med-out race)
        const stealthComp = enemy.onlineStatus === 'Offline' ? 1.0 : (enemy.onlineStatus === 'Idle' ? 0.72 : 0.28);

        // 5. Win ease ratio
        let winEaseComp = 0.5;
        if (tStats && myStats) {
            const ratio = tStats / myStats;
            if (ratio <= 0.78) winEaseComp = 1.0;
            else if (ratio <= 0.98) winEaseComp = 0.85;
            else if (ratio <= 1.15) winEaseComp = 0.55;
            else winEaseComp = 0.12;
        }

        let raw = (
            (ffComp * (w.ff || 0)) +
            (availComp * (w.avail || 0)) +
            (unclaimedComp * (w.unclaimed || 0)) +
            (stealthComp * (w.stealth || 0)) +
            (winEaseComp * (w.winEase || 0))
        ) / totalW * 100;

        if (enemy.revivable === false) raw += 4;
        if (enemy.hasEarlyDischarge) raw -= 4;

        const score = Math.max(0, Math.min(100, Math.round(raw)));
        const tier = score >= 72 ? 'high' : (score >= 48 ? 'mid' : 'low');
        const tooltip = `Hit Score ${score}/100 | FF ${ff || '?'}x (${Math.round(ffComp * 100)}%) • Avail ${Math.round(availComp * 100)}% • ${enemy.claimedBy ? 'Claimed' : 'Unclaimed'} • ${enemy.onlineStatus || 'Offline'}`;
        return { score, tier, ff, tooltip, components: { ffComp, availComp, unclaimedComp, stealthComp, winEaseComp } };
    };

    // ─── Strategy Lab Controls State ─────────────────────────────────────────
    let assignMode = 'auto';
    let assignCopyText = '';
    let assignPairsCache = [];
    let ffCalcState = { atkStats: 50000000, defStats: 38000000, defLevel: 65, chainMult: 1.5, war2x: true, retal: false, abroad: false };

    function buildAssignments() {
        const friendlies = (window.currentFriendlyData || []).filter(f => typeof f.estStats === 'number' && f.estStats > 0);
        const enemies = window.currentEnemyData || [];
        const now = Math.floor(Date.now() / 1000);
        const candidates = enemies.filter(e => e.state === 'Okay' || (e.state === 'Hospital' && e.until && (e.until - now) <= 180));
        const poolFriendlies = friendlies.filter(f => f.onlineStatus === 'Online' || f.onlineStatus === 'Idle');
        const activeF = (poolFriendlies.length > 0 ? poolFriendlies : friendlies).slice(0, 18);

        if (activeF.length === 0 || candidates.length === 0) return [];

        if (assignMode === 'top') {
            activeF.sort((a, b) => (b.warAttacks || b.attacks || 0) - (a.warAttacks || a.attacks || 0));
        } else {
            activeF.sort((a, b) => (b.estStats || 0) - (a.estStats || 0));
        }

        const usedTargets = new Set();
        const pairs = [];
        if (assignMode === 'focus') {
            const threats = [...candidates].sort((a, b) => ((b.warAttacks || 0) * 2 + (b.score || 0)) - ((a.warAttacks || 0) * 2 + (a.score || 0))).slice(0, 5);
            activeF.slice(0, 10).forEach((f, idx) => {
                const t = threats[idx % threats.length];
                const ff = calcFF(t.estStats, f.estStats);
                pairs.push({ friendly: f, target: t, ff, reason: 'Focus-Fire Threat' });
            });
            return pairs;
        }

        for (const f of activeF.slice(0, 14)) {
            let best = null, bestScore = -1;
            for (const t of candidates) {
                if (usedTargets.has(t.id)) continue;
                const hs = window.wbComputeHitScore(t, f.estStats);
                if (hs.score > bestScore) { bestScore = hs.score; best = { target: t, ff: hs.ff, score: hs.score }; }
            }
            if (best) {
                usedTargets.add(best.target.id);
                pairs.push({ friendly: f, target: best.target, ff: best.ff, score: best.score, reason: best.target.state === 'Okay' ? 'Okay Now' : 'Hosp <3m' });
            }
        }
        return pairs;
    }

    function detectHospitalWaves(enemies) {
        const now = Math.floor(Date.now() / 1000);
        const upcoming = enemies
            .filter(e => (e.state === 'Hospital' && e.until && e.until > now && (e.until - now) <= 1800) || (e.landingTime && e.landingTime > now && (e.landingTime - now) <= 1800))
            .map(e => {
                const t = e.state === 'Hospital' ? e.until : e.landingTime;
                return { enemy: e, ts: t, offsetSec: Math.max(0, t - now), isFlying: e.state !== 'Hospital' };
            })
            .sort((a, b) => a.offsetSec - b.offsetSec);

        // Sliding 90s wave detector (>=3 exits)
        const waves = [];
        let i = 0;
        while (i < upcoming.length) {
            const start = upcoming[i].offsetSec;
            const cluster = upcoming.filter(x => x.offsetSec >= start && x.offsetSec <= start + 90);
            if (cluster.length >= 3) {
                const end = cluster[cluster.length - 1].offsetSec;
                waves.push({ startSec: start, endSec: end, count: cluster.length, items: cluster });
                i += cluster.length;
            } else {
                i++;
            }
        }
        return { upcoming, waves };
    }

    function renderStrategyLabHtml() {
        const root = document.getElementById('wb-strategy-lab-root');
        if (!root) return;
        const enemies = window.currentEnemyData || [];
        const friendlies = window.currentFriendlyData || [];
        const payload = window.currentWarboardData || {};
        const wi = payload.warInfo || {};
        const room = window.wbState.roomData || {};
        const weights = getWeights();

        // 1. Assignments
        assignPairsCache = buildAssignments();
        assignCopyText = assignPairsCache.map(p => `🎯 ${p.friendly.name} -> ${p.target.name} [${p.target.id}] (${p.target.state}${p.ff ? `, FF ${p.ff}x` : ''})`).join('\n');

        // 2. "I am" My Best Targets (100% Automatic Stats)
        const iamId = window.wbState.iamId || friendlies[0]?.id || '';
        const selectedMe = friendlies.find(f => String(f.id) === String(iamId)) || friendlies[0] || null;
        const myPersonalStats = Number(selectedMe?.estStats || getPersonalStats());
        const allScoredForMe = enemies.map(e => ({ enemy: e, hs: window.wbComputeHitScore(e, myPersonalStats) }));
        const myTargets = [...allScoredForMe].sort((a, b) => b.hs.score - a.hs.score).slice(0, 10);

        // Automatic Hit Score Readiness & FF Matchup Distribution
        const highPriorityCnt = allScoredForMe.filter(x => x.hs.score >= 72).length;
        const midPriorityCnt = allScoredForMe.filter(x => x.hs.score >= 48 && x.hs.score < 72).length;
        const unclaimedOkayCnt = enemies.filter(e => e.state === 'Okay' && !e.claimedBy).length;
        const reviveRestrictedCnt = enemies.filter(e => e.revivable === false).length;
        const primeFFCnt = allScoredForMe.filter(x => (x.hs.ff || 0) >= 2.75).length;
        const solidFFCnt = allScoredForMe.filter(x => (x.hs.ff || 0) >= 2.25 && (x.hs.ff || 0) < 2.75).length;
        const lowFFCnt = allScoredForMe.filter(x => (x.hs.ff || 0) >= 1.5 && (x.hs.ff || 0) < 2.25).length;
        const assistHeavyCnt = Math.max(0, allScoredForMe.length - primeFFCnt - solidFFCnt - lowFFCnt);

        // 3. Swimlane + Waves
        const { upcoming, waves } = detectHospitalWaves(enemies);

        // 4. Chain & Bonus Hit Planner
        const cHits = Number(wi.myFaction?.chain || 0);
        const cTimeout = Number(wi.myFaction?.chainTimeout || 0);
        const bonusTiers = [
            { at: 10, bonus: 10 }, { at: 25, bonus: 25 }, { at: 50, bonus: 50 }, { at: 100, bonus: 100 },
            { at: 250, bonus: 250 }, { at: 500, bonus: 500 }, { at: 1000, bonus: 1000 },
            { at: 2500, bonus: 2500 }, { at: 5000, bonus: 5000 }, { at: 10000, bonus: 10000 }
        ];
        const nextTier = bonusTiers.find(t => t.at > cHits) || bonusTiers[bonusTiers.length - 1];
        const hitsNeeded = Math.max(0, nextTier.at - cHits);

        // 5. Power-Hour Planner from Presence
        const oursP = room.presence?.ours || [];
        const theirsP = room.presence?.theirs || [];
        const pushWindows = [];
        for (let h = 0; h < 24; h++) {
            const oPct = oursP[h]?.avgOnlinePct || 0;
            const tPct = theirsP[h]?.avgOnlinePct || 0;
            pushWindows.push({ hour: h, oPct, tPct, edge: oPct - tPct });
        }
        const topWindows = [...pushWindows].sort((a, b) => b.edge - a.edge).slice(0, 3);

        // 6. Fair Fight & Respect Calc math
        const calcEffFF = calcFF(ffCalcState.defStats, ffCalcState.atkStats) || 1.0;
        const baseRes = 1 + (Math.min(100, Math.max(1, ffCalcState.defLevel)) / 100) * 1.1;
        const mult = calcEffFF * (ffCalcState.chainMult || 1) * (ffCalcState.war2x ? 2.0 : 1.0) * (ffCalcState.retal ? 1.5 : 1.0) * (ffCalcState.abroad ? 1.25 : 1.0);
        const calcRespect = Number((baseRes * mult).toFixed(2));

        const stratHtml = `
            <!-- Slot for Phase 5: 3AM Command Extras -->
            <div id="wb-extras-section"></div>

            <!-- Module 1 & 2: Target Assignment Planner + Hit Score Weight Tuner -->
            <div class="wb-grid-2">
                <div class="wb-card accent-friendly" data-card-id="strat-assignments">
                    <div class="wb-card-header">
                        <div class="wb-card-head-left">
                            <span class="wb-card-icon">🎯</span>
                            <div class="wb-card-title-wrap">
                                <div class="wb-card-title">Target Assignment Planner</div>
                                <div class="wb-card-sub">Pairs online friendlies with optimal 2.5–3.0x FF open targets</div>
                            </div>
                        </div>
                        <select class="wb-select" onchange="window.wbSetAssignMode(this.value)">
                            <option value="auto" ${assignMode === 'auto' ? 'selected' : ''}>Auto-Balance FF</option>
                            <option value="focus" ${assignMode === 'focus' ? 'selected' : ''}>Focus-Fire Top Threats</option>
                            <option value="top" ${assignMode === 'top' ? 'selected' : ''}>Top Hitters First</option>
                        </select>
                    </div>
                    <div class="wb-card-body">
                        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
                            <button type="button" class="wb-btn primary" onclick="window.wbCopyAssignments()">📋 Copy Discord Pings</button>
                            <button type="button" class="wb-btn good" onclick="window.wbClaimAllAssigned()">🎯 Claim Assigned</button>
                        </div>
                        <div class="scrollable" style="max-height:240px;display:flex;flex-direction:column;gap:6px;">
                            ${assignPairsCache.length === 0
                                ? '<div class="wb-empty-state">Need enemy Okay/&lt;3m targets and member stats to auto-assign.</div>'
                                : assignPairsCache.map(p => `
                                    <div class="wb-order-item" style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                                        <div>
                                            <strong style="color:var(--wb-friendly);">${esc(p.friendly.name)}</strong> →
                                            <button type="button" class="wb-enemy-link" onclick="inspectTarget('${p.target.id}', '${esc(p.target.name).replace(/'/g, "\\'")}')">${esc(p.target.name)}</button>
                                            <span class="ff-pill ${(p.ff || 0) >= 2.5 ? 'optimal' : ''}">FF ${p.ff || '?'}x</span>
                                        </div>
                                        <span class="wb-badge neutral">${esc(p.reason)}</span>
                                    </div>
                                `).join('')
                            }
                        </div>
                    </div>
                </div>

                <div class="wb-card accent-caution" data-card-id="strat-weights">
                    <div class="wb-card-header">
                        <div class="wb-card-head-left">
                            <span class="wb-card-icon">⚡</span>
                            <div class="wb-card-title-wrap">
                                <div class="wb-card-title">Automatic Hit Score Readiness</div>
                                <div class="wb-card-sub">Auto-weighted by Fair Fight (${weights.ff}%), Availability (${weights.avail}%), Unclaimed (${weights.unclaimed}%), Stealth (${weights.stealth}%)</div>
                            </div>
                        </div>
                    </div>
                    <div class="wb-card-body" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:0.76rem;">
                        <div style="background:var(--bg-elevated);padding:10px;border-radius:6px;"><div style="color:var(--text-tertiary);font-size:0.69rem;">HIGH PRIORITY (72+)</div><strong class="wb-tnum" style="font-size:1.25rem;color:var(--wb-good);">${highPriorityCnt}</strong></div>
                        <div style="background:var(--bg-elevated);padding:10px;border-radius:6px;"><div style="color:var(--text-tertiary);font-size:0.69rem;">MEDIUM VALUE (48–71)</div><strong class="wb-tnum" style="font-size:1.25rem;color:var(--wb-caution);">${midPriorityCnt}</strong></div>
                        <div style="background:var(--bg-elevated);padding:10px;border-radius:6px;"><div style="color:var(--text-tertiary);font-size:0.69rem;">UNCLAIMED &amp; OKAY NOW</div><strong class="wb-tnum" style="font-size:1.25rem;color:var(--wb-friendly);">${unclaimedOkayCnt}</strong></div>
                        <div style="background:var(--bg-elevated);padding:10px;border-radius:6px;"><div style="color:var(--text-tertiary);font-size:0.69rem;">REVIVE-RESTRICTED</div><strong class="wb-tnum" style="font-size:1.25rem;">${reviveRestrictedCnt}</strong></div>
                    </div>
                </div>
            </div>

            <!-- Module 3: "I am:" My Best Targets Finder -->
            <div class="wb-card accent-good" data-card-id="strat-mybest">
                <div class="wb-card-header">
                    <div class="wb-card-head-left">
                        <span class="wb-card-icon">🪪</span>
                        <div class="wb-card-title-wrap">
                            <div class="wb-card-title">My Best Targets ("I am" Personal Finder)</div>
                            <div class="wb-card-sub">Automatically calculates personal Fair Fight (2.5–3.0x) and Hit Score using resolved stats (${fmtCompact(myPersonalStats)})</div>
                        </div>
                    </div>
                    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                        <select class="wb-select" onchange="window.wbSetIamMember(this.value)">
                            ${friendlies.map(f => `<option value="${esc(f.id)}" ${String(f.id) === String(selectedMe?.id) ? 'selected' : ''}>${esc(f.name)} (${fmtCompact(f.estStats)})</option>`).join('')}
                        </select>
                    </div>
                </div>
                <div class="wb-card-body">
                    <div class="wb-grid-2">
                        ${myTargets.map(({ enemy: e, hs }) => `
                            <div class="tactical-item-row" style="border-left:3px solid ${hs.tier === 'high' ? 'var(--wb-good)' : 'var(--wb-caution)'};">
                                <div style="min-width:0;flex:1;">
                                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                                        <button type="button" class="wb-enemy-link" onclick="inspectTarget('${e.id}', '${esc(e.name).replace(/'/g, "\\'")}')">${esc(e.name)}</button>
                                        <span class="wb-hit-score ${hs.tier}" title="${esc(hs.tooltip)}">⚡ ${hs.score}</span>
                                        ${hs.ff ? `<span class="ff-pill ${hs.ff >= 2.5 ? 'optimal' : ''}">FF ${hs.ff}x</span>` : ''}
                                    </div>
                                    <div style="font-size:0.71rem;color:var(--text-tertiary);margin-top:2px;">${esc(e.state)} • Est: ${fmtCompact(e.estStats)} • ${esc(e.onlineStatus)}</div>
                                </div>
                                <div style="display:flex;gap:5px;flex-shrink:0;">
                                    ${e.claimedBy ? `<span class="claim-pill-active">@${esc(e.claimedBy)}</span>` : `<button class="wb-btn" onclick="claimTarget('${e.id}')">Claim</button>`}
                                    <a href="https://www.torn.com/loader.php?sid=attack&user2ID=${e.id}" target="_blank" class="btn-attack-direct">⚔️</a>
                                </div>
                            </div>
                        `).join('') || '<div class="wb-empty-state">Load war targets to rank personal matchups.</div>'}
                    </div>
                </div>
            </div>

            <!-- Module 4: Hospital Exit Swimlane Timeline + Wave Detector -->
            <div class="wb-card accent-enemy" data-card-id="strat-swimlane">
                <div class="wb-card-header">
                    <div class="wb-card-head-left">
                        <span class="wb-card-icon">🏥</span>
                        <div class="wb-card-title-wrap">
                            <div class="wb-card-title">Hospital Exit Swimlane Timeline (Next 30m)</div>
                            <div class="wb-card-sub">Red = unclaimed exit • Blue = claimed • Amber = flight landing • Shaded bands = 3+ target waves</div>
                        </div>
                    </div>
                    <span class="wb-badge ${waves.length > 0 ? 'enemy' : 'neutral'}">${waves.length} Exit Wave(s)</span>
                </div>
                <div class="wb-card-body">
                    <div class="wb-swimlane">
                        <div class="wb-swimlane-axis wb-tnum">
                            <span>NOW (+0m)</span><span>+7.5m</span><span>+15m</span><span>+22.5m</span><span>+30m</span>
                        </div>
                        <div class="wb-swimlane-track">
                            ${waves.map(w => {
                                const leftPct = Math.min(97, (w.startSec / 1800) * 100);
                                const widthPct = Math.max(3, ((w.endSec - w.startSec) / 1800) * 100);
                                return `<div class="wb-wave-band" style="left:${leftPct}%;width:${widthPct}%;" title="Wave of ${w.count} targets exiting!"></div>`;
                            }).join('')}
                            ${upcoming.map(u => {
                                const pct = Math.min(99, Math.max(1, (u.offsetSec / 1800) * 100));
                                const cls = u.isFlying ? 'flying' : (u.enemy.claimedBy ? 'claimed' : 'unclaimed');
                                const mm = Math.floor(u.offsetSec / 60);
                                const ss = u.offsetSec % 60;
                                return `<div class="wb-exit-dot ${cls}" style="left:${pct}%;" title="${esc(u.enemy.name)} (+${mm}m ${ss}s)" onclick="inspectTarget('${u.enemy.id}', '${esc(u.enemy.name).replace(/'/g, "\\'")}')"></div>`;
                            }).join('')}
                        </div>
                    </div>
                    ${waves.length > 0 ? `<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;">
                        ${waves.map(w => `<div class="wb-badge enemy">🌊 Wave @ +${Math.floor(w.startSec / 60)}m${String(w.startSec % 60).padStart(2, '0')}s (${w.count} exits: ${w.items.slice(0, 3).map(x => esc(x.enemy.name)).join(', ')}${w.count > 3 ? '...' : ''})</div>`).join('')}
                    </div>` : `<div style="font-size:0.75rem;color:var(--text-tertiary);margin-top:8px;">${upcoming.length} targets scheduled in next 30m. No &ge;3-target 90s exit clusters right now.</div>`}
                </div>
            </div>

            <!-- Module 5, 6 & 7: Bonus Hit Planner + Power-Hour Planner + FF Calculator -->
            <div class="wb-grid-3">
                <div class="wb-card accent-caution" data-card-id="strat-bonus">
                    <div class="wb-card-header">
                        <div class="wb-card-head-left">
                            <span class="wb-card-icon">🔥</span>
                            <div class="wb-card-title-wrap">
                                <div class="wb-card-title">Bonus Hit Planner</div>
                                <div class="wb-card-sub">Next: #${nextTier.at} (+${fmtCompact(nextTier.bonus)} bonus)</div>
                            </div>
                        </div>
                    </div>
                    <div class="wb-card-body" style="font-size:0.78rem;">
                        <div style="background:var(--bg-elevated);padding:10px;border-radius:6px;margin-bottom:8px;">
                            <div>Current Chain: <strong class="wb-tnum" style="color:var(--wb-good);">${cHits}</strong> / <strong>#${nextTier.at}</strong></div>
                            <div>Hits Needed: <strong class="wb-tnum" style="color:var(--wb-caution);">${hitsNeeded} hits</strong></div>
                            <div>Chain Timer: <strong class="wb-tnum">${cTimeout > 0 ? `${Math.floor(cTimeout / 60)}m ${cTimeout % 60}s` : 'Inactive'}</strong></div>
                        </div>
                        <div style="font-size:0.71rem;color:var(--text-tertiary);margin-bottom:4px;font-weight:700;">BONUS MILESTONE RESPECT:</div>
                        <div style="display:flex;flex-wrap:wrap;gap:4px;">
                            ${bonusTiers.map(t => `<span class="wb-badge ${t.at === nextTier.at ? 'caution' : 'neutral'}">#${t.at}=${t.bonus}</span>`).join('')}
                        </div>
                    </div>
                </div>

                <div class="wb-card accent-friendly" data-card-id="strat-powerhour">
                    <div class="wb-card-header">
                        <div class="wb-card-head-left">
                            <span class="wb-card-icon">⚡</span>
                            <div class="wb-card-title-wrap">
                                <div class="wb-card-title">Power-Hour Push Windows</div>
                                <div class="wb-card-sub">Highest our-online vs enemy-asleep hours (TCT)</div>
                            </div>
                        </div>
                    </div>
                    <div class="wb-card-body" style="display:flex;flex-direction:column;gap:7px;">
                        ${topWindows.every(w => w.oPct === 0 && w.tPct === 0)
                            ? '<div class="wb-empty-state">Sampling 24h presence telemetry across both rosters...</div>'
                            : topWindows.map((w, idx) => `
                                <div class="wb-order-item" style="display:flex;justify-content:space-between;align-items:center;">
                                    <div>
                                        <span class="wb-badge good">#${idx + 1}</span>
                                        <strong class="wb-tnum" style="margin-left:6px;">${String(w.hour).padStart(2, '0')}:00 TCT</strong>
                                    </div>
                                    <span class="wb-tnum" style="font-size:0.74rem;color:var(--wb-good);">Us ${w.oPct}% vs Them ${w.tPct}% (${w.edge >= 0 ? '+' : ''}${w.edge}%)</span>
                                </div>
                            `).join('')
                        }
                    </div>
                </div>

                <div class="wb-card accent-neutral" data-card-id="strat-ffcalc">
                    <div class="wb-card-header">
                        <div class="wb-card-head-left">
                            <span class="wb-card-icon">🎯</span>
                            <div class="wb-card-title-wrap">
                                <div class="wb-card-title">Personal Fair-Fight Distribution</div>
                                <div class="wb-card-sub">Automatic matchup spread for ${esc(selectedMe?.name || 'selected member')}</div>
                            </div>
                        </div>
                    </div>
                    <div class="wb-card-body" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:0.75rem;">
                        <div style="background:var(--bg-elevated);padding:9px;border-radius:6px;"><div style="color:var(--text-tertiary);font-size:0.68rem;">2.75–3.00x PRIME</div><strong class="wb-tnum" style="font-size:1.15rem;color:var(--wb-good);">${primeFFCnt}</strong></div>
                        <div style="background:var(--bg-elevated);padding:9px;border-radius:6px;"><div style="color:var(--text-tertiary);font-size:0.68rem;">2.25–2.74x SOLID</div><strong class="wb-tnum" style="font-size:1.15rem;color:var(--wb-friendly);">${solidFFCnt}</strong></div>
                        <div style="background:var(--bg-elevated);padding:9px;border-radius:6px;"><div style="color:var(--text-tertiary);font-size:0.68rem;">1.50–2.24x LOW FF</div><strong class="wb-tnum" style="font-size:1.15rem;color:var(--wb-caution);">${lowFFCnt}</strong></div>
                        <div style="background:var(--bg-elevated);padding:9px;border-radius:6px;"><div style="color:var(--text-tertiary);font-size:0.68rem;">&lt;1.5x / ASSIST</div><strong class="wb-tnum" style="font-size:1.15rem;color:var(--wb-enemy);">${assistHeavyCnt}</strong></div>
                    </div>
                </div>
            </div>
        `;

        const stratChanged = window.wbSetHtmlSmooth ? window.wbSetHtmlSmooth(root, stratHtml) : ((root.innerHTML = stratHtml), true);
        if (stratChanged) {
            window.wbInitCards();
            if (typeof window.wbRenderExtras === 'function') window.wbRenderExtras();
        }
        window.wbUpdateUpdatedStamps();
    }

    window.wbRenderStrategyLab = renderStrategyLabHtml;
    window.wbSetAssignMode = function (m) { assignMode = m; renderStrategyLabHtml(); };
    window.wbCopyAssignments = function () {
        if (!assignCopyText) return window.showToast?.('No assignments generated to copy', 'amber');
        navigator.clipboard?.writeText(`**Target Assignments (${assignMode.toUpperCase()})**\n${assignCopyText}`);
        window.showToast?.('Copied Discord assignment pings!', 'green');
    };
    window.wbClaimAllAssigned = async function () {
        const targets = [...new Set(assignPairsCache.filter(p => !p.target.claimedBy).map(p => p.target.id))].slice(0, 8);
        if (targets.length === 0) return window.showToast?.('All assigned targets already claimed.', 'blue');
        for (const id of targets) {
            if (typeof window.claimTarget === 'function') await window.claimTarget(id);
        }
        window.showToast?.(`Claimed ${targets.length} assigned target(s)!`, 'green');
    };
    window.wbSetWeight = function (k, v) {
        const w = getWeights();
        w[k] = v;
        window.wbState.hitScoreWeights = w;
        localStorage.setItem(WEIGHTS_KEY, JSON.stringify(w));
        if (typeof window.renderEnemyTable === 'function') window.renderEnemyTable();
        if (typeof window.wbRenderStrikeNow === 'function') window.wbRenderStrikeNow();
        clearTimeout(window._wbWeightTimer);
        window._wbWeightTimer = setTimeout(renderStrategyLabHtml, 120);
    };
    window.wbResetWeights = function () {
        window.wbState.hitScoreWeights = { ...DEFAULT_WEIGHTS };
        localStorage.setItem(WEIGHTS_KEY, JSON.stringify(DEFAULT_WEIGHTS));
        if (typeof window.renderEnemyTable === 'function') window.renderEnemyTable();
        if (typeof window.wbRenderStrikeNow === 'function') window.wbRenderStrikeNow();
        renderStrategyLabHtml();
    };
    window.wbSetIamMember = function (id) {
        window.wbState.iamId = id;
        localStorage.setItem('wb_iam_id', id);
        renderStrategyLabHtml();
        if (typeof window.renderEnemyTable === 'function') window.renderEnemyTable();
    };
    window.wbSetIamStats = function (val) {
        window.wbState.iamStatsOverride = val > 0 ? val : 0;
        renderStrategyLabHtml();
    };
    window.wbUpdateCalc = function (k, v) {
        ffCalcState[k] = v;
        renderStrategyLabHtml();
    };
    window.wbSavePrefs = async function () {
        try {
            await fetch('/api/warboard/prefs', {
                method: 'POST',
                headers: getAuthHeaders(),
                body: JSON.stringify({
                    playerKey: window.wbState.iamId || window.myName || 'default',
                    prefs: { weights: getWeights(), iamId: window.wbState.iamId, density: window.wbState.density }
                })
            });
            window.showToast?.('Warboard preferences synced to server!', 'green');
        } catch (_) {}
    };

    // ─── Right Rail: Orders Board + Copy War Brief ───────────────────────────
    let cachedOrders = [];
    window.wbOnOrdersUpdate = function (data) {
        if (data?.orders) {
            cachedOrders = data.orders;
            renderOrdersRail();
        }
    };

    function renderOrdersRail() {
        const el = document.getElementById('wb-right-rail-orders');
        if (!el) return;
        if (document.activeElement && document.activeElement.id === 'wb-new-order-input') return;
        const wi = window.currentWarboardData?.warInfo || {};
        const deep = window.wbDeepMatchup || {};
        const mu = deep.matchup || {};
        const carries = (deep.enemyFaction?.topWarCarries || []).slice(0, 3);
        const enemies = window.currentEnemyData || [];
        const { waves } = detectHospitalWaves(enemies);
        const okayTop = enemies.filter(e => e.state === 'Okay').map(e => ({ e, hs: window.wbComputeHitScore(e) })).sort((a, b) => b.hs.score - a.hs.score).slice(0, 3);

        const ordersHtml = `
            <div class="wb-card accent-caution" data-card-id="rail-orders">
                <div class="wb-card-header">
                    <div class="wb-card-head-left">
                        <span class="wb-card-icon">📋</span>
                        <div class="wb-card-title-wrap">
                            <div class="wb-card-title">Live Auto Command Sitrep</div>
                            <div class="wb-card-sub">100% automated from live warboard &amp; deep intel</div>
                        </div>
                    </div>
                    <button type="button" class="wb-btn primary" onclick="window.wbCopyWarBrief()" title="Copy Discord War Sitrep">📋 War Brief</button>
                </div>
                <div class="wb-card-body" style="display:flex;flex-direction:column;gap:8px;font-size:0.75rem;">
                    ${mu.winProbPct ? `
                        <div class="wb-order-item pinned" style="display:flex;justify-content:space-between;align-items:center;">
                            <span>📊 Matchup Outlook vs <strong>${esc(deep.enemyFaction?.name || wi.upcomingWar?.enemyFaction?.name || 'Opponent')}</strong></span>
                            <strong class="wb-tnum" style="color:${mu.winProbPct >= 50 ? 'var(--wb-good)' : 'var(--wb-enemy)'};">${mu.winProbPct}% Win Prob</strong>
                        </div>
                    ` : ''}
                    ${carries.length > 0 ? `
                        <div class="wb-order-item">
                            <div style="font-size:0.68rem;color:var(--text-tertiary);font-weight:800;margin-bottom:4px;">👑 TOP ENEMY CARRIES TO SUPPRESS</div>
                            ${carries.map(c => `<div style="display:flex;justify-content:space-between;"><span>${esc(c.name)}</span><span class="wb-tnum" style="color:var(--wb-enemy);">${c.avgScorePerWar} avg/war</span></div>`).join('')}
                        </div>
                    ` : ''}
                    ${waves.length > 0 ? `
                        <div class="wb-order-item" style="border-left:3px solid var(--wb-caution);">
                            🌊 <strong>${waves.length} Hosp Exit Wave(s)</strong> next 30m (Peak: ${waves[0].count} targets)
                        </div>
                    ` : ''}
                    <div class="wb-order-item">
                        <div style="font-size:0.68rem;color:var(--text-tertiary);font-weight:800;margin-bottom:4px;">🎯 TOP OPEN STRIKES RIGHT NOW</div>
                        ${okayTop.length === 0
                            ? '<div style="color:var(--text-tertiary);">No enemy targets Okay in Torn right now.</div>'
                            : okayTop.map(x => `<div style="display:flex;justify-content:space-between;padding:2px 0;">
                                <button type="button" class="wb-enemy-link" onclick="inspectTarget('${x.e.id}', '${esc(x.e.name).replace(/'/g, "\\'")}')">${esc(x.e.name)}</button>
                                <span class="wb-tnum" style="color:var(--wb-good);">Score ${x.hs.score}${x.hs.ff ? ` • FF ${x.hs.ff}x` : ''}</span>
                            </div>`).join('')
                        }
                    </div>
                </div>
            </div>
        `;
        if (typeof window.wbSetHtmlSmooth === 'function') window.wbSetHtmlSmooth(el, ordersHtml);
        else el.innerHTML = ordersHtml;
    }

    window.wbRenderOrdersRail = renderOrdersRail;
    window.wbPostOrder = async function () {
        const inp = document.getElementById('wb-new-order-input');
        const text = inp?.value?.trim();
        if (!text) return;
        inp.value = '';
        if (window.wbIsSimActive || window.isWarSimulationActive) {
            cachedOrders.unshift({ id: `ord_${Date.now()}`, text, pinned: true, author: window.myName || 'Commander' });
            renderOrdersRail();
            return;
        }
        try {
            const res = await fetch('/api/warboard/orders', {
                method: 'POST',
                headers: getAuthHeaders(),
                body: JSON.stringify({ text, pinned: true, author: window.myName || 'Leader' })
            });
            const json = await res.json();
            if (json.orders) { cachedOrders = json.orders; renderOrdersRail(); }
        } catch (err) {
            window.showToast?.(`Failed to post order: ${err.message}`, 'red');
        }
    };
    window.wbDeleteOrder = async function (orderId) {
        if (window.wbIsSimActive || window.isWarSimulationActive) {
            cachedOrders = cachedOrders.filter(o => o.id !== orderId);
            renderOrdersRail();
            return;
        }
        try {
            const res = await fetch(`/api/warboard/orders/${encodeURIComponent(orderId)}`, { method: 'DELETE', headers: getAuthHeaders() });
            const json = await res.json();
            if (json.orders) { cachedOrders = json.orders; renderOrdersRail(); }
        } catch (_) {}
    };
    window.wbCopyWarBrief = function () {
        const p = window.currentWarboardData || {};
        const wi = p.warInfo || {};
        const us = wi.myFaction || {};
        const them = wi.enemyFaction || {};
        const lead = Number(us.score || 0) - Number(them.score || 0);
        const top3 = (window.currentEnemyData || [])
            .filter(e => e.state === 'Okay')
            .map(e => ({ e, hs: window.wbComputeHitScore(e) }))
            .sort((a, b) => b.hs.score - a.hs.score)
            .slice(0, 3)
            .map(x => `• ${x.e.name} [${x.e.id}] (${x.hs.score}/100, FF ${x.hs.ff || '?'}x)`)
            .join('\n') || '• None currently Okay';
        const orders = (cachedOrders.length > 0 ? cachedOrders : (window.wbState.roomData?.orders || [])).filter(o => o.pinned).slice(0, 3).map(o => `• ${o.text}`).join('\n') || '• Hold chains & med out safely';
        const etv = document.getElementById('strip-etv')?.textContent || '—';
        const brief = `**⚔️ FACTIONOS WAR SITREP — ${us.name || 'Spider-Verse'} vs ${them.name || 'Opponent'}**\nScore: **${Number(us.score || 0).toLocaleString()}** - **${Number(them.score || 0).toLocaleString()}** (Lead: **${lead >= 0 ? '+' : ''}${lead.toLocaleString()}** | ETV: ${etv})\nChain: **#${us.chain || 0}** | Enemy Chain: **#${them.chain || 0}**\n\n**📌 Pinned Orders:**\n${orders}\n\n**🎯 Top Strike-Now:**\n${top3}`;
        navigator.clipboard?.writeText(brief);
        window.showToast?.('Copied full Discord War Brief!', 'green');
    };

    // ─── Right Rail: Smart Alerts Engine + History ───────────────────────────
    function getAlertPrefs() {
        try {
            return { chainLow: true, bonusNear: true, hospSoon: true, retalOpen: true, vibrate: false, ...(JSON.parse(localStorage.getItem(ALERTS_PREF_KEY) || '{}')) };
        } catch (_) {
            return { chainLow: true, bonusNear: true, hospSoon: true, retalOpen: true, vibrate: false };
        }
    }

    function pushAlertHistory(type, msg, ruleKey) {
        const nowMs = Date.now();
        if (nowMs - (window.wbState.lastAlertSentTs[ruleKey] || 0) < 90000) return;
        window.wbState.lastAlertSentTs[ruleKey] = nowMs;
        window.wbState.alertHistory.unshift({ ts: Math.floor(nowMs / 1000), type, msg, ruleKey });
        if (window.wbState.alertHistory.length > 25) window.wbState.alertHistory.length = 25;
        try { localStorage.setItem('wb_alert_history', JSON.stringify(window.wbState.alertHistory)); } catch (_) {}
        const prefs = getAlertPrefs();
        if (prefs.vibrate && navigator.vibrate) {
            try { navigator.vibrate([120, 60, 120]); } catch (_) {}
        }
        renderAlertsRail();
    }

    window.wbEvaluateSmartAlerts = function () {
        const prefs = getAlertPrefs();
        const p = window.currentWarboardData || {};
        const wi = p.warInfo || {};
        const cTimeout = Number(wi.myFaction?.chainTimeout || 0);
        const cHits = Number(wi.myFaction?.chain || 0);
        if (prefs.chainLow && cHits >= 10 && cTimeout > 0 && cTimeout <= 75) {
            pushAlertHistory('danger', `Chain timer critical (${cTimeout}s left at #${cHits})!`, `chain_${Math.floor(cHits / 10)}`);
        }
        const nextGoal = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000].find(m => m > cHits);
        if (prefs.bonusNear && nextGoal && cHits > 0 && (nextGoal - cHits) <= 8) {
            pushAlertHistory('caution', `Approaching #${nextGoal} bonus (${nextGoal - cHits} hits away)!`, `bonus_${nextGoal}`);
        }
        renderAlertsRail();
    };

    function renderAlertsRail() {
        const el = document.getElementById('wb-right-rail-alerts');
        if (!el) return;
        const prefs = getAlertPrefs();
        const hist = window.wbState.alertHistory || [];
        const alertsHtml = `
            <div class="wb-card accent-friendly" data-card-id="rail-alerts">
                <div class="wb-card-header">
                    <div class="wb-card-head-left">
                        <span class="wb-card-icon">🔔</span>
                        <div class="wb-card-title-wrap">
                            <div class="wb-card-title">Smart Alerts (${hist.length})</div>
                            <div class="wb-card-sub">Audio, vibration &amp; optional Discord sitrep relay</div>
                        </div>
                    </div>
                    <button type="button" class="wb-btn" onclick="if(typeof playBeepSound==='function')playBeepSound(920,0.18);window.showToast?.('Audio alert chime tested','blue');">🔊 Test</button>
                </div>
                <div class="wb-card-body">
                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:0.72rem;margin-bottom:10px;">
                        ${[
                            ['chainLow', 'Chain <75s'],
                            ['bonusNear', 'Bonus <8 hits'],
                            ['hospSoon', 'Hosp Pop <30s'],
                            ['vibrate', 'Mobile Vibrate']
                        ].map(([k, lbl]) => `
                            <label style="display:flex;align-items:center;gap:5px;cursor:pointer;">
                                <input type="checkbox" ${prefs[k] ? 'checked' : ''} onchange="window.wbToggleAlertPref('${k}', this.checked)"> ${lbl}
                            </label>
                        `).join('')}
                    </div>
                    <button type="button" class="wb-btn caution" style="width:100%;margin-bottom:10px;" onclick="window.wbRelayDiscordSitrep()">📣 Send War Alert to Discord</button>
                    <div class="scrollable" style="max-height:170px;display:flex;flex-direction:column;gap:5px;">
                        ${hist.length === 0
                            ? '<div class="wb-empty-state">No alerts triggered in current session.</div>'
                            : hist.slice(0, 10).map(a => `
                                <div class="wb-order-item" style="font-size:0.71rem;border-left:3px solid ${a.type === 'danger' ? 'var(--wb-enemy)' : 'var(--wb-caution)'};">
                                    <div>${esc(a.msg)}</div>
                                </div>
                            `).join('')
                        }
                    </div>
                </div>
            </div>
        `;
        if (typeof window.wbSetHtmlSmooth === 'function') window.wbSetHtmlSmooth(el, alertsHtml);
        else el.innerHTML = alertsHtml;
    }

    window.wbToggleAlertPref = function (k, val) {
        const p = getAlertPrefs();
        p[k] = !!val;
        localStorage.setItem(ALERTS_PREF_KEY, JSON.stringify(p));
        renderAlertsRail();
    };
    window.wbRelayDiscordSitrep = async function () {
        const wi = window.currentWarboardData?.warInfo || {};
        const us = wi.myFaction || {};
        const them = wi.enemyFaction || {};
        const lead = Number(us.score || 0) - Number(them.score || 0);
        try {
            const res = await fetch('/api/warboard/discord-alert', {
                method: 'POST',
                headers: getAuthHeaders(),
                body: JSON.stringify({
                    ruleKey: 'manual_sitrep',
                    force: true,
                    title: `Warboard Sitrep: ${us.name || 'Spider-Verse'} vs ${them.name || 'Opponent'}`,
                    message: `Score: **${Number(us.score || 0).toLocaleString()}** - **${Number(them.score || 0).toLocaleString()}** (Lead: **${lead >= 0 ? '+' : ''}${lead.toLocaleString()}**)\nFriendly Chain: **#${us.chain || 0}** | Enemy Chain: **#${them.chain || 0}**`
                })
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
            window.showToast?.('War alert sent to Discord war channel!', 'green');
        } catch (err) {
            window.showToast?.(`Discord relay skipped: ${err.message}`, 'amber');
        }
    };

    document.addEventListener('DOMContentLoaded', () => {
        renderOrdersRail();
        renderAlertsRail();
        if (typeof window.renderEnemyTable === 'function') window.renderEnemyTable();
    });
})();
