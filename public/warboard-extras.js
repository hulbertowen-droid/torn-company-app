/* ══════════════════════════════════════════════════════════════════════════════
   FACTIONOS LIVE WARBOARD — PHASE 5: EXTRAS (3AM COMMAND TOOLS)
   Strict isolation: loaded only by public/index.html.
   ══════════════════════════════════════════════════════════════════════════════ */
(function () {
    'use strict';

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

    function renderExtras() {
        const host = document.getElementById('wb-extras-section');
        if (!host) return;

        const enemies = window.currentEnemyData || [];
        const friendlies = window.currentFriendlyData || [];
        const room = window.wbState?.roomData || {};
        const wi = window.currentWarboardData?.warInfo || {};
        const now = Math.floor(Date.now() / 1000);

        // 1. Instant "Who Should I Hit Right Now?"
        const iamId = window.wbState?.iamId || '';
        const me = friendlies.find(f => String(f.id) === String(iamId)) || friendlies[0];
        const myStats = Number(window.wbState?.iamStatsOverride || me?.estStats || localStorage.getItem('warboard_my_stats') || 50000000);
        const strikePool = enemies.filter(e => e.state === 'Okay' || (e.state === 'Hospital' && e.until && (e.until - now) <= 90));
        const ranked = (strikePool.length > 0 ? strikePool : enemies)
            .map(e => ({ e, hs: typeof window.wbComputeHitScore === 'function' ? window.wbComputeHitScore(e, myStats) : { score: 50, tier: 'mid', ff: 2.0, tooltip: '' } }))
            .sort((a, b) => b.hs.score - a.hs.score);
        const topPick = ranked[0] || null;

        // 2. Lead-in-Danger Early Warning Radar
        const m15 = room.momentum?.windows?.m15 || { ourRespectPerHr: 0, theirRespectPerHr: 0, netLeadPerHr: 0 };
        const ourScore = Number(wi.myFaction?.score || 0);
        const theirScore = Number(wi.enemyFaction?.score || 0);
        const lead = ourScore - theirScore;
        const net15 = Number(m15.netLeadPerHr || 0);
        let dangerBadge = '<span class="wb-badge good">SAFE</span>';
        let dangerMsg = 'Our current 15m scoring pace holds or extends our lead.';
        if (wi.active && net15 < -150) {
            const hrsToFlip = lead > 0 ? (lead / Math.abs(net15)).toFixed(1) : '0.0';
            dangerBadge = '<span class="wb-badge enemy">LEAD IN DANGER</span>';
            dangerMsg = lead > 0
                ? `Enemy is outscoring us by ${Math.abs(net15)} pts/hr (15m pace) — lead flips in ~${hrsToFlip}h without a counter-push!`
                : `Enemy holds lead AND is outscoring us by ${Math.abs(net15)} pts/hr right now!`;
        } else if (wi.active && m15.theirRespectPerHr >= 250 && net15 < 80) {
            dangerBadge = '<span class="wb-badge caution">ENEMY SURGE</span>';
            dangerMsg = `Enemy is pushing at ${Math.round(m15.theirRespectPerHr)} pts/hr (${m15.theirHitsPerHr || 0} hits/hr). Stay vigilant on hosp exits!`;
        }

        // 3. Stalling / Hospital-Bait & Early-Discharge Detector
        const baitFlags = enemies.filter(e =>
            e.hasEarlyDischarge ||
            (e.state === 'Hospital' && e.revivable === true && e.onlineStatus === 'Online')
        ).slice(0, 8);

        // 4. Enemy Timezone / Sleep-Cluster Estimator
        const theirsP = room.presence?.theirs || [];
        let peakHour = 19, peakVal = -1;
        theirsP.forEach(h => {
            if ((h.avgOnlinePct || 0) > peakVal) { peakVal = h.avgOnlinePct || 0; peakHour = h.hour; }
        });
        let tzCluster = 'Mixed Global Roster';
        if (peakVal > 0) {
            if (peakHour >= 17 && peakHour <= 22) tzCluster = 'EU / UK Prime (17–22 TCT)';
            else if (peakHour >= 23 || peakHour <= 4) tzCluster = 'Americas Prime (23–04 TCT)';
            else if (peakHour >= 5 && peakHour <= 13) tzCluster = 'OCE / Asia Prime (05–13 TCT)';
            else tzCluster = 'Transatlantic Afternoon (14–16 TCT)';
        }

        // 5. Hot-Hand Hitter Streak Tracker (last 25m)
        const streakCutoff = now - 25 * 60;
        const streakMap = new Map();
        const myFacId = String(wi.myFaction?.id || '');
        (room.attacks || []).forEach(a => {
            if (a.ts < streakCutoff || !a.isWar) return;
            if (myFacId && String(a.attackerFac) !== myFacId) return;
            const slot = streakMap.get(a.attackerId) || { name: a.attackerName, hits: 0, respect: 0 };
            slot.hits += 1;
            slot.respect += Number(a.respect || 0);
            streakMap.set(a.attackerId, slot);
        });
        const hotHitters = Array.from(streakMap.values()).filter(x => x.hits >= 2).sort((a, b) => b.hits - a.hits).slice(0, 5);

        host.innerHTML = `
            <div class="wb-card accent-good" data-card-id="strat-3am-extras" style="margin-bottom:14px;">
                <div class="wb-card-header">
                    <div class="wb-card-head-left">
                        <span class="wb-card-icon">🌙</span>
                        <div class="wb-card-title-wrap">
                            <div class="wb-card-title">Extras — 3AM Command Decision Suite</div>
                            <div class="wb-card-sub">Single-click strike picker, Lead-in-Danger radar, Hosp-Bait/ED flags, TZ clusters &amp; Hot-Hand streaks</div>
                        </div>
                    </div>
                </div>
                <div class="wb-card-body">
                    <!-- 1. Giant Single-Click Strike Callout -->
                    <div style="background:linear-gradient(135deg, rgba(16,185,129,0.12), rgba(59,130,246,0.08));border:1px solid var(--wb-good-border);border-radius:10px;padding:12px 14px;margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
                        <div>
                            <div style="font-size:0.7rem;font-weight:800;text-transform:uppercase;color:var(--wb-good);">⚡ WHO SHOULD I HIT RIGHT NOW? (${esc(me?.name || 'You')})</div>
                            ${topPick ? `
                                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:4px;">
                                    <button type="button" class="wb-enemy-link" style="font-size:1.05rem;" onclick="inspectTarget('${topPick.e.id}', '${esc(topPick.e.name).replace(/'/g, "\\'")}')">${esc(topPick.e.name)}</button>
                                    <span class="wb-hit-score ${topPick.hs.tier}">⚡ ${topPick.hs.score}/100</span>
                                    ${topPick.hs.ff ? `<span class="ff-pill ${topPick.hs.ff >= 2.5 ? 'optimal' : ''}">FF ${topPick.hs.ff}x</span>` : ''}
                                    <span class="wb-badge neutral">${esc(topPick.e.state)} • ${fmtCompact(topPick.e.estStats)}</span>
                                </div>
                            ` : '<div style="font-size:0.82rem;color:var(--text-tertiary);margin-top:4px;">Connect roster to compute instant target recommendation.</div>'}
                        </div>
                        ${topPick ? `<button type="button" class="btn-attack-direct" style="min-height:42px;padding:8px 16px;font-size:0.84rem;" onclick="window.wbInstantStrikeNow('${topPick.e.id}')">🎯 Claim &amp; Attack Now</button>` : ''}
                    </div>

                    <!-- 2, 3, 4, 5: Compact 4-Card Radar Row -->
                    <div class="wb-grid-2">
                        <div style="background:var(--bg-elevated);padding:10px 12px;border-radius:8px;border:1px solid var(--border-subtle);font-size:0.77rem;">
                            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                                <strong>🚨 Lead-in-Danger Radar</strong>
                                ${dangerBadge}
                            </div>
                            <div style="color:var(--text-secondary);">${dangerMsg}</div>
                            <div style="margin-top:8px;padding-top:7px;border-top:1px solid rgba(255,255,255,0.06);display:flex;justify-content:space-between;">
                                <span style="color:var(--text-tertiary);">🌍 Enemy TZ Peak:</span>
                                <strong>${esc(tzCluster)}</strong>
                            </div>
                        </div>

                        <div style="background:var(--bg-elevated);padding:10px 12px;border-radius:8px;border:1px solid var(--border-subtle);font-size:0.77rem;">
                            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                                <strong>🩺 Early-Discharge / Bait Flags (${baitFlags.length})</strong>
                                <span style="font-size:0.7rem;color:var(--text-tertiary);">🔥 Hot Hitters (25m): ${hotHitters.length}</span>
                            </div>
                            <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:6px;">
                                ${baitFlags.length === 0
                                    ? '<span style="color:var(--text-tertiary);">No Early-Discharge or Online-Revive-Bait flags right now.</span>'
                                    : baitFlags.map(b => `<button type="button" class="wb-badge caution" style="cursor:pointer;" onclick="inspectTarget('${b.id}', '${esc(b.name).replace(/'/g, "\\'")}')">${esc(b.name)} (${b.hasEarlyDischarge ? 'ED' : 'Bait'})</button>`).join('')
                                }
                            </div>
                            ${hotHitters.length > 0 ? `<div style="padding-top:6px;border-top:1px solid rgba(255,255,255,0.06);color:var(--text-secondary);">
                                🔥 Streaks: ${hotHitters.map(h => `<strong>${esc(h.name)}</strong> (${h.hits} hits)`).join(' • ')}
                            </div>` : ''}
                        </div>
                    </div>
                </div>
            </div>
        `;
    }

    window.wbRenderExtras = renderExtras;
    window.wbInstantStrikeNow = async function (targetId) {
        if (typeof window.claimTarget === 'function') {
            try { await window.claimTarget(targetId); } catch (_) {}
        }
        window.open(`https://www.torn.com/loader.php?sid=attack&user2ID=${encodeURIComponent(targetId)}`, '_blank', 'noopener,noreferrer');
    };
})();
