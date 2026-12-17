/* ══════════════════════════════════════════════════════════════════════════════
   FACTIONOS LIVE WARBOARD — WAR-ROOM CONTROLLER (public/warboard-app.js)
   Loaded strictly by public/index.html.
   ══════════════════════════════════════════════════════════════════════════════ */
(function () {
    'use strict';

    const WB_TABS = ['overview', 'trajectory', 'targets', 'strategy', 'intel', 'our-side'];
    const TAB_KEY = 'wb_active_tab';
    const CARD_COLLAPSE_KEY = 'wb_collapsed_cards_v1';
    const BONUS_DISMISS_KEY = 'wb_bonus_dismissed_goal';

    window.wbState = window.wbState || {
        activeTab: 'overview',
        wsConnected: false,
        lastPayloadAt: 0,
        railOpen: false,
        density: localStorage.getItem('wb_scouter_density') || 'comfortable',
        enemyPageLimit: 60,
        roomData: null,
        roomLoading: false,
        roomError: null,
        dossierTargetId: null,
        hitScoreWeights: null,
        iamId: '',
        viewAsOverrideId: '',
        winnabilityCap: Number(localStorage.getItem('wb_winnability_cap') || 1.25),
        prefsLoaded: false,
        alertHistory: JSON.parse(localStorage.getItem('wb_alert_history') || '[]'),
        lastAlertSentTs: {},
        trajectoryRange: 'full',
        whatIf: {
            enabled: false,
            ourRate: 25,
            ourAvgRes: 4.5,
            theirRate: 18,
            theirAvgRes: 4.2,
            decayOn: true,
            bonus250: true,
            bonus500: false
        },
        swingThreshold: 500
    };

    // ─── Unified Card Collapse & Expand State ────────────────────────────────
    function loadCollapsedMap() {
        try { return JSON.parse(localStorage.getItem(CARD_COLLAPSE_KEY) || '{}') || {}; }
        catch (_) { return {}; }
    }
    function saveCollapsedMap(map) {
        try { localStorage.setItem(CARD_COLLAPSE_KEY, JSON.stringify(map)); } catch (_) {}
    }

    window.wbInitCards = function () {
        const map = loadCollapsedMap();
        document.querySelectorAll('.wb-card[data-card-id]').forEach(card => {
            const id = card.getAttribute('data-card-id');
            if (map[id]) {
                card.classList.add('is-collapsed');
                const btn = card.querySelector('[data-wb-collapse]');
                if (btn) btn.textContent = '▸';
            }
        });
    };

    window.wbToggleCardCollapse = function (btnEl) {
        const card = btnEl.closest('.wb-card');
        if (!card) return;
        card.setAttribute('data-wb-user-toggled', '1');
        const id = card.getAttribute('data-card-id');
        const collapsed = card.classList.toggle('is-collapsed');
        btnEl.textContent = collapsed ? '▸' : '▾';
        if (id) {
            const map = loadCollapsedMap();
            if (collapsed) map[id] = true;
            else delete map[id];
            saveCollapsedMap(map);
        }
    };

    window.wbToggleCardExpand = function (btnEl) {
        const card = btnEl.closest('.wb-card');
        if (!card) return;
        const expanded = card.classList.toggle('is-expanded');
        btnEl.textContent = expanded ? '✕' : '⤢';
        btnEl.title = expanded ? 'Exit Expand' : 'Expand Card';
    };

    // ─── Sub-Tab Routing & Keyboard Shortcuts (1-6) ──────────────────────────
    function normalizeTab(raw) {
        const clean = String(raw || '').replace(/^#/, '').toLowerCase().trim();
        return WB_TABS.includes(clean) ? clean : null;
    }

    window.wbSwitchTab = function (tabId, updateHash = true) {
        const target = normalizeTab(tabId) || 'overview';
        window.wbState.activeTab = target;
        localStorage.setItem(TAB_KEY, target);
        if (updateHash && window.location.hash !== `#${target}`) {
            try { history.replaceState(null, '', `#${target}`); } catch (_) { window.location.hash = `#${target}`; }
        }

        document.querySelectorAll('.wb-tab-btn[data-wb-tab]').forEach(btn => {
            const active = btn.getAttribute('data-wb-tab') === target;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        document.querySelectorAll('.wb-tabpanel[data-wb-panel]').forEach(panel => {
            panel.classList.toggle('active', panel.getAttribute('data-wb-panel') === target);
        });
        const wsEl = document.getElementById('wb-workspace');
        if (wsEl) wsEl.setAttribute('data-active-tab', target);
        document.body.setAttribute('data-wb-active-tab', target);

        // Trigger lazy chart resize & module renderers when switching tabs
        if (typeof window.wbOnTabActivated === 'function') {
            window.wbOnTabActivated(target);
        }
        if (target === 'strategy' && typeof window.wbResizeStrategyCharts === 'function') {
            setTimeout(() => { try { window.wbResizeStrategyCharts(); } catch (_) {} }, 40);
        }
        if (target === 'our-side' && window.warChartInstance) {
            setTimeout(() => { try { window.warChartInstance.resize(); } catch (_) {} }, 50);
        }
        if (target === 'intel' && window.activityChartInstance) {
            setTimeout(() => { try { window.activityChartInstance.resize(); } catch (_) {} }, 50);
        }
    };

    window.wbJumpToTargetsFilter = function (filterKey) {
        if (filterKey === 'friendly-online') {
            window.wbSwitchTab('our-side');
            if (typeof window.setFriendlyFilter === 'function') window.setFriendlyFilter('online');
            return;
        }
        window.wbSwitchTab('targets');
        if (typeof window.setEnemyFilter === 'function') window.setEnemyFilter(filterKey || 'all');
    };

    // ─── Right Rail Drawer & Desktop Collapse ────────────────────────────────
    window.wbToggleRightRail = function (force, isAuto = false) {
        const ws = document.getElementById('wb-workspace');
        const rail = document.getElementById('wb-right-rail');
        const backdrop = document.getElementById('wb-rail-backdrop');
        if (!rail) return;
        if (!isAuto) window.wbState.railUserOverride = true;

        const isDesktop = window.innerWidth >= 1280;
        if (isDesktop && ws) {
            const currentlyOpen = !ws.classList.contains('rail-collapsed');
            const open = typeof force === 'boolean' ? force : !currentlyOpen;
            window.wbState.railOpen = open;
            ws.classList.toggle('rail-collapsed', !open);
            rail.classList.remove('drawer-open');
            if (backdrop) backdrop.classList.remove('open');
        } else {
            const open = typeof force === 'boolean' ? force : !rail.classList.contains('drawer-open');
            window.wbState.railOpen = open;
            rail.classList.toggle('drawer-open', open);
            if (backdrop) backdrop.classList.toggle('open', open);
        }
    };

    // ─── Peacetime Auto-Collapse for War-Only Cards & Sitrep ─────────────────
    window.wbSyncPeacetimeState = function (isWarActive) {
        if (!window.wbState.railUserOverride) {
            window.wbToggleRightRail(!!isWarActive, true);
        }
        ['overview-strike-now', 'overview-time-queues'].forEach(cardId => {
            const card = document.querySelector(`.wb-card[data-card-id="${cardId}"]`);
            if (!card) return;
            const standbyPill = card.querySelector('.wb-standby-pill');
            if (standbyPill) standbyPill.style.display = isWarActive ? 'none' : 'inline-flex';
            if (card.getAttribute('data-wb-user-toggled') === '1') return;
            const btn = card.querySelector('[data-wb-collapse]');
            if (!isWarActive) {
                card.classList.add('is-collapsed');
                if (btn) btn.textContent = '▸';
            } else {
                card.classList.remove('is-collapsed');
                if (btn) btn.textContent = '▾';
            }
        });
    };

    // ─── Mobile Time-Critical Sub-Tabs ───────────────────────────────────────
    window.wbSetTimeCriticalTab = function (kind) {
        document.querySelectorAll('[data-tc-btn]').forEach(b => {
            b.classList.toggle('active', b.getAttribute('data-tc-btn') === kind);
        });
        document.querySelectorAll('.wb-tc-panel[data-tc-panel]').forEach(p => {
            p.classList.toggle('tc-active', p.getAttribute('data-tc-panel') === kind);
        });
    };

    // ─── Dismissible Bonus Banner ────────────────────────────────────────────
    window.wbDismissBonusBanner = function () {
        const banner = document.getElementById('bonus-milestone-banner');
        const goal = banner?.getAttribute('data-goal') || '';
        if (goal) sessionStorage.setItem(BONUS_DISMISS_KEY, goal);
        if (banner) banner.style.display = 'none';
    };

    // ─── Density Toggle & Pagination ─────────────────────────────────────────
    window.wbToggleScouterDensity = function () {
        const next = window.wbState.density === 'compact' ? 'comfortable' : 'compact';
        window.wbState.density = next;
        localStorage.setItem('wb_scouter_density', next);
        const list = document.getElementById('enemy-list');
        if (list) list.classList.toggle('wb-compact', next === 'compact');
        const btn = document.getElementById('wb-btn-density');
        if (btn) btn.textContent = next === 'compact' ? '☰ Compact' : '☷ Comfortable';
    };

    // ─── Non-Destructive DOM & Chart Helpers ─────────────────────────────────
    window.wbSetHtmlSmooth = function (el, html) {
        if (!el) return false;
        const str = String(html == null ? '' : html);
        if (el._wbLastHtml === str) return false;
        const prevScroll = el.scrollTop;
        el._wbLastHtml = str;
        el.innerHTML = str;
        if (prevScroll > 0) el.scrollTop = prevScroll;
        return true;
    };

    window.wbUpsertChart = function (prevChart, canvasEl, configBuilder) {
        if (!canvasEl || typeof Chart === 'undefined') return null;
        const cfg = typeof configBuilder === 'function' ? configBuilder() : configBuilder;
        if (!cfg) return prevChart || null;
        cfg.options = cfg.options || {};
        cfg.options.animation = false;
        if (prevChart && prevChart.canvas === canvasEl) {
            prevChart.data.labels = cfg.data.labels;
            prevChart.data.datasets = cfg.data.datasets;
            prevChart.options.animation = false;
            prevChart.update('none');
            return prevChart;
        }
        if (prevChart) {
            try { prevChart.destroy(); } catch (_) {}
        }
        return new Chart(canvasEl.getContext('2d'), cfg);
    };

    // ─── WebSocket Real-Time Stream (/ws/warboard) ───────────────────────────
    let wsInstance = null;
    let wsReconnectTimer = null;

    function updateWsStatusUi(live) {
        window.wbState.wsConnected = !!live;
        if (typeof window.updateBroadcasterBadge === 'function') {
            window.updateBroadcasterBadge(live ? 'LIVE WS' : 'POLLING', !!live);
        }
        const stripChip = document.getElementById('strip-ws-pill');
        if (stripChip) {
            stripChip.innerHTML = live
                ? '<span style="color:var(--wb-good);">●</span> <strong>WS</strong>'
                : '<span style="color:var(--wb-caution);">●</span> <strong>POLL</strong>';
            stripChip.title = live ? 'WebSocket real-time push connected' : 'Using HTTP ETag fallback polling';
        }
    }

    window.wbConnectWebSocket = function () {
        if (wsInstance && (wsInstance.readyState === WebSocket.OPEN || wsInstance.readyState === WebSocket.CONNECTING)) {
            return;
        }
        try {
            const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
            wsInstance = new WebSocket(`${proto}//${window.location.host}/ws/warboard`);
            wsInstance.onopen = () => {
                updateWsStatusUi(true);
            };
            wsInstance.onmessage = (evt) => {
                try {
                    const msg = JSON.parse(evt.data);
                    if (msg.type === 'warboard_update' && msg.data && !msg.data.error) {
                        // Do not overwrite user-selected external faction or non-matching key views blindly
                        const myFac = typeof window.getMyCurrentFactionId === 'function' ? String(window.getMyCurrentFactionId()) : '';
                        const payloadFac = String(msg.data?.warInfo?.myFaction?.id || '');
                        if (!myFac || !payloadFac || myFac === payloadFac) {
                            if (typeof window.renderWarboardPayload === 'function') {
                                window.renderWarboardPayload(msg.data);
                            }
                        }
                    } else if (msg.type === 'claims_update' && msg.data?.claims && window.currentWarboardData) {
                        const claims = msg.data.claims || {};
                        (window.currentWarboardData.enemy || []).forEach(e => {
                            const c = claims[e.id];
                            const valid = c && (Date.now() - (c.time || 0) < 90000);
                            e.claimedBy = valid ? c.playerName : null;
                            e.claimTime = valid ? c.time : null;
                        });
                        if (typeof window.renderEnemyTable === 'function') window.renderEnemyTable();
                        if (typeof window.wbRenderStrikeNow === 'function') window.wbRenderStrikeNow();
                    } else if (msg.type === 'orders_update' && typeof window.wbOnOrdersUpdate === 'function') {
                        window.wbOnOrdersUpdate(msg.data);
                    }
                } catch (_) {}
            };
            wsInstance.onclose = () => {
                updateWsStatusUi(false);
                if (wsReconnectTimer) clearTimeout(wsReconnectTimer);
                wsReconnectTimer = setTimeout(() => window.wbConnectWebSocket(), 8000);
            };
            wsInstance.onerror = () => {
                try { wsInstance.close(); } catch (_) {}
            };
        } catch (_) {
            updateWsStatusUi(false);
        }
    };

    // ─── Shared 1s Stamp Updater + Command Strip Sync ────────────────────────
    window.wbUpdateUpdatedStamps = function () {
        if (!window.wbState.lastPayloadAt) return;
        const secs = Math.max(0, Math.floor((Date.now() - window.wbState.lastPayloadAt) / 1000));
        const txt = secs < 60 ? `${secs}s ago` : `${Math.floor(secs / 60)}m ago`;
        document.querySelectorAll('.wb-updated-stamp').forEach(el => {
            el.textContent = txt;
        });
    };

    // ─── Strike Now Panel (Top 5 Live Attackable Enemies) ─────────────────────
    window.wbRenderStrikeNow = function () {
        const el = document.getElementById('wb-strike-now-list');
        if (!el) return;
        const enemies = Array.isArray(window.currentEnemyData) ? window.currentEnemyData : [];
        if (enemies.length === 0) {
            const isAuthed = !!(localStorage.getItem('tornApiKey') || window.currentWarboardData?.warInfo?.myFaction?.id);
            const msg = isAuthed
                ? 'No active enemy roster during Peacetime Standby. Click ⚔️ Preview Sim War to test live targeting.'
                : 'No enemy roster loaded yet. Connect your API key or click ⚔️ Preview Sim War.';
            window.wbSetHtmlSmooth(el, `<div class="wb-empty-state">${msg}</div>`);
            return;
        }
        const now = Math.floor(Date.now() / 1000);
        const attackable = enemies.filter(e => e.state === 'Okay' || (e.state === 'Hospital' && e.until && e.until - now > 0 && e.until - now <= 60));

        if (attackable.length === 0) {
            const hosp = enemies.filter(e => e.state === 'Hospital' && e.until && e.until > now).sort((a, b) => a.until - b.until);
            const nextPop = hosp[0];
            let nextTxt = '';
            if (nextPop) {
                nextTxt = ` Next hospital exit: <strong>${nextPop.name}</strong> in <span class="wb-tnum" data-until="${nextPop.until}"></span>.`;
            }
            window.wbSetHtmlSmooth(el, `<div class="wb-empty-state">No enemy targets currently Okay in Torn.${nextTxt}</div>`);
            if (typeof window.tickCountdowns === 'function') window.tickCountdowns();
            return;
        }

        const scored = attackable
            .map(e => {
                const hitScoreObj = typeof window.wbComputeHitScore === 'function' ? window.wbComputeHitScore(e) : null;
                const ff = typeof window.calculateFairFight === 'function' ? window.calculateFairFight(e.estStats) : null;
                const sVal = hitScoreObj ? hitScoreObj.score : ((e.state === 'Okay' ? 50 : 20) + ((ff || 1.5) * 10) + (!e.claimedBy ? 8 : -15));
                return { enemy: e, hitScoreObj, ff, sortScore: sVal };
            })
            .sort((a, b) => b.sortScore - a.sortScore)
            .slice(0, 5);

        const html = scored.map(({ enemy: e, hitScoreObj, ff }) => {
            const dotColor = e.onlineStatus === 'Online' ? 'var(--wb-good)' : (e.onlineStatus === 'Idle' ? 'var(--wb-caution)' : 'var(--wb-neutral)');
            const isOkay = e.state === 'Okay';
            const statusHtml = isOkay
                ? '<span style="color:var(--wb-good);font-weight:800;">🟢 OKAY NOW</span>'
                : `<span data-until="${e.until}" style="color:var(--wb-caution);font-weight:800;">🏥</span>`;
            const hsHtml = hitScoreObj
                ? `<span class="wb-hit-score ${hitScoreObj.tier}" title="${hitScoreObj.tooltip}">⚡ ${hitScoreObj.score}</span>`
                : '';
            const claimBtn = e.claimedBy
                ? `<span class="claim-pill-active">@${e.claimedBy}</span>`
                : `<button class="wb-btn" onclick="claimTarget('${e.id}')">Claim</button>`;
            return `
                <div class="tactical-item-row" style="${isOkay ? 'border-left:3px solid var(--wb-good);' : 'border-left:3px solid var(--wb-caution);'}">
                    <div style="min-width:0;flex:1;">
                        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                            <span style="color:${dotColor};font-size:0.75rem;">●</span>
                            <button type="button" class="wb-enemy-link" onclick="inspectTarget('${e.id}', '${String(e.name || '').replace(/'/g, "\\'")}')">${e.name}</button>
                            <span class="badge" style="font-size:0.65rem;">Lv ${e.level}</span>
                            ${ff ? `<span class="ff-pill ${ff >= 2.5 ? 'optimal' : ''}">FF ${ff}x</span>` : ''}
                            ${hsHtml}
                        </div>
                        <div style="font-size:0.72rem;color:var(--text-tertiary);margin-top:2px;display:flex;gap:8px;flex-wrap:wrap;">
                            ${statusHtml}
                            <span>Est: <strong class="wb-tnum" style="color:var(--wb-caution);">${typeof window.formatCompactStats === 'function' ? window.formatCompactStats(e.estStats) : '—'}</strong></span>
                            <span>${e.lastActionRelative || ''}</span>
                        </div>
                    </div>
                    <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
                        ${claimBtn}
                        <a href="https://www.torn.com/loader.php?sid=attack&user2ID=${e.id}" target="_blank" rel="noopener noreferrer" class="btn-attack-direct">⚔️ Attack</a>
                    </div>
                </div>
            `;
        }).join('');
        window.wbSetHtmlSmooth(el, html);
        if (typeof window.tickCountdowns === 'function') window.tickCountdowns();
    };

    // ─── Dossier Drawer Open/Close (Phase 1 upgrade over old modal) ──────────
    window.wbOpenDossierDrawer = function (targetId, targetName) {
        window.wbState.dossierTargetId = String(targetId || '');
        const drawer = document.getElementById('wb-dossier-drawer');
        const backdrop = document.getElementById('wb-dossier-backdrop');
        const title = document.getElementById('wb-dossier-title');
        if (title) title.textContent = `🔍 Enemy Dossier: ${targetName || 'Target'} [${targetId}]`;
        if (drawer) drawer.classList.add('open');
        if (backdrop) backdrop.classList.add('open');
    };

    window.wbCloseDossierDrawer = function () {
        const drawer = document.getElementById('wb-dossier-drawer');
        const backdrop = document.getElementById('wb-dossier-backdrop');
        if (drawer) drawer.classList.remove('open');
        if (backdrop) backdrop.classList.remove('open');
        const modal = document.getElementById('inspect-modal');
        if (modal) modal.style.display = 'none';
    };

    // ─── Initialization ──────────────────────────────────────────────────────
    document.addEventListener('DOMContentLoaded', () => {
        window.wbInitCards();
        const rawHash = String(window.location.hash || '').replace(/^#/, '').toLowerCase().trim();
        const hashTab = normalizeTab(window.location.hash);
        if (!rawHash || rawHash === 'home' || !hashTab) {
            if (typeof window.wbSwitchToHome === 'function') window.wbSwitchToHome(null, false);
        } else {
            if (typeof window.wbSwitchToWarboard === 'function') window.wbSwitchToWarboard(hashTab, null, false);
            else window.wbSwitchTab(hashTab, false);
        }
        window.wbConnectWebSocket();

        window.addEventListener('hashchange', () => {
            const r = String(window.location.hash || '').replace(/^#/, '').toLowerCase().trim();
            const h = normalizeTab(window.location.hash);
            if (!r || r === 'home') {
                if (typeof window.wbSwitchToHome === 'function') window.wbSwitchToHome(null, false);
            } else if (h) {
                if (typeof window.wbSwitchToWarboard === 'function') window.wbSwitchToWarboard(h, null, false);
                else if (h !== window.wbState.activeTab) window.wbSwitchTab(h, false);
            }
        });

        document.addEventListener('keydown', (e) => {
            if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            if (e.key >= '1' && e.key <= '6') {
                const idx = parseInt(e.key, 10) - 1;
                if (WB_TABS[idx]) window.wbSwitchTab(WB_TABS[idx]);
            } else if (e.key === 'Escape') {
                window.wbCloseDossierDrawer();
                window.wbToggleRightRail(false);
            }
        });
    });
})();
