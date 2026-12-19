/* ══════════════════════════════════════════════════════════════════════════════
   FACTIONOS COMMAND HOME — STARK HUD CYAN CONTROLLER (public/command-home.js)
   ══════════════════════════════════════════════════════════════════════════════ */
(function () {
    'use strict';

    const HOME_LAYOUT_KEY = 'factionos_home_layout';
    const validLayouts = ['launchpad', 'briefing', 'bento'];

    window.wbHomeState = {
        active: true,
        layout: validLayouts.includes(localStorage.getItem(HOME_LAYOUT_KEY)) ? localStorage.getItem(HOME_LAYOUT_KEY) : 'launchpad',
        search: '',
        rosterFilter: 'all',
        dashData: null,
        scriptsCount: null,
        loadingDash: false
    };

    function esc(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function fmtCompactMoney(n) {
        const num = Number(n || 0);
        const abs = Math.abs(num);
        const sign = num < 0 ? '-' : '';
        if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
        if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(1)}M`;
        if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(1)}K`;
        return `${sign}$${Math.round(abs).toLocaleString('en-US')}`;
    }

    function computeArmoryHealth(dash) {
        if (!dash || !dash.armory) return { pct: null, healthText: '—', lowItems: [], summary: 'Checking armory...' };
        const arm = dash.armory;
        const lowItems = Array.isArray(arm.lowStockItems) ? arm.lowStockItems : [];
        const rawHealth = String(arm.armoryHealth || '').split('•')[0].trim();
        const pctMatch = rawHealth.match(/(\d+(?:\.\d+)?)\s*%/);
        const pct = pctMatch ? Math.round(Number(pctMatch[1])) : (lowItems.length === 0 ? 100 : null);
        const healthText = rawHealth || (pct !== null ? `${pct}%` : '—');
        const summary = lowItems.length > 0
            ? `${lowItems.slice(0, 2).map(i => `${i.name} (${i.quantity ?? i.qty ?? 0})`).join(' & ')} low`
            : 'All supplies stocked';
        return { pct, healthText, lowItems, summary };
    }

    function getAuthUserInfo() {
        try {
            const svAuthUser = (window.svAuth && typeof window.svAuth.getUser === 'function') ? window.svAuth.getUser() : null;
            if (svAuthUser && svAuthUser.playerName) return { name: svAuthUser.playerName, id: svAuthUser.playerId || '' };
            const cachedRaw = sessionStorage.getItem('sv_user');
            if (cachedRaw) {
                const parsed = JSON.parse(cachedRaw);
                if (parsed && parsed.playerName) return { name: parsed.playerName, id: parsed.playerId || '' };
            }
            const name = localStorage.getItem('tornUserName') || localStorage.getItem('sv_user_name') || window.currentUserName || '';
            const id = localStorage.getItem('tornUserId') || localStorage.getItem('sv_user_id') || window.currentUserId || '';
            if (name) return { name, id };
        } catch (_) {}
        const pill = document.getElementById('nav-user-name') || document.querySelector('.topbar-user-name') || document.getElementById('global-user-pill');
        if (pill && pill.textContent && pill.textContent.trim() !== 'Operative') return { name: pill.textContent.trim(), id: '' };
        return { name: 'Commander', id: '' };
    }

    function getModulesCatalog(ctx) {
        const { isWarActive, warBadge, chainBadge, opsBadge, armoryBadge, armoryLowCount, travelBadge, payoutBadge, scriptsBadge } = ctx;
        return [
            // LIVE OPERATIONS
            { id: 'warboard', cat: 'LIVE OPERATIONS', name: 'Live Warboard', icon: '📡', href: '#overview', onClick: "wbSwitchToWarboard('overview', event)", badge: warBadge, badgeClass: isWarActive ? 'rose' : '', desc: 'Real-time ranked war tug-of-war, target hit scores, hosp timers, and dual chains.' },
            { id: 'chain', cat: 'LIVE OPERATIONS', name: 'Chain Sentinel', icon: '🔗', href: '/chain.html', badge: chainBadge, badgeClass: '', desc: 'Chain bonus milestone planner, watcher alerts, and live hit pacing.' },
            { id: 'ops', cat: 'LIVE OPERATIONS', name: 'Operations Overview', icon: '📊', href: '/dashboard.html', badge: opsBadge, badgeClass: '', desc: 'Faction-wide online status, airspace flight tracker, and operational health.' },
            { id: 'armory', cat: 'LIVE OPERATIONS', name: 'Armory & Logistics', icon: '🛡️', href: '/armory.html', badge: armoryBadge, badgeClass: armoryLowCount > 0 ? 'rose' : 'green', desc: 'Drug/booster stock burn rates, loaner gear tracking, and refill alerts.' },
            { id: 'oc', cat: 'LIVE OPERATIONS', name: 'OC Manager', icon: '💼', href: '/oc.html', badge: 'OC 2.0', badgeClass: '', desc: 'Organized Crime 2.0 CPR readiness, team assignments, and role scheduling.' },
            { id: 'payout', cat: 'LIVE OPERATIONS', name: 'War Payouts', icon: '💰', href: '/payout.html', badge: payoutBadge, badgeClass: '', desc: 'Automated ranked war hit payouts, assist weights, and bounty deductions.' },
            { id: 'gym', cat: 'LIVE OPERATIONS', name: 'Gym & Stat Tracker', icon: '🏋️', href: '/gym-stats.html', badge: 'Training', badgeClass: '', desc: 'Battle stat progression, ratio advisor, and compound gym multipliers.' },

            // TACTICAL DESK
            { id: 'travel', cat: 'TACTICAL DESK', name: 'Travel Profit Desk', icon: '🌍', href: '/travel.html', badge: travelBadge, badgeClass: '', desc: 'Abroad plushie/flower profit per hour, foreign stock, and bazaar ledger.' },
            { id: 'auctions', cat: 'TACTICAL DESK', name: 'Auction Tracker', icon: '🔨', href: '/auctions.html', badge: 'RW Gear', badgeClass: '', desc: 'Live Torn RW weapon & armor auction valuations and Bunker Buck melt margins.' },
            { id: 'crimes', cat: 'TACTICAL DESK', name: 'Crime & Level Analytics', icon: '🕵️', href: '/crimes.html', badge: 'Crimes 2.0', badgeClass: '', desc: 'Crimes 2.0 skill progression, nerve efficiency, and merit trackers.' },
            { id: 'company', cat: 'TACTICAL DESK', name: 'Company Hub', icon: '🏢', href: '/company.html', badge: 'Director', badgeClass: '', desc: 'Audited daily P&L, stock COGS, ad ROI simulator, and employee efficiency.' },
            { id: 'gamble', cat: 'TACTICAL DESK', name: 'Casino Analytics', icon: '🎰', href: '/gamble.html', badge: 'Telemetry', badgeClass: '', desc: 'Casino profit/loss tracking, session variance, and bookie telemetry.' },
            { id: 'scripts', cat: 'TACTICAL DESK', name: 'Scripts Hub', icon: '💻', href: '/scripts.html', badge: scriptsBadge, badgeClass: '', desc: 'Curated Tampermonkey & TornPDA userscripts with FactionOS Originals.' },

            // INTELLIGENCE & ALERTS
            { id: 'discord', cat: 'INTELLIGENCE & ALERTS', name: 'Discord Sentinel', icon: '📢', href: '/discord.html', badge: 'F.R.I.D.A.Y.', badgeClass: '', desc: 'Configure Discord bot alerts, retaliation pings, OC reminders, and routing.' },
            { id: 'bugs', cat: 'INTELLIGENCE & ALERTS', name: 'Bug Tracker', icon: '🐛', href: '/bugs.html', badge: 'Reports', badgeClass: '', desc: 'Submit bug reports, track feature requests, and view recent FactionOS fixes.' }
        ];
    }

    function buildContext() {
        const wb = window.currentWarboardData || {};
        const dash = window.wbHomeState.dashData || {};
        const war = wb.warInfo || {};
        const isRealWar = !!(war.active);
        const isSim = !!window.wbIsSimActive;
        const isWarActive = isRealWar || isSim;

        const friendly = Array.isArray(wb.friendly) ? wb.friendly : [];
        const enemy = Array.isArray(wb.enemy) ? wb.enemy : [];
        const membersObj = dash.members || {};
        const dashMembers = Object.entries(membersObj).map(([id, m]) => ({ id, ...m }));

        const totalMembers = friendly.length || dashMembers.length || Number(dash.faction?.members || 0);
        const capacity = Number(dash.faction?.capacity || war.myFaction?.capacity || 50);

        let onlineCount = 0, idleCount = 0, hospCount = 0, flyingCount = 0, abroadCount = 0, okayCount = 0;
        if (friendly.length > 0) {
            friendly.forEach(m => {
                if (m.onlineStatus === 'Online') onlineCount++;
                else if (m.onlineStatus === 'Idle') idleCount++;
                if (m.state === 'Hospital') hospCount++;
                else if (m.state === 'Traveling') flyingCount++;
                else if (m.state === 'Abroad') abroadCount++;
                else okayCount++;
            });
        } else if (dashMembers.length > 0) {
            dashMembers.forEach(m => {
                const st = m.last_action?.status;
                if (st === 'Online') onlineCount++;
                else if (st === 'Idle') idleCount++;
                const state = m.status?.state;
                if (state === 'Hospital') hospCount++;
                else if (state === 'Traveling') flyingCount++;
                else if (state === 'Abroad') abroadCount++;
                else okayCount++;
            });
        }

        const enemyHospSoon = enemy.filter(e => e.state === 'Hospital' && e.until && (e.until - Math.floor(Date.now() / 1000)) > 0 && (e.until - Math.floor(Date.now() / 1000)) <= 180).length;

        const respect = Number(dash.faction?.respect || war.myFaction?.respect || 0);
        const bestChain = Number(dash.faction?.best_chain || dash.chain?.max || 0);
        const vaultCash = Number(dash.armory?.vaultCash ?? dash.faction?.money ?? dash.vault?.money ?? 0);
        const vaultPoints = Number(dash.armory?.vaultPoints ?? dash.faction?.points ?? dash.vault?.points ?? 0);

        const armory = computeArmoryHealth(dash);

        const myFacName = war.myFaction?.name || dash.faction?.name || 'Our Faction';
        const enemyFacName = war.enemyFaction?.name || 'Opponent';
        const ourScore = Number(war.myFaction?.score || 0);
        const theirScore = Number(war.enemyFaction?.score || 0);
        const targetScore = Number(war.target || 0);
        const chainCount = Number(war.myFaction?.chain || dash.chain?.current || 0);
        const chainTimeout = Number(war.myFaction?.chainTimeout || dash.chain?.timeout || 0);
        const chainTimerStr = chainTimeout > 0
            ? `${String(Math.floor(chainTimeout / 60)).padStart(2, '0')}:${String(chainTimeout % 60).padStart(2, '0')}`
            : '--:--';

        const recent = war.recentWar;
        let lastWarLine = 'Good time to train, run OCs & restock armory.';
        let payoutBadge = 'Ledger';
        if (recent && (recent.enemyName || recent.enemyFaction?.name)) {
            const eName = recent.enemyName || recent.enemyFaction?.name || 'Opponent';
            const ourS = Number(recent.ourScore ?? recent.myScore ?? 0);
            const theirS = Number(recent.theirScore ?? recent.enemyScore ?? 0);
            const won = typeof recent.isWon === 'boolean' ? recent.isWon : (ourS >= theirS);
            const dateStr = recent.end ? new Date(recent.end * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '';
            lastWarLine = `Last War: ${won ? 'Won' : 'Lost'} vs ${eName} (${ourS.toLocaleString()} - ${theirS.toLocaleString()})${dateStr ? ' on ' + dateStr : ''} • Good time to train, run OCs & restock armory.`;
            if (dateStr) payoutBadge = dateStr;
        }

        const user = getAuthUserInfo();
        const warBadge = isWarActive ? `${ourScore.toLocaleString()} - ${theirScore.toLocaleString()}` : 'Standby';
        const chainBadge = chainCount > 0 ? `${chainCount} • ${chainTimerStr}` : (bestChain > 0 ? `Best: ${bestChain.toLocaleString()}` : 'Idle');
        const opsBadge = `${onlineCount} Online · ${flyingCount} Flying`;
        const armoryBadge = armory.pct !== null ? `${armory.pct}% · ${armory.lowItems.length} Low` : (armory.healthText !== '—' ? armory.healthText : 'Inventory');
        const travelBadge = `${flyingCount} Flying Now`;
        const scriptsBadge = window.wbHomeState.scriptsCount ? `${Number(window.wbHomeState.scriptsCount).toLocaleString('en-US')} Scripts` : 'Directory';

        const attacks = Array.isArray(wb.recentAttacks) ? wb.recentAttacks : (Array.isArray(wb.attacks) ? wb.attacks : []);

        return {
            wb, dash, war, isWarActive, isSim,
            user, myFacName, enemyFacName, ourScore, theirScore, targetScore,
            chainCount, chainTimerStr, enemyHospSoon,
            totalMembers, capacity, onlineCount, idleCount, hospCount, flyingCount, abroadCount, okayCount,
            respect, bestChain, vaultCash, vaultPoints, armory,
            lastWarLine, friendly, dashMembers, attacks,
            warBadge, chainBadge, opsBadge, armoryBadge, armoryLowCount: armory.lowItems.length,
            travelBadge, payoutBadge, scriptsBadge
        };
    }

    function renderHeroHtml(ctx) {
        if (ctx.isWarActive) {
            const lead = ctx.ourScore - ctx.theirScore;
            const leadStr = lead >= 0 ? `+${lead.toLocaleString()}` : lead.toLocaleString();
            return `
                <div class="home-hero war-active">
                    <div>
                        <div class="home-hero-pill"><span class="home-pulse-dot"></span> LIVE RANKED WAR ACTIVE</div>
                        <h1 class="home-hero-title">${esc(ctx.myFacName)} ${ctx.ourScore.toLocaleString()} — ${ctx.theirScore.toLocaleString()} ${esc(ctx.enemyFacName)}</h1>
                        <p class="home-hero-sub">Lead: <strong>${leadStr}</strong> / ${ctx.targetScore.toLocaleString()} pts • Chain: <strong>${ctx.chainCount}</strong> (${ctx.chainTimerStr}) • <strong>${ctx.enemyHospSoon}</strong> enemies leaving hosp &lt; 3m</p>
                    </div>
                    <div class="home-hero-actions">
                        <a href="#overview" class="home-btn-primary" onclick="wbSwitchToWarboard('overview', event)">Jump to Live Warboard →</a>
                        <a href="/chain.html" class="home-btn-glass">🔗 Watch Chain</a>
                    </div>
                </div>
            `;
        }
        return `
            <div class="home-hero">
                <div>
                    <div class="home-hero-pill"><span class="home-pulse-dot"></span> PEACETIME STANDBY</div>
                    <h1 class="home-hero-title">Welcome back, ${esc(ctx.user.name || 'Commander')}</h1>
                    <p class="home-hero-sub">${esc(ctx.lastWarLine)}</p>
                </div>
                <div class="home-hero-actions">
                    <a href="#overview" class="home-btn-primary" onclick="wbSwitchToWarboard('overview', event)">Open Warboard →</a>
                    <a href="/dashboard.html#sentinel" class="home-btn-glass">✈️ ${ctx.flyingCount} Flying Now</a>
                </div>
            </div>
        `;
    }

    function renderPulseHtml(ctx) {
        return `
            <div class="home-pulse-grid">
                <div class="home-kpi-card">
                    <div class="home-kpi-label">Members</div>
                    <div class="home-kpi-value">${ctx.totalMembers} / ${ctx.capacity}</div>
                    <div class="home-kpi-sub">${ctx.onlineCount} online • ${ctx.isWarActive ? `${ctx.hospCount} hosp` : `${ctx.idleCount} idle`}</div>
                </div>
                <div class="home-kpi-card">
                    <div class="home-kpi-label">Respect</div>
                    <div class="home-kpi-value">${ctx.respect > 0 ? ctx.respect.toLocaleString('en-US') : '—'}</div>
                    <div class="home-kpi-sub">Best chain: ${ctx.bestChain > 0 ? ctx.bestChain.toLocaleString('en-US') : '—'}</div>
                </div>
                <div class="home-kpi-card">
                    <div class="home-kpi-label">Vault Cash</div>
                    <div class="home-kpi-value">${ctx.vaultCash > 0 ? fmtCompactMoney(ctx.vaultCash) : '—'}</div>
                    <div class="home-kpi-sub">${ctx.vaultPoints.toLocaleString('en-US')} points in vault</div>
                </div>
                <div class="home-kpi-card clickable" onclick="window.location.href='/armory.html'" title="Open Armory & Logistics">
                    <div class="home-kpi-label">Armory Health</div>
                    <div class="home-kpi-value">${ctx.armory.pct !== null ? `${ctx.armory.pct}%` : esc(ctx.armory.healthText)}</div>
                    <div class="home-kpi-sub">${esc(ctx.armory.summary)}</div>
                </div>
            </div>
        `;
    }

    function renderModuleCard(m) {
        const clickAttr = m.onClick ? `onclick="${m.onClick}"` : '';
        return `
            <a href="${esc(m.href)}" ${clickAttr} class="home-module-card" data-home-mod="${esc(m.id)}">
                <div class="home-module-top">
                    <span class="home-module-icon">${m.icon}</span>
                    <span class="home-micro-badge ${m.badgeClass}">${esc(m.badge)}</span>
                </div>
                <div class="home-module-name">${esc(m.name)}</div>
                <div class="home-module-desc">${esc(m.desc)}</div>
            </a>
        `;
    }

    function renderLaunchpad(ctx) {
        const q = window.wbHomeState.search.trim().toLowerCase();
        const mods = getModulesCatalog(ctx).filter(m =>
            !q || m.name.toLowerCase().includes(q) || m.cat.toLowerCase().includes(q) || m.desc.toLowerCase().includes(q)
        );
        const cats = ['LIVE OPERATIONS', 'TACTICAL DESK', 'INTELLIGENCE & ALERTS'];
        const sections = cats.map(c => {
            const list = mods.filter(m => m.cat === c);
            if (!list.length) return '';
            return `
                <div>
                    <div class="home-section-label">${esc(c)}</div>
                    <div class="home-module-grid">${list.map(renderModuleCard).join('')}</div>
                </div>
            `;
        }).join('') || `<div class="home-panel" style="text-align:center;color:var(--home-text-muted);">No modules match "${esc(q)}".</div>`;

        return `
            ${renderHeroHtml(ctx)}
            ${renderPulseHtml(ctx)}
            <div class="home-search-bar">
                <div style="font-size:1.02rem;font-weight:900;color:var(--home-text-main);">Command Modules</div>
                <div class="home-search-input-wrap">
                    <svg class="home-search-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                    <input type="text" id="home-search-input" class="home-search-input" placeholder="Jump to any module..." value="${esc(window.wbHomeState.search)}" oninput="wbHomeSetSearch(this.value)">
                    <span class="home-search-kbd">⌘K</span>
                </div>
            </div>
            ${sections}
        `;
    }

    function renderBriefing(ctx) {
        const items = [];
        if (ctx.isWarActive) {
            items.push({ title: `Ranked War vs ${ctx.enemyFacName}`, sub: `Score ${ctx.ourScore.toLocaleString()} - ${ctx.theirScore.toLocaleString()} • ${ctx.enemyHospSoon} leaving hosp < 3m`, btn: 'Open Warboard →', href: '#overview', onClick: "wbSwitchToWarboard('overview', event)" });
        }
        if (ctx.chainCount > 0) {
            items.push({ title: `Active Chain: ${ctx.chainCount} hits`, sub: `Cooldown timer ${ctx.chainTimerStr}`, btn: 'Chain Sentinel →', href: '/chain.html' });
        }
        if (ctx.armory.lowItems.length > 0) {
            items.push({ title: `Armory Low-Stock Alert (${ctx.armory.lowItems.length})`, sub: ctx.armory.lowItems.join(', '), btn: 'Open Armory →', href: '/armory.html' });
        }
        items.push({ title: `Airspace: ${ctx.flyingCount} Flying • ${ctx.abroadCount} Abroad`, sub: `${ctx.onlineCount} online members in Torn`, btn: 'View Airspace →', href: '/dashboard.html#sentinel' });
        items.push({ title: 'Recent War Recap & Payouts', sub: ctx.lastWarLine.split('•')[0].trim(), btn: 'War Payouts →', href: '/payout.html' });

        // Roster list
        const rawMembers = ctx.friendly.length > 0
            ? ctx.friendly.map(m => ({ id: m.id, name: m.name, state: m.state || 'Okay', online: m.onlineStatus || 'Offline', lastAction: m.lastActionRelative || '—', ts: m.lastActionTs || 0 }))
            : ctx.dashMembers.map(m => ({ id: m.id, name: m.name, state: m.status?.state || 'Okay', online: m.last_action?.status || 'Offline', lastAction: m.last_action?.relative || '—', ts: m.last_action?.timestamp || 0 }));
        const rf = window.wbHomeState.rosterFilter;
        const filteredRoster = rawMembers
            .filter(m => rf === 'all' || (rf === 'online' && m.online === 'Online') || (rf === 'travel' && m.state === 'Traveling') || (rf === 'abroad' && m.state === 'Abroad'))
            .sort((a, b) => b.ts - a.ts)
            .slice(0, 40);

        const totalBar = Math.max(1, ctx.okayCount + ctx.flyingCount + ctx.abroadCount + ctx.hospCount);
        const pctOf = v => ((v / totalBar) * 100).toFixed(1);

        const attacksHtml = ctx.attacks.slice(0, 5).map(a => {
            const isFriend = ctx.friendly.some(f => Number(f.id) === Number(a.attacker_id));
            const timeStr = a.timestamp_ended ? new Date(a.timestamp_ended * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
            const summaryTxt = a.summary || `${a.attacker_name || 'Someone'} ${(a.result || 'attacked').toLowerCase()} ${a.defender_name || 'Target'}`;
            const ptsStr = a.respect_gain ? `+${Number(a.respect_gain).toFixed(2)}` : '';
            const ffStr = a.modifiers?.fair_fight ? `FF ${Number(a.modifiers.fair_fight).toFixed(2)}x` : '';
            const metaStr = [ptsStr, ffStr, timeStr].filter(Boolean).join(' • ');
            return `
                <div class="home-attack-row">
                    <span style="display:flex;align-items:center;gap:7px;min-width:0;">
                        <span style="width:7px;height:7px;border-radius:50%;background:${isFriend ? '#10b981' : '#f43f5e'};flex-shrink:0;"></span>
                        <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--home-text-main);">${esc(summaryTxt)}</span>
                    </span>
                    <span style="color:var(--home-text-muted);font-size:0.72rem;white-space:nowrap;">${esc(metaStr)}</span>
                </div>
            `;
        }).join('') || `<div style="color:var(--home-text-muted);font-size:0.78rem;padding:8px 0;">No recent attacks logged yet.</div>`;

        const mods = getModulesCatalog(ctx).slice(0, 9);

        return `
            ${renderHeroHtml(ctx)}
            <div class="home-briefing-grid">
                <div class="home-briefing-left">
                    <div class="home-panel">
                        <div class="home-panel-head">
                            <div class="home-panel-title">Needs Attention Today</div>
                            <span class="home-micro-badge">${items.length} Items</span>
                        </div>
                        <div class="home-attention-list">
                            ${items.map(it => `
                                <div class="home-attention-item">
                                    <div style="min-width:0;">
                                        <div style="font-size:0.84rem;font-weight:800;color:var(--home-text-main);">${esc(it.title)}</div>
                                        <div style="font-size:0.75rem;color:var(--home-text-muted);">${esc(it.sub)}</div>
                                    </div>
                                    <a href="${esc(it.href)}" ${it.onClick ? `onclick="${it.onClick}"` : ''} class="home-micro-badge" style="text-decoration:none;">${esc(it.btn)}</a>
                                </div>
                            `).join('')}
                        </div>
                    </div>
                    <div class="home-panel">
                        <div class="home-panel-head">
                            <div class="home-panel-title">Quick Jump Dock</div>
                        </div>
                        <div class="home-quick-dock">
                            ${mods.map(m => `<a href="${esc(m.href)}" ${m.onClick ? `onclick="${m.onClick}"` : ''} class="home-dock-link"><span>${m.icon}</span><span>${esc(m.name)}</span></a>`).join('')}
                        </div>
                    </div>
                </div>
                <div class="home-briefing-right">
                    <div class="home-panel">
                        <div class="home-panel-head">
                            <div class="home-panel-title">Roster Pulse</div>
                            <span style="font-size:0.76rem;color:var(--home-text-muted);font-weight:700;">${ctx.totalMembers} Mbrs • ${fmtCompactMoney(ctx.vaultCash)}</span>
                        </div>
                        <div class="home-status-bar">
                            <div class="home-status-seg okay" style="width:${pctOf(ctx.okayCount)}%"></div>
                            <div class="home-status-seg travel" style="width:${pctOf(ctx.flyingCount)}%"></div>
                            <div class="home-status-seg abroad" style="width:${pctOf(ctx.abroadCount)}%"></div>
                            <div class="home-status-seg hosp" style="width:${pctOf(ctx.hospCount)}%"></div>
                        </div>
                        <div style="display:flex;gap:12px;flex-wrap:wrap;font-size:0.72rem;color:var(--home-text-muted);margin-bottom:10px;">
                            <span>🟢 Okay ${ctx.okayCount}</span>
                            <span>✈️ Flying ${ctx.flyingCount}</span>
                            <span>🌍 Abroad ${ctx.abroadCount}</span>
                            <span>🏥 Hosp ${ctx.hospCount}</span>
                        </div>
                        <div class="home-filter-pills">
                            ${[['all', 'All'], ['online', 'Online'], ['travel', 'Traveling'], ['abroad', 'Abroad']].map(([k, lbl]) => `
                                <button type="button" class="home-filter-pill ${rf === k ? 'active' : ''}" onclick="wbHomeSetRosterFilter('${k}')">${lbl}</button>
                            `).join('')}
                        </div>
                        <div class="home-roster-scroll">
                            ${filteredRoster.map(m => `
                                <div class="home-roster-row">
                                    <span style="font-weight:700;color:var(--home-text-main);">${esc(m.name)} <span style="color:var(--home-text-muted);font-weight:500;">[${esc(m.id)}]</span></span>
                                    <span style="color:var(--home-text-muted);">${esc(m.state)} • ${esc(m.lastAction)}</span>
                                </div>
                            `).join('') || `<div style="color:var(--home-text-muted);font-size:0.78rem;padding:8px 0;">No members match filter.</div>`}
                        </div>
                    </div>
                    <div class="home-panel">
                        <div class="home-panel-head">
                            <div class="home-panel-title">${ctx.isWarActive ? 'Live War Feed' : 'Recent Faction Attacks'}</div>
                            <a href="#overview" onclick="wbSwitchToWarboard('overview', event)" style="font-size:0.75rem;color:var(--home-accent-text);text-decoration:none;font-weight:700;">View all →</a>
                        </div>
                        <div style="display:flex;flex-direction:column;gap:6px;">${attacksHtml}</div>
                    </div>
                </div>
            </div>
        `;
    }

    function renderBento(ctx) {
        const q = window.wbHomeState.search.trim().toLowerCase();
        const mods = getModulesCatalog(ctx);
        const filteredMods = q ? mods.filter(m => m.name.toLowerCase().includes(q) || m.cat.toLowerCase().includes(q)) : [];
        const matchHtml = q
            ? `<div class="home-module-grid" style="margin-bottom:4px;">${filteredMods.map(renderModuleCard).join('') || '<div class="home-panel">No matches.</div>'}</div>`
            : '';

        const dailyOps = mods.filter(m => ['oc', 'gym', 'ops'].includes(m.id));
        const intelTools = mods.filter(m => ['scripts', 'discord', 'bugs'].includes(m.id));
        const deskMods = mods.filter(m => m.cat === 'TACTICAL DESK');

        return `
            <div class="home-search-bar">
                <div style="font-size:0.95rem;font-weight:800;color:var(--home-text-main);">Bento OS Hub</div>
                <div class="home-search-input-wrap">
                    <svg class="home-search-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                    <input type="text" id="bento-search-input" class="home-search-input" placeholder="Spotlight search modules (Enter to launch)..." value="${esc(window.wbHomeState.search)}" oninput="wbHomeSetSearch(this.value)" onkeydown="if(event.key==='Enter') wbHomeLaunchFirstMatch()">
                    <span class="home-search-kbd">⌘K</span>
                </div>
            </div>
            ${matchHtml}
            <div class="home-bento-grid">
                <div class="bento-span-7 home-hero ${ctx.isWarActive ? 'war-active' : ''}" style="flex-direction:column;align-items:flex-start;justify-content:space-between;">
                    <div>
                        <div class="home-hero-pill"><span class="home-pulse-dot"></span> ${ctx.isWarActive ? 'LIVE RANKED WAR' : 'PEACETIME STANDBY'}</div>
                        <h2 class="home-hero-title">${ctx.isWarActive ? `${esc(ctx.myFacName)} ${ctx.ourScore.toLocaleString()} — ${ctx.theirScore.toLocaleString()} ${esc(ctx.enemyFacName)}` : `Welcome back, ${esc(ctx.user.name)}`}</h2>
                        <p class="home-hero-sub">${esc(ctx.lastWarLine)}</p>
                    </div>
                    <div class="home-hero-actions">
                        <a href="#overview" class="home-btn-primary" onclick="wbSwitchToWarboard('overview', event)">Launch Warboard →</a>
                        <a href="/chain.html" class="home-btn-glass">Chain Sentinel</a>
                        <a href="/payout.html" class="home-btn-glass">War Payouts</a>
                    </div>
                </div>
                <div class="bento-span-5 home-panel" style="cursor:pointer;" onclick="window.location.href='/dashboard.html#sentinel'">
                    <div class="home-panel-head">
                        <div class="home-panel-title">Roster &amp; Airspace</div>
                        <span class="home-micro-badge">${ctx.flyingCount} Flying • ${ctx.abroadCount} Abroad</span>
                    </div>
                    <div class="home-kpi-value" style="margin-bottom:8px;">${ctx.totalMembers} / ${ctx.capacity}</div>
                    <div style="display:flex;gap:14px;flex-wrap:wrap;font-size:0.8rem;color:var(--home-text-muted);">
                        <span>🟢 ${ctx.onlineCount} Online</span>
                        <span>✅ ${ctx.okayCount} Okay</span>
                        <span>🏥 ${ctx.hospCount} Hospital</span>
                    </div>
                </div>

                <div class="bento-span-4 home-panel" style="cursor:pointer;display:flex;flex-direction:column;justify-content:space-between;" onclick="window.location.href='/armory.html'">
                    <div>
                        <div class="home-panel-head">
                            <div class="home-panel-title">Vault &amp; Armory</div>
                            <span class="home-micro-badge ${ctx.armory.lowItems.length > 0 ? 'rose' : 'green'}">${ctx.armory.pct !== null ? `${ctx.armory.pct}%` : 'Live'}</span>
                        </div>
                        <div class="home-kpi-value">${ctx.vaultCash > 0 ? fmtCompactMoney(ctx.vaultCash) : '—'}</div>
                        <div style="font-size:0.78rem;color:var(--home-text-muted);margin-top:4px;">${ctx.vaultPoints.toLocaleString()} pts • ${esc(ctx.armory.summary)}</div>
                    </div>
                    <div style="margin-top:14px;padding-top:10px;border-top:1px solid var(--home-border);font-size:0.78rem;font-weight:700;color:var(--home-accent-text);">Open Armory &amp; Logistics →</div>
                </div>
                <div class="bento-span-4 home-panel">
                    <div class="home-panel-head"><div class="home-panel-title">Daily Operations</div></div>
                    <div style="display:flex;flex-direction:column;gap:8px;">
                        ${dailyOps.map(m => `<a href="${esc(m.href)}" class="home-dock-link"><span>${m.icon}</span><span>${esc(m.name)}</span><span style="margin-left:auto;color:var(--home-text-muted);font-size:0.72rem;">${esc(m.badge)}</span></a>`).join('')}
                    </div>
                </div>
                <div class="bento-span-4 home-panel">
                    <div class="home-panel-head"><div class="home-panel-title">Tools &amp; Intelligence</div></div>
                    <div style="display:flex;flex-direction:column;gap:8px;">
                        ${intelTools.map(m => `<a href="${esc(m.href)}" class="home-dock-link"><span>${m.icon}</span><span>${esc(m.name)}</span><span style="margin-left:auto;color:var(--home-text-muted);font-size:0.72rem;">${esc(m.badge)}</span></a>`).join('')}
                    </div>
                </div>

                <div class="bento-span-12 home-panel">
                    <div class="home-panel-head"><div class="home-panel-title">Tactical Desk Dock</div></div>
                    <div class="home-bento-dock-5">
                        ${deskMods.map(m => `<a href="${esc(m.href)}" class="home-dock-link"><span>${m.icon}</span><span>${esc(m.name)}</span></a>`).join('')}
                    </div>
                </div>
            </div>
        `;
    }

    window.renderCommandHome = function () {
        const container = document.getElementById('wb-home-view');
        if (!container || !window.wbHomeState.active) return;

        const ctx = buildContext();
        const layout = window.wbHomeState.layout;

        let bodyHtml = '';
        if (layout === 'briefing') bodyHtml = renderBriefing(ctx);
        else if (layout === 'bento') bodyHtml = renderBento(ctx);
        else bodyHtml = renderLaunchpad(ctx);

        const activeSearchId = document.activeElement?.id;
        const activePos = document.activeElement?.selectionStart;

        container.innerHTML = `
            <div class="home-shell">
                <div class="home-subheader">
                    <div class="home-subheader-left">
                        <span class="home-brand-pill">⚡ STARK COMMAND HUB</span>
                        <span style="font-size:0.78rem;color:var(--home-text-muted);font-weight:600;">${esc(ctx.myFacName)}</span>
                    </div>
                    <div class="home-layout-switcher" role="tablist" aria-label="Home Layout">
                        <button type="button" class="home-layout-btn ${layout === 'launchpad' ? 'active' : ''}" onclick="wbHomeSetLayout('launchpad')">Tactical Launchpad</button>
                        <button type="button" class="home-layout-btn ${layout === 'briefing' ? 'active' : ''}" onclick="wbHomeSetLayout('briefing')">Morning Briefing</button>
                        <button type="button" class="home-layout-btn ${layout === 'bento' ? 'active' : ''}" onclick="wbHomeSetLayout('bento')">Bento OS Hub</button>
                    </div>
                </div>
                ${bodyHtml}
            </div>
        `;

        if (activeSearchId && (activeSearchId === 'home-search-input' || activeSearchId === 'bento-search-input')) {
            const inp = document.getElementById(activeSearchId);
            if (inp) {
                inp.focus();
                if (typeof activePos === 'number') inp.setSelectionRange(activePos, activePos);
            }
        }
    };

    window.wbHomeSetLayout = function (next) {
        if (!validLayouts.includes(next)) return;
        window.wbHomeState.layout = next;
        try { localStorage.setItem(HOME_LAYOUT_KEY, next); } catch (_) {}
        window.renderCommandHome();
    };

    window.wbHomeSetSearch = function (val) {
        window.wbHomeState.search = String(val || '');
        window.renderCommandHome();
    };

    window.wbHomeSetRosterFilter = function (f) {
        window.wbHomeState.rosterFilter = f || 'all';
        window.renderCommandHome();
    };

    window.wbHomeLaunchFirstMatch = function () {
        const q = window.wbHomeState.search.trim().toLowerCase();
        if (!q) return;
        const ctx = buildContext();
        const match = getModulesCatalog(ctx).find(m => m.name.toLowerCase().includes(q) || m.cat.toLowerCase().includes(q));
        if (!match) return;
        if (match.id === 'warboard') window.wbSwitchToWarboard('overview');
        else window.location.href = match.href;
    };

    window.wbOpenFridayHelper = function () {
        const fab = document.getElementById('friday-helper-fab');
        if (fab) fab.click();
    };

    async function hydrateHomeExternalData() {
        if (window.wbHomeState.loadingDash) return;
        window.wbHomeState.loadingDash = true;
        try {
            const apiKey = localStorage.getItem('tornApiKey') || '';
            const headers = apiKey ? { 'x-api-key': apiKey } : {};
            const [dashRes, scRes] = await Promise.all([
                fetch('/api/dashboard-data', { headers }).then(r => r.ok ? r.json() : null).catch(() => null),
                fetch('/api/scripts/sync-status').then(r => r.ok ? r.json() : null).catch(() => null)
            ]);
            if (dashRes) window.wbHomeState.dashData = dashRes;
            if (scRes && typeof scRes.total_indexed === 'number') window.wbHomeState.scriptsCount = scRes.total_indexed;
            if (window.wbHomeState.active) window.renderCommandHome();
        } finally {
            window.wbHomeState.loadingDash = false;
        }
    }

    window.wbSwitchToHome = function (e, updateHash = true) {
        if (e && e.preventDefault) e.preventDefault();
        window.wbHomeState.active = true;
        document.body.classList.add('home-active');

        const homeEl = document.getElementById('wb-home-view');
        const stickyEl = document.getElementById('wb-sticky-shell');
        const wsEl = document.getElementById('wb-workspace');
        if (homeEl) homeEl.style.display = 'block';
        if (stickyEl) stickyEl.style.display = 'none';
        if (wsEl) wsEl.style.display = 'none';

        const crumb = document.querySelector('.topbar-crumb');
        if (crumb) crumb.innerHTML = '<strong style="color:var(--text-primary);">COMMAND HOME</strong>';

        const navHome = document.getElementById('nav-command-home');
        const navWar = document.getElementById('nav-live-warboard');
        if (navHome) navHome.classList.add('active');
        if (navWar) navWar.classList.remove('active');

        if (updateHash && window.location.hash !== '#home') {
            try { history.replaceState(null, '', '#home'); } catch (_) { window.location.hash = '#home'; }
        }

        window.renderCommandHome();
        if (!window.wbHomeState.dashData) hydrateHomeExternalData();
    };

    window.wbSwitchToWarboard = function (tab = 'overview', e = null, updateHash = true) {
        if (e && e.preventDefault) e.preventDefault();
        window.wbHomeState.active = false;
        document.body.classList.remove('home-active');

        const homeEl = document.getElementById('wb-home-view');
        const stickyEl = document.getElementById('wb-sticky-shell');
        const wsEl = document.getElementById('wb-workspace');
        if (homeEl) homeEl.style.display = 'none';
        if (stickyEl) stickyEl.style.display = '';
        if (wsEl) wsEl.style.display = '';

        const crumb = document.querySelector('.topbar-crumb');
        if (crumb) crumb.innerHTML = '<span>OPERATIONS</span> / <strong style="color:var(--text-primary);">LIVE WARBOARD</strong>';

        const navHome = document.getElementById('nav-command-home');
        const navWar = document.getElementById('nav-live-warboard');
        if (navHome) navHome.classList.remove('active');
        if (navWar) navWar.classList.add('active');

        if (typeof window.wbSwitchTab === 'function') {
            window.wbSwitchTab(tab || 'overview', updateHash);
        }
    };

    window.wbOnWarboardDataUpdated = function () {
        if (window.wbHomeState.active) window.renderCommandHome();
    };

    window.addEventListener('sv-user-synced', () => {
        if (window.wbHomeState.active) window.renderCommandHome();
    });
    window.addEventListener('factionos:session-updated', () => {
        if (window.wbHomeState.active) window.renderCommandHome();
    });

    document.addEventListener('keydown', (e) => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
            if (!window.wbHomeState.active) return;
            e.preventDefault();
            const inp = document.getElementById('home-search-input') || document.getElementById('bento-search-input');
            if (inp) inp.focus();
        }
    });
})();
