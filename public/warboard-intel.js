/* ══════════════════════════════════════════════════════════════════════════════
   FACTIONOS LIVE WARBOARD — PHASE 4: ENEMY DOSSIER, INTEL & OUR SIDE MODULES
   Strict isolation: loaded only by public/index.html.
   ══════════════════════════════════════════════════════════════════════════════ */
(function () {
    'use strict';

    let dualPresChart = null;
    let strengthDistChart = null;
    let coverageChart = null;
    let threatWindow = 'war';
    let playbookCache = null;
    let playbookLoading = false;
    let playbookFetchedFor = '';
    let dossierFfFilter = 'optimal';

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
    function fmtNum(n) { return Math.round(Number(n || 0)).toLocaleString(); }
    function getAuthHeaders() {
        const h = { 'Content-Type': 'application/json' };
        const key = typeof window.getApiKey === 'function' ? window.getApiKey() : (localStorage.getItem('warboard_apikey') || '');
        const facId = typeof window.getMyCurrentFactionId === 'function' ? window.getMyCurrentFactionId() : '';
        if (key) h['x-api-key'] = key;
        if (facId) h['x-faction-id'] = facId;
        return h;
    }
    function calcFF(targetStats, attackerStats) {
        const t = Number(targetStats);
        const a = Number(attackerStats);
        if (!t || !a || isNaN(t) || isNaN(a) || a <= 0) return null;
        return Math.min(3.0, Math.max(1.0, parseFloat((1 + (8 / 3) * (t / a)).toFixed(2))));
    }

    // ─── Enemy Dossier Extras Inside Slide-Over Drawer ────────────────────────
    const DOSSIER_TAGS = ['Priority', 'Wall', 'Bailer', 'Reviver', 'Turtle', 'SE Whore'];

    window.wbRenderEnemyDossierExtras = function (targetId, profileData, inspectJson) {
        const box = document.getElementById('wb-dossier-extras');
        if (!box) return;

        const id = String(targetId);
        const enemy = (window.currentEnemyData || []).find(e => String(e.id) === id) || {};
        const friendlies = (window.currentFriendlyData || []).filter(f => typeof f.estStats === 'number' && f.estStats > 0);
        const room = window.wbState.roomData || {};
        const v2 = enemy.reviveSetting !== undefined ? enemy : (room.v2EnemyMeta?.[id] || {});
        const noteObj = (room.notes && room.notes[id]) || { note: enemy.tacticalNote || '', tags: enemy.tacticalTags || [] };

        const targetStats = Number(inspectJson?.manualSpy?.total || inspectJson?.tsData?.total || enemy.estStats || 0);
        const statSource = inspectJson?.manualSpy ? 'Manual / Faction DB' : (inspectJson?.tsData ? 'Torn Stats Spy' : (enemy.isManual ? 'Manual Override' : 'FF Scouter Est'));

        // Matchup FF vs ALL friendlies
        const matchups = friendlies.map(f => {
            const ff = calcFF(targetStats, f.estStats);
            return { f, ff: ff || 1.0 };
        }).sort((a, b) => b.ff - a.ff);
        const shownMatchups = (dossierFfFilter === 'optimal' ? matchups.filter(m => m.ff >= 2.5) : matchups).slice(0, 15);

        // 24h Sparkline from room presence or enemy timeline
        const sparkArr = room.presence?.perEnemy24h?.[id]?.hours || enemy.timeline || new Array(24).fill(0);
        const maxSpark = Math.max(1, ...sparkArr);

        // This-war combat log involving targetId
        const warAtks = (room.attacks || []).filter(a => String(a.attackerId) === id || String(a.defenderId) === id).slice(0, 14);
        const curNameEsc = esc(enemy.name || profileData?.name || `Target ${id}`).replace(/'/g, "\\'");

        // Pull deep intelligence automatically if cached on server or deep-matchup
        const deepRec = (window.wbDeepMatchup?.enemyFaction?.members || []).find(x => String(x.id) === id) || enemy;
        const ps = profileData?.personalstats || {};
        const fmtMoney = (v) => {
            const n = Number(v || 0);
            if (!n) return '—';
            if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
            if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
            return `$${Math.round(n).toLocaleString()}`;
        };
        const ageDays = Number(profileData?.age || deepRec.age || 0);
        const xanTotal = Number(ps.xantaken ?? deepRec.xantaken ?? 0);
        const xanPerDay = ageDays > 0 ? (xanTotal / ageDays).toFixed(2) : (deepRec.xanPerDay || 0);
        const networthVal = Number(ps.networth ?? deepRec.networth ?? 0);
        const refillsVal = Number(ps.refills ?? deepRec.refills ?? 0);
        const cansVal = Number(ps.energydrinkused ?? deepRec.cansUsed ?? 0);
        const seVal = Number(ps.statenhancersused ?? deepRec.seUsed ?? 0);
        const eloVal = Number(ps.elo ?? deepRec.elo ?? 0);
        const rwHitsVal = Number(ps.rankedwarhits ?? deepRec.rankedWarHits ?? 0);
        const atkWonVal = Number(ps.attackswon ?? deepRec.attacksWon ?? 0);
        const defWonVal = Number(ps.defendswon ?? deepRec.defendsWon ?? 0);
        const propStr = profileData?.property || deepRec.property || '—';
        const compStr = deepRec.companyTypeName
            ? `${deepRec.companyTypeName}${deepRec.companyPerk ? ` (${deepRec.companyPerk})` : ''}`
            : (profileData?.job?.position || '—');

        box.innerHTML = `
            <!-- Quick Action Strip (100% Automatic Actions) -->
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;">
                <a href="https://www.torn.com/loader.php?sid=attack&user2ID=${id}" target="_blank" rel="noopener noreferrer" class="btn-attack-direct">⚔️ Attack Now</a>
                <button type="button" class="wb-btn primary" onclick="claimTarget('${id}')">🎯 ${enemy.claimedBy ? `Claimed @${esc(enemy.claimedBy)}` : 'Claim Target'}</button>
                <button type="button" class="wb-btn" onclick="window.wbPinTargetToWatchlist('${id}', '${curNameEsc}')">📌 Pin Watchlist</button>
            </div>

            <!-- Provenance + Torn v2 Flags -->
            <div style="background:var(--bg-elevated);padding:10px 12px;border-radius:8px;border:1px solid var(--border-subtle);margin-bottom:12px;display:flex;gap:6px;flex-wrap:wrap;align-items:center;font-size:0.73rem;">
                <span class="wb-badge friendly">📊 ${esc(statSource)} (${fmtCompact(targetStats)})</span>
                <span class="wb-badge ${v2.isRevivable || enemy.revivable ? 'caution' : 'neutral'}">${(v2.isRevivable || enemy.revivable) ? '➕ Revivable' : '🚫 Revive Restricted'}</span>
                ${(v2.hasEarlyDischarge || enemy.hasEarlyDischarge) ? '<span class="wb-badge enemy">⚡ Early Discharge Ready</span>' : ''}
                ${(v2.isInOc || enemy.isInOc) ? '<span class="wb-badge neutral">🎭 In OC 2.0</span>' : ''}
                ${(v2.isOnWall || enemy.isOnWall) ? '<span class="wb-badge enemy">🧱 On Territory Wall</span>' : ''}
            </div>

            <!-- Deep Torn PersonalStats & Account Intelligence (Zero-Input) -->
            <div style="background:var(--bg-elevated);padding:10px 12px;border-radius:8px;border:1px solid var(--border-subtle);margin-bottom:12px;">
                <div style="font-size:0.75rem;font-weight:800;text-transform:uppercase;color:var(--wb-good);margin-bottom:6px;">🔬 Full Torn Dossier Telemetry</div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px 14px;font-size:0.75rem;">
                    <div style="display:flex;justify-content:space-between;"><span style="color:var(--text-tertiary);">Networth</span><strong class="wb-tnum" style="color:var(--wb-good);">${fmtMoney(networthVal)}</strong></div>
                    <div style="display:flex;justify-content:space-between;"><span style="color:var(--text-tertiary);">Property</span><strong>${esc(propStr)}</strong></div>
                    <div style="display:flex;justify-content:space-between;"><span style="color:var(--text-tertiary);">Xanax (Rate)</span><strong class="wb-tnum">${xanTotal.toLocaleString()} (${xanPerDay}/d)</strong></div>
                    <div style="display:flex;justify-content:space-between;"><span style="color:var(--text-tertiary);">Refills / Cans</span><strong class="wb-tnum">${refillsVal.toLocaleString()} / ${cansVal.toLocaleString()}</strong></div>
                    <div style="display:flex;justify-content:space-between;"><span style="color:var(--text-tertiary);">ELO / RW Hits</span><strong class="wb-tnum">${eloVal || '—'} / ${rwHitsVal.toLocaleString()}</strong></div>
                    <div style="display:flex;justify-content:space-between;"><span style="color:var(--text-tertiary);">Atk / Def Won</span><strong class="wb-tnum">${atkWonVal.toLocaleString()} / ${defWonVal.toLocaleString()}</strong></div>
                    <div style="display:flex;justify-content:space-between;"><span style="color:var(--text-tertiary);">SEs / Streak</span><strong class="wb-tnum">${seVal} / ${Number(ps.activestreak ?? deepRec.activeStreak ?? 0)}d</strong></div>
                    <div style="display:flex;justify-content:space-between;"><span style="color:var(--text-tertiary);">Job / Perk</span><strong>${esc(compStr)}</strong></div>
                </div>
            </div>

            <!-- 24H Activity Sparkline -->
            <div style="background:var(--bg-elevated);padding:10px 12px;border-radius:8px;border:1px solid var(--border-subtle);margin-bottom:12px;">
                <div style="display:flex;justify-content:space-between;font-size:0.74rem;font-weight:800;margin-bottom:6px;">
                    <span>💤 24H Target Activity Sparkline (00–23 TCT)</span>
                    <span style="color:var(--text-tertiary);">${esc(enemy.lastActionRelative || '')}</span>
                </div>
                <div style="display:flex;align-items:flex-end;gap:2px;height:38px;">
                    ${sparkArr.slice(0, 24).map((val, h) => {
                        const pct = Math.max(8, Math.round(((val || 0) / maxSpark) * 100));
                        const col = val > 0 ? 'var(--wb-friendly)' : 'rgba(100,116,139,0.22)';
                        return `<div style="flex:1;height:${pct}%;background:${col};border-radius:2px 2px 0 0;" title="${String(h).padStart(2, '0')}:00 TCT • Activity ${val || 0}"></div>`;
                    }).join('')}
                </div>
            </div>

            <!-- Sortable Friendly Fair-Fight Matchup Table -->
            <div style="background:var(--bg-elevated);padding:10px 12px;border-radius:8px;border:1px solid var(--border-subtle);margin-bottom:12px;">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                    <span style="font-size:0.75rem;font-weight:800;text-transform:uppercase;color:var(--wb-good);">🤝 Friendly FF Matchups (${matchups.filter(m => m.ff >= 2.5).length} Optimal)</span>
                    <div class="filter-group">
                        <button type="button" class="btn-filter ${dossierFfFilter === 'optimal' ? 'active' : ''}" onclick="window.wbSetDossierFfFilter('optimal')">2.5x+ Only</button>
                        <button type="button" class="btn-filter ${dossierFfFilter === 'all' ? 'active' : ''}" onclick="window.wbSetDossierFfFilter('all')">All (${matchups.length})</button>
                    </div>
                </div>
                <div class="scrollable" style="max-height:150px;font-size:0.74rem;">
                    ${shownMatchups.length === 0
                        ? '<div style="color:var(--text-tertiary);">No friendly matchups found in this filter.</div>'
                        : shownMatchups.map(({ f, ff }) => `
                            <div style="display:flex;justify-content:space-between;padding:4px 0;border-top:1px solid rgba(255,255,255,0.04);">
                                <span>${f.onlineStatus === 'Online' ? '🟢' : '⚫'} <strong>${esc(f.name)}</strong> (${fmtCompact(f.estStats)})</span>
                                <span class="ff-pill ${ff >= 2.5 ? 'optimal' : ''}">FF ${ff}x</span>
                            </div>
                        `).join('')
                    }
                </div>
            </div>

            <!-- This-War Combat Log -->
            <div style="background:var(--bg-elevated);padding:10px 12px;border-radius:8px;border:1px solid var(--border-subtle);">
                <div style="font-size:0.75rem;font-weight:800;text-transform:uppercase;color:var(--text-secondary);margin-bottom:6px;">⚔️ This-War Combat Log (${warAtks.length})</div>
                <div class="scrollable" style="max-height:140px;font-size:0.73rem;">
                    ${warAtks.length === 0
                        ? '<div style="color:var(--text-tertiary);">No recorded war hits involving this target yet.</div>'
                        : warAtks.map(a => {
                            const isDealt = String(a.attackerId) === id;
                            return `<div style="display:flex;justify-content:space-between;padding:4px 0;border-top:1px solid rgba(255,255,255,0.04);">
                                <span>${isDealt ? '🔴 Hit' : '🟢 Hit by'} <strong>${esc(isDealt ? a.defenderName : a.attackerName)}</strong> (${esc(a.result)})</span>
                                <span class="wb-tnum" style="color:${isDealt ? 'var(--wb-enemy)' : 'var(--wb-good)'};">${isDealt ? '-' : '+'}${Number(a.respect || 0).toFixed(2)}</span>
                            </div>`;
                        }).join('')
                    }
                </div>
            </div>
        `;
    };

    window.wbSetDossierFfFilter = function (f) {
        dossierFfFilter = f;
        if (window.wbState.dossierTargetId && typeof window.inspectTarget === 'function') {
            const e = (window.currentEnemyData || []).find(x => String(x.id) === String(window.wbState.dossierTargetId));
            window.inspectTarget(window.wbState.dossierTargetId, e?.name || 'Target');
        }
    };

    window.wbSaveTargetNote = async function (targetId) {
        const note = document.getElementById('wb-dossier-note-input')?.value || '';
        const tags = Array.from(document.querySelectorAll('[data-wb-dtag].active')).map(el => el.getAttribute('data-wb-dtag'));
        try {
            const res = await fetch('/api/warboard/notes', {
                method: 'POST',
                headers: getAuthHeaders(),
                body: JSON.stringify({ targetId, note, tags, updatedBy: window.myName || 'Agent' })
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
            if (window.wbState.roomData?.notes) window.wbState.roomData.notes[targetId] = json.entry;
            const e = (window.currentEnemyData || []).find(x => String(x.id) === String(targetId));
            if (e) { e.tacticalNote = note; e.tacticalTags = tags; }
            window.showToast?.('Saved target tactical note!', 'green');
        } catch (err) {
            window.showToast?.(`Note save failed: ${err.message}`, 'red');
        }
    };

    window.wbPinTargetToWatchlist = async function (targetId, name) {
        try {
            const res = await fetch('/api/watchlist', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ targetId, note: `War Dossier: ${name}` })
            });
            if (res.ok) {
                window.showToast?.(`Pinned ${name} to Sniper Watchlist!`, 'green');
                if (typeof window.loadWatchlist === 'function') window.loadWatchlist();
            }
        } catch (_) {}
    };

    // ─── INTEL TAB (6 Modules) ───────────────────────────────────────────────
    async function loadPlaybook() {
        const enemyId = window.currentWarboardData?.warInfo?.enemyFaction?.id || window.currentWarboardData?.detectedEnemyId || window.enemyFacId || '';
        if (!enemyId || playbookLoading || playbookFetchedFor === String(enemyId)) return;
        playbookLoading = true;
        try {
            const res = await fetch(`/api/warboard/playbook?enemyId=${encodeURIComponent(enemyId)}`, { headers: getAuthHeaders(), signal: AbortSignal.timeout(8000) });
            const json = await res.json();
            if (json.success && json.playbook) {
                playbookCache = json.playbook;
                playbookFetchedFor = String(enemyId);
                if (window.wbState.activeTab === 'intel') renderIntelTab();
            }
        } catch (_) {}
        playbookLoading = false;
    }

    function renderIntelTab() {
        const root = document.getElementById('wb-intel-root');
        if (!root) return;
        const enemies = window.currentEnemyData || [];
        const friendlies = window.currentFriendlyData || [];
        const room = window.wbState.roomData || {};
        const wi = window.currentWarboardData?.warInfo || {};
        const now = Math.floor(Date.now() / 1000);
        const enemyId = String(wi.enemyFaction?.id || window.currentWarboardData?.detectedEnemyId || '');

        if (!playbookCache && enemyId && !(window.wbIsSimActive || window.isWarSimulationActive)) {
            loadPlaybook();
        }
        const pb = (window.wbIsSimActive || window.isWarSimulationActive) ? {
            wins: 6, losses: 2, winRate: 75, avgDurationHours: 22.4, avgMargin: 4120, avgAttacks: 685, aggressionStyle: 'Early-Burst Rushers',
            recentWars: [
                { date: '2026-11-10', oppName: 'Void Reapers', won: true, theirScore: 11400, oppScore: 7200, durationHours: 19.5 },
                { date: '2026-10-27', oppName: 'Iron Wolves', won: false, theirScore: 9100, oppScore: 10800, durationHours: 28.0 }
            ]
        } : playbookCache;

        // 1. Enemy Threat Board (1h / 6h / full war)
        const cutoff = threatWindow === '1h' ? now - 3600 : (threatWindow === '6h' ? now - 6 * 3600 : 0);
        const threatMap = new Map();
        enemies.forEach(e => {
            threatMap.set(String(e.id), {
                enemy: e,
                hits: threatWindow === 'war' ? (e.warAttacks || e.attacks || 0) : 0,
                respect: threatWindow === 'war' ? (e.score || 0) : 0
            });
        });
        if (cutoff > 0 || (room.attacks && room.attacks.length > 0)) {
            for (const a of (room.attacks || [])) {
                if (cutoff > 0 && a.ts < cutoff) continue;
                if (!threatMap.has(String(a.attackerId))) continue;
                if (threatWindow !== 'war') {
                    const slot = threatMap.get(String(a.attackerId));
                    slot.hits += 1;
                    slot.respect += Number(a.respect || 0);
                }
            }
        }
        const topThreats = Array.from(threatMap.values()).filter(t => t.hits > 0 || t.respect > 0).sort((a, b) => (b.respect - a.respect) || (b.hits - a.hits)).slice(0, 10);

        // 2. Dual 24H Presence + Enemy Sleep Window
        const oursP = room.presence?.ours || [];
        const theirsP = room.presence?.theirs || [];
        let sleepWindowStart = 0, lowestSum = 999999;
        for (let h = 0; h < 24; h++) {
            const s4 = (theirsP[h]?.avgOnlinePct || 0) + (theirsP[(h + 1) % 24]?.avgOnlinePct || 0) + (theirsP[(h + 2) % 24]?.avgOnlinePct || 0) + (theirsP[(h + 3) % 24]?.avgOnlinePct || 0);
            if (s4 < lowestSum) { lowestSum = s4; sleepWindowStart = h; }
        }

        // 3. Roster Strength Distribution (5 brackets)
        const buckets = ['<10M', '10M-100M', '100M-1B', '1B-5B', '5B+'];
        const countBrackets = (arr) => {
            const out = [0, 0, 0, 0, 0];
            arr.forEach(m => {
                const s = Number(m.estStats);
                if (!s || isNaN(s)) return;
                if (s < 1e7) out[0]++;
                else if (s < 1e8) out[1]++;
                else if (s < 1e9) out[2]++;
                else if (s < 5e9) out[3]++;
                else out[4]++;
            });
            return out;
        };
        const usDist = countBrackets(friendlies);
        const themDist = countBrackets(enemies);

        // 4. Stat Coverage & Spy Queue
        const manualCnt = enemies.filter(e => e.isManual).length;
        const estCnt = enemies.filter(e => !e.isManual && typeof e.estStats === 'number').length;
        const unkCnt = Math.max(0, enemies.length - manualCnt - estCnt);
        const spyQueue = enemies.filter(e => !e.isManual && typeof e.estStats !== 'number').slice(0, 12);

        const intelHtml = `
            <!-- Module 1 & 6: Enemy Threat Board + Enemy Chain Pressure -->
            <div class="wb-grid-2">
                <div class="wb-card accent-enemy" data-card-id="intel-threats">
                    <div class="wb-card-header">
                        <div class="wb-card-head-left">
                            <span class="wb-card-icon">🔥</span>
                            <div class="wb-card-title-wrap">
                                <div class="wb-card-title">Enemy Threat Board &amp; Focus-Fire Queue</div>
                                <div class="wb-card-sub">Highest-damage opponent hitters to keep hospitalized</div>
                            </div>
                        </div>
                        <div class="filter-group">
                            ${[['1h', '1H'], ['6h', '6H'], ['war', 'WAR']].map(([k, lbl]) => `<button type="button" class="btn-filter ${threatWindow === k ? 'active' : ''}" onclick="window.wbSetThreatWindow('${k}')">${lbl}</button>`).join('')}
                        </div>
                    </div>
                    <div class="wb-card-body scrollable" style="max-height:260px;">
                        ${topThreats.length === 0
                            ? '<div class="wb-empty-state">No enemy war hits logged in selected window yet.</div>'
                            : topThreats.map((t, i) => `
                                <div class="tactical-item-row">
                                    <div>
                                        <span class="wb-badge enemy">#${i + 1}</span>
                                        <button type="button" class="wb-enemy-link" style="margin-left:4px;" onclick="inspectTarget('${t.enemy.id}', '${esc(t.enemy.name).replace(/'/g, "\\'")}')">${esc(t.enemy.name)}</button>
                                        <span style="font-size:0.71rem;color:var(--text-tertiary);margin-left:4px;">${esc(t.enemy.state)}</span>
                                    </div>
                                    <div style="display:flex;align-items:center;gap:8px;">
                                        <span class="wb-tnum" style="font-size:0.74rem;color:var(--wb-enemy);font-weight:800;">${t.hits} hits (${fmtNum(t.respect)} pts)</span>
                                        <button type="button" class="wb-btn" onclick="claimTarget('${t.enemy.id}')">Claim</button>
                                    </div>
                                </div>
                            `).join('')
                        }
                    </div>
                </div>

                <div class="wb-card accent-caution" data-card-id="intel-chain-pressure">
                    <div class="wb-card-header">
                        <div class="wb-card-head-left">
                            <span class="wb-card-icon">⛓️</span>
                            <div class="wb-card-title-wrap">
                                <div class="wb-card-title">Enemy Chain Pressure &amp; Opponent Playbook</div>
                                <div class="wb-card-sub">Enemy live chain status &amp; historical ranked war tendencies</div>
                            </div>
                        </div>
                    </div>
                    <div class="wb-card-body" style="font-size:0.78rem;">
                        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;">
                            <div style="background:var(--bg-elevated);padding:9px;border-radius:6px;">
                                <div style="font-size:0.68rem;color:var(--text-tertiary);">ENEMY ACTIVE CHAIN</div>
                                <div class="wb-tnum" style="font-size:1.1rem;font-weight:900;color:var(--wb-enemy);">${wi.enemyFaction?.chain || 0} hits (${wi.enemyFaction?.chainModifier || 1}x)</div>
                                <div style="font-size:0.7rem;color:var(--text-secondary);">Cooldown: ${wi.enemyFaction?.chainTimeout ? `${Math.floor(wi.enemyFaction.chainTimeout / 60)}m ${wi.enemyFaction.chainTimeout % 60}s` : 'Inactive'}</div>
                            </div>
                            <div style="background:var(--bg-elevated);padding:9px;border-radius:6px;">
                                <div style="font-size:0.68rem;color:var(--text-tertiary);">PLAYBOOK STYLE</div>
                                <div style="font-weight:800;color:var(--wb-caution);margin-top:2px;">${pb ? esc(pb.aggressionStyle) : 'Loading Ranked Wars...'}</div>
                                <div style="font-size:0.7rem;color:var(--text-secondary);">${pb ? `${pb.wins}W-${pb.losses}L (${pb.winRate}%) • Avg ${pb.avgDurationHours}h` : 'Cached /v2/rankedwars'}</div>
                            </div>
                        </div>
                        ${pb && Array.isArray(pb.recentWars) && pb.recentWars.length > 0 ? `
                            <div style="font-size:0.71rem;color:var(--text-tertiary);font-weight:700;margin-bottom:4px;">RECENT OPPONENT WARS:</div>
                            <div style="display:flex;flex-direction:column;gap:4px;">
                                ${pb.recentWars.slice(0, 4).map(w => `
                                    <div style="display:flex;justify-content:space-between;background:rgba(255,255,255,0.02);padding:4px 8px;border-radius:4px;">
                                        <span>${w.won ? '✅' : '❌'} vs <strong>${esc(w.oppName)}</strong></span>
                                        <span class="wb-tnum">${fmtNum(w.theirScore)} - ${fmtNum(w.oppScore)} (${w.durationHours}h)</span>
                                    </div>
                                `).join('')}
                            </div>
                        ` : ''}
                    </div>
                </div>
            </div>

            <!-- Module 2 & 3: Dual 24H Activity Comparison + Roster Strength Distribution -->
            <div class="wb-grid-2">
                <div class="wb-card accent-friendly" data-card-id="intel-dual-presence">
                    <div class="wb-card-header">
                        <div class="wb-card-head-left">
                            <span class="wb-card-icon">🕒</span>
                            <div class="wb-card-title-wrap">
                                <div class="wb-card-title">Dual 24H Activity Comparison</div>
                                <div class="wb-card-sub">Enemy Sleep Window: <strong class="wb-tnum" style="color:var(--wb-good);">${String(sleepWindowStart).padStart(2, '0')}:00 – ${String((sleepWindowStart + 4) % 24).padStart(2, '0')}:00 TCT</strong></div>
                            </div>
                        </div>
                    </div>
                    <div class="wb-card-body">
                        <div style="position:relative;height:210px;"><canvas id="wb-dual-presence-canvas"></canvas></div>
                    </div>
                </div>

                <div class="wb-card accent-neutral" data-card-id="intel-strength-dist">
                    <div class="wb-card-header">
                        <div class="wb-card-head-left">
                            <span class="wb-card-icon">📊</span>
                            <div class="wb-card-title-wrap">
                                <div class="wb-card-title">Roster Battle Stat Distribution</div>
                                <div class="wb-card-sub">Headcount by estimated/confirmed total stats bracket</div>
                            </div>
                        </div>
                    </div>
                    <div class="wb-card-body">
                        <div style="position:relative;height:210px;"><canvas id="wb-strength-dist-canvas"></canvas></div>
                    </div>
                </div>
            </div>

            <!-- Module 4: Stat Coverage & Spy Queue -->
            <div class="wb-card accent-caution" data-card-id="intel-spyqueue">
                <div class="wb-card-header">
                    <div class="wb-card-head-left">
                        <span class="wb-card-icon">🕵️</span>
                        <div class="wb-card-title-wrap">
                            <div class="wb-card-title">Intel Coverage &amp; Priority Spy Queue</div>
                            <div class="wb-card-sub">Manual/DB: <strong>${manualCnt}</strong> • FF Scouter Est: <strong>${estCnt}</strong> • Missing/Unspied: <strong style="color:var(--wb-enemy);">${unkCnt}</strong></div>
                        </div>
                    </div>
                </div>
                <div class="wb-card-body">
                    ${spyQueue.length === 0
                        ? '<div class="wb-badge good">✅ 100% of current enemy roster has resolved battle stats or FF estimates!</div>'
                        : `<div style="display:flex;gap:8px;flex-wrap:wrap;">
                            ${spyQueue.map(e => `
                                <div class="wb-order-item" style="display:flex;align-items:center;gap:8px;">
                                    <button type="button" class="wb-enemy-link" onclick="inspectTarget('${e.id}', '${esc(e.name).replace(/'/g, "\\'")}')">${esc(e.name)}</button>
                                    <span class="badge" style="font-size:0.65rem;">Lv ${e.level}</span>
                                </div>
                            `).join('')}
                        </div>`
                    }
                </div>
            </div>
        `;

        const intelChanged = window.wbSetHtmlSmooth ? window.wbSetHtmlSmooth(root, intelHtml) : ((root.innerHTML = intelHtml), true);
        if (intelChanged) window.wbInitCards();
        window.wbUpdateUpdatedStamps();

        if (typeof Chart !== 'undefined') {
            const pEl = document.getElementById('wb-dual-presence-canvas');
            if (pEl) {
                dualPresChart = window.wbUpsertChart(dualPresChart, pEl, () => ({
                    type: 'line',
                    data: {
                        labels: Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}h`),
                        datasets: [
                            { label: 'Our Online %', data: oursP.map(x => x.avgOnlinePct || 0), borderColor: '#3b82f6', backgroundColor: 'rgba(59,130,246,0.12)', fill: true, tension: 0.35, pointRadius: 1.5 },
                            { label: 'Enemy Online %', data: theirsP.map(x => x.avgOnlinePct || 0), borderColor: '#ef4444', backgroundColor: 'rgba(239,68,68,0.1)', fill: true, tension: 0.35, pointRadius: 1.5 }
                        ]
                    },
                    options: {
                        animation: false,
                        responsive: true,
                        maintainAspectRatio: false,
                        plugins: { legend: { labels: { color: '#94a3b8', font: { size: 10 } } } },
                        scales: {
                            x: { grid: { display: false }, ticks: { color: '#64748b', font: { size: 9 } } },
                            y: {
                                beginAtZero: true,
                                max: Math.max(25, Math.ceil(Math.max(...oursP.map(x => x.avgOnlinePct || 0), ...theirsP.map(x => x.avgOnlinePct || 0), 0) / 5) * 5 + 5),
                                grid: { color: 'rgba(255,255,255,0.04)' },
                                ticks: { color: '#64748b', font: { size: 10 }, callback: v => v + '%' }
                            }
                        }
                    }
                }));
            }

            const sEl = document.getElementById('wb-strength-dist-canvas');
            if (sEl) {
                strengthDistChart = window.wbUpsertChart(strengthDistChart, sEl, () => ({
                    type: 'bar',
                    data: {
                        labels: buckets,
                        datasets: [
                            { label: 'Spider-Verse', data: usDist, backgroundColor: 'rgba(59,130,246,0.75)', borderRadius: 4 },
                            { label: 'Enemy', data: themDist, backgroundColor: 'rgba(239,68,68,0.7)', borderRadius: 4 }
                        ]
                    },
                    options: {
                        animation: false,
                        responsive: true,
                        maintainAspectRatio: false,
                        plugins: { legend: { labels: { color: '#94a3b8', font: { size: 10 } } } },
                        scales: {
                            x: { grid: { display: false }, ticks: { color: '#94a3b8', font: { size: 10 } } },
                            y: { beginAtZero: true, grid: { color: 'rgba(255,255,255,0.04)' }, ticks: { color: '#64748b', font: { size: 10 } } }
                        }
                    }
                }));
            }
        }
    }

    // ─── OUR SIDE TAB (Exposure Board, Retal Assigner & Coverage Chart) ──────
    function renderOurSideTab() {
        const root = document.getElementById('wb-our-side-root');
        if (!root) return;
        const friendlies = window.currentFriendlyData || [];
        const enemies = window.currentEnemyData || [];
        const room = window.wbState.roomData || {};
        const attacks = window.currentWarboardData?.recentAttacks || [];
        const now = Math.floor(Date.now() / 1000);

        // 1. Exposure Board: Friendly members Okay + Online/Idle
        const exposed = friendlies.filter(f => f.state === 'Okay' && (f.onlineStatus === 'Online' || f.onlineStatus === 'Idle'));
        const shielded = friendlies.filter(f => f.state === 'Hospital' || f.state === 'Traveling' || f.state === 'Abroad').length;

        // 2. Retaliation Assigner (5m windows)
        const activeRetals = [];
        const seenAttk = new Set();
        attacks.forEach(atk => {
            const endTs = atk.timestamp_ended || atk.timestamp_started || 0;
            const age = now - endTs;
            if (age >= 0 && age <= 300 && (atk.result === 'Hospitalized' || atk.result === 'Attacked')) {
                const enemyObj = enemies.find(e => Number(e.id) === Number(atk.attacker_id));
                const isFriendlyDef = friendlies.some(f => Number(f.id) === Number(atk.defender_id));
                if (enemyObj && isFriendlyDef && !seenAttk.has(enemyObj.id)) {
                    seenAttk.add(enemyObj.id);
                    const bestHitter = friendlies
                        .filter(f => (f.onlineStatus === 'Online' || f.onlineStatus === 'Idle') && typeof f.estStats === 'number')
                        .map(f => ({ f, ff: calcFF(enemyObj.estStats, f.estStats) || 1.0 }))
                        .sort((a, b) => Math.abs(2.9 - a.ff) - Math.abs(2.9 - b.ff))[0];
                    activeRetals.push({ enemy: enemyObj, victim: atk.defender_name, remaining: 300 - age, bestHitter });
                }
            }
        });

        // 3. Online Coverage-by-Hour gaps (<15% coverage)
        const oursP = room.presence?.ours || [];
        const gapHours = oursP.filter(h => h.samples > 0 && h.avgOnlinePct < 15).map(h => `${String(h.hour).padStart(2, '0')}:00`);

        const ourSideHtml = `
            <div class="wb-grid-2">
                <div class="wb-card accent-caution" data-card-id="ourside-exposure">
                    <div class="wb-card-header">
                        <div class="wb-card-head-left">
                            <span class="wb-card-icon">⚠️</span>
                            <div class="wb-card-title-wrap">
                                <div class="wb-card-title">Friendly Exposure Board (${exposed.length} Exposed)</div>
                                <div class="wb-card-sub">Online/Idle &amp; Okay in Torn (${shielded} protected in Hosp/Travel)</div>
                            </div>
                        </div>
                    </div>
                    <div class="wb-card-body scrollable" style="max-height:220px;">
                        ${exposed.length === 0
                            ? '<div class="wb-badge good">🛡️ Zero exposed online/idle members in Torn!</div>'
                            : exposed.slice(0, 14).map(f => `
                                <div class="tactical-item-row" style="border-left:3px solid var(--wb-caution);">
                                    <div>
                                        <strong>${esc(f.name)}</strong>
                                        <span class="badge" style="font-size:0.65rem;">${esc(f.onlineStatus)}</span>
                                    </div>
                                    <span class="wb-tnum" style="font-size:0.74rem;color:var(--wb-caution);">${fmtCompact(f.estStats)}</span>
                                </div>
                            `).join('')
                        }
                    </div>
                </div>

                <div class="wb-card accent-enemy" data-card-id="ourside-retal-assign">
                    <div class="wb-card-header">
                        <div class="wb-card-head-left">
                            <span class="wb-card-icon">⚡</span>
                            <div class="wb-card-title-wrap">
                                <div class="wb-card-title">Retaliation Assigner (${activeRetals.length} Active 1.5x)</div>
                                <div class="wb-card-sub">Auto-matches incoming enemy hits to best online FF retaller</div>
                            </div>
                        </div>
                    </div>
                    <div class="wb-card-body scrollable" style="max-height:220px;">
                        ${activeRetals.length === 0
                            ? '<div class="wb-empty-state">No active 5-minute 1.5x retaliation windows open.</div>'
                            : activeRetals.map(r => `
                                <div class="tactical-item-row" style="border-left:3px solid var(--wb-enemy);">
                                    <div>
                                        <button type="button" class="wb-enemy-link" onclick="inspectTarget('${r.enemy.id}', '${esc(r.enemy.name).replace(/'/g, "\\'")}')">${esc(r.enemy.name)}</button>
                                        <div style="font-size:0.7rem;color:var(--text-tertiary);">Hit ${esc(r.victim)} • Assign: <strong style="color:var(--wb-good);">${r.bestHitter ? `${esc(r.bestHitter.f.name)} (FF ${r.bestHitter.ff}x)` : 'Any Online'}</strong></div>
                                    </div>
                                    <a href="https://www.torn.com/loader.php?sid=attack&user2ID=${r.enemy.id}" target="_blank" class="btn-attack-direct">⚡ Retal</a>
                                </div>
                            `).join('')
                        }
                    </div>
                </div>
            </div>

            <div class="wb-card accent-friendly" data-card-id="ourside-coverage">
                <div class="wb-card-header">
                    <div class="wb-card-head-left">
                        <span class="wb-card-icon">📡</span>
                        <div class="wb-card-title-wrap">
                            <div class="wb-card-title">24H Friendly Online Coverage &amp; Staffing Gaps</div>
                            <div class="wb-card-sub">${(() => {
                                if (!gapHours.length) return 'Strong coverage across sampled TCT hours';
                                const hrs = gapHours.map(g => parseInt(String(g), 10)).filter(n => !isNaN(n)).sort((a, b) => a - b);
                                if (!hrs.length) return `Thin Coverage (<15%): ${gapHours.join(', ')}`;
                                const ranges = [];
                                let start = hrs[0], end = hrs[0];
                                for (let i = 1; i < hrs.length; i++) {
                                    if (hrs[i] === end + 1) { end = hrs[i]; }
                                    else { ranges.push(start === end ? `${String(start).padStart(2,'0')}:00` : `${String(start).padStart(2,'0')}:00–${String(end).padStart(2,'0')}:00`); start = end = hrs[i]; }
                                }
                                ranges.push(start === end ? `${String(start).padStart(2,'0')}:00` : `${String(start).padStart(2,'0')}:00–${String(end).padStart(2,'0')}:00`);
                                return `Thin Coverage (<15%): ${ranges.join(', ')} TCT`;
                            })()}</div>
                        </div>
                    </div>
                </div>
                <div class="wb-card-body">
                    <div style="position:relative;height:185px;"><canvas id="wb-coverage-hours-canvas"></canvas></div>
                </div>
            </div>
        `;

        const ourSideChanged = window.wbSetHtmlSmooth ? window.wbSetHtmlSmooth(root, ourSideHtml) : ((root.innerHTML = ourSideHtml), true);
        if (ourSideChanged) window.wbInitCards();
        window.wbUpdateUpdatedStamps();

        if (typeof Chart !== 'undefined') {
            const cEl = document.getElementById('wb-coverage-hours-canvas');
            if (cEl) {
                coverageChart = window.wbUpsertChart(coverageChart, cEl, () => ({
                    type: 'bar',
                    data: {
                        labels: Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}h`),
                        datasets: [{
                            label: 'Friendly Online %',
                            data: oursP.map(h => h.avgOnlinePct || 0),
                            backgroundColor: oursP.map(h => (h.avgOnlinePct || 0) < 15 ? 'rgba(245,158,11,0.75)' : 'rgba(16,185,129,0.72)'),
                            borderRadius: 3
                        }]
                    },
                    options: {
                        animation: false,
                        responsive: true,
                        maintainAspectRatio: false,
                        plugins: { legend: { display: false } },
                        scales: {
                            x: { grid: { display: false }, ticks: { color: '#64748b', font: { size: 9 } } },
                            y: {
                                beginAtZero: true,
                                max: Math.max(25, Math.ceil(Math.max(...oursP.map(h => h.avgOnlinePct || 0), 0) / 5) * 5 + 5),
                                grid: { color: 'rgba(255,255,255,0.04)' },
                                ticks: { color: '#64748b', font: { size: 10 }, callback: v => v + '%' }
                            }
                        }
                    }
                }));
            }
        }
    }

    window.wbSetThreatWindow = function (w) { threatWindow = w; renderIntelTab(); };
    window.wbRenderIntelTab = renderIntelTab;
    window.wbRenderOurSideTab = renderOurSideTab;
})();
