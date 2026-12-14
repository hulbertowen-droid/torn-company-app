/* ══════════════════════════════════════════════════════════════════════════════
   FACTIONOS LIVE WARBOARD — STRATEGY LAB COMMAND CENTER
   Rebuilt 12-col Ranked War Command Center (pre-war & live war modes).
   Strict isolation: loaded only by public/index.html. Does not alter discord.html.
   ══════════════════════════════════════════════════════════════════════════════ */
(function () {
    'use strict';

    const DEFAULT_WEIGHTS = { ff: 38, avail: 28, unclaimed: 14, stealth: 12, winEase: 8 };
    const WEIGHTS_KEY = 'wb_hit_score_weights_v1';
    const ALERTS_PREF_KEY = 'wb_smart_alerts_prefs_v1';
    const GENERIC_NAMES = new Set(['', 'agent', 'operative', 'commander', 'you', 'unknown', 'leader', 'member']);

    function esc(s) {
        return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }
    function escAttr(s) {
        return esc(s).replace(/`/g, '&#96;');
    }
    function escJs(s) {
        return String(s ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, ' ');
    }
    function plural(n, one, many) {
        const v = Number(n) || 0;
        const m = many || `${one}s`;
        return `${v.toLocaleString()} ${v === 1 ? one : m}`;
    }
    function fmtCompact(n) {
        const v = Number(n);
        if (!v || isNaN(v)) return '—';
        if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
        if (v >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
        if (v >= 1e3) return `${(v / 1e3).toFixed(0)}K`;
        return String(Math.round(v));
    }
    function fmtSigned(n, decimals = 0) {
        const v = Number(n) || 0;
        const abs = Math.abs(v);
        const formatted = decimals > 0 ? abs.toFixed(decimals) : Math.round(abs).toLocaleString();
        return `${v > 0 ? '+' : v < 0 ? '-' : ''}${formatted}`;
    }
    function fmtRelSec(sec) {
        const s = Math.max(0, Math.round(Number(sec) || 0));
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        const ss = s % 60;
        if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
        if (m > 0) return `${m}m ${String(ss).padStart(2, '0')}s`;
        return `${ss}s`;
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
        if (window.wbState) window.wbState.hitScoreWeights = { ...DEFAULT_WEIGHTS };
        return { ...DEFAULT_WEIGHTS };
    }

    // ─── Auto-Bound Viewer Resolution (Never defaults to friendlies[0]) ──────
    function resolveStrategyViewer(friendliesInput) {
        const friendlies = Array.isArray(friendliesInput) ? friendliesInput : (window.currentFriendlyData || []);
        const overrideId = String(window.wbState?.viewAsOverrideId || '').trim();
        if (overrideId) {
            const hit = friendlies.find(f => String(f.id) === overrideId);
            if (hit) return { member: hit, isOverride: true, autoLabel: hit.name };
        }

        const profile = (typeof window.getUserProfile === 'function' ? window.getUserProfile() : null) || window.currentUser || null;
        const payloadViewer = window.currentWarboardData?.viewer || null;
        const candidateIds = [
            profile?.playerId,
            localStorage.getItem('warboard_my_id'),
            payloadViewer?.id
        ].filter(Boolean).map(String);

        for (const cid of candidateIds) {
            const match = friendlies.find(f => String(f.id) === cid);
            if (match) return { member: match, isOverride: false, autoLabel: match.name };
        }

        const candidateNames = [
            profile?.playerName,
            localStorage.getItem('warboard_myname'),
            payloadViewer?.name,
            window.myName
        ].map(n => String(n || '').trim()).filter(n => !GENERIC_NAMES.has(n.toLowerCase()));

        for (const cname of candidateNames) {
            const lower = cname.toLowerCase();
            const match = friendlies.find(f => String(f.name || '').trim().toLowerCase() === lower);
            if (match) return { member: match, isOverride: false, autoLabel: match.name };
        }

        // Fallback if unlinked: known faction leader or most active hitter (never arbitrary friendlies[0])
        const myFacId = String(window.currentWarboardData?.warInfo?.myFaction?.id || '');
        if (myFacId === '52355') {
            const owen = friendlies.find(f => String(f.name || '').toLowerCase() === 'owen777');
            if (owen) return { member: owen, isOverride: false, autoLabel: owen.name };
        }
        const sortedByActivity = [...friendlies].sort((a, b) => ((b.warAttacks || 0) - (a.warAttacks || 0)) || ((Number(b.estStats) || 0) - (Number(a.estStats) || 0)));
        const fallback = sortedByActivity[0] || null;
        if (fallback) return { member: fallback, isOverride: false, autoLabel: fallback.name };

        const storedStats = Number(localStorage.getItem('warboard_my_stats') || 0);
        return {
            member: { id: candidateIds[0] || '0', name: candidateNames[0] || 'You', estStats: storedStats > 0 ? storedStats : 1000000 },
            isOverride: false,
            autoLabel: candidateNames[0] || 'You'
        };
    }

    function getViewerBattleStats(viewerObj) {
        const v = viewerObj || resolveStrategyViewer(window.currentFriendlyData || []);
        const m = v?.member;
        if (!v?.isOverride) {
            const manualSelf = Number(window.wbState?.iamStatsOverride || 0);
            if (manualSelf > 0) return manualSelf;
        }
        if (m && typeof m.estStats === 'number' && m.estStats > 0) return m.estStats;
        const stored = Number(localStorage.getItem('warboard_my_stats') || 0);
        return stored > 0 ? stored : 1000000;
    }

    function calcFF(targetStats, attackerStats) {
        const t = Number(targetStats);
        const a = Number(attackerStats || getViewerBattleStats());
        if (!t || !a || isNaN(t) || isNaN(a) || a <= 0) return null;
        return Math.min(3.0, Math.max(1.0, parseFloat((1 + (8 / 3) * (t / a)).toFixed(2))));
    }

    // ─── Winnability / Stat-Ratio Gate ────────────────────────────────────────
    window.wbClassifyWinnability = function (enemyStats, attackerStats, capOverride) {
        const t = Number(enemyStats);
        const a = Number(attackerStats || getViewerBattleStats());
        const cap = Number(capOverride || window.wbState?.winnabilityCap || 1.25);
        if (!t || isNaN(t) || t <= 0 || !a || isNaN(a) || a <= 0) {
            return { soloWinnable: false, hardExcluded: false, unknownStats: true, tag: 'Unscouted', ratio: null, ff: null };
        }
        const ratio = t / a;
        const ff = calcFF(t, a);
        if (ratio > 1.5) {
            return {
                soloWinnable: false,
                hardExcluded: true,
                unknownStats: false,
                tag: ratio <= 3.5 ? 'Assist / Group Hit Required' : 'Avoid (Outscaled)',
                ratio,
                ff
            };
        }
        if (ratio > cap) {
            return {
                soloWinnable: false,
                hardExcluded: false,
                unknownStats: false,
                tag: 'Assist / Group Hit Required',
                ratio,
                ff
            };
        }
        if (ff !== null && ff >= 2.2) {
            return { soloWinnable: true, hardExcluded: false, unknownStats: false, optimal: true, tag: 'Optimal Solo', ratio, ff };
        }
        return { soloWinnable: true, hardExcluded: false, unknownStats: false, optimal: false, tag: 'Winnable Solo', ratio, ff };
    };

    // ─── Composite Hit Score With Strict Winnability Gate ────────────────────
    window.wbComputeHitScore = function (enemy, attackerStatsOverride) {
        const w = getWeights();
        const totalW = Math.max(1, (w.ff || 0) + (w.avail || 0) + (w.unclaimed || 0) + (w.stealth || 0) + (w.winEase || 0));
        const myStats = Number(attackerStatsOverride || getViewerBattleStats());
        const tStats = typeof enemy.estStats === 'number' && enemy.estStats > 0 ? enemy.estStats : null;
        const gate = window.wbClassifyWinnability(tStats, myStats);
        const ff = gate.ff;
        const now = Math.floor(Date.now() / 1000);

        let ffComp = 0.25;
        if (ff !== null) {
            if (gate.hardExcluded || !gate.soloWinnable) {
                ffComp = 0.08;
            } else if (ff >= 2.75) {
                ffComp = 1.0;
            } else if (ff >= 2.2) {
                ffComp = 0.90;
            } else if (ff >= 1.75) {
                ffComp = 0.65;
            } else if (ff >= 1.35) {
                ffComp = 0.42;
            } else {
                ffComp = 0.22;
            }
        }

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

        const unclaimedComp = enemy.claimedBy ? 0.0 : 1.0;
        const stealthComp = enemy.onlineStatus === 'Offline' ? 1.0 : (enemy.onlineStatus === 'Idle' ? 0.72 : 0.28);

        let winEaseComp = 0.2;
        if (gate.ratio !== null) {
            if (gate.ratio <= 0.78) winEaseComp = 1.0;
            else if (gate.ratio <= 0.98) winEaseComp = 0.88;
            else if (gate.ratio <= 1.25) winEaseComp = 0.62;
            else if (gate.ratio <= 1.5) winEaseComp = 0.32;
            else winEaseComp = 0.04;
        }

        let raw = (
            (ffComp * (w.ff || 0)) +
            (availComp * (w.avail || 0)) +
            (unclaimedComp * (w.unclaimed || 0)) +
            (stealthComp * (w.stealth || 0)) +
            (winEaseComp * (w.winEase || 0))
        ) / totalW * 100;

        if (enemy.revivable === false) raw += 3;
        if (enemy.hasEarlyDischarge) raw -= 4;

        let score = Math.max(0, Math.min(100, Math.round(raw)));
        if (gate.hardExcluded) score = Math.min(score, 18);
        else if (!gate.soloWinnable && !gate.unknownStats) score = Math.min(score, 34);
        else if (gate.unknownStats) score = Math.min(score, 45);

        const tier = score >= 72 ? 'high' : (score >= 48 ? 'mid' : 'low');
        const tooltip = `${gate.tag} | Hit Score ${score}/100${ff ? ` | FF ${ff}x` : ''}${gate.ratio ? ` (${gate.ratio.toFixed(2)}x stats)` : ''} • ${enemy.state || 'Unknown'}`;
        return { score, tier, ff, gate, soloWinnable: gate.soloWinnable, tooltip };
    };

    // ─── Strategy Lab State ───────────────────────────────────────────────────
    let simStrategyMode = localStorage.getItem('wb_strat_mode') || 'push'; // push | turtle | closeout
    let simHorizonHrs = Number(localStorage.getItem('wb_strat_horizon') || 8);
    let simAvgRespectPerHit = null; // null => auto faction war average
    let expandedTierIdx = null;
    let activeWaveTab = 'farm'; // farm | retal | ambush | assist
    let alertsPopoverOpen = false;
    let modalKind = null; // null | 'brief' | 'broadcast'
    let modalTextDraft = '';
    let presenceChartInst = null;
    let waveAssignCache = [];
    let waveCopyText = '';

    // ─── War State, Decay & Pace Engine ───────────────────────────────────────
    function computeWarCommandModel(payload, room, friendlies) {
        const wi = payload?.warInfo || {};
        const isSim = Boolean(payload?._isSim || window.wbIsSimActive || window.isWarSimulationActive);
        const isLive = Boolean(wi.active || isSim);
        const nowSec = Math.floor(Date.now() / 1000);
        const us = wi.myFaction || {};
        const them = wi.enemyFaction || {};
        const ourScore = Number(us.score || 0);
        const theirScore = Number(them.score || 0);
        const delta = ourScore - theirScore;

        const startTs = Number(wi.start || room?.activeWar?.start || wi.upcomingWar?.start || 0);
        const decayedTarget = Number(wi.target || room?.momentum?.currentTarget || wi.upcomingWar?.target || 4500);
        const elapsedSec = (isLive && startTs > 0) ? Math.max(60, nowSec - startTs) : 0;
        const elapsedHrs = elapsedSec / 3600;
        const snapFirstTarget = Number(room?.snapshots?.[0]?.currentTarget || 0);

        let originalTarget = decayedTarget;
        if (snapFirstTarget > decayedTarget) {
            originalTarget = snapFirstTarget;
        } else if (isLive && elapsedHrs > 24 && decayedTarget > 0) {
            const estTicks = Math.min(98, Math.max(1, Math.floor(elapsedHrs - 24) + 1));
            const reconstructed = Math.round(decayedTarget / Math.max(0.02, 1 - estTicks * 0.01));
            if (reconstructed >= decayedTarget) originalTarget = reconstructed;
        }

        const hourlyDecayPts = Math.max(1, Math.round(originalTarget * 0.01));
        const decayActive = isLive && elapsedHrs >= 24;
        let nextDecayUntilTs = 0;
        if (isLive && startTs > 0) {
            if (elapsedHrs < 24) {
                nextDecayUntilTs = startTs + 24 * 3600;
            } else {
                const nextTickHour = Math.floor(elapsedHrs) + 1;
                nextDecayUntilTs = startTs + nextTickHour * 3600;
            }
        }

        // Compute rolling 30m & 1h pace from room.momentum, falling back cleanly to room.snapshots or elapsed average
        const calcWindowFromSnaps = (mins) => {
            const snaps = room?.snapshots || [];
            const cutoff = nowSec - mins * 60;
            const win = snaps.filter(s => s.ts >= cutoff);
            if (win.length >= 2) {
                const first = win[0];
                const last = win[win.length - 1];
                const dtH = Math.max(0.15, (last.ts - first.ts) / 3600);
                const ourR = Math.round((last.ourScore - first.ourScore) / dtH);
                const theirR = Math.round((last.theirScore - first.theirScore) / dtH);
                return { ourRespectPerHr: ourR, theirRespectPerHr: theirR, netLeadPerHr: ourR - theirR, ourHitsPerHr: Math.round(ourR / 4.5), theirHitsPerHr: Math.round(theirR / 4.5) };
            }
            return null;
        };

        const momW = room?.momentum?.windows || {};
        const snap30 = calcWindowFromSnaps(30);
        const snap60 = calcWindowFromSnaps(60);
        const w30 = (momW.m30 && (momW.m30.ourRespectPerHr || momW.m30.theirRespectPerHr)) ? momW.m30 : (snap30 || momW.m15 || { ourRespectPerHr: 0, theirRespectPerHr: 0, netLeadPerHr: 0, ourHitsPerHr: 0, theirHitsPerHr: 0 });
        const w60 = (momW.m60 && (momW.m60.ourRespectPerHr || momW.m60.theirRespectPerHr)) ? momW.m60 : (snap60 || (elapsedHrs >= 0.25 ? {
            ourRespectPerHr: Math.round(ourScore / elapsedHrs),
            theirRespectPerHr: Math.round(theirScore / elapsedHrs),
            netLeadPerHr: Math.round(delta / elapsedHrs),
            ourHitsPerHr: Math.round((ourScore / 4.5) / elapsedHrs),
            theirHitsPerHr: Math.round((theirScore / 4.5) / elapsedHrs)
        } : { ourRespectPerHr: 0, theirRespectPerHr: 0, netLeadPerHr: 0, ourHitsPerHr: 0, theirHitsPerHr: 0 }));

        const netPace = Number(w60.netLeadPerHr || w30.netLeadPerHr || 0);
        const enemyRate = Math.max(0, Number(w60.theirRespectPerHr || 0));
        const ourRate = Math.max(0, Number(w60.ourRespectPerHr || 0));

        // Project exact hours to hit decayed target for us or enemy
        const projectEta = (startLead, rate) => {
            if (!isLive || decayedTarget <= 0) return null;
            if (startLead >= decayedTarget) return 0;
            let lead = startLead;
            for (let h = 0; h < 120; h++) {
                const effTick = (elapsedHrs + h >= 24) ? hourlyDecayPts : 0;
                const tgtNow = Math.max(Math.round(originalTarget * 0.01), decayedTarget - Math.max(0, Math.floor(elapsedHrs + h - Math.max(24, elapsedHrs)) * hourlyDecayPts));
                const nextTgt = Math.max(Math.round(originalTarget * 0.01), tgtNow - effTick);
                const nextLead = lead + rate;
                if (nextLead >= nextTgt) {
                    const gap = Math.max(0, tgtNow - lead);
                    const closing = Math.max(1, rate + (tgtNow - nextTgt));
                    return Number((h + Math.min(1, gap / closing)).toFixed(1));
                }
                lead = nextLead;
            }
            return null;
        };

        const ourEtaHrs = netPace >= 0 ? projectEta(delta, netPace) : null;
        const enemyEtaHrs = netPace < 0 ? projectEta(-delta, Math.abs(netPace)) : null;

        // Strictly classify state from signed delta + pace (NEVER SAFE when ourScore <= theirScore!)
        const deadlockBand = Math.max(50, decayedTarget * 0.05);
        let stateKey = 'PREWAR';
        let stateLabel = 'PRE-WAR PREP';
        let badgeClass = 'caution';
        let stateSummary = '';
        let phaseLabel = 'PRE-WAR PREP';

        const hasUpcomingWar = Boolean(wi.upcomingWar && Number(wi.upcomingWar.start || 0) > nowSec);
        if (!isLive) {
            if (hasUpcomingWar) {
                const up = wi.upcomingWar;
                stateSummary = `War #${up.id || ''} starts in ${fmtRelSec(up.start - nowSec)} against ${up.enemyFaction?.name || 'Opponent'}. Verify energy stacks & revives OFF.`;
            } else if (isSim) {
                stateKey = 'SIMULATION';
                stateLabel = 'MANUAL SCOUT / SIM';
                phaseLabel = 'SIMULATION MODE';
                stateSummary = 'Manual Scout / Sim Mode is active. Numbers below are simulated estimates only.';
            } else {
                stateKey = 'PEACETIME';
                stateLabel = 'PEACETIME';
                badgeClass = 'neutral';
                phaseLabel = 'PEACETIME — NO ACTIVE WAR';
                stateSummary = 'No active or scheduled Ranked War. War Decay Simulator, Enemy Carries, and Matchup Matrix will activate when matched.';
            }
        } else if (delta <= 0 && enemyEtaHrs !== null && enemyEtaHrs < 6) {
            stateKey = 'CRITICAL_DEFICIT';
            stateLabel = 'CRITICAL DEFICIT';
            badgeClass = 'enemy';
            phaseLabel = 'LIVE WAR — COMEBACK';
            stateSummary = `Trailing by ${Math.abs(delta).toLocaleString()} pts and enemy wins in ~${enemyEtaHrs}h at current ${fmtSigned(netPace)} pts/hr net pace.`;
        } else if (Math.abs(delta) <= deadlockBand) {
            stateKey = 'DEADLOCKED';
            stateLabel = 'DEADLOCKED / COIN FLIP';
            badgeClass = 'caution';
            phaseLabel = 'LIVE WAR — PUSH';
            stateSummary = `Score within ±5% of ${decayedTarget.toLocaleString()} target (${fmtSigned(delta)} lead) at ${fmtSigned(netPace)} pts/hr.`;
        } else if (delta > 0 && netPace >= 0) {
            stateKey = 'WINNING_LOCKING';
            stateLabel = 'WINNING — LOCKING';
            badgeClass = 'good';
            phaseLabel = 'LIVE WAR — TURTLE';
            stateSummary = `Ahead by +${delta.toLocaleString()} pts at ${fmtSigned(netPace)} pts/hr net pace${ourEtaHrs !== null ? ` (~${ourEtaHrs}h to ${decayedTarget.toLocaleString()} target)` : ''}.`;
        } else if (delta > 0 && netPace < 0) {
            stateKey = 'WINNING_AT_RISK';
            stateLabel = 'WINNING — LEAD AT RISK';
            badgeClass = 'caution';
            phaseLabel = 'LIVE WAR — TURTLE';
            const hrsToFlip = (delta / Math.abs(netPace)).toFixed(1);
            stateSummary = `Ahead by +${delta.toLocaleString()} pts, but enemy outscoring us (${fmtSigned(netPace)}/hr) — lead lost in ~${hrsToFlip}h without defense/counter-hits.`;
        } else {
            stateKey = 'LOSING_COMEBACK';
            stateLabel = 'LOSING — COMEBACK POSSIBLE';
            badgeClass = 'enemy';
            phaseLabel = 'LIVE WAR — COMEBACK';
            stateSummary = `Trailing by ${Math.abs(delta).toLocaleString()} pts (${fmtSigned(netPace)} pts/hr net pace).`;
        }

        // Actual faction average respect/hit during this war
        let facHits = 0, facRespect = 0;
        for (const f of friendlies) {
            facHits += Number(f.warAttacks ?? f.attacks ?? 0);
            facRespect += Number(f.warRespectEarned ?? f.score ?? 0);
        }
        const factionAvgRespect = facHits >= 5 ? Number((facRespect / facHits).toFixed(2)) : 4.5;

        return {
            isLive, isSim, hasUpcomingWar, nowSec, startTs, elapsedHrs,
            ourScore, theirScore, delta,
            originalTarget, decayedTarget, hourlyDecayPts, decayActive, nextDecayUntilTs,
            w30, w60, netPace, ourRate, enemyRate,
            ourEtaHrs, enemyEtaHrs,
            stateKey, stateLabel, badgeClass, stateSummary, phaseLabel,
            factionAvgRespect
        };
    }

    // ─── Module 1: Ranked War Decay & Pace Simulator ──────────────────────────
    function renderSimulatorCard(model, friendlies, wi) {
        if (!model.isLive && !model.hasUpcomingWar && !model.isSim) {
            return `
            <div class="wb-strat-card wb-col-7">
                <div class="wb-strat-card-head">
                    <div>
                        <div class="wb-strat-card-title">Ranked War Decay &amp; Pace Simulator</div>
                        <div class="wb-strat-card-sub">Peacetime — No active or upcoming Ranked War</div>
                    </div>
                    <span class="wb-pill neutral">PEACETIME</span>
                </div>
                <div class="wb-empty-state" style="padding:26px 18px;">
                    <div style="font-weight:700;font-size:0.98rem;margin-bottom:6px;color:var(--text-primary,#f8fafc);">No Active Ranked War</div>
                    <div style="font-size:0.86rem;color:var(--text-secondary,#94a3b8);max-width:480px;margin:0 auto;">
                        Live target decay, required respect/hr, and energy projections automatically activate once Torn matches your faction into a Ranked War.
                    </div>
                </div>
            </div>`;
        }
        const horizon = Math.max(1, Number(simHorizonHrs || 8));
        const avgRes = Math.max(1.5, Number(simAvgRespectPerHit || model.factionAvgRespect || 4.5));

        const targetAfterHorizon = model.isLive
            ? Math.max(Math.round(model.originalTarget * 0.01), model.decayedTarget - Math.max(0, Math.floor((model.elapsedHrs + horizon) > 24 ? ((model.elapsedHrs + horizon) - Math.max(24, model.elapsedHrs)) : 0) * model.hourlyDecayPts))
            : model.decayedTarget;

        let reqNetPerHr = 0;
        let simGoalDesc = '';
        if (!model.isLive) {
            reqNetPerHr = Math.round(model.decayedTarget / horizon);
            simGoalDesc = `Pre-war opening push to hit ${model.decayedTarget.toLocaleString()} lead in ${horizon}h`;
        } else if (simStrategyMode === 'closeout') {
            const neededDelta = Math.max(0, targetAfterHorizon - model.delta);
            reqNetPerHr = Math.round(neededDelta / horizon);
            simGoalDesc = `Reach ${targetAfterHorizon.toLocaleString()} decayed lead target within ${horizon}h`;
        } else if (simStrategyMode === 'turtle') {
            reqNetPerHr = model.delta > 0 ? 0 : Math.round(Math.abs(model.delta) / horizon);
            simGoalDesc = model.delta > 0
                ? 'Hold current lead: match enemy output, zero unshielded leaks'
                : 'Stabilize & erase deficit before transitioning to turtle';
        } else {
            // Push / Comeback: overtake lead (+buffer) if trailing, or widen lead by +35% gap
            const goalDelta = model.delta < 0 ? Math.abs(model.delta) + 250 : Math.max(300, Math.round((targetAfterHorizon - model.delta) * 0.5));
            reqNetPerHr = Math.round(goalDelta / horizon);
            simGoalDesc = model.delta < 0
                ? `Erase ${Math.abs(model.delta).toLocaleString()} deficit + build +250 cushion in ${horizon}h`
                : `Extend lead by +${goalDelta.toLocaleString()} pts over ${horizon}h`;
        }

        // Gross respect needed = required net swing + enemy's current gross pace
        const assumedEnemyHr = simStrategyMode === 'turtle' ? Math.round(model.enemyRate * 0.5) : model.enemyRate;
        const reqGrossRespectHr = Math.max(0, reqNetPerHr + assumedEnemyHr);
        const reqHitsHr = Math.ceil(reqGrossRespectHr / avgRes);
        const energyHr = reqHitsHr * 25;
        const totalEnergy = energyHr * horizon;
        const xanEq = Math.ceil(totalEnergy / 250);

        const onlineCount = friendlies.filter(f => f.onlineStatus === 'Online' || f.onlineStatus === 'Idle').length;
        const activeCount = friendlies.filter(f => (f.state === 'Okay' || f.state === 'Hospital') && (f.onlineStatus === 'Online' || f.onlineStatus === 'Idle')).length;
        // Natural energy + refill + ~1 xan/8h gives ~30E/hr sustainable baseline per active hitter (~1.2 hits/hr each, up to ~2.5 hits/hr stacked)
        const maxSustainableHitsHr = Math.max(2, Math.round(activeCount * 1.8));
        const isSustainable = reqHitsHr <= maxSustainableHitsHr;

        const decayClockText = model.nextDecayUntilTs > 0
            ? `<span data-strat-decay-until="${model.nextDecayUntilTs}" class="wb-tnum">${fmtRelSec(model.nextDecayUntilTs - model.nowSec)}</span>`
            : 'N/A';

        return `
            <div class="wb-card accent-${model.badgeClass === 'good' ? 'good' : (model.badgeClass === 'enemy' ? 'enemy' : 'caution')}" data-card-id="strat-simulator">
                <div class="wb-card-header">
                    <div class="wb-card-head-left">
                        <span class="wb-card-icon">🧮</span>
                        <div class="wb-card-title-wrap">
                            <div class="wb-card-title">Ranked War Decay &amp; Pace Simulator</div>
                            <div class="wb-card-sub">${esc(simGoalDesc)}</div>
                        </div>
                    </div>
                    <span class="wb-badge ${model.badgeClass} wb-nowrap">${esc(model.stateLabel)}</span>
                </div>
                <div class="wb-card-body" style="display:flex;flex-direction:column;gap:10px;">
                    <div style="font-size:0.77rem;color:var(--text-secondary);padding:8px 10px;border-radius:7px;background:rgba(255,255,255,0.03);border-left:3px solid ${model.badgeClass === 'good' ? 'var(--war-green)' : (model.badgeClass === 'enemy' ? 'var(--war-red)' : 'var(--war-amber)')};">
                        ${esc(model.stateSummary)}
                    </div>

                    <div class="wb-sim-kpi-grid">
                        <div class="wb-sim-kpi-box">
                            <div class="wb-sim-kpi-label">Score &amp; Delta</div>
                            <div class="wb-sim-kpi-val" style="color:${model.delta > 0 ? 'var(--war-green)' : (model.delta < 0 ? 'var(--war-red)' : 'var(--text-primary)')};">${model.ourScore.toLocaleString()} - ${model.theirScore.toLocaleString()}</div>
                            <div style="font-size:0.68rem;color:var(--text-tertiary);" class="wb-nowrap">${fmtSigned(model.delta)} net lead</div>
                        </div>
                        <div class="wb-sim-kpi-box">
                            <div class="wb-sim-kpi-label">Decayed Target</div>
                            <div class="wb-sim-kpi-val" style="color:var(--war-amber);">${model.decayedTarget.toLocaleString()}</div>
                            <div style="font-size:0.68rem;color:var(--text-tertiary);" class="wb-nowrap">Orig ${model.originalTarget.toLocaleString()} (-${model.hourlyDecayPts}/hr)</div>
                        </div>
                        <div class="wb-sim-kpi-box">
                            <div class="wb-sim-kpi-label">30m / 1h Net Pace</div>
                            <div class="wb-sim-kpi-val" style="color:${model.netPace >= 0 ? 'var(--war-green)' : 'var(--war-red)'};">${fmtSigned(model.w30.netLeadPerHr)} / ${fmtSigned(model.netPace)}</div>
                            <div style="font-size:0.68rem;color:var(--text-tertiary);" class="wb-nowrap">Us ${model.ourRate}/h vs Them ${model.enemyRate}/h</div>
                        </div>
                        <div class="wb-sim-kpi-box">
                            <div class="wb-sim-kpi-label">${model.decayActive ? 'Next Decay Tick' : 'Decay Starts In'}</div>
                            <div class="wb-sim-kpi-val" style="color:var(--wb-friendly);">${decayClockText}</div>
                            <div style="font-size:0.68rem;color:var(--text-tertiary);" class="wb-nowrap">${model.isLive ? `${model.elapsedHrs.toFixed(1)}h elapsed` : '24h after start'}</div>
                        </div>
                    </div>

                    <!-- Interactive Strategy Controls -->
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 10px;background:var(--bg-elevated);border:1px solid var(--border-subtle);border-radius:8px;">
                        <div class="wb-btn-group" style="gap:4px;">
                            <button type="button" class="btn-filter ${simStrategyMode === 'push' ? 'active' : ''}" onclick="window.wbSetStratSim('mode','push')">⚔️ Push / Comeback</button>
                            <button type="button" class="btn-filter ${simStrategyMode === 'turtle' ? 'active' : ''}" onclick="window.wbSetStratSim('mode','turtle')">🛡️ Hold &amp; Turtle</button>
                            <button type="button" class="btn-filter ${simStrategyMode === 'closeout' ? 'active' : ''}" onclick="window.wbSetStratSim('mode','closeout')">🏁 Close Out Now</button>
                        </div>
                        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                            <div class="wb-btn-group" style="gap:3px;">
                                ${[4, 8, 12, 24].map(h => `<button type="button" class="btn-filter ${horizon === h ? 'active' : ''}" style="padding:3px 7px;" onclick="window.wbSetStratSim('horizon',${h})">${h}h</button>`).join('')}
                            </div>
                            <label style="font-size:0.7rem;color:var(--text-tertiary);display:inline-flex;align-items:center;gap:4px;" class="wb-nowrap">
                                Avg Resp/Hit:
                                <select class="wb-select" style="padding:3px 6px;font-size:0.72rem;" onchange="window.wbSetStratSim('avg', this.value)">
                                    <option value="auto" ${simAvgRespectPerHit === null ? 'selected' : ''}>Faction (${model.factionAvgRespect.toFixed(2)})</option>
                                    <option value="3.5" ${simAvgRespectPerHit === 3.5 ? 'selected' : ''}>3.50 (Fast Farm)</option>
                                    <option value="4.5" ${simAvgRespectPerHit === 4.5 ? 'selected' : ''}>4.50 (Solid FF)</option>
                                    <option value="5.5" ${simAvgRespectPerHit === 5.5 ? 'selected' : ''}>5.50 (3.0x War)</option>
                                    <option value="6.5" ${simAvgRespectPerHit === 6.5 ? 'selected' : ''}>6.50 (Chain Bonus)</option>
                                </select>
                            </label>
                        </div>
                    </div>

                    <!-- Output Benchmarks -->
                    <div class="wb-sim-kpi-grid">
                        <div class="wb-sim-kpi-box">
                            <div class="wb-sim-kpi-label">Req Net Respect/hr</div>
                            <div class="wb-sim-kpi-val" style="color:var(--wb-friendly);">${fmtSigned(reqNetPerHr)}/hr</div>
                            <div style="font-size:0.68rem;color:var(--text-tertiary);" class="wb-nowrap">${reqGrossRespectHr.toLocaleString()} gross/hr</div>
                        </div>
                        <div class="wb-sim-kpi-box">
                            <div class="wb-sim-kpi-label">Required Hits/hr</div>
                            <div class="wb-sim-kpi-val" style="color:var(--war-green);">${plural(reqHitsHr, 'hit')}/hr</div>
                            <div style="font-size:0.68rem;color:var(--text-tertiary);" class="wb-nowrap">@ ${avgRes.toFixed(2)} pts/hit</div>
                        </div>
                        <div class="wb-sim-kpi-box">
                            <div class="wb-sim-kpi-label">Energy Budget (${horizon}h)</div>
                            <div class="wb-sim-kpi-val" style="color:var(--war-amber);">${totalEnergy.toLocaleString()} E</div>
                            <div style="font-size:0.68rem;color:var(--text-tertiary);" class="wb-nowrap">~${plural(xanEq, 'Xanax')} equiv</div>
                        </div>
                        <div class="wb-sim-kpi-box">
                            <div class="wb-sim-kpi-label">Roster Capacity</div>
                            <div class="wb-sim-kpi-val" style="color:${isSustainable ? 'var(--war-green)' : 'var(--war-red)'};">${isSustainable ? 'SUSTAINABLE' : 'STRETCHED'}</div>
                            <div style="font-size:0.68rem;color:var(--text-tertiary);" class="wb-nowrap">${plural(onlineCount, 'member')} active (~${maxSustainableHitsHr}/h max)</div>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }

    // ─── Module 2: Our-Side Vulnerability Audit (Defense) ─────────────────────
    function computeVulnerabilityAudit(friendlies, isLive) {
        const revivesOn = friendlies.filter(f => f.revivable === true);
        const sittingDucks = friendlies.filter(f => f.state === 'Okay' && f.onlineStatus !== 'Online');
        const okayOnlineCount = friendlies.filter(f => f.state === 'Okay' && f.onlineStatus === 'Online').length;
        const flying = friendlies.filter(f => f.state === 'Traveling' || f.state === 'Abroad' || (f.statusDescription || '').includes('Traveling'));
        const lowEnergy = friendlies.filter(f => typeof f.energyCurrent === 'number' && f.energyCurrent < (isLive ? 100 : 500));

        const totalFlags = revivesOn.length + sittingDucks.length + flying.length + (!isLive ? lowEnergy.length : 0);
        return { revivesOn, sittingDucks, okayOnlineCount, flying, lowEnergy, totalFlags };
    }

    function renderVulnerabilityCard(friendlies, isLive) {
        const v = computeVulnerabilityAudit(friendlies, isLive);
        const renderChipList = (arr, color, formatter) => {
            if (!arr.length) return '<span style="color:var(--text-tertiary);font-size:0.72rem;">None flagged right now.</span>';
            return arr.slice(0, 8).map(m => `<a href="https://www.torn.com/profiles.php?XID=${encodeURIComponent(m.id)}" target="_blank" rel="noopener noreferrer" class="wb-badge neutral wb-nowrap" style="text-decoration:none;border-color:${color};color:var(--text-primary);">${esc(formatter ? formatter(m) : m.name)}</a>`).join('')
                + (arr.length > 8 ? `<span class="wb-badge neutral wb-nowrap">+${arr.length - 8} more</span>` : '');
        };

        return `
            <div class="wb-card accent-${v.revivesOn.length > 0 ? 'enemy' : (v.sittingDucks.length > 0 ? 'caution' : 'good')}" data-card-id="strat-defense-audit">
                <div class="wb-card-header">
                    <div class="wb-card-head-left">
                        <span class="wb-card-icon">🛡️</span>
                        <div class="wb-card-title-wrap">
                            <div class="wb-card-title">Our-Side Vulnerability Audit</div>
                            <div class="wb-card-sub">Mistakes that leak respect &amp; enemy chains (${plural(v.totalFlags, 'flag')})</div>
                        </div>
                    </div>
                    <button type="button" class="wb-btn primary wb-nowrap" onclick="window.wbCopyDefenseWarning()">📋 Copy Warning</button>
                </div>
                <div class="wb-card-body" style="display:flex;flex-direction:column;gap:8px;font-size:0.74rem;">
                    <div style="background:var(--bg-elevated);border:1px solid ${v.revivesOn.length > 0 ? 'var(--wb-enemy-border)' : 'var(--border-subtle)'};border-radius:8px;padding:8px 10px;">
                        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;">
                            <strong style="color:${v.revivesOn.length > 0 ? 'var(--war-red)' : 'var(--war-green)'};">🚫 Revives ON (Highest Risk)</strong>
                            <span class="wb-badge ${v.revivesOn.length > 0 ? 'enemy' : 'good'} wb-nowrap">${v.revivesOn.length}</span>
                        </div>
                        <div style="display:flex;gap:4px;flex-wrap:wrap;">${renderChipList(v.revivesOn, 'rgba(239,68,68,0.45)')}</div>
                    </div>

                    <div style="background:var(--bg-elevated);border:1px solid ${v.sittingDucks.length > 0 ? 'var(--wb-caution-border)' : 'var(--border-subtle)'};border-radius:8px;padding:8px 10px;">
                        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;">
                            <strong style="color:var(--war-amber);">🎯 Okay &amp; Offline / Idle (&gt;15m)</strong>
                            <span class="wb-badge ${v.sittingDucks.length > 0 ? 'caution' : 'good'} wb-nowrap">${v.sittingDucks.length} (${v.okayOnlineCount} Online)</span>
                        </div>
                        <div style="display:flex;gap:4px;flex-wrap:wrap;">${renderChipList(v.sittingDucks, 'rgba(245,158,11,0.45)', m => `${m.name} (${m.onlineStatus})`)}</div>
                    </div>

                    <div style="background:var(--bg-elevated);border:1px solid var(--border-subtle);border-radius:8px;padding:8px 10px;">
                        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;">
                            <strong style="color:var(--war-blue);">✈️ Flying / Abroad (Landing Risk)</strong>
                            <span class="wb-badge neutral wb-nowrap">${v.flying.length}</span>
                        </div>
                        <div style="display:flex;gap:4px;flex-wrap:wrap;">${renderChipList(v.flying, 'rgba(59,130,246,0.45)')}</div>
                    </div>

                    <div style="background:var(--bg-elevated);border:1px solid var(--border-subtle);border-radius:8px;padding:8px 10px;">
                        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;">
                            <strong style="color:var(--text-secondary);">⚡ Low Energy / ${isLive ? 'Depleted (<100E)' : 'Unstacked (<500E)'}</strong>
                            <span class="wb-badge neutral wb-nowrap">${v.lowEnergy.length} tracked</span>
                        </div>
                        <div style="display:flex;gap:4px;flex-wrap:wrap;">${v.lowEnergy.length > 0 ? renderChipList(v.lowEnergy, 'rgba(148,163,184,0.35)', m => `${m.name} (${m.energyCurrent}E)`) : '<span style="color:var(--text-tertiary);font-size:0.72rem;">Linked member keys report sufficient energy.</span>'}</div>
                    </div>
                </div>
            </div>
        `;
    }

    // ─── Module 3: Faction vs. Faction Stat-Tier Matchup Matrix ───────────────
    const STAT_TIERS = [
        { label: '<250K', min: 0, max: 250000 },
        { label: '250K–1M', min: 250000, max: 1000000 },
        { label: '1M–5M', min: 1000000, max: 5000000 },
        { label: '5M–25M', min: 5000000, max: 25000000 },
        { label: '25M–100M', min: 25000000, max: 100000000 },
        { label: '100M+', min: 100000000, max: Infinity }
    ];

    function renderPowerMatrixCard(friendlies, enemies) {
        const tierRows = STAT_TIERS.map((t, idx) => {
            const us = friendlies.filter(f => typeof f.estStats === 'number' && f.estStats >= t.min && f.estStats < t.max);
            const them = enemies.filter(e => typeof e.estStats === 'number' && e.estStats >= t.min && e.estStats < t.max);
            const usOnline = us.filter(f => f.onlineStatus === 'Online' || f.onlineStatus === 'Idle').length;
            const themOkay = them.filter(e => e.state === 'Okay').length;

            // Compare our capacity in tier & tier above vs enemy count in tier
            const usStronger = friendlies.filter(f => typeof f.estStats === 'number' && f.estStats >= t.min).length;
            let tag = 'EVEN';
            let tagCls = 'neutral';
            if (them.length > 0 && us.length === 0 && usStronger < 3) {
                tag = 'ENEMY WHALE TIER';
                tagCls = 'enemy';
            } else if (us.length - them.length >= 2 || (them.length > 0 && usStronger >= them.length * 2 && t.min < 5e6)) {
                tag = 'OUR ADVANTAGE';
                tagCls = 'good';
            } else if (them.length - us.length >= 3 || (t.min >= 25e6 && them.length > us.length)) {
                tag = 'ENEMY WHALE TIER';
                tagCls = 'enemy';
            }

            return { ...t, idx, us, them, usOnline, themOkay, tag, tagCls };
        });

        const maxCount = Math.max(1, ...tierRows.map(r => Math.max(r.us.length, r.them.length)));

        return `
            <div class="wb-card accent-friendly" data-card-id="strat-power-matrix">
                <div class="wb-card-header">
                    <div class="wb-card-head-left">
                        <span class="wb-card-icon">📊</span>
                        <div class="wb-card-title-wrap">
                            <div class="wb-card-title">Faction vs. Faction Stat-Tier Matchup Matrix</div>
                            <div class="wb-card-sub">Click any bracket to inspect hitters vs. winnable targets</div>
                        </div>
                    </div>
                </div>
                <div class="wb-card-body" style="display:flex;flex-direction:column;gap:7px;">
                    ${tierRows.map(r => {
                        const usPct = Math.round((r.us.length / maxCount) * 100);
                        const themPct = Math.round((r.them.length / maxCount) * 100);
                        const isOpen = expandedTierIdx === r.idx;
                        return `
                            <div class="wb-tier-row ${isOpen ? 'expanded' : ''}" onclick="window.wbToggleTier(${r.idx})">
                                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:0.74rem;">
                                    <div style="display:flex;align-items:center;gap:8px;">
                                        <strong class="wb-tnum">${r.label}</strong>
                                        <span class="wb-badge ${r.tagCls} wb-nowrap" style="font-size:0.64rem;">${r.tag}</span>
                                    </div>
                                    <div class="wb-nowrap" style="font-size:0.7rem;color:var(--text-tertiary);">
                                        <span style="color:var(--wb-friendly);">Us ${r.us.length} (${r.usOnline} active)</span> • <span style="color:var(--wb-enemy);">Them ${r.them.length} (${r.themOkay} Okay)</span> ${isOpen ? '▴' : '▾'}
                                    </div>
                                </div>
                                <div class="wb-tier-bars">
                                    <div class="wb-tier-bar-track" title="Spider-Verse: ${r.us.length}">
                                        <div style="height:100%;width:${usPct}%;background:var(--wb-friendly);border-radius:4px;"></div>
                                    </div>
                                    <div class="wb-tier-bar-track" title="Opponent: ${r.them.length}">
                                        <div style="height:100%;width:${themPct}%;background:var(--wb-enemy);border-radius:4px;"></div>
                                    </div>
                                </div>
                                ${isOpen ? `
                                    <div class="wb-tier-drawer" onclick="event.stopPropagation()">
                                        <div>
                                            <div style="font-size:0.66rem;font-weight:800;color:var(--wb-friendly);margin-bottom:4px;">OUR HITTERS (${r.us.length})</div>
                                            ${r.us.length === 0 ? '<span style="color:var(--text-tertiary);">None in bracket</span>' : r.us.slice(0, 6).map(f => `<div style="display:flex;justify-content:space-between;padding:2px 0;"><span>${esc(f.name)}</span><span class="wb-tnum" style="color:var(--text-tertiary);">${fmtCompact(f.estStats)}</span></div>`).join('')}
                                        </div>
                                        <div>
                                            <div style="font-size:0.66rem;font-weight:800;color:var(--wb-enemy);margin-bottom:4px;">THEIR TARGETS (${r.them.length})</div>
                                            ${r.them.length === 0 ? '<span style="color:var(--text-tertiary);">None in bracket</span>' : r.them.slice(0, 6).map(e => `<div style="display:flex;justify-content:space-between;padding:2px 0;"><button type="button" class="wb-enemy-link" style="font-size:0.72rem;" onclick="inspectTarget('${escAttr(e.id)}','${escJs(e.name)}')">${esc(e.name)}</button><span class="wb-tnum" style="color:${e.state === 'Okay' ? 'var(--war-green)' : 'var(--text-tertiary)'};">${fmtCompact(e.estStats)} • ${esc(e.state)}</span></div>`).join('')}
                                        </div>
                                    </div>
                                ` : ''}
                            </div>
                        `;
                    }).join('')}
                </div>
            </div>
        `;
    }

    // ─── Module 4: Enemy Carry Suppression Board ──────────────────────────────
    function computeCarrySuppressors(enemies, friendlies, deep, cap) {
        const deepHistMap = new Map();
        (deep?.enemyFaction?.topWarCarries || []).forEach(c => deepHistMap.set(String(c.id), Number(c.avgScorePerWar || 0)));

        const scoredCarries = enemies.map(e => {
            const livePts = Number(e.score || 0);
            const liveHits = Number(e.warAttacks || e.attacks || 0);
            const histAvg = deepHistMap.get(String(e.id)) || 0;
            const carryPriority = livePts + histAvg * 0.35 + liveHits * 2;
            return { enemy: e, livePts, liveHits, histAvg, carryPriority };
        }).filter(c => c.carryPriority > 0 || typeof c.enemy.estStats === 'number')
            .sort((a, b) => b.carryPriority - a.carryPriority)
            .slice(0, 6);

        const friendlyPool = friendlies.filter(f => typeof f.estStats === 'number' && f.estStats > 0);
        const activePool = friendlyPool.filter(f => f.onlineStatus === 'Online' || f.onlineStatus === 'Idle');
        const searchPool = activePool.length > 0 ? activePool : friendlyPool;

        return scoredCarries.map(c => {
            const e = c.enemy;
            const tStats = typeof e.estStats === 'number' ? e.estStats : null;
            // Strict Winnability Gate for solo suppressors
            const soloOptions = tStats ? searchPool.map(f => {
                const gate = window.wbClassifyWinnability(tStats, f.estStats, cap);
                return { f, gate };
            }).filter(x => x.gate.soloWinnable).sort((a, b) => {
                const aOnline = a.f.onlineStatus === 'Online' ? 1 : 0;
                const bOnline = b.f.onlineStatus === 'Online' ? 1 : 0;
                if (bOnline !== aOnline) return bOnline - aOnline;
                return (b.gate.ff || 0) - (a.gate.ff || 0);
            }) : [];

            const fallbackAllSolo = (!soloOptions.length && tStats) ? friendlyPool.map(f => ({
                f, gate: window.wbClassifyWinnability(tStats, f.estStats, cap)
            })).filter(x => x.gate.soloWinnable).sort((a, b) => (b.gate.ff || 0) - (a.gate.ff || 0)) : [];

            const bestSolo = soloOptions[0] || fallbackAllSolo[0] || null;
            const groupHitters = !bestSolo
                ? [...searchPool].sort((a, b) => (b.estStats || 0) - (a.estStats || 0)).slice(0, 3)
                : [];
            return { ...c, bestSolo, groupHitters };
        });
    }

    function renderCarrySuppressionCard(carries, cap) {
        const now = Math.floor(Date.now() / 1000);
        return `
            <div class="wb-card accent-enemy" data-card-id="strat-carry-board">
                <div class="wb-card-header">
                    <div class="wb-card-head-left">
                        <span class="wb-card-icon">👑</span>
                        <div class="wb-card-title-wrap">
                            <div class="wb-card-title">Enemy Carry Suppression Board</div>
                            <div class="wb-card-sub">Top enemy earners matched to solo-winnable suppressors (&le;${cap.toFixed(2)}x stats) or 3-man assist squads</div>
                        </div>
                    </div>
                    <button type="button" class="wb-btn primary wb-nowrap" onclick="window.wbCopyCarryCallout()">📋 Copy Callout</button>
                </div>
                <div class="wb-card-body scrollable" style="max-height:430px;display:flex;flex-direction:column;gap:7px;">
                    ${carries.length === 0 ? '<div class="wb-empty-state">Waiting for enemy war report &amp; roster intelligence.</div>' : carries.map(c => {
                        const e = c.enemy;
                        const statusPill = e.state === 'Okay'
                            ? '<span class="wb-badge good wb-nowrap">🟢 Okay</span>'
                            : (e.state === 'Hospital' && e.until && e.until > now
                                ? `<span class="wb-badge caution wb-nowrap">🏥 <span data-until="${e.until}">${fmtRelSec(e.until - now)}</span></span>`
                                : (e.landingTime && e.landingTime > now
                                    ? `<span class="wb-badge neutral wb-nowrap">✈️ <span data-landing="${e.landingTime}">${fmtRelSec(e.landingTime - now)}</span></span>`
                                    : `<span class="wb-badge neutral wb-nowrap">${esc(e.state || 'Unknown')}</span>`));
                        const edFlag = e.hasEarlyDischarge ? '<span class="wb-badge caution wb-nowrap" title="Early Discharge Available">ED</span>' : (e.state === 'Hospital' && e.revivable === true && e.onlineStatus === 'Online' ? '<span class="wb-badge caution wb-nowrap">Bait</span>' : '');
                        const suppressorHtml = c.bestSolo
                            ? `<span style="color:var(--war-green);font-weight:700;">⚔️ ${esc(c.bestSolo.f.name)}</span> <span class="wb-tnum" style="color:var(--text-tertiary);">(FF ${c.bestSolo.gate.ff}x)</span>`
                            : (c.groupHitters.length > 0
                                ? `<span style="color:var(--war-amber);font-weight:700;">🤝 Group Assist: ${c.groupHitters.map(h => esc(h.name)).join(' + ')}</span>`
                                : '<span style="color:var(--text-tertiary);">Unscouted / Outscaled</span>');
                        return `
                            <div class="tactical-item-row" style="border-left:3px solid var(--wb-enemy);">
                                <div style="min-width:0;flex:1;">
                                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                                        <button type="button" class="wb-enemy-link" onclick="inspectTarget('${escAttr(e.id)}','${escJs(e.name)}')">${esc(e.name)}</button>
                                        ${statusPill}
                                        ${edFlag}
                                        <span class="wb-badge neutral wb-nowrap">${fmtCompact(e.estStats)}</span>
                                    </div>
                                    <div style="font-size:0.71rem;color:var(--text-tertiary);margin-top:3px;">
                                        ${c.livePts > 0 ? `${Math.round(c.livePts)} pts (${plural(c.liveHits, 'hit')})` : `Hist avg ${Math.round(c.histAvg)} pts`} • ${suppressorHtml}
                                    </div>
                                </div>
                                <button type="button" class="wb-btn wb-nowrap" onclick="window.wbAssignCarrySuppressor('${escAttr(e.id)}')">🎯 Assign</button>
                            </div>
                        `;
                    }).join('')}
                </div>
            </div>
        `;
    }

    // ─── Module 5: Smart Wave & Squad Assignment Planner ──────────────────────
    function computeWaveData(friendlies, enemies, viewer, attacks, cap) {
        const myStats = getViewerBattleStats(viewer);
        const now = Math.floor(Date.now() / 1000);
        const activeFriendlies = friendlies.filter(f => typeof f.estStats === 'number' && f.estStats > 0 && (f.onlineStatus === 'Online' || f.onlineStatus === 'Idle'));
        const poolF = activeFriendlies.length > 0 ? activeFriendlies : friendlies.filter(f => typeof f.estStats === 'number' && f.estStats > 0);

        // 1. Winnable Farm Wave (Viewer's winnable targets + online faction auto-pairings)
        const openCandidates = enemies.filter(e => e.state === 'Okay' || (e.state === 'Hospital' && e.until && e.until > now && (e.until - now) <= 180));
        const farmPairs = [];
        const usedT = new Set();
        const orderedHitters = [viewer.member, ...poolF.filter(f => String(f.id) !== String(viewer.member?.id))].filter(Boolean);
        for (const f of orderedHitters.slice(0, 12)) {
            let best = null;
            for (const t of openCandidates) {
                if (usedT.has(String(t.id))) continue;
                const gate = window.wbClassifyWinnability(t.estStats, f.estStats, cap);
                if (!gate.soloWinnable) continue;
                const hs = window.wbComputeHitScore(t, f.estStats);
                if (!best || hs.score > best.score) {
                    best = { friendly: f, target: t, ff: gate.ff, score: hs.score, gate };
                }
            }
            if (best) {
                usedT.add(String(best.target.id));
                farmPairs.push(best);
            }
        }
        // If faction pool lacked pairings, fill viewer's personal solo-winnable list so Owen777 / View-As always sees their winnable targets
        if (farmPairs.length === 0) {
            for (const t of openCandidates) {
                const gate = window.wbClassifyWinnability(t.estStats, myStats, cap);
                if (!gate.soloWinnable) continue;
                const hs = window.wbComputeHitScore(t, myStats);
                farmPairs.push({ friendly: viewer.member, target: t, ff: gate.ff, score: hs.score, gate });
                if (farmPairs.length >= 8) break;
            }
        }

        // 2. 5m Retal Watch
        const retals = [];
        const seenRetal = new Set();
        (attacks || []).forEach(atk => {
            const ts = Number(atk.timestamp_ended || atk.timestamp_started || 0);
            const age = now - ts;
            if (age < 0 || age > 300) return;
            if (atk.result !== 'Hospitalized' && atk.result !== 'Attacked') return;
            const eObj = enemies.find(e => String(e.id) === String(atk.attacker_id));
            const isFriendlyDef = friendlies.some(f => String(f.id) === String(atk.defender_id));
            if (eObj && isFriendlyDef && !seenRetal.has(String(eObj.id))) {
                seenRetal.add(String(eObj.id));
                const winnableHitters = poolF.filter(f => window.wbClassifyWinnability(eObj.estStats, f.estStats, cap).soloWinnable);
                retals.push({ enemy: eObj, victim: atk.defender_name || 'Ally', until: ts + 300, bestHitter: winnableHitters[0] || null });
            }
        });

        // 3. Hosp-Pop & Landing Ambush (next 30m)
        const upcoming = enemies
            .filter(e => (e.state === 'Hospital' && e.until && e.until > now && (e.until - now) <= 1800) || (e.landingTime && e.landingTime > now && (e.landingTime - now) <= 1800))
            .map(e => {
                const ts = e.state === 'Hospital' ? e.until : e.landingTime;
                const gate = window.wbClassifyWinnability(e.estStats, myStats, cap);
                return { enemy: e, ts, offsetSec: Math.max(0, ts - now), isFlying: e.state !== 'Hospital', gate };
            })
            .sort((a, b) => a.offsetSec - b.offsetSec);
        const waves = [];
        let i = 0;
        while (i < upcoming.length) {
            const start = upcoming[i].offsetSec;
            const cluster = upcoming.filter(x => x.offsetSec >= start && x.offsetSec <= start + 90);
            if (cluster.length >= 3) {
                waves.push({ startSec: start, count: cluster.length, items: cluster });
                i += cluster.length;
            } else i++;
        }

        // 4. Group / Assist Targets (enemies >1.5x viewer stats or top unbeatable carries paired with 2-3 friendly hitters)
        const heavyHitters = [...friendlies].filter(f => typeof f.estStats === 'number' && f.estStats > 0).sort((a, b) => b.estStats - a.estStats);
        const assistTargets = enemies
            .filter(e => typeof e.estStats === 'number' && e.estStats > myStats * 1.5)
            .sort((a, b) => ((b.state === 'Okay' ? 1000 : 0) + (b.score || 0)) - ((a.state === 'Okay' ? 1000 : 0) + (a.score || 0)) || (a.estStats - b.estStats))
            .slice(0, 8)
            .map(e => {
                const gate = window.wbClassifyWinnability(e.estStats, myStats, cap);
                const squad = heavyHitters.slice(0, 3);
                return { enemy: e, gate, squad };
            });

        return { farmPairs, retals, upcoming, waves, assistTargets };
    }

    function renderWavePlannerCard(waveData, viewer, cap) {
        const tabs = [
            ['farm', `⚔️ Winnable Farm (${waveData.farmPairs.length})`],
            ['retal', `⚡ 5m Retal Watch (${waveData.retals.length})`],
            ['ambush', `🏥 Hosp & Landing (${waveData.upcoming.length})`],
            ['assist', `🤝 Group / Assist (${waveData.assistTargets.length})`]
        ];

        waveAssignCache = waveData.farmPairs;
        waveCopyText = waveData.farmPairs.map(p => `🎯 ${p.friendly.name} -> ${p.target.name} [${p.target.id}] (${p.target.state}, FF ${p.ff || '?'}x)`).join('\n');

        let bodyHtml = '';
        if (activeWaveTab === 'farm') {
            bodyHtml = waveData.farmPairs.length === 0
                ? `<div class="wb-empty-state">No open solo-winnable targets (&le;${cap.toFixed(2)}x of ${esc(viewer.member?.name || 'viewer')}'s stats) are Okay right now. Check Hosp &amp; Landing or Group / Assist tabs.</div>`
                : waveData.farmPairs.map(p => `
                    <div class="tactical-item-row" style="border-left:3px solid var(--wb-good);">
                        <div style="min-width:0;flex:1;">
                            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:0.77rem;">
                                <strong style="color:var(--wb-friendly);">${esc(p.friendly.name)}</strong>
                                <span style="color:var(--text-tertiary);">&rarr;</span>
                                <button type="button" class="wb-enemy-link" onclick="inspectTarget('${escAttr(p.target.id)}','${escJs(p.target.name)}')">${esc(p.target.name)}</button>
                                <span class="ff-pill ${p.ff >= 2.5 ? 'optimal' : ''} wb-nowrap">FF ${p.ff}x</span>
                                <span class="wb-badge neutral wb-nowrap">${fmtCompact(p.target.estStats)}</span>
                                ${p.target.hasEarlyDischarge ? '<span class="wb-badge caution wb-nowrap">ED</span>' : ''}
                            </div>
                            <div style="font-size:0.7rem;color:var(--text-tertiary);margin-top:2px;">
                                ${esc(p.gate.tag)} • ${esc(p.target.state)} • Attacker ${fmtCompact(p.friendly.estStats)}
                            </div>
                        </div>
                        <a href="https://www.torn.com/loader.php?sid=attack&user2ID=${encodeURIComponent(p.target.id)}" target="_blank" rel="noopener noreferrer" class="btn-attack-direct wb-nowrap">⚔️ Attack</a>
                    </div>
                `).join('');
        } else if (activeWaveTab === 'retal') {
            bodyHtml = waveData.retals.length === 0
                ? '<div class="wb-empty-state">No active retal windows right now (recent enemy attacks open a 5-minute 1.5x respect bonus).</div>'
                : waveData.retals.map(r => `
                    <div class="tactical-item-row" style="border-left:3px solid var(--war-amber);">
                        <div>
                            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                                <button type="button" class="wb-enemy-link" onclick="inspectTarget('${escAttr(r.enemy.id)}','${escJs(r.enemy.name)}')">${esc(r.enemy.name)}</button>
                                <span class="wb-badge caution wb-nowrap">1.5x <span data-retal-until="${r.until}">...</span></span>
                                <span class="wb-badge neutral wb-nowrap">${fmtCompact(r.enemy.estStats)}</span>
                            </div>
                            <div style="font-size:0.7rem;color:var(--text-tertiary);margin-top:2px;">Hit ${esc(r.victim)} • ${r.bestHitter ? `Best solo: ${esc(r.bestHitter.name)}` : 'Group Assist Recommended'}</div>
                        </div>
                        <a href="https://www.torn.com/loader.php?sid=attack&user2ID=${encodeURIComponent(r.enemy.id)}" target="_blank" rel="noopener noreferrer" class="btn-attack-direct wb-nowrap">⚡ Retal</a>
                    </div>
                `).join('');
        } else if (activeWaveTab === 'ambush') {
            const waveBanner = waveData.waves.length > 0
                ? `<div class="wb-order-item" style="border-left:3px solid var(--wb-caution);font-size:0.73rem;">🌊 <strong>${plural(waveData.waves.length, 'ambush cluster')}</strong> next 30m — Peak: <strong>${plural(waveData.waves[0].count, 'target')}</strong> exiting in ~${Math.ceil(waveData.waves[0].startSec / 60)}m</div>`
                : '';
            bodyHtml = waveBanner + (waveData.upcoming.length === 0
                ? '<div class="wb-empty-state">No hospital exits or flight landings in the next 30 minutes.</div>'
                : waveData.upcoming.slice(0, 12).map(u => `
                    <div class="tactical-item-row">
                        <div style="min-width:0;flex:1;">
                            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:0.76rem;">
                                <span class="wb-badge neutral wb-nowrap">${u.isFlying ? '✈️ Land' : '🏥 Exit'}</span>
                                <button type="button" class="wb-enemy-link" onclick="inspectTarget('${escAttr(u.enemy.id)}','${escJs(u.enemy.name)}')">${esc(u.enemy.name)}</button>
                                <span class="wb-badge ${u.gate.soloWinnable ? 'good' : 'caution'} wb-nowrap">${esc(u.gate.tag)}</span>
                                ${u.enemy.hasEarlyDischarge ? '<span class="wb-badge caution wb-nowrap">ED</span>' : ''}
                            </div>
                            <div style="font-size:0.7rem;color:var(--text-tertiary);margin-top:2px;">
                                Est ${fmtCompact(u.enemy.estStats)}${u.gate.ff ? ` • FF ${u.gate.ff}x` : ''} • ${u.enemy.claimedBy ? `Claimed @${esc(u.enemy.claimedBy)}` : 'Unclaimed'}
                            </div>
                        </div>
                        <div style="display:flex;align-items:center;gap:6px;" class="wb-nowrap">
                            <span class="wb-tnum" style="font-weight:800;color:var(--war-amber);">${Math.floor(u.offsetSec / 60)}m ${String(u.offsetSec % 60).padStart(2, '0')}s</span>
                            <button type="button" class="wb-btn" onclick="claimTarget?.('${escAttr(u.enemy.id)}')">Claim</button>
                        </div>
                    </div>
                `).join(''));
        } else {
            bodyHtml = waveData.assistTargets.length === 0
                ? '<div class="wb-empty-state">No enemies exceed 1.5x of current viewer battle stats.</div>'
                : waveData.assistTargets.map(a => `
                    <div class="tactical-item-row" style="border-left:3px solid var(--war-red);">
                        <div style="min-width:0;flex:1;">
                            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:0.76rem;">
                                <button type="button" class="wb-enemy-link" onclick="inspectTarget('${escAttr(a.enemy.id)}','${escJs(a.enemy.name)}')">${esc(a.enemy.name)}</button>
                                <span class="wb-badge enemy wb-nowrap">${esc(a.gate.tag)}</span>
                                <span class="wb-badge neutral wb-nowrap">${fmtCompact(a.enemy.estStats)}</span>
                                <span class="wb-badge neutral wb-nowrap">${esc(a.enemy.state)}</span>
                            </div>
                            <div style="font-size:0.7rem;color:var(--text-tertiary);margin-top:2px;">
                                Suggested Squad: ${a.squad.length > 0 ? a.squad.map(s => `${esc(s.name)} (${fmtCompact(s.estStats)})`).join(', ') : 'Top 2–3 Online Hitters'}
                            </div>
                        </div>
                        <button type="button" class="wb-btn wb-nowrap" onclick="window.wbCopyAssistSquad('${escAttr(a.enemy.id)}','${escJs(a.enemy.name)}')">📋 Ping Squad</button>
                    </div>
                `).join('');
        }

        return `
            <div class="wb-card accent-good" data-card-id="strat-wave-planner">
                <div class="wb-card-header" style="flex-direction:column;align-items:stretch;gap:8px;">
                    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                        <div class="wb-card-head-left">
                            <span class="wb-card-icon">🎯</span>
                            <div class="wb-card-title-wrap">
                                <div class="wb-card-title">Smart Wave &amp; Squad Assignment Planner</div>
                                <div class="wb-card-sub">Strict Winnability Gate active for ${esc(viewer.member?.name || 'You')} (${fmtCompact(getViewerBattleStats(viewer))})</div>
                            </div>
                        </div>
                        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                            <select class="wb-select" onchange="window.wbSetWinnabilityCap(this.value)" title="Solo stat ratio cap">
                                <option value="1" ${cap === 1 ? 'selected' : ''}>Conservative (1.0x)</option>
                                <option value="1.25" ${cap === 1.25 ? 'selected' : ''}>Balanced (1.25x)</option>
                                <option value="1.5" ${cap === 1.5 ? 'selected' : ''}>Aggressive (1.5x)</option>
                            </select>
                            <button type="button" class="wb-btn primary wb-nowrap" onclick="window.wbCopyAssignments()">📋 Copy Pings</button>
                            <button type="button" class="wb-btn good wb-nowrap" onclick="window.wbClaimAllAssigned()">🎯 Claim (${waveData.farmPairs.length})</button>
                        </div>
                    </div>
                    <div class="filter-group" style="flex-wrap:wrap;gap:4px;">
                        ${tabs.map(([k, lbl]) => `<button type="button" class="btn-filter ${activeWaveTab === k ? 'active' : ''}" onclick="window.wbSetWaveTab('${k}')">${lbl}</button>`).join('')}
                    </div>
                </div>
                <div class="wb-card-body scrollable" style="max-height:360px;display:flex;flex-direction:column;gap:6px;">
                    ${bodyHtml}
                </div>
            </div>
        `;
    }

    // ─── Module 6: 24-Hour TCT Push & Danger Windows ──────────────────────────
    function computePresenceWindows(room) {
        const oursP = room?.presence?.ours || [];
        const theirsP = room?.presence?.theirs || [];
        const rows = [];
        for (let h = 0; h < 24; h++) {
            const oPct = Number(oursP[h]?.avgOnlinePct || 0);
            const tPct = Number(theirsP[h]?.avgOnlinePct || 0);
            rows.push({ hour: h, oPct, tPct, edge: oPct - tPct });
        }
        const topPush = [...rows].sort((a, b) => b.edge - a.edge).slice(0, 3);
        const topDanger = [...rows].sort((a, b) => a.edge - b.edge).slice(0, 2);
        return { rows, topPush, topDanger, hasSamples: rows.some(r => r.oPct > 0 || r.tPct > 0) };
    }

    function renderPresenceWindowsCard(presData) {
        const curUtcHour = new Date().getUTCHours();
        return `
            <div class="wb-card accent-neutral" data-card-id="strat-push-windows">
                <div class="wb-card-header">
                    <div class="wb-card-head-left">
                        <span class="wb-card-icon">🕒</span>
                        <div class="wb-card-title-wrap">
                            <div class="wb-card-title">24-Hour TCT Push &amp; Danger Windows</div>
                            <div class="wb-card-sub">Current time: <strong class="wb-tnum wb-nowrap">${String(curUtcHour).padStart(2, '0')}:00 TCT</strong></div>
                        </div>
                    </div>
                </div>
                <div class="wb-card-body" style="display:flex;flex-direction:column;gap:10px;">
                    <div style="position:relative;height:180px;width:100%;">
                        <canvas id="wb-strat-presence-canvas"></canvas>
                    </div>
                    ${!presData.hasSamples ? '<div class="wb-empty-state" style="padding:8px;">Collecting 24h presence samples...</div>' : `
                        <div>
                            <div style="font-size:0.68rem;font-weight:800;color:var(--war-green);margin-bottom:4px;">⚡ TOP 3 PUSH WINDOWS (OUR ADVANTAGE)</div>
                            <div style="display:flex;flex-direction:column;gap:4px;">
                                ${presData.topPush.map((w, idx) => `
                                    <div class="wb-order-item" style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:5px 8px;border-left:3px solid var(--war-green);">
                                        <span class="wb-nowrap"><span class="wb-badge good">#${idx + 1}</span> <strong class="wb-tnum" style="margin-left:4px;">${String(w.hour).padStart(2, '0')}:00 TCT</strong></span>
                                        <span class="wb-tnum wb-nowrap" style="font-size:0.72rem;color:var(--war-green);">Us ${w.oPct}% vs Them ${w.tPct}% (${fmtSigned(w.edge)}%)</span>
                                    </div>
                                `).join('')}
                            </div>
                        </div>
                        <div>
                            <div style="font-size:0.68rem;font-weight:800;color:var(--war-red);margin-bottom:4px;">🛡️ TOP 2 DANGER WINDOWS (TURTLE / HOSP)</div>
                            <div style="display:flex;flex-direction:column;gap:4px;">
                                ${presData.topDanger.map((w, idx) => `
                                    <div class="wb-order-item" style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:5px 8px;border-left:3px solid var(--war-red);">
                                        <span class="wb-nowrap"><span class="wb-badge enemy">!${idx + 1}</span> <strong class="wb-tnum" style="margin-left:4px;">${String(w.hour).padStart(2, '0')}:00 TCT</strong></span>
                                        <span class="wb-tnum wb-nowrap" style="font-size:0.72rem;color:var(--war-red);">Us ${w.oPct}% vs Them ${w.tPct}% (${fmtSigned(w.edge)}%)</span>
                                    </div>
                                `).join('')}
                            </div>
                        </div>
                    `}
                </div>
            </div>
        `;
    }

    function mountPresenceChart(presData) {
        const cEl = document.getElementById('wb-strat-presence-canvas');
        if (!cEl || typeof Chart === 'undefined') return;
        const curHr = new Date().getUTCHours();
        const labels = presData.rows.map(r => `${String(r.hour).padStart(2, '0')}:00`);
        const nowLinePlugin = {
            id: 'wbCurrentTctLine',
            afterDatasetsDraw(chart) {
                const { ctx, chartArea, scales } = chart;
                if (!chartArea || !scales?.x) return;
                const x = scales.x.getPixelForValue(curHr);
                if (typeof x !== 'number' || isNaN(x)) return;
                ctx.save();
                ctx.strokeStyle = '#f59e0b';
                ctx.lineWidth = 1.5;
                ctx.setLineDash([4, 3]);
                ctx.beginPath();
                ctx.moveTo(x, chartArea.top);
                ctx.lineTo(x, chartArea.bottom);
                ctx.stroke();
                ctx.fillStyle = '#f59e0b';
                ctx.font = '700 9px Inter, sans-serif';
                ctx.fillText('NOW', Math.min(chartArea.right - 24, x + 3), chartArea.top + 10);
                ctx.restore();
            }
        };

        if (typeof window.wbUpsertChart === 'function' && presenceChartInst && presenceChartInst.canvas === cEl) {
            presenceChartInst = window.wbUpsertChart(presenceChartInst, cEl, () => ({
                type: 'line',
                data: {
                    labels,
                    datasets: [
                        { label: 'Us Online %', data: presData.rows.map(r => r.oPct), borderColor: '#3b82f6', backgroundColor: 'rgba(59,130,246,0.14)', borderWidth: 2, fill: true, tension: 0.3, pointRadius: 1.5 },
                        { label: 'Enemy Online %', data: presData.rows.map(r => r.tPct), borderColor: '#ef4444', backgroundColor: 'rgba(239,68,68,0.10)', borderWidth: 2, fill: true, tension: 0.3, pointRadius: 1.5 }
                    ]
                },
                options: {
                    animation: false,
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { labels: { color: '#94a3b8', font: { size: 10 } } } },
                    scales: {
                        x: { grid: { display: false }, ticks: { color: '#64748b', maxTicksLimit: 8, font: { size: 9 } } },
                        y: { beginAtZero: true, max: 100, grid: { color: 'rgba(255,255,255,0.04)' }, ticks: { color: '#64748b', font: { size: 9 } } }
                    }
                }
            }));
            return;
        }
        if (presenceChartInst) { try { presenceChartInst.destroy(); } catch (_) {} }
        presenceChartInst = new Chart(cEl.getContext('2d'), {
            type: 'line',
            plugins: [nowLinePlugin],
            data: {
                labels,
                datasets: [
                    { label: 'Us Online %', data: presData.rows.map(r => r.oPct), borderColor: '#3b82f6', backgroundColor: 'rgba(59,130,246,0.14)', borderWidth: 2, fill: true, tension: 0.3, pointRadius: 1.5 },
                    { label: 'Enemy Online %', data: presData.rows.map(r => r.tPct), borderColor: '#ef4444', backgroundColor: 'rgba(239,68,68,0.10)', borderWidth: 2, fill: true, tension: 0.3, pointRadius: 1.5 }
                ]
            },
            options: {
                animation: false,
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { labels: { color: '#94a3b8', font: { size: 10 } } } },
                scales: {
                    x: { grid: { display: false }, ticks: { color: '#64748b', maxTicksLimit: 8, font: { size: 9 } } },
                    y: { beginAtZero: true, max: 100, grid: { color: 'rgba(255,255,255,0.04)' }, ticks: { color: '#64748b', font: { size: 9 } } }
                }
            }
        });
    }

    // ─── Alerts Preferences & Brief Builders ──────────────────────────────────
    function getAlertPrefs() {
        try {
            return { chainLow: true, bonusNear: true, hospSoon: true, vibrate: false, ...(JSON.parse(localStorage.getItem(ALERTS_PREF_KEY) || '{}')) };
        } catch (_) {
            return { chainLow: true, bonusNear: true, hospSoon: true, vibrate: false };
        }
    }

    function buildEditableWarBriefText() {
        const p = window.currentWarboardData || {};
        const wi = p.warInfo || {};
        const us = wi.myFaction || {};
        const them = wi.enemyFaction || {};
        const friendlies = window.currentFriendlyData || [];
        const enemies = window.currentEnemyData || [];
        const room = window.wbState?.roomData || {};
        const model = computeWarCommandModel(p, room, friendlies);
        const viewer = resolveStrategyViewer(friendlies);
        const cap = Number(window.wbState?.winnabilityCap || 1.25);
        const waveData = computeWaveData(friendlies, enemies, viewer, p.recentAttacks || [], cap);

        const openCalls = waveData.farmPairs.slice(0, 4).map(x => `• ${x.friendly.name} -> ${x.target.name} [${x.target.id}] (FF ${x.ff || '?'}x)`).join('\n') || '• Hold chains & wait for hosp exits';
        const vul = computeVulnerabilityAudit(friendlies, model.isLive);
        const revWarn = vul.revivesOn.length > 0 ? `\n⚠️ **Revives ON:** ${vul.revivesOn.slice(0, 6).map(m => m.name).join(', ')}` : '';
        return `**⚔️ WAR COMMAND BRIEF — ${us.name || 'Spider-Verse'} vs ${them.name || 'Opponent'}**\nStatus: **${model.stateLabel}**\nScore: **${model.ourScore.toLocaleString()}** - **${model.theirScore.toLocaleString()}** (${fmtSigned(model.delta)} | Target: ${model.decayedTarget.toLocaleString()})\nPace (1h): **${fmtSigned(model.netPace)} pts/hr** (Us ${model.ourRate}/hr vs Them ${model.enemyRate}/hr)\n\n**🎯 Winnable Priority Targets:**\n${openCalls}${revWarn}`;
    }

    // ─── Main 12-Column Strategy Lab Renderer ─────────────────────────────────
    function renderStrategyLabHtml() {
        const root = document.getElementById('wb-strategy-lab-root');
        if (!root) return;
        const enemies = window.currentEnemyData || [];
        const friendlies = window.currentFriendlyData || [];
        const payload = window.currentWarboardData || {};
        const wi = payload.warInfo || {};
        const room = window.wbState?.roomData || {};
        const deep = window.wbDeepMatchup || {};

        const viewer = resolveStrategyViewer(friendlies);
        const cap = Number(window.wbState?.winnabilityCap || 1.25);
        const model = computeWarCommandModel(payload, room, friendlies);
        const carries = computeCarrySuppressors(enemies, friendlies, deep, cap);
        const waveData = computeWaveData(friendlies, enemies, viewer, payload.recentAttacks || [], cap);
        const presData = computePresenceWindows(room);
        const prefs = getAlertPrefs();

        const sortedRoster = [...friendlies].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
        const stratHtml = `
            <div class="wb-strat-grid">
                <!-- Top Strip (12 cols): Command Action Bar -->
                <div class="wb-col-12">
                    <div class="wb-strat-topbar">
                        <div class="wb-strat-topbar-left">
                            <span class="wb-badge ${model.badgeClass} wb-nowrap">${esc(model.phaseLabel)}</span>
                            <span class="wb-badge neutral wb-nowrap">${esc(wi.myFaction?.name || 'Spider-Verse')} vs ${esc(wi.enemyFaction?.name || wi.upcomingWar?.enemyFaction?.name || 'Opponent')}</span>
                            <label style="display:inline-flex;align-items:center;gap:6px;font-size:0.74rem;color:var(--text-secondary);" class="wb-nowrap">
                                <span>View As:</span>
                                <select class="wb-select" onchange="window.wbSetViewAs(this.value)">
                                    <option value="" ${!viewer.isOverride ? 'selected' : ''}>👤 Auto: ${esc(viewer.autoLabel)} (${fmtCompact(getViewerBattleStats({ member: friendlies.find(f => String(f.name || '').toLowerCase() === String(viewer.autoLabel || '').toLowerCase()) || viewer.member, isOverride: false }))})</option>
                                    ${sortedRoster.map(f => `<option value="${escAttr(f.id)}" ${viewer.isOverride && String(viewer.member?.id) === String(f.id) ? 'selected' : ''}>${esc(f.name)} (${fmtCompact(f.estStats)})</option>`).join('')}
                                </select>
                            </label>
                        </div>
                        <div class="wb-strat-topbar-right">
                            <button type="button" class="wb-btn primary wb-nowrap" onclick="window.wbOpenStratModal('brief')">📋 One-Click War Brief</button>
                            <div class="wb-alerts-anchor">
                                <button type="button" class="wb-btn wb-nowrap" onclick="window.wbToggleAlertsPopover()">🔔 Smart Alerts ${alertsPopoverOpen ? '▴' : '▾'}</button>
                                ${alertsPopoverOpen ? `
                                    <div class="wb-alerts-popover" onclick="event.stopPropagation()">
                                        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                                            <strong style="font-size:0.78rem;">🔔 Smart Alert Preferences</strong>
                                            <button type="button" class="wb-btn" style="padding:2px 6px;font-size:0.68rem;" onclick="if(typeof playBeepSound==='function')playBeepSound(920,0.18);window.showToast?.('Audio alert chime tested','blue');">🔊 Test</button>
                                        </div>
                                        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:0.72rem;">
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
                                    </div>
                                ` : ''}
                            </div>
                            <button type="button" class="wb-btn caution wb-nowrap" onclick="window.wbOpenStratModal('broadcast')">📣 Broadcast Orders</button>
                        </div>
                    </div>
                </div>

                <!-- Row 1: Simulator (7 cols) + Vulnerability Audit (5 cols) -->
                <div class="wb-col-7">${renderSimulatorCard(model, friendlies, wi)}</div>
                <div class="wb-col-5">${renderVulnerabilityCard(friendlies, model.isLive)}</div>

                <!-- Row 2: Stat-Tier Matchup Matrix (6 cols) + Carry Suppression Board (6 cols) -->
                <div class="wb-col-6">${renderPowerMatrixCard(friendlies, enemies)}</div>
                <div class="wb-col-6">${renderCarrySuppressionCard(carries, cap)}</div>

                <!-- Row 3: Smart Wave & Squad Planner (7 cols) + 24h TCT Windows (5 cols) -->
                <div class="wb-col-7">${renderWavePlannerCard(waveData, viewer, cap)}</div>
                <div class="wb-col-5">${renderPresenceWindowsCard(presData)}</div>
            </div>

            ${modalKind ? `
                <div class="wb-strat-modal-backdrop" onclick="window.wbCloseStratModal()">
                    <div class="wb-strat-modal" onclick="event.stopPropagation()">
                        <div style="display:flex;justify-content:space-between;align-items:center;">
                            <strong style="font-size:0.95rem;">${modalKind === 'brief' ? '📋 Editable War Command Brief' : '📣 Broadcast War Orders to Discord & Board'}</strong>
                            <button type="button" class="wb-btn" onclick="window.wbCloseStratModal()">✕</button>
                        </div>
                        <textarea id="wb-strat-modal-text" class="wb-strat-textarea" oninput="window.wbSetModalDraft(this.value)">${esc(modalTextDraft)}</textarea>
                        <div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;">
                            <button type="button" class="wb-btn" onclick="window.wbCopyModalDraft()">📋 Copy to Clipboard</button>
                            <button type="button" class="wb-btn good" onclick="window.wbSendModalDraftToDiscord()">📣 Send to Discord</button>
                        </div>
                    </div>
                </div>
            ` : ''}
        `;

        // Skip DOM replacement while a modal textarea is actively focused so user edits aren't lost on 12s poll
        if (document.activeElement && document.activeElement.id === 'wb-strat-modal-text') return;

        const changed = window.wbSetHtmlSmooth ? window.wbSetHtmlSmooth(root, stratHtml) : ((root.innerHTML = stratHtml), true);
        if (changed) window.wbInitCards?.();
        window.wbUpdateUpdatedStamps?.();
        if (typeof window.tickCountdowns === 'function') window.tickCountdowns();
        mountPresenceChart(presData);
    }

    // ─── Right Rail Orders Board (Overview/Targets/Trajectory tabs) ──────────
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
        const viewer = resolveStrategyViewer(window.currentFriendlyData || []);
        const myStats = getViewerBattleStats(viewer);
        const okayTop = enemies
            .filter(e => e.state === 'Okay' && window.wbClassifyWinnability(e.estStats, myStats).soloWinnable)
            .map(e => ({ e, hs: window.wbComputeHitScore(e, myStats) }))
            .sort((a, b) => b.hs.score - a.hs.score)
            .slice(0, 3);

        const ordersHtml = `
            <div class="wb-card accent-caution" data-card-id="rail-orders">
                <div class="wb-card-header">
                    <div class="wb-card-head-left">
                        <span class="wb-card-icon">📋</span>
                        <div class="wb-card-title-wrap">
                            <div class="wb-card-title">Live Auto Command Sitrep</div>
                            <div class="wb-card-sub">100% automated for ${esc(viewer.member?.name || 'You')} (${fmtCompact(myStats)})</div>
                        </div>
                    </div>
                    <button type="button" class="wb-btn primary wb-nowrap" onclick="window.wbCopyWarBrief()" title="Copy Discord War Sitrep">📋 War Brief</button>
                </div>
                <div class="wb-card-body" style="display:flex;flex-direction:column;gap:8px;font-size:0.75rem;">
                    ${mu.winProbPct ? `
                        <div class="wb-order-item pinned" style="display:flex;justify-content:space-between;align-items:center;">
                            <span>📊 Matchup Outlook vs <strong>${esc(deep.enemyFaction?.name || wi.upcomingWar?.enemyFaction?.name || 'Opponent')}</strong></span>
                            <strong class="wb-tnum wb-nowrap" style="color:${mu.winProbPct >= 50 ? 'var(--wb-good)' : 'var(--wb-enemy)'};">${mu.winProbPct}% Win Prob</strong>
                        </div>
                    ` : ''}
                    ${carries.length > 0 ? `
                        <div class="wb-order-item">
                            <div style="font-size:0.68rem;color:var(--text-tertiary);font-weight:800;margin-bottom:4px;">👑 TOP ENEMY CARRIES</div>
                            ${carries.map(c => `<div style="display:flex;justify-content:space-between;"><span>${esc(c.name)}</span><span class="wb-tnum wb-nowrap" style="color:var(--wb-enemy);">${c.avgScorePerWar} avg/war</span></div>`).join('')}
                        </div>
                    ` : ''}
                    <div class="wb-order-item">
                        <div style="font-size:0.68rem;color:var(--text-tertiary);font-weight:800;margin-bottom:4px;">🎯 TOP WINNABLE STRIKES (${esc(viewer.member?.name || 'YOU')})</div>
                        ${okayTop.length === 0
                            ? '<div style="color:var(--text-tertiary);">No solo-winnable enemy targets Okay right now.</div>'
                            : okayTop.map(x => `<div style="display:flex;justify-content:space-between;padding:2px 0;">
                                <button type="button" class="wb-enemy-link" onclick="inspectTarget('${escAttr(x.e.id)}', '${escJs(x.e.name)}')">${esc(x.e.name)}</button>
                                <span class="wb-tnum wb-nowrap" style="color:var(--wb-good);">Score ${x.hs.score}${x.hs.ff ? ` • FF ${x.hs.ff}x` : ''}</span>
                            </div>`).join('')
                        }
                    </div>
                </div>
            </div>
        `;
        if (typeof window.wbSetHtmlSmooth === 'function') window.wbSetHtmlSmooth(el, ordersHtml);
        else el.innerHTML = ordersHtml;
    }

    // ─── Exported Controls & Hooks ────────────────────────────────────────────
    window.wbRenderStrategyLab = renderStrategyLabHtml;
    window.wbResizeStrategyCharts = function () {
        if (presenceChartInst) { try { presenceChartInst.resize(); } catch (_) {} }
    };
    window.wbSetViewAs = function (val) {
        if (window.wbState) window.wbState.viewAsOverrideId = String(val || '');
        renderStrategyLabHtml();
        renderOrdersRail();
        if (typeof window.renderEnemyTable === 'function') window.renderEnemyTable();
    };
    window.wbSetWinnabilityCap = function (val) {
        const num = Number(val) || 1.25;
        if (window.wbState) window.wbState.winnabilityCap = num;
        localStorage.setItem('wb_winnability_cap', String(num));
        renderStrategyLabHtml();
        if (typeof window.renderEnemyTable === 'function') window.renderEnemyTable();
    };
    window.wbSetStratSim = function (field, val) {
        if (field === 'mode') {
            simStrategyMode = val;
            localStorage.setItem('wb_strat_mode', val);
        } else if (field === 'horizon') {
            simHorizonHrs = Number(val) || 8;
            localStorage.setItem('wb_strat_horizon', String(simHorizonHrs));
        } else if (field === 'avg') {
            simAvgRespectPerHit = val === 'auto' ? null : Number(val);
        }
        renderStrategyLabHtml();
    };
    window.wbToggleTier = function (idx) {
        expandedTierIdx = expandedTierIdx === idx ? null : idx;
        renderStrategyLabHtml();
    };
    window.wbSetWaveTab = function (tab) {
        activeWaveTab = tab;
        renderStrategyLabHtml();
    };
    window.wbToggleAlertsPopover = function () {
        alertsPopoverOpen = !alertsPopoverOpen;
        renderStrategyLabHtml();
    };
    window.wbToggleAlertPref = function (k, val) {
        const p = getAlertPrefs();
        p[k] = !!val;
        localStorage.setItem(ALERTS_PREF_KEY, JSON.stringify(p));
        renderStrategyLabHtml();
    };
    window.wbEvaluateSmartAlerts = function () {
        const prefs = getAlertPrefs();
        const wi = window.currentWarboardData?.warInfo || {};
        const cTimeout = Number(wi.myFaction?.chainTimeout || 0);
        const cHits = Number(wi.myFaction?.chain || 0);
        const nowMs = Date.now();
        if (prefs.chainLow && cHits >= 10 && cTimeout > 0 && cTimeout <= 75) {
            const key = `chain_${Math.floor(cHits / 10)}`;
            if (nowMs - (window.wbState?.lastAlertSentTs?.[key] || 0) >= 90000) {
                window.wbState.lastAlertSentTs[key] = nowMs;
                if (prefs.vibrate && navigator.vibrate) { try { navigator.vibrate([120, 60, 120]); } catch (_) {} }
            }
        }
    };

    window.wbCopyDefenseWarning = function () {
        const friendlies = window.currentFriendlyData || [];
        const model = computeWarCommandModel(window.currentWarboardData || {}, window.wbState?.roomData || {}, friendlies);
        const v = computeVulnerabilityAudit(friendlies, model.isLive);
        const parts = [];
        if (v.revivesOn.length) parts.push(`🚫 **Turn Revives OFF:** ${v.revivesOn.map(m => m.name).join(', ')}`);
        if (v.sittingDucks.length) parts.push(`🏥 **Okay & Offline/Idle (Hosp/Med safely):** ${v.sittingDucks.map(m => m.name).join(', ')}`);
        if (v.flying.length) parts.push(`✈️ **Traveling / Watch Landing Ambush:** ${v.flying.map(m => m.name).join(', ')}`);
        if (!model.isLive && v.lowEnergy.length) parts.push(`⚡ **Low Energy Stack:** ${v.lowEnergy.map(m => `${m.name} (${m.energyCurrent}E)`).join(', ')}`);
        if (parts.length === 0) {
            window.showToast?.('Zero defensive vulnerabilities to warn about!', 'green');
            return;
        }
        navigator.clipboard?.writeText(`**🛡️ SPIDER-VERSE DEFENSE AUDIT**\n${parts.join('\n')}`);
        window.showToast?.('Copied defensive warning for Discord!', 'green');
    };

    window.wbCopyCarryCallout = function () {
        const carries = computeCarrySuppressors(window.currentEnemyData || [], window.currentFriendlyData || [], window.wbDeepMatchup || {}, Number(window.wbState?.winnabilityCap || 1.25));
        const lines = carries.map(c => {
            const sup = c.bestSolo
                ? `Assign ${c.bestSolo.f.name} (FF ${c.bestSolo.gate.ff}x)`
                : (c.groupHitters.length ? `Group Assist: ${c.groupHitters.map(h => h.name).join(' + ')}` : 'Monitor');
            return `• **${c.enemy.name}** [${c.enemy.id}] (${c.enemy.state}, ${fmtCompact(c.enemy.estStats)}) — ${sup}`;
        });
        navigator.clipboard?.writeText(`**👑 ENEMY CARRY SUPPRESSION ORDERS**\n${lines.join('\n')}`);
        window.showToast?.('Copied Carry Callout to clipboard!', 'green');
    };

    window.wbAssignCarrySuppressor = async function (enemyId) {
        if (typeof window.claimTarget === 'function') await window.claimTarget(enemyId);
        const carry = (window.currentEnemyData || []).find(e => String(e.id) === String(enemyId));
        if (carry) window.showToast?.(`Assigned & claimed suppressor target ${carry.name}`, 'green');
    };

    window.wbCopyAssignments = function () {
        if (!waveCopyText) return window.showToast?.('No winnable assignments generated to copy', 'amber');
        navigator.clipboard?.writeText(`**🎯 WINNABLE WAVE ASSIGNMENTS**\n${waveCopyText}`);
        window.showToast?.('Copied Discord assignment pings!', 'green');
    };

    window.wbClaimAllAssigned = async function () {
        const targets = [...new Set((waveAssignCache || []).filter(p => !p.target.claimedBy).map(p => p.target.id))].slice(0, 8);
        if (targets.length === 0) return window.showToast?.('All assigned targets already claimed.', 'blue');
        for (const id of targets) {
            if (typeof window.claimTarget === 'function') await window.claimTarget(id);
        }
        window.showToast?.(`Claimed ${plural(targets.length, 'assigned target')}!`, 'green');
    };

    window.wbCopyAssistSquad = function (enemyId, enemyName) {
        const heavy = [...(window.currentFriendlyData || [])].filter(f => typeof f.estStats === 'number').sort((a, b) => b.estStats - a.estStats).slice(0, 3);
        const msg = `🤝 **GROUP ASSIST NEEDED:** ${enemyName} [${enemyId}] — Squad: ${heavy.map(h => h.name).join(', ')}`;
        navigator.clipboard?.writeText(msg);
        window.showToast?.(`Copied Group Assist ping for ${enemyName}`, 'green');
    };

    window.wbOpenStratModal = function (kind) {
        modalKind = kind;
        modalTextDraft = kind === 'brief'
            ? buildEditableWarBriefText()
            : `**📣 COMMAND ORDERS**\n• Keep revives OFF at all times during war.\n• Coordinate hosp pops in Strategy Lab waves.\n• Hit targets within your 1.25x winnability bracket.`;
        renderStrategyLabHtml();
    };
    window.wbCloseStratModal = function () {
        modalKind = null;
        renderStrategyLabHtml();
    };
    window.wbSetModalDraft = function (txt) { modalTextDraft = txt; };
    window.wbCopyModalDraft = function () {
        navigator.clipboard?.writeText(modalTextDraft || '');
        window.showToast?.('Copied to clipboard!', 'green');
    };
    window.wbSendModalDraftToDiscord = async function () {
        const txt = String(modalTextDraft || '').trim();
        if (!txt) return;
        const wi = window.currentWarboardData?.warInfo || {};
        const us = wi.myFaction || {};
        const them = wi.enemyFaction || {};
        try {
            if (modalKind === 'broadcast') {
                await fetch('/api/warboard/orders', {
                    method: 'POST',
                    headers: getAuthHeaders(),
                    body: JSON.stringify({ text: txt.split('\n')[0].slice(0, 140), pinned: true, author: resolveStrategyViewer().member?.name || 'Leader' })
                }).catch(() => {});
            }
            const res = await fetch('/api/warboard/discord-alert', {
                method: 'POST',
                headers: getAuthHeaders(),
                body: JSON.stringify({
                    ruleKey: modalKind === 'brief' ? 'manual_sitrep' : 'command_orders',
                    force: true,
                    title: `${modalKind === 'brief' ? 'War Command Brief' : 'Command Orders'}: ${us.name || 'Spider-Verse'} vs ${them.name || 'Opponent'}`,
                    message: txt
                })
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
            window.showToast?.('Dispatched to Discord war channel!', 'green');
            modalKind = null;
            renderStrategyLabHtml();
        } catch (err) {
            window.showToast?.(`Discord relay skipped: ${err.message}`, 'amber');
        }
    };

    window.wbCopyWarBrief = function () {
        const txt = buildEditableWarBriefText();
        navigator.clipboard?.writeText(txt);
        window.showToast?.('Copied full Discord War Brief!', 'green');
    };
    window.wbRenderOrdersRail = renderOrdersRail;
    window.wbPostOrder = async function () {
        const inp = document.getElementById('wb-new-order-input');
        const text = inp?.value?.trim();
        if (!text) return;
        inp.value = '';
        try {
            const res = await fetch('/api/warboard/orders', {
                method: 'POST',
                headers: getAuthHeaders(),
                body: JSON.stringify({ text, pinned: true, author: resolveStrategyViewer().member?.name || 'Leader' })
            });
            const json = await res.json();
            if (json.orders) { cachedOrders = json.orders; renderOrdersRail(); }
        } catch (err) {
            window.showToast?.(`Failed to post order: ${err.message}`, 'red');
        }
    };
    window.wbDeleteOrder = async function (orderId) {
        try {
            const res = await fetch(`/api/warboard/orders/${encodeURIComponent(orderId)}`, { method: 'DELETE', headers: getAuthHeaders() });
            const json = await res.json();
            if (json.orders) { cachedOrders = json.orders; renderOrdersRail(); }
        } catch (_) {}
    };
    window.wbRelayDiscordSitrep = async function () {
        const txt = buildEditableWarBriefText();
        const wi = window.currentWarboardData?.warInfo || {};
        const us = wi.myFaction || {};
        const them = wi.enemyFaction || {};
        try {
            const res = await fetch('/api/warboard/discord-alert', {
                method: 'POST',
                headers: getAuthHeaders(),
                body: JSON.stringify({
                    ruleKey: 'manual_sitrep',
                    force: true,
                    title: `Warboard Sitrep: ${us.name || 'Spider-Verse'} vs ${them.name || 'Opponent'}`,
                    message: txt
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
        if (typeof window.renderEnemyTable === 'function') window.renderEnemyTable();
    });
})();
