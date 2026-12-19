'use strict';

// ══════════════════════════════════════════════════════════════════════════════
// F.R.I.D.A.Y. BOTTOM-LEFT SITE CO-PILOT & TACTICAL AI ASSISTANT
// Instant client-side execution (<100ms) for quick actions, persistent cross-page
// sessionStorage intent queue, animated thinking indicator, and Tactical AI mode.
// ══════════════════════════════════════════════════════════════════════════════
(function () {
    if (window.__fridayHelperLoaded) return;
    window.__fridayHelperLoaded = true;

    const HISTORY_KEY = 'sv_friday_helper_history_v1';
    const PENDING_ACTION_KEY = 'friday_pending_action';
    const LEGACY_PENDING_KEY = 'sv_friday_pending_action';
    const OPEN_STATE_KEY = 'sv_friday_helper_open';
    const MODE_STATE_KEY = 'sv_friday_helper_mode';
    const EXPAND_STATE_KEY = 'sv_friday_helper_expanded';

    const CORE_SVG = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8" opacity="0.45"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1.8" fill="currentColor"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22"/></svg>`;
    const CLOSE_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
    const SEND_SVG = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>`;

    // Built-in Site Co-Pilot quick pills execute instantaneously (<100ms) on the client side
    const COPILOT_CHIPS = [
        {
            label: '🩸 Blood Bag Fillers',
            prompt: 'Show me who filled empty blood bags in the armory',
            instantReply: 'Opening **Armory & Logistics → Stock, Burn Rate & Blood Bags** to inspect Blood Bag reserves and Top Fillers.',
            instantAction: {
                type: 'armory_filter',
                page: '/armory.html#stock',
                tab: 'stock',
                segment: 'bloodfillers',
                actionFilter: 'filled',
                scrollId: 'blood-types-grid',
                label: 'Opened Stock, Burn Rate & Blood Bags'
            }
        },
        {
            label: '🏋️ Gym Slackers',
            prompt: 'Show gym slackers on the roster',
            instantReply: 'Navigating to **Gym & Stat Tracker → Member Roster** and activating **Show Slackers Only**.',
            instantAction: {
                type: 'gym_action',
                page: '/gym-stats.html#roster',
                view: 'roster',
                subFilter: 'slacker',
                scrollId: 'pane-roster',
                label: 'Filtered Gym Roster to Slackers Only'
            }
        },
        {
            label: '💊 Idle Drug CD',
            prompt: 'Show members with drug cooldown off',
            instantReply: 'Navigating to **Gym & Stat Tracker → Member Roster** and activating **Off Drug CD**.',
            instantAction: {
                type: 'gym_action',
                page: '/gym-stats.html#roster',
                view: 'roster',
                subFilter: 'cd_idle',
                sortCol: 'drugcd',
                scrollId: 'pane-roster',
                label: 'Filtered Gym Roster to Off Drug CD'
            }
        },
        {
            label: '🎯 Optimal FF Targets',
            prompt: 'Filter enemy targets to optimal fair fight',
            instantReply: 'Opening **Gym & Stat Tracker → War Room & Fair Fight** and triggering **Calculate Matches**.',
            instantAction: {
                type: 'gym_action',
                page: '/gym-stats.html#war',
                view: 'war',
                ffTargetStats: 10000000,
                triggerCalculateMatches: true,
                scrollId: 'ff-matches-table',
                label: 'Opened War Room & Calculated FF Matches'
            }
        },
        {
            label: '✈️ Who Is Flying?',
            prompt: 'Show me who is flying in airspace intel',
            instantReply: 'Opening **Operations Overview → Airspace & War Intel** to view live member flights.',
            instantAction: {
                type: 'dashboard_action',
                page: '/dashboard.html#sentinel',
                tab: 'sentinel',
                subSection: 'airspace',
                radarFilter: 'flying',
                scrollId: 'sn-sec-airspace',
                label: 'Opened Operations Overview → Airspace'
            }
        },
        {
            label: '🧸 Travel Plushies',
            prompt: 'Filter travel desk to plushies in stock',
            instantReply: 'Opening **Travel Profit Desk** and activating **🧸 Plushies** + **✅ In Stock Only** filters.',
            instantAction: {
                type: 'travel_action',
                page: '/travel.html',
                filter: 'plushie',
                inStockOnly: true,
                scrollId: 'profits-tbody',
                label: 'Filtered Travel Desk to Plushies + In Stock Only'
            }
        },
        {
            label: '🕵️ Crime & Level ETAs',
            prompt: 'Open Crime & Level Analytics estimators',
            instantReply: 'Opening **Crime & Level Analytics** to view your Crimes 2.0 skill estimators, $/nerve efficiency, and regular level progress.',
            instantAction: {
                type: 'crimes_action',
                page: '/crimes.html',
                tab: 'overview',
                label: 'Opened Crime & Level Analytics'
            }
        },
        {
            label: '🌓 Toggle Theme',
            prompt: 'Toggle dark or light mode',
            instantReply: 'Toggled your FactionOS visual theme.',
            instantAction: {
                type: 'theme',
                mode: 'toggle',
                label: 'Toggled Dark / Light Mode'
            }
        },
        {
            label: '⚙️ API Settings',
            prompt: 'Open API settings',
            instantReply: 'Opened the **Operations & API Settings** modal.',
            instantAction: {
                type: 'open_settings',
                label: 'Opened Operations & API Settings'
            }
        }
    ];

    const TACTICAL_CHIPS = [
        { label: '⚔️ Ranked War Strategy', prompt: 'What is the best Ranked War hospital timing, chain watching, and Fair Fight strategy?' },
        { label: '🏋️ Happy Jump vs Xanax', prompt: 'When should I stop doing Happy Jumps and switch to standard 3x Xanax + refill training?' },
        { label: '🎯 Fair Fight Formula', prompt: 'How does the Torn Fair Fight multiplier formula work and what is the optimal 2.5x-3.0x target stat ratio?' },
        { label: '🏢 Company Director Guide', prompt: 'How do employee addiction debuffs, advertising budget, and stock burn rate affect Torn company star ratings?' }
    ];

    let isHelperBusy = false;
    const promptQueue = [];
    let currentMode = 'copilot';

    function getHistory() {
        try {
            const raw = sessionStorage.getItem(HISTORY_KEY);
            return raw ? JSON.parse(raw) : [];
        } catch (_) {
            return [];
        }
    }

    function saveHistory(arr) {
        try {
            sessionStorage.setItem(HISTORY_KEY, JSON.stringify((arr || []).slice(-20)));
        } catch (_) {}
    }

    function normalizePath(p) {
        if (!p || p === '/index.html') return '/';
        return p.split('?')[0].split('#')[0];
    }

    function flashElement(el) {
        if (!el) return;
        try {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            const prevOutline = el.style.outline;
            const prevTransition = el.style.transition;
            el.style.transition = 'outline 0.25s ease, box-shadow 0.25s ease';
            el.style.outline = '2px solid #38bdf8';
            el.style.boxShadow = '0 0 18px rgba(56, 189, 248, 0.45)';
            setTimeout(() => {
                el.style.outline = prevOutline;
                el.style.boxShadow = '';
                el.style.transition = prevTransition;
            }, 2200);
        } catch (_) {}
    }

    function setPendingCrossPageAction(action) {
        try {
            const serialized = JSON.stringify(action);
            sessionStorage.setItem(PENDING_ACTION_KEY, serialized);
            sessionStorage.setItem(LEGACY_PENDING_KEY, serialized);
            sessionStorage.setItem(OPEN_STATE_KEY, '1');
        } catch (_) {}
    }

    function consumePendingCrossPageAction() {
        try {
            const raw = sessionStorage.getItem(PENDING_ACTION_KEY) || sessionStorage.getItem(LEGACY_PENDING_KEY);
            if (!raw) return null;
            sessionStorage.removeItem(PENDING_ACTION_KEY);
            sessionStorage.removeItem(LEGACY_PENDING_KEY);
            return JSON.parse(raw);
        } catch (_) {
            return null;
        }
    }

    // ─── Execute Structured UI Action on Current Page or Queue Across Navigation ───
    function executeHelperAction(action, fromPending = false) {
        if (!action || typeof action !== 'object') return false;

        // 1. Global actions that work on EVERY page without navigation
        if (action.type === 'theme') {
            const isLight = document.body.classList.contains('light-mode');
            if (action.mode === 'light' && !isLight && typeof window.toggleTheme === 'function') window.toggleTheme();
            else if (action.mode === 'dark' && isLight && typeof window.toggleTheme === 'function') window.toggleTheme();
            else if (action.mode === 'toggle' && typeof window.toggleTheme === 'function') window.toggleTheme();
            return true;
        }
        if (action.type === 'sidebar') {
            const sb = document.getElementById('app-sidebar');
            if (sb) {
                const isCol = sb.classList.contains('collapsed');
                if (action.state === 'collapse' && !isCol && typeof window.toggleSidebar === 'function') window.toggleSidebar();
                else if (action.state === 'expand' && isCol && typeof window.toggleSidebar === 'function') window.toggleSidebar();
                else if (!action.state && typeof window.toggleSidebar === 'function') window.toggleSidebar();
                syncFabSidebarState();
            }
            return true;
        }
        if (action.type === 'replay_intro') {
            if (typeof window.playFridayIntro === 'function') {
                window.playFridayIntro({ force: true });
            } else {
                const sc = document.createElement('script');
                sc.src = '/friday-intro.js?v=1.0.0';
                sc.onload = () => { if (typeof window.playFridayIntro === 'function') window.playFridayIntro({ force: true }); };
                document.head.appendChild(sc);
            }
            return true;
        }
        if (action.type === 'open_settings') {
            if (typeof window.openGlobalSettings === 'function') {
                window.openGlobalSettings();
                if (action.enemyId) {
                    setTimeout(() => {
                        const inp = document.getElementById('gs-enemy-id');
                        if (inp) {
                            inp.value = String(action.enemyId);
                            flashElement(inp);
                        }
                    }, 180);
                }
            }
            return true;
        }

        // 2. Check if we need to navigate to another page first (compare pathname + hash when hash is specified)
        const curPath = normalizePath(window.location.pathname);
        const curHash = String(window.location.hash || '').toLowerCase();
        const rawTarget = String(action.page || '');
        const hashIdx = rawTarget.indexOf('#');
        const targetPathOnly = hashIdx >= 0 ? normalizePath(rawTarget.slice(0, hashIdx) || '/') : normalizePath(rawTarget);
        const targetHashOnly = hashIdx >= 0 ? rawTarget.slice(hashIdx).toLowerCase() : '';
        const targetPath = action.page ? targetPathOnly : curPath;

        if (targetPath && (targetPath !== curPath || (targetHashOnly && targetHashOnly !== curHash))) {
            setPendingCrossPageAction(action);
            window.location.href = action.page;
            return true;
        }

        // 3. Page-specific DOM & controller execution
        const runDomAction = (isFollowupPass = false) => {
            try {
                // LIVE WARBOARD (/)
                if (action.type === 'warboard_action') {
                    if (action.enemyFilter && typeof window.setEnemyFilter === 'function') {
                        window.setEnemyFilter(action.enemyFilter);
                        if (!isFollowupPass) flashElement(document.getElementById('eflt-' + action.enemyFilter) || document.getElementById('enemy-list'));
                    }
                    if (action.friendlyFilter && typeof window.setFriendlyFilter === 'function') {
                        window.setFriendlyFilter(action.friendlyFilter);
                        if (!isFollowupPass) flashElement(document.getElementById('fflt-m-' + action.friendlyFilter) || document.getElementById('friendly-list'));
                    }
                    if (action.enemySort && typeof window.handleEnemySort === 'function') {
                        const sel = document.getElementById('enemy-sort-select');
                        if (sel) sel.value = action.enemySort;
                        window.handleEnemySort(action.enemySort);
                        if (!isFollowupPass) flashElement(sel);
                    }
                    if (!isFollowupPass && action.toggleHud && typeof window.toggleHudMode === 'function') {
                        window.toggleHudMode();
                    }
                    if (!isFollowupPass && action.toggleSim && typeof window.toggleWarSimulation === 'function') {
                        window.toggleWarSimulation();
                    }
                }

                // ARMORY & LOGISTICS (/armory.html)
                if (action.type === 'armory_filter') {
                    if (action.tab && typeof window.switchArmorySubTab === 'function') {
                        window.switchArmorySubTab(action.tab);
                    }
                    if (action.segment && typeof window.setTrackerTab === 'function') {
                        const segBtn = document.querySelector(`#tracker-segment-pills .filter-pill[onclick*="'${action.segment}'"]`);
                        window.setTrackerTab(action.segment, segBtn);
                    } else if (action.actionFilter && typeof window.setArmoryActionFilter === 'function') {
                        window.setArmoryActionFilter(action.actionFilter);
                    }
                    if (!isFollowupPass) {
                        const targetEl = (action.scrollId && document.getElementById(action.scrollId))
                            || document.getElementById('asub-btn-' + (action.tab || 'stock'))
                            || document.getElementById('blood-types-grid')
                            || document.getElementById('tracker-member-table');
                        flashElement(targetEl);
                    }
                }

                // GYM & STAT TRACKER (/gym-stats.html)
                if (action.type === 'gym_action') {
                    if (action.view && typeof window.switchTrackerView === 'function') {
                        const sf = action.subFilter === 'slackers' ? 'slacker' : (action.subFilter || null);
                        window.switchTrackerView(action.view, sf);
                    }
                    if (action.timeframe && typeof window.setRosterTimeframe === 'function') {
                        const pill = document.querySelector(`.stat-window-pill[data-window="${action.timeframe}"]`);
                        window.setRosterTimeframe(action.timeframe, pill);
                        if (!isFollowupPass) flashElement(pill);
                    }
                    if (action.sortCol && typeof window.sortRoster === 'function' && !isFollowupPass) {
                        window.sortRoster(action.sortCol);
                    }
                    if (action.search) {
                        const sInp = document.getElementById('roster-search');
                        if (sInp) {
                            sInp.value = action.search;
                            sInp.dispatchEvent(new Event('input'));
                        }
                    }
                    if (action.ffTargetStats && typeof window.setFfPreset === 'function') {
                        window.setFfPreset(Number(action.ffTargetStats));
                    } else if (action.triggerCalculateMatches && typeof window.queryFairFightMatches === 'function') {
                        window.queryFairFightMatches();
                    }
                    if (!isFollowupPass) {
                        const scrollEl = (action.scrollId && document.getElementById(action.scrollId))
                            || (action.subFilter === 'slacker' ? document.getElementById('btn-toggle-slackers') : null)
                            || (action.subFilter === 'cd_idle' ? document.getElementById('btn-toggle-cd-idle') : null)
                            || (action.subFilter === 'stacked_e' ? document.getElementById('btn-toggle-stacked-e') : null)
                            || document.getElementById('master-roster-table');
                        flashElement(scrollEl);
                    }
                }

                // OPERATIONS OVERVIEW & AIRSPACE (/dashboard.html)
                if (action.type === 'dashboard_action') {
                    if (action.tab && typeof window.switchOpsTab === 'function') {
                        window.switchOpsTab(action.tab);
                    }
                    if (action.subSection && typeof window.openSentinelSection === 'function') {
                        window.openSentinelSection(action.subSection);
                    }
                    if (action.radarFilter && typeof window.setRadarFilter === 'function') {
                        window.setRadarFilter(action.radarFilter);
                    }
                    if (!isFollowupPass) {
                        const scrollEl = (action.scrollId && document.getElementById(action.scrollId))
                            || document.getElementById('tab-btn-' + (action.tab || 'sentinel'));
                        flashElement(scrollEl);
                    }
                }

                // CHAIN SENTINEL (/chain.html)
                if (action.type === 'chain_action' && !isFollowupPass) {
                    if (action.autoFill && typeof window.lineupAutoFill === 'function') {
                        window.lineupAutoFill();
                        flashElement(document.querySelector('.lineup-card'));
                    }
                    if (action.toggleAuto && typeof window.toggleAutoMode === 'function') {
                        window.toggleAutoMode();
                    }
                    if (action.copyLineup && typeof window.copyFull === 'function') {
                        window.copyFull();
                    }
                }

                // WAR PAYOUTS (/payout.html)
                if (action.type === 'payout_action' && !isFollowupPass) {
                    if (action.loadLastWar && typeof window.fetchReport === 'function') {
                        window.fetchReport('51235');
                    }
                }

                // OC MANAGER (/oc.html)
                if (action.type === 'oc_action') {
                    if (action.view && typeof window.switchOcView === 'function') {
                        window.switchOcView(action.view);
                        if (!isFollowupPass) flashElement(document.getElementById('view-tab-' + action.view));
                    }
                    if (action.tab && typeof window.setTab === 'function') {
                        window.setTab(action.tab);
                        if (!isFollowupPass) flashElement(document.getElementById('tab-' + action.tab));
                    }
                }

                // TRAVEL PROFIT DESK (/travel.html)
                if (action.type === 'travel_action') {
                    if (typeof window.applyFridayTravelCommand === 'function') {
                        window.applyFridayTravelCommand(action);
                    } else {
                        if (action.capacity) {
                            const capEl = document.getElementById('capacity');
                            if (capEl && typeof window.applyCapacity === 'function') {
                                capEl.value = action.capacity;
                                window.applyCapacity();
                            }
                        }
                        if (action.flightProfile) {
                            const fpEl = document.getElementById('flight-profile');
                            if (fpEl && typeof window.applyFlightProfile === 'function') {
                                fpEl.value = action.flightProfile;
                                window.applyFlightProfile();
                            }
                        }
                        if (action.filter && typeof window.setFilter === 'function') {
                            const btn = document.querySelector(`.pill-btn[data-filter="${action.filter}"]`);
                            if (btn) {
                                window.setFilter(action.filter, btn);
                                if (!isFollowupPass) flashElement(btn);
                            }
                        }
                        if (action.inStockOnly && typeof window.setFilter === 'function') {
                            const stockBtn = document.querySelector('.pill-btn[data-filter="instock"]');
                            if (stockBtn) {
                                window.setFilter('instock', stockBtn, true);
                            }
                        }
                    }
                }

                // CRIME & LEVEL ANALYTICS (/crimes.html)
                if (action.type === 'crimes_action') {
                    if (typeof window.applyFridayCrimesCommand === 'function') {
                        window.applyFridayCrimesCommand(action);
                    }
                }

                // COMPANY HUB (/company.html)
                if (action.type === 'company_action' && !isFollowupPass) {
                    if (action.runAdvisor && typeof window.getAIAdvice === 'function') {
                        window.getAIAdvice();
                    }
                    if (action.openAlerts && typeof window.openCompanyAlertModal === 'function') {
                        window.openCompanyAlertModal();
                    }
                }

                // CASINO ANALYTICS (/gamble.html)
                if (action.type === 'gamble_action') {
                    if (action.bankroll) {
                        const brEl = document.getElementById('global-bankroll');
                        if (brEl && typeof window.onBankrollChange === 'function') {
                            brEl.value = action.bankroll;
                            window.onBankrollChange();
                        }
                    }
                    if (action.tab && typeof window.showTab === 'function') {
                        const btn = document.querySelector(`.tab-btn[onclick*="'${action.tab}'"]`);
                        if (btn) {
                            window.showTab(action.tab, btn);
                            if (!isFollowupPass) flashElement(btn);
                        }
                    }
                }

                // DISCORD SENTINEL & MARKET SNIPER (/discord.html)
                if (action.type === 'discord_action') {
                    if (action.tab && typeof window.switchDeckTab === 'function') {
                        window.switchDeckTab(action.tab);
                        if (!isFollowupPass) flashElement(document.querySelector(`.deck-tab-btn[data-tab="${action.tab}"]`));
                    }
                }

                // BUG TRACKER (/bugs.html)
                if (action.type === 'bugs_action' && !isFollowupPass) {
                    if (action.openModal && typeof window.openReportModal === 'function') {
                        window.openReportModal();
                    }
                }
            } catch (e) {
                console.warn('[FRIDAY Helper] Action execution warning:', e);
            }
        };

        if (fromPending) {
            setTimeout(() => runDomAction(false), 120);
            setTimeout(() => runDomAction(true), 650);
            setTimeout(() => runDomAction(true), 1250);
        } else {
            runDomAction(false);
        }
        return true;
    }

    window.executeFridayHelperAction = executeHelperAction;

    // ─── Format Markdown safely (XSS-safe headings, lists, code, links, bold/italic) ───
    function formatMsgHtml(str) {
        const raw = String(str || '');
        if (!raw) return '';
        const escHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const codeBlocks = [];
        let work = raw.replace(/```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g, (_, _lang, code) => {
            const idx = codeBlocks.length;
            codeBlocks.push(`<pre class="fh-md-pre"><code>${escHtml(code.trim())}</code></pre>`);
            return `@@FH_CODE_${idx}@@`;
        });

        const formatInline = (line) => {
            let s = escHtml(line);
            const inlineCodes = [];
            s = s.replace(/`([^`]+)`/g, (_, c) => {
                const idx = inlineCodes.length;
                inlineCodes.push(`<code>${c}</code>`);
                return `@@FH_ICODE_${idx}@@`;
            });
            s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]*)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer" class="fh-md-link">$1</a>');
            s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
            s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
            s = s.replace(/@@FH_ICODE_(\d+)@@/g, (_, i) => inlineCodes[Number(i)] || '');
            return s;
        };

        const lines = work.split(/\r?\n/);
        const out = [];
        let inUl = false;
        let inOl = false;
        const closeLists = () => {
            if (inUl) { out.push('</ul>'); inUl = false; }
            if (inOl) { out.push('</ol>'); inOl = false; }
        };

        for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) {
                closeLists();
                out.push('<div class="fh-md-spacer"></div>');
                continue;
            }
            const cbMatch = trimmed.match(/^@@FH_CODE_(\d+)@@$/);
            if (cbMatch) {
                closeLists();
                out.push(codeBlocks[Number(cbMatch[1])] || '');
                continue;
            }
            const hMatch = trimmed.match(/^#{1,4}\s+(.+)$/);
            if (hMatch) {
                closeLists();
                out.push(`<h4 class="fh-md-h4">${formatInline(hMatch[1])}</h4>`);
                continue;
            }
            const ulMatch = trimmed.match(/^[-*•]\s+(.+)$/);
            if (ulMatch) {
                if (inOl) { out.push('</ol>'); inOl = false; }
                if (!inUl) { out.push('<ul class="fh-md-list">'); inUl = true; }
                out.push(`<li>${formatInline(ulMatch[1])}</li>`);
                continue;
            }
            const olMatch = trimmed.match(/^\d+\.\s+(.+)$/);
            if (olMatch) {
                if (inUl) { out.push('</ul>'); inUl = false; }
                if (!inOl) { out.push('<ol class="fh-md-list">'); inOl = true; }
                out.push(`<li>${formatInline(olMatch[1])}</li>`);
                continue;
            }
            closeLists();
            out.push(`<p class="fh-md-p">${formatInline(trimmed)}</p>`);
        }
        closeLists();
        return out.join('');
    }

    let chipsUserExpanded = false;

    function getContextualChips() {
        const p = (window.location.pathname || '/').toLowerCase();
        const h = (window.location.hash || '').toLowerCase();
        if (p.includes('chain')) {
            return [
                { label: '⏱️ Chain Timeout Rules', prompt: 'Explain chain timeout rules and milestone respect bonuses.' },
                { label: '🔗 Best Chain Strategy', prompt: 'Give me 3 tips for keeping a chain alive with minimal wasted energy.' },
                { label: '✈️ Who Is Flying?', prompt: 'Who is currently flying or abroad on our roster?' },
                { label: '📡 Live Warboard', prompt: 'Open Live Warboard', instantReply: 'Opening **Live Warboard**.', instantAction: { type: 'warboard_action', page: '/#overview', label: 'Opened Live Warboard' } }
            ];
        }
        if (p.includes('auctions')) {
            return [
                { label: '💰 Explain BB Floor', prompt: 'How is the Bunker Buck floor and max safe bid calculated for Ranked War weapons?' },
                { label: '⚔️ Best War Bonuses', prompt: 'Which Ranked War weapon bonuses are most cost-effective for mid-level players?' },
                { label: '🛡️ Open Armory', prompt: 'Open Armory', instantReply: 'Opening **Armory & Logistics**.', instantAction: { type: 'armory_filter', page: '/armory.html', tab: 'stock', label: 'Opened Armory' } },
                { label: '🌍 Travel Profit Desk', prompt: 'Open Travel Profit Desk', instantReply: 'Opening **Travel Profit Desk**.', instantAction: { type: 'travel_action', page: '/travel.html', label: 'Opened Travel Profit Desk' } }
            ];
        }
        if (p.includes('travel')) {
            return [
                { label: '🧸 Plushies In Stock', prompt: 'Filter travel desk to plushies in stock', instantReply: 'Filtering **Travel Profit Desk** to **Plushies** + **In Stock Only**.', instantAction: { type: 'travel_action', page: '/travel.html', filter: 'plushie', inStockOnly: true, scrollId: 'profits-tbody', label: 'Filtered Travel Desk to Plushies' } },
                { label: '✈️ Best $/hr Route', prompt: 'Which Torn travel destination gives the best profit per hour right now?' },
                { label: '🧳 Suitcase Capacity', prompt: 'How can I maximize my travel item carry capacity?' },
                { label: '✈️ Who Is Flying?', prompt: 'Who is currently flying or abroad on our roster?' }
            ];
        }
        if (p.includes('oc.html')) {
            return [
                { label: '💼 OC 2.0 CPR Rules', prompt: 'Explain OC 2.0 CPR requirements and how to avoid failing crimes.' },
                { label: '👥 Unassigned Bench', prompt: 'Who is currently unassigned or available for our next OC?' },
                { label: '📊 Ops Overview', prompt: 'Open Operations Overview', instantReply: 'Opening **Operations Overview**.', instantAction: { type: 'dashboard_action', page: '/dashboard.html', label: 'Opened Operations Overview' } },
                { label: '🔗 Chain Sentinel', prompt: 'Open Chain Sentinel', instantReply: 'Opening **Chain Sentinel**.', instantAction: { type: 'navigate', page: '/chain.html', label: 'Opened Chain Sentinel' } }
            ];
        }
        if (p.includes('armory')) {
            return [
                { label: '🩸 Blood Bag Fillers', prompt: 'Show me who filled empty blood bags in the armory', instantReply: 'Opening **Armory & Logistics → Blood Bags**.', instantAction: { type: 'armory_filter', page: '/armory.html#stock', tab: 'stock', segment: 'bloodfillers', actionFilter: 'filled', scrollId: 'blood-types-grid', label: 'Opened Blood Bag Fillers' } },
                { label: '📦 Low-Stock Alert', prompt: 'Audit our current armory low-stock warnings and tell me what to restock first.' },
                { label: '💊 Drug Usage Tips', prompt: 'What is a healthy Xanax and Blood Bag reserve for a 50-member faction?' },
                { label: '💰 War Payouts', prompt: 'Open War Payouts', instantReply: 'Opening **War Payouts**.', instantAction: { type: 'navigate', page: '/payout.html', label: 'Opened War Payouts' } }
            ];
        }
        if (p.includes('gym')) {
            return [
                { label: '🏋️ Gym Slackers', prompt: 'Show gym slackers on the roster', instantReply: 'Filtering **Gym & Stat Tracker** to **Slackers Only**.', instantAction: { type: 'gym_action', page: '/gym-stats.html#roster', view: 'roster', subFilter: 'slacker', scrollId: 'pane-roster', label: 'Filtered Gym Slackers' } },
                { label: '💊 Idle Drug CD', prompt: 'Show members with drug cooldown off', instantReply: 'Filtering **Gym & Stat Tracker** to **Off Drug CD**.', instantAction: { type: 'gym_action', page: '/gym-stats.html#roster', view: 'roster', subFilter: 'cd_idle', sortCol: 'drugcd', scrollId: 'pane-roster', label: 'Filtered Off Drug CD' } },
                { label: '📈 Happy Jump Advice', prompt: 'At what total battle stats should I switch from happy jumping to Xanax-only trains?' },
                { label: '🎯 Fair Fight Math', prompt: 'Explain how the Torn Fair Fight multiplier is calculated.' }
            ];
        }
        if (p.includes('crimes')) {
            return [
                { label: '🕵️ Best $/Nerve Crime', prompt: 'Which Crimes 2.0 crime gives the best money per nerve at mid skill?' },
                { label: '📈 Fast CS 100 Tips', prompt: 'How do I reach Crime Skill 100 fastest without wasting nerve?' },
                { label: '💼 OC Manager', prompt: 'Open OC Manager', instantReply: 'Opening **OC Manager**.', instantAction: { type: 'oc_action', page: '/oc.html', tab: 'recruiting', label: 'Opened OC Manager' } },
                { label: '🌓 Toggle Theme', prompt: 'Toggle dark or light mode', instantReply: 'Toggling theme mode.', instantAction: { type: 'theme', mode: 'toggle', label: 'Toggled Theme' } }
            ];
        }
        if (p.includes('gamble')) {
            return [
                { label: '🎲 Kelly Criterion', prompt: 'Explain how Half-Kelly bankroll sizing works in Torn casino games.' },
                { label: '📉 Lowest House Edge', prompt: 'Which Torn City casino game has the lowest house edge?' },
                { label: '💰 Auction Tracker', prompt: 'Open Auction House Tracker', instantReply: 'Opening **Auction House Tracker**.', instantAction: { type: 'navigate', page: '/auctions.html', label: 'Opened Auction House Tracker' } },
                { label: '🌓 Toggle Theme', prompt: 'Toggle dark or light mode', instantReply: 'Toggling theme mode.', instantAction: { type: 'theme', mode: 'toggle', label: 'Toggled Theme' } }
            ];
        }
        if (h.includes('sentinel') || p.includes('dashboard')) {
            return [
                { label: '✈️ Who Is Flying?', prompt: 'List everyone currently flying or abroad and their destinations.' },
                { label: '📊 Faction Audit', prompt: 'Give me a quick executive audit of our vault cash, points, and armory stock.' },
                { label: '🔗 Chain Sentinel', prompt: 'Open Chain Sentinel', instantReply: 'Opening **Chain Sentinel**.', instantAction: { type: 'navigate', page: '/chain.html', label: 'Opened Chain Sentinel' } },
                { label: '🛡️ Open Armory', prompt: 'Open Armory', instantReply: 'Opening **Armory & Logistics**.', instantAction: { type: 'armory_filter', page: '/armory.html', tab: 'stock', label: 'Opened Armory' } }
            ];
        }
        return [...COPILOT_CHIPS.slice(0, 2), ...TACTICAL_CHIPS.slice(0, 2)];
    }

    function updateChipsBar() {
        const chipsBar = document.getElementById('fh-chips-bar');
        const toggleBtn = document.getElementById('fh-chips-toggle');
        if (!chipsBar) return;
        const hasHistory = getHistory().length > 0;
        const showChips = !hasHistory || chipsUserExpanded;
        if (toggleBtn) {
            toggleBtn.style.display = hasHistory ? 'flex' : 'none';
            toggleBtn.textContent = showChips ? 'Quick Actions ▴' : 'Quick Actions ▾';
        }
        chipsBar.style.display = showChips ? 'flex' : 'none';
        chipsBar.innerHTML = '';
        if (!showChips) return;
        const list = getContextualChips();
        list.forEach(c => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'fh-chip';
            btn.disabled = isHelperBusy;
            btn.textContent = c.label;
            btn.addEventListener('click', () => {
                if (c.instantAction) {
                    executeInstantQuickChip(c);
                } else {
                    sendHelperPrompt(c.prompt);
                }
            });
            chipsBar.appendChild(btn);
        });
    }

    function setHelperMode() {
        updateChipsBar();
    }

    function toggleExpandPanel(forceState) {
        const panel = document.getElementById('friday-helper-panel');
        const btn = document.getElementById('fh-expand-btn');
        if (!panel) return;
        const next = typeof forceState === 'boolean' ? forceState : !panel.classList.contains('expanded');
        panel.classList.toggle('expanded', next);
        if (btn) btn.title = next ? 'Compact panel size' : 'Expand panel size';
        try { sessionStorage.setItem(EXPAND_STATE_KEY, next ? '1' : '0'); } catch (_) {}
    }

    function injectHelperUI() {
        if (document.getElementById('friday-helper-fab')) return;

        try {
            const savedMode = sessionStorage.getItem(MODE_STATE_KEY);
            if (savedMode === 'tactical' || savedMode === 'copilot') currentMode = savedMode;
        } catch (_) {}

        const style = document.createElement('style');
        style.id = 'friday-helper-styles';
        style.textContent = `
            #friday-helper-fab {
                position: fixed;
                bottom: 20px;
                right: 20px;
                left: auto;
                z-index: 9990;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                gap: 0;
                width: 52px;
                height: 52px;
                padding: 0;
                border-radius: 50%;
                background: linear-gradient(135deg, rgba(13, 19, 30, 0.98), rgba(9, 14, 22, 0.99));
                border: 1.5px solid rgba(56, 189, 248, 0.55);
                box-shadow: 0 8px 28px rgba(0, 0, 0, 0.65), 0 0 16px rgba(6, 182, 212, 0.25);
                color: #f8fafc;
                cursor: pointer;
                font-family: var(--font-sans, 'Inter', sans-serif);
                text-align: center;
                transition: all 0.2s ease;
                box-sizing: border-box;
            }
            #friday-helper-fab .fh-fab-text {
                display: none;
            }
            #friday-helper-fab .fh-fab-dot {
                position: absolute;
                top: 3px;
                right: 3px;
                width: 9px;
                height: 9px;
                border: 1.5px solid #090e16;
            }
            body.light-mode #friday-helper-fab {
                background: linear-gradient(135deg, #ffffff, #f1f5f9);
                color: #0f172a;
                border-color: rgba(6, 182, 212, 0.65);
                box-shadow: 0 6px 20px rgba(15, 23, 42, 0.16);
            }
            body.light-mode #friday-helper-fab .fh-fab-dot {
                border-color: #ffffff;
            }
            #friday-helper-fab:hover {
                border-color: #38bdf8;
                box-shadow: 0 10px 30px rgba(0, 0, 0, 0.75), 0 0 22px rgba(56, 189, 248, 0.4);
                transform: translateY(-2px) scale(1.04);
            }
            #friday-helper-fab.compact {
                width: 48px;
                height: 48px;
                padding: 0;
                border-radius: 50%;
                justify-content: center;
                right: 20px;
                left: auto;
            }
            #friday-helper-fab.compact .fh-fab-text,
            #friday-helper-fab.compact .fh-fab-dot {
                display: none;
            }
            .fh-fab-core {
                width: 30px;
                height: 30px;
                border-radius: 50%;
                background: radial-gradient(circle, rgba(6, 182, 212, 0.28), rgba(6, 182, 212, 0.06));
                border: 1.5px solid #06b6d4;
                color: #06b6d4;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                flex-shrink: 0;
            }
            .fh-fab-text {
                display: flex;
                flex-direction: column;
                min-width: 0;
                flex: 1;
            }
            .fh-fab-title {
                font-size: 0.78rem;
                font-weight: 800;
                letter-spacing: 0.2px;
                line-height: 1.15;
                white-space: nowrap;
            }
            .fh-fab-sub {
                font-size: 0.66rem;
                color: #94a3b8;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
                margin-top: 1px;
            }
            .fh-fab-dot {
                width: 7px;
                height: 7px;
                border-radius: 50%;
                background: #10b981;
                box-shadow: 0 0 8px #10b981;
                flex-shrink: 0;
            }

            /* High-contrast opaque surface so zero sidebar text bleeds through */
            #friday-helper-panel {
                position: fixed;
                bottom: 82px;
                right: 20px;
                left: auto;
                width: 400px;
                max-width: calc(100vw - 28px);
                height: 530px;
                max-height: calc(100vh - 92px);
                z-index: 9992;
                background: rgba(10, 15, 28, 0.98);
                backdrop-filter: blur(16px);
                -webkit-backdrop-filter: blur(16px);
                border: 1px solid rgba(56, 189, 248, 0.35);
                border-radius: 14px;
                box-shadow: 0 20px 50px rgba(0, 0, 0, 0.85), 0 0 24px rgba(6, 182, 212, 0.18);
                display: none;
                flex-direction: column;
                overflow: hidden;
                font-family: var(--font-sans, 'Inter', sans-serif);
                transition: width 0.2s ease, height 0.2s ease;
            }
            body.light-mode #friday-helper-panel {
                background: rgba(255, 255, 255, 0.98);
                border-color: rgba(6, 182, 212, 0.45);
                box-shadow: 0 20px 50px rgba(15, 23, 42, 0.25);
            }
            #friday-helper-panel.expanded {
                width: 560px;
                height: 640px;
            }
            #friday-helper-panel.open {
                display: flex;
                animation: fhSlideUp 0.18s ease-out;
            }
            @keyframes fhSlideUp {
                from { opacity: 0; transform: translateY(10px) scale(0.98); }
                to { opacity: 1; transform: translateY(0) scale(1); }
            }
            .fh-header {
                padding: 10px 12px;
                background: linear-gradient(90deg, rgba(6, 182, 212, 0.18), rgba(59, 130, 246, 0.1));
                border-bottom: 1px solid rgba(255, 255, 255, 0.1);
                display: flex;
                flex-direction: column;
                gap: 8px;
            }
            .fh-header-top {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
            }
            .fh-header-left {
                display: flex;
                align-items: center;
                gap: 9px;
                min-width: 0;
            }
            .fh-header-title {
                font-size: 0.85rem;
                font-weight: 800;
                color: var(--text-primary, #f8fafc);
                line-height: 1.2;
            }
            .fh-header-sub {
                font-size: 0.68rem;
                color: var(--text-secondary, #94a3b8);
                line-height: 1.3;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
                max-width: 245px;
            }
            .fh-header-actions {
                display: flex;
                align-items: center;
                gap: 5px;
            }
            .fh-chips-toggle {
                width: 100%;
                border: none;
                border-bottom: 1px solid rgba(255,255,255,0.08);
                background: rgba(6, 10, 18, 0.95);
                color: #94a3b8;
                font-size: 0.7rem;
                font-weight: 700;
                padding: 5px 12px;
                display: none;
                align-items: center;
                justify-content: space-between;
                cursor: pointer;
            }
            body.light-mode .fh-chips-toggle {
                background: #f8fafc;
                border-bottom-color: #e2e8f0;
                color: #475569;
            }
            .fh-md-h4 {
                margin: 6px 0 4px 0;
                font-size: 0.84rem;
                font-weight: 800;
                color: #38bdf8;
            }
            body.light-mode .fh-md-h4 { color: #0284c7; }
            .fh-md-p { margin: 0 0 5px 0; }
            .fh-md-p:last-child { margin-bottom: 0; }
            .fh-md-spacer { height: 4px; }
            .fh-md-list {
                margin: 3px 0 6px 0;
                padding-left: 18px;
            }
            .fh-md-list li { margin-bottom: 3px; }
            .fh-md-pre {
                background: rgba(0,0,0,0.35);
                padding: 8px;
                border-radius: 7px;
                overflow-x: auto;
                font-size: 0.74rem;
                margin: 6px 0;
            }
            body.light-mode .fh-md-pre { background: #e2e8f0; color: #0f172a; }
            .fh-md-link { color: #38bdf8; text-decoration: underline; }
            body.light-mode .fh-md-link { color: #0284c7; }
            .fh-suggestions-row {
                display: flex;
                flex-wrap: wrap;
                gap: 6px;
                margin-top: 8px;
            }
            .fh-suggestion-pill {
                background: rgba(14, 165, 233, 0.14);
                border: 1px solid rgba(56, 189, 248, 0.42);
                color: #38bdf8;
                border-radius: 999px;
                padding: 4px 10px;
                font-size: 0.72rem;
                font-weight: 700;
                cursor: pointer;
            }
            .fh-suggestion-pill:hover {
                background: #0ea5e9;
                color: #031522;
            }
            body.light-mode .fh-suggestion-pill {
                background: rgba(2, 132, 199, 0.10);
                border-color: rgba(2, 132, 199, 0.35);
                color: #0369a1;
            }
            .fh-icon-btn {
                background: rgba(255,255,255,0.06);
                border: 1px solid rgba(255,255,255,0.12);
                color: var(--text-secondary, #94a3b8);
                border-radius: 6px;
                padding: 4px 7px;
                font-size: 0.7rem;
                font-weight: 700;
                cursor: pointer;
                display: inline-flex;
                align-items: center;
                justify-content: center;
            }
            .fh-icon-btn:hover {
                color: var(--text-primary, #fff);
                border-color: #38bdf8;
            }
            .fh-chips-bar {
                padding: 8px 10px;
                border-bottom: 1px solid rgba(255,255,255,0.08);
                display: flex;
                flex-wrap: wrap;
                gap: 5px;
                background: rgba(6, 10, 18, 0.95);
                flex-shrink: 0;
            }
            body.light-mode .fh-chips-bar {
                background: #f8fafc;
                border-bottom-color: #e2e8f0;
            }
            .fh-chip {
                background: rgba(22, 29, 42, 0.98);
                border: 1px solid rgba(255,255,255,0.14);
                color: #cbd5e1;
                padding: 3px 8px;
                border-radius: 99px;
                font-size: 0.69rem;
                font-weight: 700;
                white-space: nowrap;
                cursor: pointer;
                transition: all 0.15s;
            }
            body.light-mode .fh-chip {
                background: #ffffff;
                border-color: #cbd5e1;
                color: #334155;
            }
            .fh-chip:hover:not(:disabled) {
                border-color: #38bdf8;
                color: #38bdf8;
                background: rgba(56, 189, 248, 0.12);
            }
            .fh-chip:disabled {
                opacity: 0.45;
                cursor: wait;
            }
            .fh-messages {
                flex: 1;
                overflow-y: auto;
                padding: 12px;
                display: flex;
                flex-direction: column;
                gap: 10px;
                background: rgba(8, 12, 22, 0.96);
            }
            body.light-mode .fh-messages {
                background: #ffffff;
            }
            .fh-msg {
                max-width: 92%;
                padding: 9px 12px;
                border-radius: 10px;
                font-size: 0.81rem;
                line-height: 1.5;
                word-break: break-word;
            }
            .fh-msg.assistant {
                align-self: flex-start;
                background: rgba(23, 31, 46, 0.98);
                border: 1px solid rgba(255,255,255,0.1);
                color: #f1f5f9;
            }
            body.light-mode .fh-msg.assistant {
                background: #f1f5f9;
                border-color: #cbd5e1;
                color: #0f172a;
            }
            .fh-msg.user {
                align-self: flex-end;
                background: #2563eb;
                color: #ffffff;
                font-weight: 500;
            }
            .fh-typing-bubble {
                align-self: flex-start;
                display: inline-flex;
                align-items: center;
                gap: 9px;
                padding: 9px 13px;
                border-radius: 10px;
                background: rgba(14, 24, 38, 0.98);
                border: 1px solid rgba(56, 189, 248, 0.4);
                color: #38bdf8;
                font-size: 0.78rem;
                font-weight: 700;
            }
            .fh-spinner {
                width: 14px;
                height: 14px;
                border: 2px solid rgba(56, 189, 248, 0.25);
                border-top-color: #38bdf8;
                border-radius: 50%;
                animation: fhSpin 0.75s linear infinite;
                flex-shrink: 0;
            }
            @keyframes fhSpin {
                to { transform: rotate(360deg); }
            }
            .fh-action-pill {
                margin-top: 7px;
                display: inline-flex;
                align-items: center;
                gap: 5px;
                padding: 4px 9px;
                border-radius: 6px;
                background: rgba(16, 185, 129, 0.16);
                border: 1px solid rgba(16, 185, 129, 0.45);
                color: #10b981;
                font-size: 0.72rem;
                font-weight: 800;
                cursor: pointer;
            }
            .fh-action-pill:hover {
                background: rgba(16, 185, 129, 0.26);
            }
            .fh-input-row {
                padding: 10px 12px;
                border-top: 1px solid rgba(255,255,255,0.1);
                display: flex;
                align-items: center;
                gap: 8px;
                background: rgba(14, 20, 32, 0.98);
            }
            body.light-mode .fh-input-row {
                background: #f8fafc;
                border-top-color: #e2e8f0;
            }
            .fh-input {
                flex: 1;
                padding: 8px 11px !important;
                border-radius: 8px !important;
                border: 1px solid rgba(255,255,255,0.16) !important;
                background: rgba(8, 12, 20, 0.98) !important;
                color: #ffffff !important;
                font-size: 0.81rem !important;
                outline: none !important;
            }
            body.light-mode .fh-input {
                background: #ffffff !important;
                color: #0f172a !important;
                border-color: #cbd5e1 !important;
            }
            .fh-input:focus {
                border-color: #38bdf8 !important;
            }
            .fh-send-btn {
                width: 34px;
                height: 34px;
                border-radius: 8px;
                border: none;
                background: #06b6d4;
                color: #041016;
                cursor: pointer;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                flex-shrink: 0;
                transition: background 0.15s;
            }
            .fh-send-btn:hover { background: #22d3ee; }
            .fh-send-btn:disabled { opacity: 0.5; cursor: wait; }

            /* Apple iOS Mobile Safe Positioning & Bottom-Sheet Presentation */
            @media (max-width: 768px) {
                #friday-helper-fab {
                    left: auto !important;
                    right: 14px !important;
                    bottom: calc(env(safe-area-inset-bottom, 0px) + 74px) !important;
                    width: 48px !important;
                    height: 48px !important;
                    padding: 0 !important;
                    border-radius: 50% !important;
                    justify-content: center !important;
                    backdrop-filter: saturate(180%) blur(18px);
                    -webkit-backdrop-filter: saturate(180%) blur(18px);
                    box-shadow: 0 8px 28px rgba(0, 0, 0, 0.58), 0 0 0 1px rgba(56, 189, 248, 0.4) !important;
                    transition: transform 0.2s cubic-bezier(0.32, 0.72, 0, 1), opacity 0.18s ease !important;
                }
                #friday-helper-fab .fh-fab-text,
                #friday-helper-fab .fh-fab-dot {
                    display: none !important;
                }
                body:has(#mobile-app-sheet.open) #friday-helper-fab,
                body:has(#friday-helper-panel.open) #friday-helper-fab {
                    opacity: 0;
                    pointer-events: none;
                    transform: scale(0.8);
                }
                #friday-helper-panel,
                #friday-helper-panel.expanded {
                    left: 0 !important;
                    right: 0 !important;
                    bottom: 0 !important;
                    width: 100vw !important;
                    max-width: 100vw !important;
                    height: 82dvh !important;
                    max-height: 88dvh !important;
                    border-radius: 22px 22px 0 0 !important;
                    border-bottom: none !important;
                    padding-bottom: env(safe-area-inset-bottom, 0px);
                    z-index: 10030 !important;
                }
                #friday-helper-panel.open {
                    animation: fhIosSheetUp 0.34s cubic-bezier(0.32, 0.72, 0, 1) !important;
                }
                @keyframes fhIosSheetUp {
                    from { transform: translateY(100%); opacity: 0.7; }
                    to { transform: translateY(0); opacity: 1; }
                }
                .fh-header::before {
                    content: '';
                    display: block;
                    width: 36px;
                    height: 4px;
                    border-radius: 99px;
                    background: rgba(148, 163, 184, 0.42);
                    margin: 0 auto 4px auto;
                }
                .fh-input {
                    font-size: 16px !important;
                    padding: 10px 12px !important;
                }
                .fh-send-btn {
                    width: 40px !important;
                    height: 40px !important;
                }
                .fh-icon-btn {
                    min-height: 34px;
                    padding: 5px 10px !important;
                }
            }
        `;
        document.head.appendChild(style);

        const fab = document.createElement('button');
        fab.id = 'friday-helper-fab';
        fab.type = 'button';
        fab.title = 'F.R.I.D.A.Y. Co-Pilot — Live telemetry, quick actions & Torn strategy';
        fab.setAttribute('aria-label', 'Open F.R.I.D.A.Y. Co-Pilot');
        fab.innerHTML = `
            <span class="fh-fab-core">${CORE_SVG}</span>
            <span class="fh-fab-text">
                <span class="fh-fab-title">F.R.I.D.A.Y. Co-Pilot</span>
                <span class="fh-fab-sub">Ask or Auto-Filter</span>
            </span>
            <span class="fh-fab-dot"></span>
        `;
        fab.addEventListener('click', () => toggleHelperPanel());

        const panel = document.createElement('section');
        panel.id = 'friday-helper-panel';
        panel.setAttribute('aria-label', 'F.R.I.D.A.Y. Co-Pilot');
        panel.innerHTML = `
            <div class="fh-header">
                <div class="fh-header-top">
                    <div class="fh-header-left">
                        <span class="fh-fab-core">${CORE_SVG}</span>
                        <div>
                            <div class="fh-header-title">F.R.I.D.A.Y. Co-Pilot</div>
                            <div class="fh-header-sub" id="fh-header-sub">Live telemetry, actions &amp; Torn strategy</div>
                        </div>
                    </div>
                    <div class="fh-header-actions">
                        <button type="button" class="fh-icon-btn" id="fh-expand-btn" title="Expand panel size" aria-label="Expand panel size"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg></button>
                        <button type="button" class="fh-icon-btn" id="fh-clear-btn" title="Clear conversation">Clear</button>
                        <button type="button" class="fh-icon-btn" id="fh-close-btn" aria-label="Close helper">${CLOSE_SVG}</button>
                    </div>
                </div>
            </div>
            <button type="button" class="fh-chips-toggle" id="fh-chips-toggle">Quick Actions ▾</button>
            <div class="fh-chips-bar" id="fh-chips-bar"></div>
            <div class="fh-messages" id="fh-messages"></div>
            <form class="fh-input-row" id="fh-form">
                <input type="text" class="fh-input" id="fh-input" placeholder="Ask live faction intel, Torn strategy, or a command..." autocomplete="off">
                <button type="submit" class="fh-send-btn" id="fh-send-btn" aria-label="Send">${SEND_SVG}</button>
            </form>
        `;

        document.body.appendChild(fab);
        document.body.appendChild(panel);

        document.getElementById('fh-chips-toggle').addEventListener('click', () => {
            chipsUserExpanded = !chipsUserExpanded;
            updateChipsBar();
        });
        document.getElementById('fh-expand-btn').addEventListener('click', () => toggleExpandPanel());
        document.getElementById('fh-close-btn').addEventListener('click', () => toggleHelperPanel(false));

        // Swipe-down header gesture to close Helper AI bottom sheet on mobile
        const fhHeader = panel.querySelector('.fh-header');
        if (fhHeader) {
            let startY = 0;
            let dy = 0;
            let dragging = false;
            fhHeader.addEventListener('touchstart', (e) => {
                if (window.innerWidth > 768) return;
                startY = e.touches[0].clientY;
                dy = 0;
                dragging = true;
                panel.style.transition = 'none';
            }, { passive: true });
            fhHeader.addEventListener('touchmove', (e) => {
                if (!dragging) return;
                dy = Math.max(0, e.touches[0].clientY - startY);
                if (dy > 0) panel.style.transform = `translateY(${dy}px)`;
            }, { passive: true });
            fhHeader.addEventListener('touchend', () => {
                if (!dragging) return;
                dragging = false;
                panel.style.transition = 'transform 0.28s cubic-bezier(0.32, 0.72, 0, 1)';
                if (dy > 85) {
                    panel.style.transform = '';
                    toggleHelperPanel(false);
                } else {
                    panel.style.transform = '';
                }
            }, { passive: true });
        }
        document.getElementById('fh-clear-btn').addEventListener('click', () => {
            saveHistory([]);
            renderMessages();
        });
        document.getElementById('fh-form').addEventListener('submit', (e) => {
            e.preventDefault();
            const inp = document.getElementById('fh-input');
            const val = (inp.value || '').trim();
            if (!val) return;
            inp.value = '';
            sendHelperPrompt(val);
        });

        updateChipsBar();
        renderMessages();
        scrollMessagesToBottom(true);

        // Restore expanded/open states & execute any pending cross-page action
        try {
            if (sessionStorage.getItem(EXPAND_STATE_KEY) === '1') {
                toggleExpandPanel(true);
            }
            if (sessionStorage.getItem(OPEN_STATE_KEY) === '1') {
                toggleHelperPanel(true);
            }
            const pendingAction = consumePendingCrossPageAction();
            if (pendingAction) {
                executeHelperAction(pendingAction, true);
            }
        } catch (_) {}
    }

    function scrollMessagesToBottom(force = false) {
        const container = document.getElementById('fh-messages');
        if (!container) return;
        const nearBottom = (container.scrollHeight - container.scrollTop - container.clientHeight) < 110;
        if (!force && !nearBottom) return;
        requestAnimationFrame(() => {
            container.scrollTop = container.scrollHeight;
        });
    }

    function toggleHelperPanel(forceState) {
        const panel = document.getElementById('friday-helper-panel');
        if (!panel) return;
        const next = typeof forceState === 'boolean' ? forceState : !panel.classList.contains('open');
        panel.classList.toggle('open', next);
        try { sessionStorage.setItem(OPEN_STATE_KEY, next ? '1' : '0'); } catch (_) {}
        if (next) {
            updateChipsBar();
            scrollMessagesToBottom(true);
            setTimeout(() => document.getElementById('fh-input')?.focus(), 80);
        }
    }

    window.toggleFridayHelper = toggleHelperPanel;

    let streamStatusText = 'Reading live faction telemetry...';
    let streamDraftText = '';

    function renderMessages(forceScroll = false) {
        const container = document.getElementById('fh-messages');
        if (!container) return;
        const wasNearBottom = forceScroll || (container.scrollHeight - container.scrollTop - container.clientHeight) < 110;
        const hist = getHistory();
        container.innerHTML = '';

        const welcome = document.createElement('div');
        welcome.className = 'fh-msg assistant';
        welcome.innerHTML = `Hi! I'm <strong>F.R.I.D.A.Y.</strong> Ask me anything about <strong>live faction status</strong> (who's flying, vault cash, armory stock), <strong>Torn mechanics</strong>, or tell me where to navigate and what to filter.`;
        container.appendChild(welcome);

        hist.forEach(item => {
            const div = document.createElement('div');
            div.className = `fh-msg ${item.role === 'user' ? 'user' : 'assistant'}`;
            div.innerHTML = formatMsgHtml(item.text);
            if (item.executed && item.action && item.action.label) {
                const pill = document.createElement('button');
                pill.type = 'button';
                pill.className = 'fh-action-pill';
                pill.innerHTML = `⚡ Executed: ${formatMsgHtml(item.action.label)}`;
                pill.addEventListener('click', () => executeHelperAction(item.action));
                div.appendChild(pill);
            }
            if (Array.isArray(item.suggestions) && item.suggestions.length > 0) {
                const row = document.createElement('div');
                row.className = 'fh-suggestions-row';
                item.suggestions.forEach(sug => {
                    if (!sug || !sug.label || !sug.action) return;
                    const sBtn = document.createElement('button');
                    sBtn.type = 'button';
                    sBtn.className = 'fh-suggestion-pill';
                    sBtn.textContent = sug.label;
                    sBtn.addEventListener('click', () => executeHelperAction(sug.action));
                    row.appendChild(sBtn);
                });
                if (row.children.length > 0) div.appendChild(row);
            }
            container.appendChild(div);
        });

        if (isHelperBusy) {
            if (streamDraftText) {
                const draft = document.createElement('div');
                draft.className = 'fh-msg assistant';
                draft.id = 'fh-stream-draft';
                draft.innerHTML = formatMsgHtml(streamDraftText);
                container.appendChild(draft);
            } else {
                const typing = document.createElement('div');
                typing.className = 'fh-typing-bubble';
                typing.id = 'fh-typing-indicator';
                typing.innerHTML = `<span class="fh-spinner"></span> <span>${streamStatusText}</span>`;
                container.appendChild(typing);
            }
        }

        scrollMessagesToBottom(wasNearBottom);
    }

    async function buildFridayTelemetrySnapshot() {
        const userObj = (() => {
            try {
                const u = window.svAuth?.getUser?.() || JSON.parse(sessionStorage.getItem('sv_user') || 'null');
                return {
                    name: u?.playerName || localStorage.getItem('tornUserName') || 'Operative',
                    id: u?.playerId || localStorage.getItem('tornUserId') || '',
                    currentPage: window.location.pathname + window.location.hash
                };
            } catch (_) {
                return { name: 'Operative', id: '', currentPage: window.location.pathname + window.location.hash };
            }
        })();

        let wb = window.currentWarboardData || null;
        let dash = window.wbHomeState?.dashData || null;

        const apiKey = localStorage.getItem('tornApiKey') || '';
        const headers = apiKey ? { 'x-api-key': apiKey } : {};
        const fetches = [];
        if (!dash) fetches.push(fetch('/api/dashboard-data', { headers }).then(r => r.ok ? r.json() : null).catch(() => null));
        else fetches.push(Promise.resolve(dash));
        if (!wb) fetches.push(fetch('/api/warboard', { headers }).then(r => r.ok ? r.json() : null).catch(() => null));
        else fetches.push(Promise.resolve(wb));

        const [resolvedDash, resolvedWb] = await Promise.all(fetches);
        dash = resolvedDash || {};
        wb = resolvedWb || {};

        const friendly = Array.isArray(wb.friendly) ? wb.friendly : [];
        const membersObj = dash.members || {};
        const memberList = friendly.length > 0
            ? friendly.map(m => ({
                id: m.id, name: m.name, state: m.state || 'Okay', online: m.onlineStatus || 'Offline',
                statusDesc: m.statusDescription || '', until: m.until || 0
            }))
            : Object.entries(membersObj).map(([id, m]) => ({
                id, name: m.name, state: m.status?.state || 'Okay', online: m.last_action?.status || 'Offline',
                statusDesc: m.status?.description || '', until: m.status?.until || 0
            }));

        const statusCounts = { online: 0, idle: 0, okay: 0, traveling: 0, abroad: 0, hospital: 0 };
        const travelingAndAbroad = [];
        const hospitalized = [];
        memberList.forEach(m => {
            if (m.online === 'Online') statusCounts.online++;
            else if (m.online === 'Idle') statusCounts.idle++;
            if (m.state === 'Traveling') {
                statusCounts.traveling++;
                travelingAndAbroad.push({ name: m.name, id: m.id, state: 'Traveling', detail: m.statusDesc });
            } else if (m.state === 'Abroad') {
                statusCounts.abroad++;
                travelingAndAbroad.push({ name: m.name, id: m.id, state: 'Abroad', detail: m.statusDesc });
            } else if (m.state === 'Hospital') {
                statusCounts.hospital++;
                hospitalized.push({ name: m.name, id: m.id, detail: m.statusDesc });
            } else {
                statusCounts.okay++;
            }
        });

        const cashRaw = Number(dash.armory?.vaultCash ?? dash.faction?.money ?? 0);
        const points = Number(dash.armory?.vaultPoints ?? dash.faction?.points ?? 0);
        const cashFormatted = cashRaw >= 1e9 ? `$${(cashRaw / 1e9).toFixed(2)}B` : cashRaw >= 1e6 ? `$${(cashRaw / 1e6).toFixed(1)}M` : `$${Math.round(cashRaw).toLocaleString()}`;
        const lowItems = Array.isArray(dash.armory?.lowStockItems) ? dash.armory.lowStockItems.map(i => ({ name: i.name, qty: i.quantity ?? i.qty ?? 0, min: i.min ?? i.threshold ?? 0 })) : [];
        const war = wb.warInfo || {};
        const recent = war.recentWar || null;

        return {
            user: userObj,
            faction: {
                name: war.myFaction?.name || dash.faction?.name || 'Faction',
                id: war.myFaction?.id || dash.faction?.ID || '',
                respect: Number(dash.faction?.respect || 0),
                members: memberList.length,
                capacity: Number(dash.faction?.capacity || 50),
                bestChain: Number(dash.faction?.best_chain || 0)
            },
            statusCounts,
            travelingAndAbroad: travelingAndAbroad.slice(0, 25),
            hospitalized: hospitalized.slice(0, 20),
            vault: { cashFormatted, cashRaw, points },
            armory: {
                healthText: String(dash.armory?.armoryHealth || '').split('•')[0].trim() || 'Unknown',
                lowStockCount: lowItems.length,
                lowItems
            },
            war: {
                status: war.active ? 'active' : 'peacetime',
                opponent: war.enemyFaction?.name || null,
                ourScore: Number(war.myFaction?.score || 0),
                enemyScore: Number(war.enemyFaction?.score || 0),
                target: Number(war.target || 0),
                activeChain: Number(war.myFaction?.chain || dash.chain?.current || 0),
                lastWar: recent ? {
                    result: recent.isWon ? 'Won' : 'Lost',
                    opponent: recent.enemyName || recent.enemyFaction?.name || 'Opponent',
                    score: `${Number(recent.ourScore ?? 0).toLocaleString()} - ${Number(recent.theirScore ?? 0).toLocaleString()}`
                } : null
            }
        };
    }

    // Instant client-side execution (<100ms) for the 8 built-in quick-prompt pills
    function executeInstantQuickChip(chip) {
        if (isHelperBusy) {
            promptQueue.push({ type: 'chip', chip });
            return;
        }
        const hist = getHistory();
        hist.push({ role: 'user', text: chip.label });
        const executed = Boolean(chip.instantAction && executeHelperAction(chip.instantAction));
        hist.push({ role: 'assistant', text: chip.instantReply, action: chip.instantAction, executed });
        saveHistory(hist);
        renderMessages(true);
    }

    function isStrictTier1Command(raw) {
        const s = String(raw || '').trim();
        if (!s || s.includes('?') || s.includes(',')) return false;
        const words = s.split(/\s+/).filter(Boolean);
        if (words.length > 10) return false;
        if (!/^(open|go\s+to|take\s+me\s+to|navigate\s+to|switch\s+to|toggle|enable|disable|change|set|show|replay|play)\b/i.test(s)) return false;
        if (/\b(list|calculate|how\s+many|how\s+much|what|why|who|when|which|compare|explain|audit|formula|percentage|percent|cost|math|should\s+we|tell\s+me)\b/i.test(s)) return false;
        if (/\b(and\s+also|and\s+tell|and\s+calculate|and\s+list)\b/i.test(s)) return false;
        return true;
    }

    async function sendHelperPrompt(text) {
        if (isHelperBusy) {
            promptQueue.push({ type: 'prompt', text });
            const hist = getHistory();
            hist.push({ role: 'user', text });
            saveHistory(hist);
            renderMessages();
            return;
        }

        const hist = getHistory();
        if (!hist.length || hist[hist.length - 1].role !== 'user' || hist[hist.length - 1].text !== text) {
            hist.push({ role: 'user', text });
            saveHistory(hist);
        }

        if (/^(replay|play|show|start)\s+(friday\s+|hud\s+)?intro$|^reboot\s+(hud|friday|intro)$/i.test(text.trim())) {
            const localAction = { type: 'replay_intro', label: 'Launched F.R.I.D.A.Y. Boot Intro' };
            hist.push({ role: 'assistant', text: 'Initiating **F.R.I.D.A.Y. Mark-85 Holographic Boot Sequence** now.', action: localAction });
            saveHistory(hist);
            renderMessages();
            executeHelperAction(localAction);
            return;
        }

        // Fast client-side Crime & Level Analytics Intel Co-Pilot Q&A (works on ANY page using cached FactionOSCrimeIntel!)
        const qLow = text.trim().toLowerCase();
        const allowClientTier1 = isStrictTier1Command(text);
        const crimeIntelObj = (() => {
            try {
                if (window.FactionOSCrimeIntel && window.FactionOSCrimeIntel.crimes) return window.FactionOSCrimeIntel;
                const raw = localStorage.getItem('factionos_crime_intel_summary_v1');
                return raw ? JSON.parse(raw) : null;
            } catch (_) { return null; }
        })();

        const CRIME_ALIAS_MAP = [
            ['search_for_cash', /\bsearch\s*for\s*cash\b|\bsfc\b/],
            ['bootlegging', /\bbootlegg/],
            ['graffiti', /\bgraffiti\b/],
            ['shoplifting', /\bshoplift/],
            ['pickpocketing', /\bpickpocket/],
            ['card_skimming', /\bcard\s*skimm|\bskimm/],
            ['burglary', /\bburglar/],
            ['hustling', /\bhustl/],
            ['disposal', /\bdispos/],
            ['cracking', /\bcrack/],
            ['forgery', /\bforger/],
            ['scamming', /\bscamm/],
            ['arson', /\barson\b/]
        ];
        let matchedCrimeKey = null;
        for (const [ck, rx] of CRIME_ALIAS_MAP) {
            if (rx.test(qLow)) { matchedCrimeKey = ck; break; }
        }

        const asksLevelProgress = /\b(next\s*level|hit\s*(my\s*)?next\s*level|level\s*progress|level\s*estimator|level\s*holding|how\s*close.*level|when\s*will\s*i\s*(hit|reach).*level)\b/.test(qLow) && !matchedCrimeKey && !/\bcrime\s*skill\b/.test(qLow);
        const asksBestCrime = /\b(most\s*\$?\s*\/?\s*nerve|best\s*\$?\s*\/?\s*nerve|best\s*crime\s*(profit|money)|highest\s*\$?\s*\/?\s*nerve|fastest\s*crime|fastest\s*to\s*(cs\s*)?100|safest\s*crime|lowest\s*crit)\b/.test(qLow);
        const asksSpecificCrime = Boolean(matchedCrimeKey && /\b(how\s*many|attempts?|nerve|days?|time|long|until|to\s*(cs|level|lvl)?\s*\d+|eta|estimate|skill|profit|progress|inspect|open|check)\b/.test(qLow));

        if (allowClientTier1 && (asksSpecificCrime || asksLevelProgress || asksBestCrime)) {
            if (!crimeIntelObj || !crimeIntelObj.crimes) {
                const openAct = {
                    type: 'crimes_action',
                    page: asksLevelProgress ? '/crimes.html#level' : '/crimes.html',
                    tab: asksLevelProgress ? 'level' : 'overview',
                    crime: matchedCrimeKey,
                    label: 'Open Crime & Level Analytics'
                };
                hist.push({
                    role: 'assistant',
                    text: `I don't have synced crime or level telemetry cached in this browser yet. Opening **Crime & Level Analytics** so you can view your live Torn v2 stats and sync logs.`,
                    action: openAct
                });
                saveHistory(hist);
                renderMessages();
                executeHelperAction(openAct);
                return;
            }

            if (asksSpecificCrime && matchedCrimeKey && crimeIntelObj.crimes[matchedCrimeKey]) {
                const c = crimeIntelObj.crimes[matchedCrimeKey];
                const tgtMatch = qLow.match(/\b(?:level|lvl|cs|to|until|reach)\s*(\d{1,3})\b/);
                const targetCS = tgtMatch ? Math.min(100, Math.max(Math.ceil(c.currentSkill + 0.01), parseInt(tgtMatch[1], 10))) : 100;

                // Exact nonlinear projection (reuse page helper if available, else local curve matching crimes-engine.js)
                let estAtt = c.cs100Attempts;
                let estNerve = c.cs100Nerve;
                let estDays = c.cs100Days;
                if (typeof window.FactionOSCrimeIntelProject === 'function') {
                    const p = window.FactionOSCrimeIntelProject(matchedCrimeKey, targetCS);
                    if (p) { estAtt = p.attemptsRemaining; estNerve = p.nerveRemaining; estDays = Number(p.daysRemaining.toFixed(1)); }
                } else if (targetCS < 100 && c.currentSkill < targetCS) {
                    const cf = (s) => 1 + 0.032 * s + (s > 45 ? 0.0014 * Math.pow(s - 45, 2.15) : 0) + (s > 72 ? 0.0068 * Math.pow(s - 72, 2.25) : 0);
                    const base = c.calibratedBaseRate || 11.5;
                    const floor = Math.floor(c.currentSkill);
                    let sumA = 0;
                    for (let l = floor; l < targetCS; l++) {
                        const frac = l === floor ? Math.max(0.05, 1 - (c.currentSkill - floor)) : 1;
                        sumA += Math.max(2, base * cf(l + 0.5)) * frac;
                    }
                    estAtt = Math.ceil(sumA);
                    estNerve = Math.ceil(estAtt * (c.avgNerve || 4));
                    estDays = Number((estNerve / Math.max(24, crimeIntelObj.dailyNerveAvg || 150)).toFixed(1));
                }

                const act = {
                    type: 'crimes_action',
                    page: '/crimes.html',
                    tab: 'overview',
                    crime: matchedCrimeKey,
                    targetSkill: targetCS,
                    label: `Inspect ${c.name} (Target CS ${targetCS})`
                };
                const replyTxt = c.currentSkill >= 100
                    ? `${c.icon} **${c.name}** is already maxed at **CS 100**! Your efficiency is **$${c.profitPerNerve.toLocaleString()}/nerve** (${c.successRate}% success).`
                    : `${c.icon} **${c.name}** is currently **CS ${c.currentSkill} / 100** (${c.confidence} confidence):\n• **Next Level (CS ${Math.min(100, Math.floor(c.currentSkill) + 1)}):** ~**${c.nextAttempts.toLocaleString()} attempts** (${c.nextNerve.toLocaleString()} nerve)\n• **Target CS ${targetCS}:** ~**${estAtt.toLocaleString()} attempts** • **${estNerve.toLocaleString()} nerve** • ~**${estDays} days** at ${crimeIntelObj.dailyNerveAvg} N/day\n• **Efficiency:** **$${c.profitPerNerve.toLocaleString()}/nerve** (${c.critFailRate}% crit-fail rate)`;

                hist.push({ role: 'assistant', text: replyTxt, action: act });
                saveHistory(hist);
                renderMessages();
                if (normalizePath(window.location.pathname) === '/crimes.html') {
                    executeHelperAction(act);
                }
                return;
            }

            if (asksLevelProgress) {
                const lv = crimeIntelObj.levelEstimate;
                const act = {
                    type: 'crimes_action',
                    page: '/crimes.html#level',
                    tab: 'level',
                    label: `Open Level ${lv.currentLevel}→${lv.nextLevel} Estimator`
                };
                const holdTxt = lv.isLevelHolding ? `\n🔒 **Heads-up:** Your XP activity suggests you may be **Level Holding** (or have an Upgrade ready).` : '';
                const replyTxt = `⭐ **Regular Level Progress (Lvl ${lv.currentLevel} → ${lv.nextLevel})**:\n• **Estimated Progress:** **~${lv.progressPct}%**${lv.hofLevelRank ? ` (HoF Rank #${lv.hofLevelRank.toLocaleString()})` : ''}\n• **Remaining Effort:** ~**${lv.leavesRemaining.toLocaleString()} similar-level Leave attacks** OR ~**${lv.crimesRemaining.toLocaleString()} crimes**\n• **Projected ETA:** ~**${lv.estDaysToLevel} days** at your recent pace.${holdTxt}`;

                hist.push({ role: 'assistant', text: replyTxt, action: act });
                saveHistory(hist);
                renderMessages();
                if (normalizePath(window.location.pathname) === '/crimes.html') {
                    executeHelperAction(act);
                }
                return;
            }

            if (asksBestCrime) {
                const allC = Object.values(crimeIntelObj.crimes);
                let recMode = 'profit';
                let ranked = [];
                let heading = '';
                if (/fastest|100/.test(qLow)) {
                    recMode = 'fastest';
                    ranked = allC.filter(c => c.currentSkill < 100).sort((a, b) => a.cs100Nerve - b.cs100Nerve).slice(0, 3);
                    heading = '🚀 **Fastest Crimes to CS 100**';
                } else if (/safest|lowest\s*crit/.test(qLow)) {
                    recMode = 'safest';
                    ranked = allC.filter(c => c.attempts > 0 && c.currentSkill < 100).sort((a, b) => a.critFailRate - b.critFailRate).slice(0, 3);
                    heading = '🛡️ **Safest Crimes (Lowest Crit-Fail Rate)**';
                } else {
                    recMode = 'profit';
                    ranked = allC.filter(c => c.attempts > 0).sort((a, b) => b.profitPerNerve - a.profitPerNerve).slice(0, 3);
                    heading = '💰 **Highest $/Nerve Crimes**';
                }
                const lines = ranked.map((c, idx) => {
                    if (recMode === 'fastest') return `${idx + 1}. ${c.icon} **${c.name}** (CS ${c.currentSkill}) — ~**${c.cs100Days}d** (${c.cs100Attempts.toLocaleString()} att)`;
                    if (recMode === 'safest') return `${idx + 1}. ${c.icon} **${c.name}** (CS ${c.currentSkill}) — **${c.critFailRate}% CF** (${c.successRate}% success)`;
                    return `${idx + 1}. ${c.icon} **${c.name}** — **$${c.profitPerNerve.toLocaleString()}/nerve** ($${c.netProfit.toLocaleString()} net)`;
                });
                const topPick = ranked[0];
                const act = {
                    type: 'crimes_action',
                    page: '/crimes.html',
                    tab: 'overview',
                    recommendMode: recMode,
                    crime: topPick?.key || null,
                    label: topPick ? `Inspect #1 ${topPick.name}` : 'Open Crime Recommender'
                };
                hist.push({
                    role: 'assistant',
                    text: `${heading}:\n${lines.join('\n') || 'Sync logs to rank your crimes.'}`,
                    action: act
                });
                saveHistory(hist);
                renderMessages();
                return;
            }
        }

        // Fast client-side Travel Co-Pilot intent parser (strict Tier-1 commands only)
        if (allowClientTier1 && /\b(best\s+run|best\s+flight|sleep\s+flight|overnight\s+flight|before\s+bed|swiss\s+rehab|zurich\s+rehab|rehab\s+flight|rehab\s+combo|instant\s+npc|npc\s+cash|museum\s+set|set\s+planner|fly\s+for\s+a\s+set|contraband|mug\s+risk|50[\s-]*flight|travel\s+merit|country\s+cards)\b/.test(qLow)) {
            let preset = null;
            if (/\bsleep\s+flight|overnight\s+flight|before\s+bed/.test(qLow)) preset = 'sleep';
            else if (/\bswiss\s+rehab|zurich\s+rehab|rehab\s+flight|rehab\s+combo/.test(qLow)) preset = 'rehab';
            else if (/\binstant\s+npc|npc\s+cash/.test(qLow)) preset = 'npc_cash';

            let filter = null;
            if (!preset) {
                if (/\bplushie/.test(qLow)) filter = 'plushie';
                else if (/\bflower/.test(qLow)) filter = 'flower';
                else if (/\bcontraband|black\s*market/.test(qLow)) filter = 'contraband';
                else if (/\bweapon|temp/.test(qLow)) filter = 'weapon';
                else if (/\bdrug|xanax/.test(qLow)) filter = 'drug';
            }

            let viewMode = null;
            if (/\bmuseum|set\s*planner|fly\s*for\s*a\s*set/.test(qLow)) viewMode = 'museum';
            else if (/\bcountry\s*card|by\s*country/.test(qLow)) viewMode = 'countries';
            else if (/\bmerit|50[\s-]*flight|trip\s*log/.test(qLow)) viewMode = 'merits';
            else if (/\bscatter|chart|simulator/.test(qLow)) viewMode = 'analytics';
            else if (preset) viewMode = 'items';

            const hrM = qLow.match(/(?:under|max|within|<=?)\s*(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b/);
            const minM = qLow.match(/(?:under|max|within|<=?)\s*(\d+)\s*(?:m|min|mins|minutes)\b/);
            const maxRtMins = hrM ? Math.round(parseFloat(hrM[1]) * 60) : (minM ? parseInt(minM[1], 10) : null);

            let budget = null;
            const bM = qLow.match(/\$\s*(\d+(?:\.\d+)?)\s*([mkb])?\b/) || qLow.match(/\b(\d+(?:\.\d+)?)\s*([mkb])\s*budget\b/);
            if (bM) {
                const mult = bM[2] === 'b' ? 1e9 : (bM[2] === 'm' ? 1e6 : (bM[2] === 'k' ? 1e3 : 1));
                budget = Math.round(parseFloat(bM[1]) * mult);
            }
            const lowMugRisk = /\blow\s*mug|\bno\s*mug|\bsafe\s*mug/.test(qLow);
            const noEnergyWaste = /\bno\s*energy\s*waste|\b0e\s*waste|\benergy\s*guard/.test(qLow);

            const travelAct = {
                type: 'travel_action',
                page: '/travel.html',
                preset,
                filter,
                viewMode,
                maxRtMins,
                budget,
                lowMugRisk,
                noEnergyWaste,
                inStockOnly: preset !== 'rehab',
                label: preset ? `Activated Travel Preset: ${preset.toUpperCase()}` : 'Applied Travel Tactical Plan'
            };
            const summaryParts = [];
            if (preset === 'sleep') summaryParts.push(`activated **🌙 Overnight / Sleep Flight Planner**`);
            else if (preset === 'rehab') summaryParts.push(`activated **🏥 Swiss Rehab Combo (Zurich)**`);
            else if (preset === 'npc_cash') summaryParts.push(`activated **🕶️ Instant City NPC Cash (0% Tax)**`);
            if (viewMode && !preset) summaryParts.push(`switched to **${viewMode.toUpperCase()}** view`);
            if (filter) summaryParts.push(`filtered to **${filter}**`);
            if (maxRtMins) summaryParts.push(`max flight time **≤${maxRtMins}m RT**`);
            if (budget) summaryParts.push(`budget cap **$${budget.toLocaleString()}**`);
            if (lowMugRisk) summaryParts.push(`**Low Mug Risk**`);
            if (noEnergyWaste) summaryParts.push(`**0E/0N Waste Guard**`);
            hist.push({
                role: 'assistant',
                text: `Executing on **Travel Profit Desk**: ${summaryParts.length ? summaryParts.join(', ') : 'showing optimal in-stock travel runs'}.`,
                action: travelAct
            });
            saveHistory(hist);
            renderMessages();
            executeHelperAction(travelAct);
            return;
        }

        isHelperBusy = true;
        streamStatusText = 'Reading live faction telemetry...';
        streamDraftText = '';
        const sendBtn = document.getElementById('fh-send-btn');
        if (sendBtn) sendBtn.disabled = true;
        updateChipsBar();
        renderMessages(true);

        try {
            const telemetrySnapshot = await buildFridayTelemetrySnapshot().catch(() => null);
            const res = await fetch('/api/ai/helper', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    message: text,
                    currentPage: window.location.pathname + window.location.hash,
                    history: hist.slice(-8),
                    crimeIntel: crimeIntelObj || null,
                    telemetry: telemetrySnapshot,
                    stream: true
                })
            });

            const ct = res.headers.get('content-type') || '';
            let finalReply = '';
            let finalAction = null;
            let finalSuggestions = [];

            if (ct.includes('text/event-stream') && res.body) {
                const reader = res.body.getReader();
                const decoder = new TextDecoder();
                let sseBuf = '';
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    sseBuf += decoder.decode(value, { stream: true });
                    const lines = sseBuf.split(/\r?\n/);
                    sseBuf = lines.pop() || '';
                    for (const line of lines) {
                        if (!line.startsWith('data:')) continue;
                        try {
                            const evt = JSON.parse(line.slice(5).trim());
                            if (evt.type === 'status' && evt.text) {
                                streamStatusText = evt.text;
                                renderMessages();
                            } else if (evt.type === 'replace' && typeof evt.text === 'string') {
                                streamDraftText = evt.text;
                                renderMessages();
                            } else if (evt.type === 'done') {
                                finalReply = evt.reply || streamDraftText || 'Done!';
                                finalAction = evt.action || null;
                                finalSuggestions = Array.isArray(evt.suggestions) ? evt.suggestions : [];
                            }
                        } catch (_) {}
                    }
                }
            } else {
                const data = await res.json();
                finalReply = data.reply || 'Done!';
                finalAction = data.action || null;
                finalSuggestions = Array.isArray(data.suggestions) ? data.suggestions : [];
            }

            const updated = getHistory();
            updated.push({ role: 'assistant', text: finalReply, action: finalAction, executed: Boolean(finalAction), suggestions: finalSuggestions });
            saveHistory(updated);
            streamDraftText = '';
            isHelperBusy = false;
            renderMessages(true);
            if (finalAction) {
                if (finalAction.page) {
                    setTimeout(() => executeHelperAction(finalAction), 150);
                } else {
                    executeHelperAction(finalAction);
                }
            }
        } catch (err) {
            const updated = getHistory();
            updated.push({ role: 'assistant', text: 'Connection error reaching F.R.I.D.A.Y. helper: ' + (err.message || 'Network error') });
            saveHistory(updated);
            streamDraftText = '';
            isHelperBusy = false;
            renderMessages(true);
        } finally {
            isHelperBusy = false;
            if (sendBtn) sendBtn.disabled = false;
            updateChipsBar();
            if (promptQueue.length > 0) {
                const nextItem = promptQueue.shift();
                if (nextItem.type === 'chip') {
                    executeInstantQuickChip(nextItem.chip);
                } else if (nextItem.text) {
                    sendHelperPrompt(nextItem.text);
                }
            }
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', injectHelperUI);
    } else {
        injectHelperUI();
    }
})();
