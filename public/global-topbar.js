/**
 * Torn Operations Portal — Universal Topbar & Sidebar Driver (v3.0)
 * Synchronizes TCT Clock, WebSocket indicators, user session badges, and navigation state.
 */
(function() {
    'use strict';

    // 1. TCT Clock (Torn City Time = UTC)
    function tickTCT() {
        const now = new Date();
        const h = String(now.getUTCHours()).padStart(2, '0');
        const m = String(now.getUTCMinutes()).padStart(2, '0');
        const s = String(now.getUTCSeconds()).padStart(2, '0');
        const timeStr = `${h}:${m}:${s}`;
        
        const clockEls = document.querySelectorAll('#global-tct-clock, #topbar-tct-clock, .tct-clock-val, .topbar-clock');
        clockEls.forEach(el => {
            if (el.id === 'global-tct-clock') {
                // Paired inside .tct-clock-chip alongside <span class="tct-label">TCT</span>
                el.textContent = timeStr;
            } else if (el.id === 'topbar-tct-clock' || el.classList.contains('topbar-clock')) {
                el.textContent = `${timeStr} TCT`;
            } else {
                el.textContent = timeStr;
            }
        });
    }
    setInterval(tickTCT, 1000);
    tickTCT();
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', tickTCT);
    } else {
        tickTCT();
    }

    // 2. User Session & Identity Loader
    async function syncUserIdentity() {
        let user = null;
        try {
            const cached = sessionStorage.getItem('sv_user');
            if (cached) user = JSON.parse(cached);
        } catch(e) {}

        if (!user) {
            const token = localStorage.getItem('sv_session_token');
            if (token) {
                try {
                    const res = await fetch('/api/auth/me');
                    const data = await res.json();
                    if (data.authenticated && data.user) {
                        user = data.user;
                        sessionStorage.setItem('sv_user', JSON.stringify(user));
                    }
                } catch(e) {}
            }
        }

        if (user) {
            const nameEls = document.querySelectorAll('#nav-user-name, .topbar-user-name, #topbar-user-name, .user-name-label');
            const subEls = document.querySelectorAll('#nav-user-sub, .topbar-user-sub');
            const avatarEls = document.querySelectorAll('#nav-user-avatar, .topbar-user-avatar, .brand-avatar');

            nameEls.forEach(el => { el.textContent = user.playerName || 'Operative'; });
            subEls.forEach(el => {
                const fid = String(user.factionId || '0');
                const fac = (fid !== '0' && user.factionName) ? `${user.factionName} [${fid}]` : 'Factionless';
                el.textContent = fac;
            });
            avatarEls.forEach(el => {
                if (user.playerName && !el.textContent.includes('🕷️')) {
                    el.textContent = user.playerName.charAt(0).toUpperCase();
                }
            });
            if (user.factionName) {
                document.querySelectorAll('.brand-text').forEach(el => {
                    if (el.textContent === 'Spider-Verse' || el.textContent === 'Faction Operations' || el.textContent === 'Faction Portal') {
                        el.textContent = user.factionName;
                    }
                });
            }
            window.dispatchEvent(new CustomEvent('sv-user-synced', { detail: user }));
        }
    }

    window.addEventListener('factionos:session-updated', () => {
        syncUserIdentity();
    });
    // 3. Sidebar Toggle, iOS Slide-Over Drawer & State Persistence
    function getPageShortTitle() {
        const p = window.location.pathname.toLowerCase();
        if (p === '/' || p.includes('index')) return 'Live Warboard';
        if (p.includes('chain')) return 'Chain Sentinel';
        if (p.includes('dashboard')) return 'Operations Overview';
        if (p.includes('armory')) return 'Armory & Logistics';
        if (p.includes('gym')) return 'Gym & Stat Tracker';
        if (p.includes('payout')) return 'War Payouts';
        if (p.includes('oc.html')) return 'OC Manager';
        if (p.includes('travel')) return 'Travel Profit Desk';
        if (p.includes('auctions')) return 'Auction House Tracker';
        if (p.includes('crimes')) return 'Crimes & Level Analytics';
        if (p.includes('company')) return 'Company Hub';
        if (p.includes('gamble')) return 'Casino Analytics';
        if (p.includes('scripts')) return 'Scripts Hub';
        if (p.includes('discord')) return 'Discord Sentinel';
        if (p.includes('bugs')) return 'Bug Tracker';
        return 'FactionOS';
    }

    function escHtml(s) {
        return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    function getMobileAccountInfo() {
        const u = (window.svAuth && typeof window.svAuth.getUser === 'function' && window.svAuth.getUser())
            || (typeof window.getUserProfile === 'function' && window.getUserProfile())
            || null;
        if (u && (u.playerName || u.playerId)) {
            return {
                signedIn: true,
                name: u.playerName || `Player #${u.playerId}`,
                faction: u.factionName || (u.factionId ? `Faction #${u.factionId}` : 'Torn Session')
            };
        }
        try {
            const raw = sessionStorage.getItem('sv_user') || localStorage.getItem('sv_user');
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && (parsed.playerName || parsed.playerId)) {
                    return {
                        signedIn: true,
                        name: parsed.playerName || `Player #${parsed.playerId}`,
                        faction: parsed.factionName || (parsed.factionId ? `Faction #${parsed.factionId}` : 'Torn Session')
                    };
                }
            }
        } catch (_) {}
        const lsName = localStorage.getItem('warboard_myname');
        if (lsName) {
            return {
                signedIn: true,
                name: lsName,
                faction: localStorage.getItem('warboard_myFactionName') || 'Torn Session'
            };
        }
        return { signedIn: false, name: 'Not Connected', faction: 'Tap Connect for API session' };
    }

    window.__iosGetAccountBarMarkup = function(idPrefix) {
        const acct = getMobileAccountInfo();
        const dotStyle = acct.signedIn ? '' : 'style="background:#f59e0b;box-shadow:0 0 8px rgba(245,158,11,0.7);"';
        const btn = acct.signedIn
            ? `<button type="button" class="ios-account-action" data-ios-logout="1">Logout</button>`
            : `<button type="button" class="ios-account-action connect" data-ios-connect="1">Connect Key</button>`;
        return `
            <div class="ios-account-meta">
                <span class="ios-account-dot" ${dotStyle}></span>
                <div style="min-width:0;">
                    <div class="ios-account-name">${escHtml(acct.name)}</div>
                    <div class="ios-account-sub">${escHtml(acct.faction)}</div>
                </div>
            </div>
            ${btn}
        `;
    };

    window.__iosBindAccountActions = function(container, onActionDone) {
        if (!container) return;
        const logoutBtn = container.querySelector('[data-ios-logout]');
        if (logoutBtn) {
            logoutBtn.addEventListener('click', () => {
                if (typeof onActionDone === 'function') onActionDone();
                if (typeof window.svLogout === 'function') window.svLogout();
                else if (window.svAuth && typeof window.svAuth.logout === 'function') window.svAuth.logout();
            });
        }
        const connectBtn = container.querySelector('[data-ios-connect]');
        if (connectBtn) {
            connectBtn.addEventListener('click', () => {
                if (typeof onActionDone === 'function') onActionDone();
                if (typeof window.showConnectModal === 'function') window.showConnectModal(true);
                else if (window.svAuth && typeof window.svAuth.openModal === 'function') window.svAuth.openModal();
            });
        }
    };

    function syncMobileDrawerAccount(sidebar) {
        if (!sidebar) return;
        let card = sidebar.querySelector('#mobile-drawer-account');
        if (!card) {
            card = document.createElement('div');
            card.id = 'mobile-drawer-account';
            card.className = 'mobile-drawer-account';
            const header = sidebar.querySelector('.sidebar-header');
            if (header && header.nextSibling) sidebar.insertBefore(card, header.nextSibling);
            else sidebar.prepend(card);
        }
        card.innerHTML = window.__iosGetAccountBarMarkup('drawer');
        window.__iosBindAccountActions(card, () => {
            if (window.innerWidth <= 960) window.toggleSidebar(false);
        });
    }

    function ensureMobileDrawerSupport() {
        const topbarLeft = document.querySelector('.app-topbar .topbar-left');
        if (topbarLeft && !topbarLeft.querySelector('.topbar-mobile-brand')) {
            const brandEl = document.createElement('span');
            brandEl.className = 'topbar-mobile-brand';
            brandEl.innerHTML = `<span style="font-size:1.05em;">🕷️</span><span>${getPageShortTitle()}</span>`;
            topbarLeft.appendChild(brandEl);
        }

        const sidebar = document.getElementById('app-sidebar') || document.querySelector('.sidebar');
        if (!sidebar) return null;

        syncMobileDrawerAccount(sidebar);

        let backdrop = document.getElementById('mobile-drawer-backdrop');
        if (!backdrop) {
            backdrop = document.createElement('div');
            backdrop.id = 'mobile-drawer-backdrop';
            backdrop.className = 'mobile-drawer-backdrop';
            document.body.appendChild(backdrop);
            backdrop.addEventListener('click', () => window.toggleSidebar(false));
        }

        if (!sidebar.dataset.iosSwipeBound) {
            sidebar.dataset.iosSwipeBound = '1';
            let startX = 0;
            let startY = 0;
            let tracking = false;
            sidebar.addEventListener('touchstart', (e) => {
                if (window.innerWidth > 960 || !sidebar.classList.contains('mobile-drawer-open')) return;
                startX = e.touches[0].clientX;
                startY = e.touches[0].clientY;
                tracking = true;
            }, { passive: true });
            sidebar.addEventListener('touchmove', (e) => {
                if (!tracking) return;
                const dx = e.touches[0].clientX - startX;
                const dy = Math.abs(e.touches[0].clientY - startY);
                if (dy > Math.abs(dx) * 1.4) { tracking = false; return; }
                if (dx < -10) {
                    sidebar.style.transition = 'none';
                    sidebar.style.transform = `translateX(${dx}px)`;
                }
            }, { passive: true });
            sidebar.addEventListener('touchend', (e) => {
                if (!tracking) return;
                tracking = false;
                sidebar.style.transition = '';
                sidebar.style.transform = '';
                const dx = (e.changedTouches?.[0]?.clientX || startX) - startX;
                if (dx < -65) window.toggleSidebar(false);
            }, { passive: true });

            sidebar.querySelectorAll('.nav-link').forEach(link => {
                link.addEventListener('click', () => {
                    if (window.innerWidth <= 960) window.toggleSidebar(false);
                });
            });
        }
        return backdrop;
    }

    function syncTopbarToggleVisibility() {
        const topToggle = document.getElementById('mobile-nav-toggle');
        if (!topToggle) return;
        topToggle.style.display = document.body.classList.contains('home-active') ? 'none' : 'inline-flex';
        topToggle.title = 'Open Navigation Drawer';
    }

    function ensureTopbarHomeButton() {
        const left = document.querySelector('.topbar-left');
        if (!left || left.querySelector('.topbar-home-btn')) return;
        const a = document.createElement('a');
        a.href = '/';
        a.className = 'topbar-home-btn';
        a.title = 'Back to Command Home';
        a.textContent = '🏠 Home';
        a.addEventListener('click', (e) => {
            if (typeof window.wbSwitchToHome === 'function') {
                window.wbSwitchToHome(e);
            }
        });
        const crumb = left.querySelector('.topbar-crumb');
        if (crumb) left.insertBefore(a, crumb);
        else left.appendChild(a);
    }

    window.toggleSidebar = function(forceOpen) {
        const sidebar = document.getElementById('app-sidebar') || document.querySelector('.sidebar');
        if (!sidebar) return;
        const backdrop = ensureMobileDrawerSupport();
        const navItems = sidebar.querySelector('.nav-items');
        const isOpen = sidebar.classList.contains('mobile-drawer-open');
        const next = typeof forceOpen === 'boolean' ? forceOpen : !isOpen;
        sidebar.classList.toggle('mobile-drawer-open', next);
        if (navItems) navItems.classList.toggle('mobile-open', next);
        if (backdrop) backdrop.classList.toggle('open', next);
        if (navigator.vibrate) try { navigator.vibrate(6); } catch(_) {}
    };

    // 4. Dark / Light Theme Toggle
    window.toggleTheme = function() {
        document.body.classList.toggle('light-mode');
        const isLight = document.body.classList.contains('light-mode');
        localStorage.setItem('sv_theme', isLight ? 'light' : 'dark');
    };

    // Restore saved sidebar & theme states on load
    document.addEventListener('DOMContentLoaded', () => {
        const savedTheme = localStorage.getItem('sv_theme') || localStorage.getItem('theme') || localStorage.getItem('warboard_theme');
        if (savedTheme === 'light' || savedTheme === 'light-mode') {
            document.body.classList.add('light-mode');
            localStorage.setItem('sv_theme', 'light');
        }
        ensureTopbarHomeButton();
        syncTopbarToggleVisibility();
        ensureMobileDrawerSupport();
        window.addEventListener('resize', syncTopbarToggleVisibility);
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') window.toggleSidebar(false);
        });
        // Ensure Crime & Level Analytics nav link is present on every FactionOS sidebar
        try {
            const navItems = document.querySelector('#app-sidebar .nav-items, .sidebar .nav-items');
            if (navItems && !navItems.querySelector('a[href="/crimes.html"]')) {
                const link = document.createElement('a');
                link.href = '/crimes.html';
                link.className = 'nav-link' + (window.location.pathname.toLowerCase().includes('crimes') ? ' active' : '');
                link.innerHTML = '<span class="nav-icon">🕵️</span> <span class="nav-text">Crime &amp; Level Analytics</span>';
                const travelLink = navItems.querySelector('a[href="/travel.html"]');
                if (travelLink && travelLink.parentNode === navItems) {
                    travelLink.insertAdjacentElement('afterend', link);
                } else {
                    navItems.appendChild(link);
                }
            }
            if (navItems && !navItems.querySelector('a[href="/scripts.html"]')) {
                const sLink = document.createElement('a');
                sLink.href = '/scripts.html';
                sLink.className = 'nav-link' + (window.location.pathname.toLowerCase().includes('scripts') ? ' active' : '');
                sLink.innerHTML = '<span class="nav-icon"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg></span> <span class="nav-text">Scripts Hub</span>';
                const gambleLink = navItems.querySelector('a[href="/gamble.html"]');
                if (gambleLink && gambleLink.parentNode === navItems) {
                    gambleLink.insertAdjacentElement('afterend', sLink);
                } else {
                    navItems.appendChild(sLink);
                }
            }
        } catch (_) {}
        window.addEventListener('resize', syncTopbarToggleVisibility);
        syncUserIdentity();
        // Ensure bottom-left Helper AI Co-Pilot is loaded on every page
        if (!window.__fridayHelperLoaded && !document.querySelector('script[src*="/friday-helper.js"]')) {
            const s = document.createElement('script');
            s.src = '/friday-helper.js?v=4.4.0';
            s.defer = true;
            document.head.appendChild(s);
        }
        // Ensure F.R.I.D.A.Y. Boot Intro module is available on all pages for Settings / Helper replay
        if (!window.__fridayIntroEngineLoaded && !document.querySelector('script[src*="/friday-intro.js"]')) {
            const introScript = document.createElement('script');
            introScript.src = '/friday-intro.js?v=1.0.0';
            introScript.defer = true;
            document.head.appendChild(introScript);
        }
    });

    // 5. Global WebSocket Badge Updater Helper
    window.updateBroadcasterBadge = function(status, isLive) {
        const badge = document.getElementById('global-ws-badge');
        const text = document.getElementById('global-ws-status');
        if (!badge || !text) return;

        if (isLive) {
            badge.className = 'telemetry-chip live-ws';
            text.textContent = status || 'LIVE WS';
        } else {
            badge.className = 'telemetry-chip polling';
            text.textContent = status || 'POLLING';
        }
    };
})();
