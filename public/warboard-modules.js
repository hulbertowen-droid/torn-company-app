/* ══════════════════════════════════════════════════════════════════════════════
   FACTIONOS LIVE WARBOARD — PHASE 2–5 WAR-ROOM MODULES (public/warboard-modules.js)
   Strict isolation: loaded only by public/index.html.
   ══════════════════════════════════════════════════════════════════════════════ */
(function () {
    'use strict';

    window.wbModulesReady = true;
    let trajChart = null;
    let hourlyChart = null;
    let simCache = null;

    // ─── Shared Helpers ──────────────────────────────────────────────────────
    function esc(s) {
        return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }
    function fmtNum(n) { return Math.round(Number(n || 0)).toLocaleString(); }
    function fmtCompact(n) {
        const v = Number(n);
        if (!v || isNaN(v)) return '—';
        if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
        if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
        if (v >= 1e3) return `${(v / 1e3).toFixed(0)}K`;
        return String(Math.round(v));
    }
    function fmtTsTct(ts) {
        if (!ts) return '—';
        const d = new Date(ts * 1000);
        return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} TCT`;
    }
    function getAuthHeaders() {
        const h = {};
        const key = typeof window.getApiKey === 'function' ? window.getApiKey() : (localStorage.getItem('warboard_apikey') || '');
        const facId = typeof window.getMyCurrentFactionId === 'function' ? window.getMyCurrentFactionId() : '';
        if (key) h['x-api-key'] = key;
        if (facId) h['x-faction-id'] = facId;
        return h;
    }

    // ─── Synthetic 100v100 32-Hour Simulation Generator ───────────────────────
    function generateSimWorld() {
        if (simCache && (Date.now() - simCache._createdMs < 300000)) return simCache;
        const now = Math.floor(Date.now() / 1000);
        const warStart = now - 32 * 3600;
        const baseTarget = 15000;

        // Build 100 Friendly + 100 Enemy deterministic members
        const states = ['Okay', 'Hospital', 'Hospital', 'Hospital', 'Traveling', 'Abroad'];
        const onlineStates = ['Online', 'Idle', 'Offline', 'Offline'];
        const friendly = [];
        const enemy = [];
        for (let i = 1; i <= 100; i++) {
            const fStats = Math.round(Math.pow(10, 6.2 + ((i * 19) % 34) / 10));
            const eStats = Math.round(Math.pow(10, 6.1 + ((i * 23) % 35) / 10));
            const st = i <= 26 ? 'Okay' : (i <= 84 ? 'Hospital' : (i <= 93 ? 'Traveling' : 'Abroad'));
            const onl = i <= 32 ? 'Online' : (i <= 54 ? 'Idle' : 'Offline');
            const fOnl = i <= 36 ? 'Online' : (i <= 58 ? 'Idle' : 'Offline');
            // Cluster hospital pops cleanly to demonstrate waves in Strategy Lab
            let until = 0;
            if (st === 'Hospital') {
                if (i <= 31) until = now + 220 + (i - 27) * 14;
                else if (i <= 36) until = now + 780 + (i - 32) * 16;
                else until = now + 90 + ((i * 73) % 1650);
            }
            const landingTime = st === 'Traveling' ? (now + 120 + (i % 7) * 180) : 0;

            friendly.push({
                id: String(2100000 + i),
                name: i === 1 ? (window.myName || 'Commander') : `SpiderUnit_${i}`,
                level: 35 + (i % 65),
                position: i <= 3 ? 'Officer' : 'Member',
                state: i <= 34 ? 'Okay' : (i <= 74 ? 'Hospital' : 'Traveling'),
                until: i > 34 && i <= 74 ? now + 180 + (i * 41) % 1400 : 0,
                statusDescription: i <= 34 ? 'Okay' : (i <= 74 ? 'In hospital for 14 mins' : 'Returning from Cayman Islands'),
                onlineStatus: fOnl,
                lastActionRelative: fOnl === 'Online' ? '1 min ago' : `${5 + (i % 180)} mins ago`,
                lastActionTimestamp: now - (fOnl === 'Online' ? 60 : (5 + (i % 180)) * 60),
                estStats: fStats,
                isConfirmed: i % 2 === 0,
                statSource: i % 2 === 0 ? 'Member Key' : 'FF Est',
                warAttacks: Math.max(0, 28 - (i % 26)),
                attacks: Math.max(0, 32 - (i % 26)),
                assists: i % 7,
                defends: i % 5,
                defendsWon: i % 4,
                hitsTaken: i % 9,
                score: Math.round(Math.max(0, (28 - (i % 26)) * 4.6))
            });

            enemy.push({
                id: String(3100000 + i),
                name: `HydraViper_${i}`,
                level: 32 + (i % 68),
                position: i <= 4 ? 'Captain' : 'Member',
                state: st,
                until,
                landingTime,
                statusDescription: st === 'Okay' ? 'Okay' : (st === 'Hospital' ? `Hospitalized by SpiderUnit_${(i % 25) + 1}` : (st === 'Traveling' ? 'Traveling to South Africa' : 'In Switzerland')),
                onlineStatus: onl,
                lastActionRelative: onl === 'Online' ? '0 mins ago' : `${12 + (i % 420)} mins ago`,
                lastActionTimestamp: now - (onl === 'Online' ? 30 : (12 + (i % 420)) * 60),
                estStats: eStats,
                isManual: i % 9 === 0,
                revivable: i % 3 !== 0,
                reviveSetting: i % 3 !== 0 ? 'Everyone' : 'Faction',
                hasEarlyDischarge: st === 'Hospital' && i % 11 === 0,
                isInOc: i % 6 === 0,
                isOnWall: i <= 8,
                score: Math.round((30 - (i % 28)) * 4.1),
                warAttacks: Math.max(0, 25 - (i % 24)),
                attacks: Math.max(0, 27 - (i % 24)),
                claimedBy: i <= 2 ? 'Commander' : (i === 29 ? 'SpiderUnit_4' : null),
                claimTime: (i <= 2 || i === 29) ? (Date.now() - 18000) : null,
                timeline: Array.from({ length: 24 }, (_, h) => ((h >= 12 && h <= 22) || h <= 2) ? (1 + ((i + h) % 4)) : 0)
            });
        }

        // Build 32 hours of snapshots (step every 10 mins -> 192 points)
        const snapshots = [];
        let ourScore = 0, theirScore = 0;
        for (let step = 0; step <= 192; step++) {
            const ts = warStart + step * 600;
            const hr = step / 6;
            const waveUs = 44 + 28 * Math.sin(hr * 0.42);
            const waveThem = 34 + 24 * Math.cos(hr * 0.36);
            ourScore += Math.round(waveUs);
            theirScore += Math.round(waveThem);
            if (step === 68) ourScore += 185; // Bonus #250
            if (step === 132) ourScore += 320; // Bonus #500
            const elH = Math.max(0, (ts - warStart) / 3600);
            const decayH = elH > 24 ? Math.floor(elH - 24) : 0;
            const curTarget = Math.max(150, Math.round(baseTarget * Math.max(0.01, 1 - decayH * 0.01)));
            snapshots.push({
                ts,
                ourScore,
                theirScore,
                lead: ourScore - theirScore,
                currentTarget: curTarget,
                ourChain: step > 165 ? 241 - (192 - step) * 2 : (step % 70) + 12,
                theirChain: (step % 48) + 8,
                ourOnline: Math.round(28 + 14 * Math.sin((hr + 3) * 0.3)),
                theirOnline: Math.round(24 + 16 * Math.sin((hr + 9) * 0.28)),
                ourHosp: 28,
                theirHosp: 54,
                theirTraveling: 12
            });
        }

        // Build synthetic attack ledger (last 6h + bonus hits)
        const attacks = [];
        for (let k = 0; k < 240; k++) {
            const ts = now - k * 85;
            const isUs = k % 5 !== 2;
            const fM = friendly[k % 24];
            const eM = enemy[(k * 3) % 35];
            const isRetal = !isUs && k < 5;
            const chain = isUs ? Math.max(1, 241 - k) : Math.max(1, 48 - (k % 48));
            attacks.push({
                code: `sim_${k}`,
                ts,
                attackerId: isUs ? fM.id : eM.id,
                attackerName: isUs ? fM.name : eM.name,
                attackerFac: isUs ? '52355' : '55051',
                defenderId: isUs ? eM.id : fM.id,
                defenderName: isUs ? eM.name : fM.name,
                defenderFac: isUs ? '55051' : '52355',
                respect: Number((3.6 + (k % 15) * 0.14).toFixed(2)),
                fairFight: Number((2.2 + (k % 9) * 0.1).toFixed(2)),
                chain,
                isWar: true,
                isBonus: chain === 100 || chain === 250,
                isRetal,
                result: isUs ? 'Hospitalized' : (k % 4 === 0 ? 'Lost' : 'Hospitalized')
            });
        }

        // Presence 24H curves
        const oursPres = [];
        const theirsPres = [];
        for (let h = 0; h < 24; h++) {
            const oPct = Math.round(30 + 26 * Math.max(0, Math.sin(((h - 13) / 24) * Math.PI * 2)));
            const ePct = Math.round(28 + 24 * Math.max(0, Math.sin(((h - 20) / 24) * Math.PI * 2)));
            oursPres.push({ hour: h, samples: 120, avgOnlinePct: oPct, avgActivePct: Math.min(95, oPct + 14) });
            theirsPres.push({ hour: h, samples: 120, avgOnlinePct: ePct, avgActivePct: Math.min(95, ePct + 12) });
        }

        const hourlyRespect = [];
        for (let h = 23; h >= 0; h--) {
            const hTs = Math.floor((now - h * 3600) / 3600) * 3600;
            const oR = Math.round(220 + 130 * Math.sin(h * 0.45) + (h === 12 ? 190 : 0));
            const tR = Math.round(160 + 105 * Math.cos(h * 0.4));
            hourlyRespect.push({ ts: hTs, ourRespect: oR, theirRespect: tR, netRespect: oR - tR, ourHits: Math.round(oR / 4.3), theirHits: Math.round(tR / 4.1) });
        }

        const lastSnap = snapshots[snapshots.length - 1];
        const swings = [
            { id: 'sw_1', ts: now - 3 * 3600, type: 'friendly_surge', deltaLead: 615, label: '+615 pt Spider-Verse power-hour surge' },
            { id: 'sw_2', ts: now - 9 * 3600, type: 'friendly_bonus', deltaLead: 320, label: 'Friendly Bonus #500 (+320 respect)' },
            { id: 'sw_3', ts: now - 16 * 3600, type: 'enemy_surge', deltaLead: -480, label: '-480 pt Hydra counter-push' }
        ];

        const archives = [
            {
                id: 'sim_arch_1',
                warId: '53521',
                enemyName: 'Run It Industries',
                date: '2026-11-18',
                ourScore: 9840,
                theirScore: 4120,
                result: 'Victory',
                mvp: 'SpiderUnit_1',
                snapshots: Array.from({ length: 48 }, (_, s) => ({ ts: warStart + s * 1800, lead: Math.round(s * 119) }))
            },
            {
                id: 'sim_arch_2',
                warId: '52910',
                enemyName: 'Crimson Vanguard',
                date: '2026-11-04',
                ourScore: 7650,
                theirScore: 8120,
                result: 'Defeat',
                mvp: 'SpiderUnit_3',
                snapshots: Array.from({ length: 48 }, (_, s) => ({ ts: warStart + s * 1800, lead: Math.round(Math.sin(s * 0.14) * 600 - s * 10) }))
            }
        ];

        const payload = {
            _isSim: true,
            _builtAt: Date.now(),
            friendly,
            enemy,
            detectedEnemyId: '55051',
            premiumActive: true,
            recentAttacks: attacks.slice(0, 50).map(a => ({
                attacker_id: a.attackerId,
                attacker_name: a.attackerName,
                defender_id: a.defenderId,
                defender_name: a.defenderName,
                timestamp_ended: a.ts,
                respect_gain: a.respect,
                chain: a.chain,
                result: a.result,
                modifiers: { fair_fight: a.fairFight, retaliation: a.isRetal ? 1.5 : 0, chain_bonus: a.isBonus ? 2 : 0 }
            })),
            warInfo: {
                active: true,
                warId: '99001',
                start: warStart,
                end: 0,
                target: baseTarget,
                myFaction: { id: '52355', name: 'Spider-Verse', score: lastSnap.ourScore, chain: 241, chainTimeout: 215, chainModifier: 2.0, chainMax: 250 },
                enemyFaction: { id: '55051', name: 'Hydra Syndicate', score: lastSnap.theirScore, chain: 48, chainTimeout: 142, chainModifier: 1.5, chainMax: 100 }
            }
        };

        const room = {
            success: true,
            activeWar: { warKey: 'sim_99001', warId: '99001', active: true, start: warStart, target: baseTarget, enemyId: '55051', enemyName: 'Hydra Syndicate' },
            snapshots,
            swings,
            momentum: {
                windows: {
                    m15: { windowMinutes: 15, ourRespectPerHr: 540, theirRespectPerHr: 290, netLeadPerHr: 250, ourHitsPerHr: 122, theirHitsPerHr: 68 },
                    m60: { windowMinutes: 60, ourRespectPerHr: 495, theirRespectPerHr: 270, netLeadPerHr: 225, ourHitsPerHr: 112, theirHitsPerHr: 64 },
                    m360: { windowMinutes: 360, ourRespectPerHr: 420, theirRespectPerHr: 280, netLeadPerHr: 140, ourHitsPerHr: 96, theirHitsPerHr: 66 }
                },
                currentTarget: lastSnap.currentTarget,
                decayRatePerHr: 150,
                decayActive: true,
                forecasts: {
                    at15mPace: { hours: 15.8, etaTs: now + Math.round(15.8 * 3600), status: 'projected_win' },
                    at1hPace: { hours: 16.9, etaTs: now + Math.round(16.9 * 3600), status: 'projected_win' },
                    at6hPace: { hours: 21.8, etaTs: now + Math.round(21.8 * 3600), status: 'projected_win' },
                    decayOnly: { hours: 42.1, etaTs: now + Math.round(42.1 * 3600), status: 'projected_win' }
                }
            },
            hourlyRespect,
            attacks,
            presence: { ours: oursPres, theirs: theirsPres, perEnemy24h: {} },
            orders: [
                { id: 'sim_o1', text: 'Hold #250 bonus for Commander / SpiderUnit_2 (9 hits away!)', pinned: true, author: 'Commander', createdAt: now - 420 },
                { id: 'sim_o2', text: 'Self-hosp if online & not actively chaining above 150M stats.', pinned: true, author: 'Commander', createdAt: now - 1900 }
            ],
            notes: { '3100001': { note: 'Keep pinned — main Hydra wall sitter', tags: ['Wall', 'Priority'], updatedBy: 'Commander' } },
            archives,
            apiStats: { callsLast1Min: 2, callsLast5Min: 12, reqPerMin5m: 2.4, breakdown: { bg_my_faction: 6, bg_enemy_faction: 5, v2_enemy_members: 1 } }
        };

        simCache = { _createdMs: Date.now(), payload, room };
        return simCache;
    }

    window.wbBuildSimWarboardPayload = function () {
        return generateSimWorld().payload;
    };

    // ─── Room Data Loader ────────────────────────────────────────────────────
    async function fetchRoomData(force = false) {
        if (window.wbIsSimActive || window.isWarSimulationActive) {
            const sim = generateSimWorld();
            window.wbState.roomData = sim.room;
            window.wbState.roomError = null;
            return sim.room;
        }
        if (window.wbState.roomLoading && !force) return window.wbState.roomData;
        window.wbState.roomLoading = true;
        try {
            const res = await fetch('/api/warboard/room', { headers: getAuthHeaders(), signal: AbortSignal.timeout(8000) });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const json = await res.json();
            window.wbState.roomData = json;
            window.wbState.roomError = null;
            return json;
        } catch (err) {
            window.wbState.roomError = err.message;
            return window.wbState.roomData;
        } finally {
            window.wbState.roomLoading = false;
        }
    }

    window.wbRefreshArchives = async function () {
        await fetchRoomData(true);
        if (window.wbState.activeTab === 'trajectory') renderTrajectoryTab();
    };

    // ─── Trajectory Tab (All 8 Modules) ──────────────────────────────────────
    let comparedArchiveId = localStorage.getItem('wb_compare_archive_id') || '';

    function buildWhatIfProjection(lastSnap, startTs, baseTarget) {
        const wi = window.wbState.whatIf;
        if (!wi || !wi.enabled || !lastSnap) return null;
        const netPerHr = (wi.ourRate * wi.ourAvgRes) - (wi.theirRate * wi.theirAvgRes);
        const bonusTotal = (wi.bonus250 ? 250 : 0) + (wi.bonus500 ? 500 : 0) + (wi.bonus1000 ? 1000 : 0);
        const pts = [];
        let lead = lastSnap.lead;
        const nowTs = lastSnap.ts;
        let winHour = null;
        for (let h = 0; h <= 24; h++) {
            const ts = nowTs + h * 3600;
            const bonusAdd = h === 1 ? bonusTotal : 0;
            if (h > 0) lead = lead + netPerHr + bonusAdd;
            const elapsedH = startTs ? Math.max(0, (ts - startTs) / 3600) : 0;
            const decH = wi.decayOn && elapsedH > 24 ? Math.floor(elapsedH - 24) : 0;
            const tgt = Math.max(Math.round(baseTarget * 0.01), Math.round(baseTarget * Math.max(0.01, 1 - decH * 0.01)));
            pts.push({ ts, lead: Math.round(lead), target: tgt });
            if (winHour === null && lead >= tgt) winHour = h;
        }
        return { pts, netPerHr: Math.round(netPerHr), winHour };
    }

    async function renderTrajectoryTab() {
        const root = document.getElementById('wb-trajectory-root');
        if (!root) return;
        const room = window.wbState.roomData || await fetchRoomData();
        const payload = window.currentWarboardData || {};
        const wi = payload.warInfo || {};

        if (!room) {
            root.innerHTML = `<div class="wb-error-state"><span>⚠️ Failed to load Trajectory telemetry (${esc(window.wbState.roomError || 'network')}).</span><button class="wb-btn" onclick="window.wbRenderTrajectoryNow(true)">↻ Retry</button></div>`;
            return;
        }

        const snaps = room.snapshots || [];
        const now = Math.floor(Date.now() / 1000);
        const range = window.wbState.trajectoryRange || 'full';
        const cutoffMap = { '1h': now - 3600, '6h': now - 6 * 3600, '24h': now - 24 * 3600, 'full': 0 };
        const filteredSnaps = snaps.filter(s => s.ts >= (cutoffMap[range] || 0));
        const mom = room.momentum || {};
        const win = mom.windows || { m15: {}, m60: {}, m360: {} };
        const fc = mom.forecasts || {};

        const lastSnap = snaps[snaps.length - 1] || { ts: now, ourScore: Number(wi.myFaction?.score || 0), theirScore: Number(wi.enemyFaction?.score || 0), lead: 0, currentTarget: wi.target || 15000 };
        const startTs = wi.start || room.activeWar?.start || (snaps[0]?.ts || now);
        const baseTarget = wi.target || room.activeWar?.target || 15000;
        const whatIfProj = buildWhatIfProjection(lastSnap, startTs, baseTarget);
        const archives = room.archives || [];
        const comparedArch = archives.find(a => String(a.id) === String(comparedArchiveId));

        const fmtFc = (f) => {
            if (!f) return '—';
            if (f.status === 'won') return '🏆 Target Reached';
            if (f.hours == null) return f.status === 'stalled' ? '⚠️ Losing Lead' : '> 7 Days';
            return `~${f.hours}h (${fmtTsTct(f.etaTs)})`;
        };

        const swings = (room.swings || []).filter(s => Math.abs(s.deltaLead || 0) >= (window.wbState.swingThreshold || 250));
        const attacks = room.attacks || [];
        const bonusRes = attacks.filter(a => a.isBonus && (!wi.enemyFaction?.id || a.attackerFac !== String(wi.enemyFaction.id))).reduce((s, a) => s + (a.respect || 0), 0);
        const combatRes = attacks.filter(a => a.isWar && !a.isBonus && (!wi.enemyFaction?.id || a.attackerFac !== String(wi.enemyFaction.id))).reduce((s, a) => s + (a.respect || 0), 0);
        const totalRes = Math.max(1, bonusRes + combatRes);

        const wf = window.wbState.whatIf;
        root.innerHTML = `
            <!-- Module 1 & 2: Momentum Strip & Decay Win Clock -->
            <div class="wb-grid-2">
                <div class="wb-card accent-friendly" data-card-id="traj-momentum">
                    <div class="wb-card-header">
                        <div class="wb-card-head-left">
                            <span class="wb-card-icon">🚀</span>
                            <div class="wb-card-title-wrap">
                                <div class="wb-card-title">Momentum &amp; Pace Strip</div>
                                <div class="wb-card-sub">Rolling respect velocity (15m / 1h / 6h net lead pace)</div>
                            </div>
                        </div>
                        <span class="wb-updated-stamp">—</span>
                    </div>
                    <div class="wb-card-body">
                        <div class="wb-grid-3">
                            ${[['15m Pace', win.m15], ['1h Pace', win.m60], ['6h Pace', win.m360]].map(([lbl, m]) => `
                                <div style="background:var(--bg-elevated);padding:10px;border-radius:8px;border:1px solid var(--border-subtle);">
                                    <div style="font-size:0.7rem;color:var(--text-tertiary);font-weight:800;text-transform:uppercase;">${lbl}</div>
                                    <div class="wb-tnum" style="font-size:1.05rem;font-weight:900;color:${(m?.netLeadPerHr || 0) >= 0 ? 'var(--wb-good)' : 'var(--wb-enemy)'};margin:3px 0;">
                                        ${(m?.netLeadPerHr || 0) >= 0 ? '+' : ''}${fmtNum(m?.netLeadPerHr)}/hr net
                                    </div>
                                    <div class="wb-tnum" style="font-size:0.71rem;color:var(--text-secondary);">
                                        Us +${fmtNum(m?.ourRespectPerHr)} • Them +${fmtNum(m?.theirRespectPerHr)}
                                    </div>
                                </div>
                            `).join('')}
                        </div>
                    </div>
                </div>

                <div class="wb-card accent-good" data-card-id="traj-winclock">
                    <div class="wb-card-header">
                        <div class="wb-card-head-left">
                            <span class="wb-card-icon">⏳</span>
                            <div class="wb-card-title-wrap">
                                <div class="wb-card-title">Decay-Adjusted Win Clock</div>
                                <div class="wb-card-sub">Current Goal: <strong class="wb-tnum">${fmtNum(mom.currentTarget || baseTarget)}</strong> pts • Decay: <strong class="wb-tnum">-${fmtNum(mom.decayRatePerHr || Math.round(baseTarget * 0.01))}/hr</strong> ${mom.decayActive ? '(ACTIVE)' : '(starts at 24h)'}</div>
                            </div>
                        </div>
                    </div>
                    <div class="wb-card-body">
                        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:0.78rem;">
                            <div style="background:var(--bg-elevated);padding:8px 10px;border-radius:6px;"><span style="color:var(--text-tertiary);">At 15m Pace:</span><br><strong class="wb-tnum" style="color:var(--wb-good);">${fmtFc(fc.at15mPace)}</strong></div>
                            <div style="background:var(--bg-elevated);padding:8px 10px;border-radius:6px;"><span style="color:var(--text-tertiary);">At 1h Pace:</span><br><strong class="wb-tnum" style="color:var(--wb-friendly);">${fmtFc(fc.at1hPace)}</strong></div>
                            <div style="background:var(--bg-elevated);padding:8px 10px;border-radius:6px;"><span style="color:var(--text-tertiary);">At 6h Pace:</span><br><strong class="wb-tnum" style="color:var(--text-primary);">${fmtFc(fc.at6hPace)}</strong></div>
                            <div style="background:var(--bg-elevated);padding:8px 10px;border-radius:6px;"><span style="color:var(--text-tertiary);">Decay Only (0 hits):</span><br><strong class="wb-tnum" style="color:var(--wb-caution);">${fmtFc(fc.decayOnly)}</strong></div>
                        </div>
                    </div>
                </div>
            </div>

            <!-- Module 3: Score & Lead Timeline Chart -->
            <div class="wb-card accent-friendly" data-card-id="traj-timeline">
                <div class="wb-card-header">
                    <div class="wb-card-head-left">
                        <span class="wb-card-icon">📈</span>
                        <div class="wb-card-title-wrap">
                            <div class="wb-card-title">Score, Lead &amp; Descending Target Ceiling (${filteredSnaps.length} snapshots)</div>
                            <div class="wb-card-sub">Full resolution &lt;24h + 5m downsample &gt;24h${comparedArch ? ` • Comparing vs ${esc(comparedArch.enemyName)}` : ''}</div>
                        </div>
                    </div>
                    <div class="wb-card-head-right">
                        <div class="filter-group">
                            ${['1h', '6h', '24h', 'full'].map(r => `<button type="button" class="btn-filter ${range === r ? 'active' : ''}" onclick="window.wbSetTrajRange('${r}')">${r.toUpperCase()}</button>`).join('')}
                        </div>
                        <button type="button" class="wb-card-ctrl" onclick="wbToggleCardExpand(this)" title="Expand">⤢</button>
                    </div>
                </div>
                <div class="wb-card-body">
                    ${filteredSnaps.length < 2
                        ? '<div class="wb-empty-state">Collecting score snapshots every ~45s. Switch on Sim War View above to preview a full 32-hour war trajectory!</div>'
                        : '<div style="position:relative;height:300px;width:100%;"><canvas id="wb-traj-timeline-canvas"></canvas></div>'
                    }
                </div>
            </div>

            <!-- Module 4 & 5: Interactive What-If Simulator + Swing Log -->
            <div class="wb-grid-2">
                <div class="wb-card accent-caution" data-card-id="traj-whatif">
                    <div class="wb-card-header">
                        <div class="wb-card-head-left">
                            <span class="wb-card-icon">🎛️</span>
                            <div class="wb-card-title-wrap">
                                <div class="wb-card-title">Interactive What-If Pace Simulator</div>
                                <div class="wb-card-sub">Project hypothetical pace, bonuses &amp; 1%/hr decay onto timeline</div>
                            </div>
                        </div>
                        <label style="display:flex;align-items:center;gap:6px;font-size:0.76rem;font-weight:700;cursor:pointer;">
                            <input type="checkbox" ${wf.enabled ? 'checked' : ''} onchange="window.wbUpdateWhatIf('enabled', this.checked)"> Overlay on Chart
                        </label>
                    </div>
                    <div class="wb-card-body">
                        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;font-size:0.75rem;">
                            <label>Our Hits/hr: <strong class="wb-tnum">${wf.ourRate}</strong><input type="range" min="0" max="180" value="${wf.ourRate}" oninput="window.wbUpdateWhatIf('ourRate', +this.value)" style="width:100%;"></label>
                            <label>Our Avg Respect: <strong class="wb-tnum">${wf.ourAvgRes}</strong><input type="range" min="1" max="10" step="0.2" value="${wf.ourAvgRes}" oninput="window.wbUpdateWhatIf('ourAvgRes', +this.value)" style="width:100%;"></label>
                            <label>Enemy Hits/hr: <strong class="wb-tnum">${wf.theirRate}</strong><input type="range" min="0" max="180" value="${wf.theirRate}" oninput="window.wbUpdateWhatIf('theirRate', +this.value)" style="width:100%;"></label>
                            <label>Enemy Avg Respect: <strong class="wb-tnum">${wf.theirAvgRes}</strong><input type="range" min="1" max="10" step="0.2" value="${wf.theirAvgRes}" oninput="window.wbUpdateWhatIf('theirAvgRes', +this.value)" style="width:100%;"></label>
                        </div>
                        <div style="display:flex;gap:12px;flex-wrap:wrap;margin:10px 0;font-size:0.75rem;">
                            <label style="cursor:pointer;"><input type="checkbox" ${wf.decayOn ? 'checked' : ''} onchange="window.wbUpdateWhatIf('decayOn', this.checked)"> 1%/hr Decay</label>
                            <label style="cursor:pointer;"><input type="checkbox" ${wf.bonus250 ? 'checked' : ''} onchange="window.wbUpdateWhatIf('bonus250', this.checked)"> #250 Bonus</label>
                            <label style="cursor:pointer;"><input type="checkbox" ${wf.bonus500 ? 'checked' : ''} onchange="window.wbUpdateWhatIf('bonus500', this.checked)"> #500 Bonus</label>
                        </div>
                        <div style="background:var(--bg-elevated);padding:9px 12px;border-radius:6px;display:flex;justify-content:space-between;align-items:center;font-size:0.78rem;">
                            <span>Net Sim Velocity: <strong class="wb-tnum" style="color:${(wf.ourRate * wf.ourAvgRes - wf.theirRate * wf.theirAvgRes) >= 0 ? 'var(--wb-good)' : 'var(--wb-enemy)'};">${Math.round(wf.ourRate * wf.ourAvgRes - wf.theirRate * wf.theirAvgRes)} pts/hr</strong></span>
                            <span>Projected Win: <strong class="wb-tnum" style="color:var(--wb-friendly);">${whatIfProj ? (whatIfProj.winHour !== null ? `~${whatIfProj.winHour}h` : '> 24h') : 'Enable Overlay'}</strong></span>
                        </div>
                    </div>
                </div>

                <div class="wb-card accent-neutral" data-card-id="traj-swinglog">
                    <div class="wb-card-header">
                        <div class="wb-card-head-left">
                            <span class="wb-card-icon">⚡</span>
                            <div class="wb-card-title-wrap">
                                <div class="wb-card-title">Lead Swing &amp; Bonus Event Log (${swings.length})</div>
                                <div class="wb-card-sub">Major 15-min momentum swings &amp; chain bonuses</div>
                            </div>
                        </div>
                        <select class="wb-select" onchange="window.wbState.swingThreshold=+this.value;window.wbRenderTrajectoryNow();">
                            ${[250, 500, 1000].map(t => `<option value="${t}" ${(window.wbState.swingThreshold || 250) === t ? 'selected' : ''}>&ge; ${t} pts</option>`).join('')}
                        </select>
                    </div>
                    <div class="wb-card-body scrollable" style="max-height:215px;">
                        ${swings.length === 0
                            ? '<div class="wb-empty-state">No major lead swings (&ge; threshold) detected yet.</div>'
                            : swings.slice(0, 20).map(sw => `
                                <div class="wb-order-item" style="margin-bottom:6px;border-left:3px solid ${sw.deltaLead >= 0 ? 'var(--wb-good)' : 'var(--wb-enemy)'};display:flex;justify-content:space-between;gap:8px;">
                                    <span>${esc(sw.label)}</span>
                                    <span class="wb-tnum" style="color:var(--text-tertiary);font-size:0.7rem;">${fmtTsTct(sw.ts)}</span>
                                </div>
                            `).join('')
                        }
                    </div>
                </div>
            </div>

            <!-- Module 6 & 7: Hourly Respect Breakdown + Chain Bonus Share -->
            <div class="wb-grid-2">
                <div class="wb-card accent-friendly" data-card-id="traj-hourly">
                    <div class="wb-card-header">
                        <div class="wb-card-head-left">
                            <span class="wb-card-icon">📊</span>
                            <div class="wb-card-title-wrap">
                                <div class="wb-card-title">Hourly Respect Breakdown</div>
                                <div class="wb-card-sub">Respect gained vs conceded per TCT hour</div>
                            </div>
                        </div>
                    </div>
                    <div class="wb-card-body">
                        ${(room.hourlyRespect || []).length === 0
                            ? '<div class="wb-empty-state">No hourly combat breakdown recorded yet.</div>'
                            : '<div style="position:relative;height:210px;"><canvas id="wb-traj-hourly-canvas"></canvas></div>'
                        }
                    </div>
                </div>

                <div class="wb-card accent-caution" data-card-id="traj-chainshare">
                    <div class="wb-card-header">
                        <div class="wb-card-head-left">
                            <span class="wb-card-icon">🔗</span>
                            <div class="wb-card-title-wrap">
                                <div class="wb-card-title">Chain History &amp; Bonus Respect Share</div>
                                <div class="wb-card-sub">Base combat vs milestone bonus contribution</div>
                            </div>
                        </div>
                    </div>
                    <div class="wb-card-body">
                        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px;">
                            <div style="background:var(--bg-elevated);padding:10px;border-radius:6px;"><div style="font-size:0.7rem;color:var(--text-tertiary);">FRIENDLY CHAIN</div><div class="wb-tnum" style="font-size:1.1rem;font-weight:900;color:var(--wb-good);">${wi.myFaction?.chain || 0} (${wi.myFaction?.chainModifier || 1}x)</div></div>
                            <div style="background:var(--bg-elevated);padding:10px;border-radius:6px;"><div style="font-size:0.7rem;color:var(--text-tertiary);">ENEMY CHAIN</div><div class="wb-tnum" style="font-size:1.1rem;font-weight:900;color:var(--wb-enemy);">${wi.enemyFaction?.chain || 0} (${wi.enemyFaction?.chainModifier || 1}x)</div></div>
                        </div>
                        <div style="font-size:0.76rem;margin-bottom:4px;display:flex;justify-content:space-between;">
                            <span>Combat Respect: <strong class="wb-tnum">${fmtNum(combatRes)}</strong></span>
                            <span>Bonus Respect: <strong class="wb-tnum" style="color:var(--wb-caution);">${fmtNum(bonusRes)}</strong> (${Math.round((bonusRes / totalRes) * 100)}%)</span>
                        </div>
                        <div style="height:10px;border-radius:999px;background:var(--bg-canvas);overflow:hidden;border:1px solid var(--border-subtle);display:flex;">
                            <div style="width:${Math.round((combatRes / totalRes) * 100)}%;background:var(--wb-friendly);"></div>
                            <div style="width:${Math.round((bonusRes / totalRes) * 100)}%;background:var(--wb-caution);"></div>
                        </div>
                    </div>
                </div>
            </div>

            <!-- Module 8: War Archives & Compare -->
            <div class="wb-card accent-neutral" data-card-id="traj-archives">
                <div class="wb-card-header">
                    <div class="wb-card-head-left">
                        <span class="wb-card-icon">🗄️</span>
                        <div class="wb-card-title-wrap">
                            <div class="wb-card-title">War Archives &amp; Curve Compare (${archives.length})</div>
                            <div class="wb-card-sub">Save completed wars and overlay past lead trajectories onto the live timeline</div>
                        </div>
                    </div>
                    <button type="button" class="wb-btn primary" onclick="openSaveWarModal()">💾 Archive Current War</button>
                </div>
                <div class="wb-card-body">
                    ${archives.length === 0
                        ? '<div class="wb-empty-state">No wars archived yet. Click "Archive Current War" to store this war + its curve.</div>'
                        : `<div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;font-size:0.8rem;">
                            <thead><tr style="text-align:left;color:var(--text-tertiary);border-bottom:1px solid var(--border-subtle);font-size:0.72rem;text-transform:uppercase;">
                                <th style="padding:7px 8px;">Date</th><th style="padding:7px 8px;">Opponent</th><th style="padding:7px 8px;">Score</th><th style="padding:7px 8px;">Result</th><th style="padding:7px 8px;">MVP</th><th style="padding:7px 8px;text-align:right;">Compare</th>
                            </tr></thead>
                            <tbody>
                                ${archives.map(a => {
                                    const activeCmp = String(comparedArchiveId) === String(a.id);
                                    return `<tr style="border-top:1px solid rgba(255,255,255,0.05);">
                                        <td class="wb-tnum" style="padding:7px 8px;">${esc(a.date || '—')}</td>
                                        <td style="padding:7px 8px;font-weight:700;">${esc(a.enemyName)}</td>
                                        <td class="wb-tnum" style="padding:7px 8px;">${fmtNum(a.ourScore)} - ${fmtNum(a.theirScore)}</td>
                                        <td style="padding:7px 8px;"><span class="wb-badge ${a.result === 'Victory' ? 'good' : 'enemy'}">${esc(a.result)}</span></td>
                                        <td style="padding:7px 8px;">${esc(a.mvp || '—')}</td>
                                        <td style="padding:7px 8px;text-align:right;">
                                            <button type="button" class="wb-btn ${activeCmp ? 'primary' : ''}" onclick="window.wbToggleCompareArchive('${esc(a.id)}')">${activeCmp ? '✓ Comparing' : '📈 Overlay Lead'}</button>
                                        </td>
                                    </tr>`;
                                }).join('')}
                            </tbody>
                        </table></div>`
                    }
                </div>
            </div>
        `;

        window.wbInitCards();
        window.wbUpdateUpdatedStamps();

        // Draw Score & Lead Timeline Chart
        if (filteredSnaps.length >= 2 && typeof Chart !== 'undefined') {
            const cEl = document.getElementById('wb-traj-timeline-canvas');
            if (cEl) {
                if (trajChart) { try { trajChart.destroy(); } catch (_) {} }
                const labels = filteredSnaps.map(s => fmtTsTct(s.ts).replace(' TCT', ''));
                const datasets = [
                    { label: 'Spider-Verse', data: filteredSnaps.map(s => s.ourScore), borderColor: '#3b82f6', backgroundColor: 'rgba(59,130,246,0.1)', borderWidth: 2, tension: 0.25, pointRadius: 0 },
                    { label: 'Enemy', data: filteredSnaps.map(s => s.theirScore), borderColor: '#ef4444', borderWidth: 2, tension: 0.25, pointRadius: 0 },
                    { label: 'Net Lead', data: filteredSnaps.map(s => s.lead), borderColor: '#10b981', borderWidth: 2.5, fill: false, tension: 0.25, pointRadius: 0 },
                    { label: 'Win Target (Decay)', data: filteredSnaps.map(s => s.currentTarget), borderColor: '#f59e0b', borderDash: [5, 4], borderWidth: 1.5, pointRadius: 0 }
                ];
                if (whatIfProj && wf.enabled) {
                    const pad = new Array(Math.max(0, labels.length - 1)).fill(null);
                    whatIfProj.pts.slice(1).forEach((p, idx) => labels.push(`+${idx + 1}h`));
                    datasets.push({
                        label: 'What-If Lead',
                        data: [...pad, lastSnap.lead, ...whatIfProj.pts.slice(1).map(p => p.lead)],
                        borderColor: '#06b6d4',
                        borderDash: [3, 3],
                        borderWidth: 2.2,
                        pointRadius: 0
                    });
                }
                if (comparedArch && Array.isArray(comparedArch.snapshots) && comparedArch.snapshots.length > 0) {
                    const baseLeads = filteredSnaps.map((_, idx) => {
                        const sIdx = Math.min(comparedArch.snapshots.length - 1, Math.floor((idx / Math.max(1, filteredSnaps.length)) * comparedArch.snapshots.length));
                        return comparedArch.snapshots[sIdx]?.lead ?? null;
                    });
                    datasets.push({
                        label: `Compare: ${comparedArch.enemyName} Lead`,
                        data: baseLeads,
                        borderColor: '#a855f7',
                        borderDash: [4, 4],
                        borderWidth: 1.5,
                        pointRadius: 0
                    });
                }
                trajChart = new Chart(cEl.getContext('2d'), {
                    type: 'line',
                    data: { labels, datasets },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        interaction: { mode: 'index', intersect: false },
                        plugins: { legend: { labels: { color: '#94a3b8', font: { size: 11 } } } },
                        scales: {
                            x: { grid: { color: 'rgba(255,255,255,0.04)' }, ticks: { color: '#64748b', maxTicksLimit: 10, font: { size: 10 } } },
                            y: { grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#94a3b8', font: { size: 10 } } }
                        }
                    }
                });
            }
        }

        // Draw Hourly Respect Breakdown
        const hrs = room.hourlyRespect || [];
        if (hrs.length > 0 && typeof Chart !== 'undefined') {
            const hEl = document.getElementById('wb-traj-hourly-canvas');
            if (hEl) {
                if (hourlyChart) { try { hourlyChart.destroy(); } catch (_) {} }
                hourlyChart = new Chart(hEl.getContext('2d'), {
                    type: 'bar',
                    data: {
                        labels: hrs.map(h => `${String(new Date(h.ts * 1000).getUTCHours()).padStart(2, '0')}:00`),
                        datasets: [
                            { label: 'Our Respect', data: hrs.map(h => h.ourRespect), backgroundColor: 'rgba(59,130,246,0.75)', borderRadius: 3 },
                            { label: 'Enemy Respect', data: hrs.map(h => h.theirRespect), backgroundColor: 'rgba(239,68,68,0.65)', borderRadius: 3 }
                        ]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        plugins: { legend: { labels: { color: '#94a3b8', font: { size: 10 } } } },
                        scales: {
                            x: { grid: { display: false }, ticks: { color: '#64748b', font: { size: 10 } } },
                            y: { grid: { color: 'rgba(255,255,255,0.04)' }, ticks: { color: '#64748b', font: { size: 10 } } }
                        }
                    }
                });
            }
        }
    }

    // ─── Exposed Control Handlers ────────────────────────────────────────────
    window.wbRenderTrajectoryNow = function (force) {
        if (force) fetchRoomData(true).then(renderTrajectoryTab);
        else renderTrajectoryTab();
    };
    window.wbSetTrajRange = function (r) {
        window.wbState.trajectoryRange = r;
        renderTrajectoryTab();
    };
    window.wbUpdateWhatIf = function (key, val) {
        window.wbState.whatIf[key] = val;
        if (key === 'enabled') renderTrajectoryTab();
        else {
            clearTimeout(window._wbWiTimer);
            window._wbWiTimer = setTimeout(renderTrajectoryTab, 90);
        }
    };
    window.wbToggleCompareArchive = function (id) {
        comparedArchiveId = (String(comparedArchiveId) === String(id)) ? '' : String(id);
        localStorage.setItem('wb_compare_archive_id', comparedArchiveId);
        renderTrajectoryTab();
    };

    // Tab Activation Dispatcher
    window.wbOnTabActivated = function (tabId) {
        if (tabId === 'trajectory') renderTrajectoryTab();
        if (tabId === 'strategy' && typeof window.wbRenderStrategyLab === 'function') window.wbRenderStrategyLab();
        if (tabId === 'intel' && typeof window.wbRenderIntelTab === 'function') window.wbRenderIntelTab();
        if (tabId === 'our-side' && typeof window.wbRenderOurSideTab === 'function') window.wbRenderOurSideTab();
    };

    window.wbOnWarboardPayload = function () {
        if (window.wbState.activeTab === 'trajectory') renderTrajectoryTab();
        if (window.wbState.activeTab === 'strategy' && typeof window.wbRenderStrategyLab === 'function') window.wbRenderStrategyLab();
        if (window.wbState.activeTab === 'intel' && typeof window.wbRenderIntelTab === 'function') window.wbRenderIntelTab();
        if (window.wbState.activeTab === 'our-side' && typeof window.wbRenderOurSideTab === 'function') window.wbRenderOurSideTab();
        if (typeof window.wbRenderOrdersRail === 'function') window.wbRenderOrdersRail();
        if (typeof window.wbEvaluateSmartAlerts === 'function') window.wbEvaluateSmartAlerts();
    };

    window.wbOnSimulationToggled = function () {
        fetchRoomData(true).then(() => {
            window.wbOnWarboardPayload();
        });
    };

    document.addEventListener('DOMContentLoaded', () => {
        fetchRoomData();
    });
})();
