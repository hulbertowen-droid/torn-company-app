/**
 * Torn Operations Portal — Universal Authentication & Access Gatekeeper
 * 
 * Multi-tenant, session-based Torn authentication.
 * - API keys are never stored in client-side localStorage, sessionStorage, or URLs.
 * - Authenticates with server via secure session tokens (x-session-token).
 * - Distinguishes between internal faction-specific modules and public Torn tools.
 * - Never blurs or locks the site for public pages or external faction members.
 */
(function() {
    'use strict';

    const LEGACY_TORN_KEY_NAMES = ['warboard_apikey', 'torn_api_key', 'tornApiKey', 'factionos_api_key', 'apiKey'];
    const LEGACY_FF_KEY_NAMES = ['warboard_ffkey', 'ffKey', 'ffscouter_key', 'ff_api_key'];
    const LEGACY_TS_KEY_NAMES = ['warboard_tskey', 'tornStatsKey', 'tsKey', 'tornstats_key', 'ts_api_key'];

    // Normalize companion keys & profile into canonical localStorage keys on startup
    function syncCanonicalStorage() {
        try {
            for (const k of LEGACY_FF_KEY_NAMES) {
                const v = (localStorage.getItem(k) || '').trim();
                if (v && v !== 'null' && v !== 'undefined') {
                    if (!localStorage.getItem('warboard_ffkey')) localStorage.setItem('warboard_ffkey', v);
                    if (k !== 'warboard_ffkey') localStorage.removeItem(k);
                }
            }
            for (const k of LEGACY_TS_KEY_NAMES) {
                const v = (localStorage.getItem(k) || '').trim();
                if (v && v !== 'null' && v !== 'undefined') {
                    if (!localStorage.getItem('warboard_tskey')) localStorage.setItem('warboard_tskey', v);
                    if (k !== 'warboard_tskey') localStorage.removeItem(k);
                }
            }
            const storedEnemy = (localStorage.getItem('warboard_enemyId') || localStorage.getItem('factionos_enemy_faction_id') || '').trim();
            if (storedEnemy && storedEnemy !== 'null' && storedEnemy !== 'undefined') {
                localStorage.setItem('warboard_enemyId', storedEnemy);
                localStorage.removeItem('factionos_enemy_faction_id');
            }
            const lsUser = localStorage.getItem('sv_user');
            const ssUser = sessionStorage.getItem('sv_user');
            if (lsUser && !ssUser) sessionStorage.setItem('sv_user', lsUser);
            else if (ssUser && !lsUser) localStorage.setItem('sv_user', ssUser);
        } catch(e) {}
    }

    function purgeFactionCaches(newFactionId) {
        try {
            localStorage.removeItem('warboard_enemyId');
            localStorage.removeItem('factionos_enemy_faction_id');
            localStorage.removeItem('wb_manual_scout_mode');
            localStorage.removeItem('sv_cache_gym_dash_v2');
            const facPrefixes = ['sv_cache_', 'wb_cache_', 'warboard_cache_', 'oc_cache_', 'chain_cache_', 'armory_cache_', 'payout_cache_', 'wb_strategy_'];
            Object.keys(localStorage).forEach(k => {
                if (facPrefixes.some(p => k.startsWith(p))) localStorage.removeItem(k);
            });
            Object.keys(sessionStorage).forEach(k => {
                if (k.startsWith('sv_cache_') || k.startsWith('wb_') || k.startsWith('warboard_')) sessionStorage.removeItem(k);
            });
            if (window.indexedDB && typeof window.indexedDB.databases === 'function') {
                window.indexedDB.databases().then(dbs => {
                    for (const db of (dbs || [])) {
                        const n = String(db?.name || '').toLowerCase();
                        if (/warboard|faction|roster|chain|armory|payout|^oc/.test(n)) {
                            try { window.indexedDB.deleteDatabase(db.name); } catch (_) {}
                        }
                    }
                }).catch(() => {});
            }
            localStorage.setItem('warboard_lastFactionId', String(newFactionId || '0'));
        } catch(e) {}
    }
    window.purgeFactionCaches = purgeFactionCaches;

    function persistCanonicalProfile(user) {
        if (!user || !user.playerId) return;
        const newFacId = String(user.factionId || '0');
        const prevFacId = localStorage.getItem('warboard_lastFactionId');
        if (prevFacId !== null && prevFacId !== newFacId) {
            purgeFactionCaches(newFacId);
        } else if (prevFacId === null) {
            localStorage.setItem('warboard_lastFactionId', newFacId);
        }
        window.currentUser = user;
        try {
            const serialized = JSON.stringify(user);
            sessionStorage.setItem('sv_user', serialized);
            localStorage.setItem('sv_user', serialized);
            localStorage.setItem('warboard_myname', String(user.playerName || 'Operative'));
            localStorage.setItem('warboard_myPlayerId', String(user.playerId));
            localStorage.setItem('warboard_my_id', String(user.playerId));
            if (newFacId && newFacId !== '0') {
                localStorage.setItem('warboard_myFactionId', newFacId);
                localStorage.setItem('warboard_myFactionName', String(user.factionName || ''));
            } else {
                localStorage.removeItem('warboard_myFactionId');
                localStorage.setItem('warboard_myFactionName', 'Factionless');
            }
        } catch(e) {}
    }

    function extractLegacyTornKey() {
        try {
            for (const k of LEGACY_TORN_KEY_NAMES) {
                const v = (localStorage.getItem(k) || '').trim();
                if (v && v !== 'null' && v !== 'undefined' && v.length >= 16) return v;
            }
        } catch(e) {}
        return '';
    }

    function scrubLegacyTornKeys() {
        try {
            for (const k of LEGACY_TORN_KEY_NAMES) localStorage.removeItem(k);
        } catch(e) {}
    }

    syncCanonicalStorage();
    let inMemoryFallbackKey = extractLegacyTornKey();
    if (localStorage.getItem('sv_session_token')) {
        scrubLegacyTornKeys();
    }

    window.getSessionToken = function() {
        return (localStorage.getItem('sv_session_token') || '').trim();
    };
    window.getApiKey = function() {
        return inMemoryFallbackKey || '';
    };
    window.hasTornAccess = function() {
        return Boolean(window.getSessionToken() || inMemoryFallbackKey);
    };
    window.hasFactionApiAccess = function() {
        const u = window.currentUser || window.getUserProfile?.();
        return Boolean(u && String(u.factionId || '0') !== '0' && u.hasFactionApiAccess === true);
    };
    window.renderFactionApiRequiredCard = function(containerOrSelector, user) {
        const u = user || window.currentUser || window.getUserProfile?.() || {};
        const fid = String(u.factionId || '0');
        const facLabel = (fid && fid !== '0')
            ? `${u.factionName || 'Faction'} [${fid}]`
            : 'Factionless';
        const esc = (s) => String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
        const html = `
            <div class="sv-aa-required-card" style="max-width:680px;margin:32px auto;padding:28px 30px;border-radius:14px;background:var(--bg-card, #111827);border:1px solid rgba(245,158,11,0.38);box-shadow:0 12px 32px rgba(0,0,0,0.28);text-align:left;">
                <div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;">
                    <span style="display:inline-flex;align-items:center;justify-content:center;width:40px;height:40px;border-radius:10px;background:rgba(245,158,11,0.14);border:1px solid rgba(245,158,11,0.35);color:#f59e0b;">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>
                    </span>
                    <div>
                        <div style="font-size:1.12rem;font-weight:700;color:var(--text-primary, #f8fafc);">Faction API Access Required</div>
                        <div style="font-size:0.84rem;color:var(--text-muted, #94a3b8);margin-top:2px;">Detected Faction: <strong style="color:var(--text-primary, #f8fafc);">${esc(facLabel)}</strong></div>
                    </div>
                </div>
                <p style="margin:0 0 18px 0;font-size:0.93rem;line-height:1.55;color:var(--text-secondary, #cbd5e1);">
                    Your Torn API key does not have <strong>Faction API (AA)</strong> permissions for this faction. Warboard, Chain, Armory, Payouts, and OC data are hidden until Faction API access is granted.
                </p>
                <div style="display:flex;flex-wrap:wrap;gap:10px;">
                    <button type="button" onclick="if(typeof openGlobalSettingsModal==='function')openGlobalSettingsModal();" style="padding:9px 16px;border-radius:8px;border:1px solid rgba(56,189,248,0.45);background:rgba(56,189,248,0.14);color:#38bdf8;font-weight:600;font-size:0.86rem;cursor:pointer;">API &amp; Session Settings</button>
                    <a href="/auctions.html" style="padding:9px 16px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(148,163,184,0.08);color:var(--text-secondary, #cbd5e1);font-weight:600;font-size:0.86rem;text-decoration:none;">Auction Tracker</a>
                    <a href="/travel.html" style="padding:9px 16px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(148,163,184,0.08);color:var(--text-secondary, #cbd5e1);font-weight:600;font-size:0.86rem;text-decoration:none;">Travel Desk</a>
                </div>
            </div>
        `;
        if (!containerOrSelector) return html;
        const el = typeof containerOrSelector === 'string' ? document.querySelector(containerOrSelector) : containerOrSelector;
        if (el) el.innerHTML = html;
        return html;
    };
    window.getFFScouterKey = function() {
        syncCanonicalStorage();
        const v = (localStorage.getItem('warboard_ffkey') || '').trim();
        return (v && v !== 'null' && v !== 'undefined') ? v : '';
    };
    window.getTornStatsKey = function() {
        syncCanonicalStorage();
        const v = (localStorage.getItem('warboard_tskey') || '').trim();
        return (v && v !== 'null' && v !== 'undefined') ? v : '';
    };
    window.getUserProfile = function() {
        try {
            if (window.currentUser && window.currentUser.playerId) return window.currentUser;
            const raw = sessionStorage.getItem('sv_user') || localStorage.getItem('sv_user');
            return raw ? JSON.parse(raw) : null;
        } catch(e) { return null; }
    };

    const SPIDERVERSE_PAGES = [
        '/discord.html'
    ];

    // ─────────────────────────────────────────────────────────────
    // Fetch Interceptor: Automatically injects x-session-token and x-faction-id
    // ─────────────────────────────────────────────────────────────
    const originalFetch = window.fetch;
    window.fetch = function(url, options = {}) {
        const token = localStorage.getItem('sv_session_token');
        const apiKey = inMemoryFallbackKey || '';
        const facId = localStorage.getItem('warboard_myFactionId');
        if (typeof url === 'string' && (url.startsWith('/api/') || url.startsWith('http://' + window.location.host + '/api/') || url.startsWith('https://' + window.location.host + '/api/'))) {
            options = Object.assign({}, options);
            if (!options.headers) {
                options.headers = {};
            }
            if (options.headers instanceof Headers) {
                if (token && !options.headers.has('x-session-token')) {
                    options.headers.append('x-session-token', token);
                }
                if (apiKey && !options.headers.has('x-api-key')) {
                    options.headers.append('x-api-key', apiKey);
                }
                if (facId && !options.headers.has('x-faction-id')) {
                    options.headers.append('x-faction-id', facId);
                }
            } else if (Array.isArray(options.headers)) {
                if (token) options.headers.push(['x-session-token', token]);
                if (apiKey) options.headers.push(['x-api-key', apiKey]);
                if (facId) options.headers.push(['x-faction-id', facId]);
            } else {
                if (token && !options.headers['x-session-token']) {
                    options.headers['x-session-token'] = token;
                }
                if (apiKey && !options.headers['x-api-key']) {
                    options.headers['x-api-key'] = apiKey;
                }
                if (facId && !options.headers['x-faction-id']) {
                    options.headers['x-faction-id'] = facId;
                }
            }
        }
        return originalFetch.call(this, url, options);
    };

    // Inject styles
    const styles = `
    <style id="sv-auth-styles">
        #sv-auth-modal-overlay {
            position: fixed;
            top: 0;
            left: 0;
            width: 100vw;
            height: 100vh;
            background: rgba(10, 12, 18, 0.88);
            backdrop-filter: blur(12px);
            z-index: 999999;
            display: flex;
            align-items: center;
            justify-content: center;
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
            color: #fff;
            padding: 20px;
            box-sizing: border-box;
        }
        .sv-auth-card {
            background: linear-gradient(145deg, #151922, #0d1117);
            border: 1px solid rgba(0, 206, 201, 0.35);
            box-shadow: 0 20px 60px rgba(0, 0, 0, 0.8), 0 0 35px rgba(0, 206, 201, 0.15);
            border-radius: 16px;
            width: 100%;
            max-width: 480px;
            padding: 34px 30px;
            text-align: center;
            position: relative;
            animation: svFadeIn 0.25s ease-out;
            box-sizing: border-box;
        }
        @keyframes svFadeIn {
            from { opacity: 0; transform: translateY(-12px) scale(0.98); }
            to { opacity: 1; transform: translateY(0) scale(1); }
        }
        .sv-auth-close-btn {
            position: absolute;
            top: 14px;
            right: 16px;
            background: none;
            border: none;
            color: #747d8c;
            font-size: 1.5rem;
            cursor: pointer;
            line-height: 1;
            padding: 4px 8px;
            border-radius: 6px;
            transition: color 0.2s;
        }
        .sv-auth-close-btn:hover {
            color: #fff;
        }
        .sv-auth-avatar {
            width: 76px;
            height: 76px;
            border-radius: 50%;
            border: 2px solid #00cec9;
            box-shadow: 0 0 20px rgba(0, 206, 201, 0.35);
            margin: 0 auto 16px;
            display: block;
            object-fit: cover;
        }
        .sv-auth-title {
            font-size: 1.35rem;
            font-weight: 800;
            color: #f1f2f6;
            margin: 0 0 6px;
        }
        .sv-auth-subtitle {
            font-size: 0.82rem;
            color: #00cec9;
            text-transform: uppercase;
            letter-spacing: 1.5px;
            font-weight: 700;
            margin-bottom: 16px;
        }
        .sv-auth-desc {
            font-size: 0.88rem;
            color: #a4b0be;
            line-height: 1.5;
            margin-bottom: 22px;
            text-align: left;
        }
        .sv-auth-input-group {
            text-align: left;
            margin-bottom: 18px;
        }
        .sv-auth-input-group label {
            display: block;
            font-size: 0.72rem;
            text-transform: uppercase;
            letter-spacing: 1px;
            color: #747d8c;
            margin-bottom: 8px;
            font-weight: 700;
        }
        .sv-auth-input {
            width: 100%;
            padding: 12px 14px;
            background: #080a0f;
            border: 1px solid #2f3542;
            border-radius: 8px;
            color: #fff;
            font-size: 0.95rem;
            outline: none;
            box-sizing: border-box;
            transition: border-color 0.2s, box-shadow 0.2s;
            font-family: monospace;
        }
        .sv-auth-input:focus {
            border-color: #00cec9;
            box-shadow: 0 0 10px rgba(0, 206, 201, 0.3);
        }
        .sv-auth-btn {
            width: 100%;
            padding: 13px;
            background: linear-gradient(135deg, #00cec9, #0984e3);
            border: none;
            border-radius: 8px;
            color: #fff;
            font-size: 0.98rem;
            font-weight: 700;
            cursor: pointer;
            transition: all 0.2s;
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 8px;
        }
        .sv-auth-btn:hover:not(:disabled) {
            transform: translateY(-2px);
            box-shadow: 0 8px 20px rgba(0, 206, 201, 0.35);
        }
        .sv-auth-btn:disabled {
            opacity: 0.6;
            cursor: not-allowed;
        }
        .sv-auth-alert {
            margin-top: 16px;
            padding: 12px 14px;
            border-radius: 8px;
            font-size: 0.85rem;
            line-height: 1.4;
            display: none;
            text-align: left;
        }
        .sv-auth-alert.error {
            background: rgba(255, 71, 87, 0.15);
            border: 1px solid #ff4757;
            color: #ff6b81;
            display: block;
        }
        .sv-auth-alert.success {
            background: rgba(46, 213, 115, 0.15);
            border: 1px solid #2ed573;
            color: #2ed573;
            display: block;
        }
        .sv-restricted-banner {
            margin: 16px 20px 24px;
            padding: 18px 22px;
            background: rgba(255, 165, 2, 0.1);
            border: 1px solid rgba(255, 165, 2, 0.35);
            border-radius: 12px;
            color: #f1f2f6;
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            display: flex;
            flex-direction: column;
            gap: 12px;
        }
        .sv-restricted-header {
            display: flex;
            align-items: center;
            gap: 10px;
            font-size: 1.05rem;
            font-weight: 700;
            color: #ffa502;
        }
        .sv-restricted-body {
            font-size: 0.88rem;
            color: #ced6e0;
            line-height: 1.5;
        }
        .sv-restricted-actions {
            display: flex;
            flex-wrap: wrap;
            gap: 10px;
            margin-top: 4px;
        }
        .sv-restricted-btn {
            background: rgba(0, 206, 201, 0.15);
            border: 1px solid rgba(0, 206, 201, 0.4);
            color: #00cec9;
            padding: 8px 14px;
            border-radius: 6px;
            text-decoration: none;
            font-size: 0.82rem;
            font-weight: 600;
            transition: all 0.2s;
        }
        .sv-restricted-btn:hover {
            background: rgba(0, 206, 201, 0.25);
            color: #fff;
        }
        .sv-badge-container {
            padding: 4px 10px;
            margin: 0;
            background: rgba(0, 206, 201, 0.08);
            border: 1px solid rgba(0, 206, 201, 0.25);
            border-radius: 6px;
            font-size: 0.78rem;
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            flex-shrink: 0;
            min-width: 0;
        }
        .topbar-right .sv-badge-container {
            height: 32px;
            box-sizing: border-box;
            background: rgba(15, 23, 42, 0.7);
            border: 1px solid rgba(255, 255, 255, 0.12);
        }
        .sv-badge-name {
            color: #f1f2f6;
            font-weight: 700;
            font-size: 0.8rem;
        }
        .sv-badge-fac-name {
            color: #00cec9;
            font-weight: 700;
        }
        .sv-badge-fac-none {
            color: #a4b0be;
        }
        body.light-mode .topbar-right .sv-badge-container {
            background: #f1f5f9;
            border: 1px solid rgba(15, 23, 42, 0.14);
        }
        body.light-mode .sv-badge-name {
            color: #0f172a;
        }
        body.light-mode .sv-badge-fac-name {
            color: #0f766e;
        }
        body.light-mode .sv-badge-fac-none {
            color: #64748b;
        }
        @media (max-width: 640px) {
            .app-topbar .sv-badge-container {
                display: none !important;
            }
        }
        @media (max-width: 768px) {
            .sv-badge-container {
                padding: 3px 7px !important;
                margin: 0 !important;
                gap: 6px !important;
                max-width: 126px !important;
                height: 34px !important;
                border-radius: 999px !important;
                background: rgba(56, 189, 248, 0.08) !important;
                border-color: rgba(56, 189, 248, 0.22) !important;
            }
            .sv-badge-fac {
                display: none !important;
            }
            .sv-badge-user-info {
                max-width: 62px !important;
            }
            .sv-badge-name {
                font-size: 0.74rem !important;
                white-space: nowrap !important;
                overflow: hidden !important;
                text-overflow: ellipsis !important;
            }
            #sv-logout-link {
                font-size: 0.66rem !important;
                padding: 2px 6px !important;
                border-radius: 999px !important;
            }
            .sv-connect-label {
                display: none !important;
            }
        }
    </style>
    `;

    document.head.insertAdjacentHTML('beforeend', styles);

    // Identify current page path
    function getCurrentPath() {
        let path = window.location.pathname.toLowerCase();
        if (path === '' || path === '/') return '/index.html';
        if (!path.endsWith('.html') && !path.endsWith('/')) {
            path += '.html';
        }
        return path;
    }

    function isSpiderVerseRestrictedPage() {
        const p = getCurrentPath();
        return SPIDERVERSE_PAGES.includes(p) || p.endsWith('payout.html') || p.endsWith('discord.html');
    }

    // Auth State
    let currentUser = null;

    async function checkAuth() {
        let token = localStorage.getItem('sv_session_token');

        // Auto-migrate any legacy plaintext key into a secure server session
        if (!token && inMemoryFallbackKey) {
            try {
                const migRes = await originalFetch('/api/auth/connect', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ apiKey: inMemoryFallbackKey })
                });
                const migData = await migRes.json();
                if (migRes.ok && migData.success && migData.sessionToken) {
                    token = migData.sessionToken;
                    localStorage.setItem('sv_session_token', token);
                    inMemoryFallbackKey = '';
                    scrubLegacyTornKeys();
                    if (migData.user) {
                        currentUser = migData.user;
                        persistCanonicalProfile(currentUser);
                    }
                }
            } catch(e) {}
        }

        // FAST-PATH: If user is already authenticated in this session, authorize immediately (0ms delay)
        const cachedUserStr = sessionStorage.getItem('sv_user') || localStorage.getItem('sv_user');
        if (cachedUserStr && token) {
            try {
                currentUser = JSON.parse(cachedUserStr);
                if (currentUser && currentUser.playerId) {
                    const prevFacId = String(currentUser.factionId || '0');
                    const prevAa = Boolean(currentUser.hasFactionApiAccess);
                    persistCanonicalProfile(currentUser);
                    handleAuthenticated(currentUser);

                    // Silent non-blocking background verification — detects faction moves & AA changes
                    fetch('/api/auth/me', {
                        headers: { 'x-session-token': token }
                    }).then(r => r.json()).then(data => {
                        if (data && data.authenticated && data.user) {
                            const newFacId = String(data.user.factionId || '0');
                            const newAa = Boolean(data.user.hasFactionApiAccess);
                            const changed = (newFacId !== prevFacId) || (newAa !== prevAa);
                            currentUser = data.user;
                            persistCanonicalProfile(currentUser);
                            injectUserBadge(currentUser);
                            window.dispatchEvent(new CustomEvent('factionos:session-updated', { detail: currentUser }));
                            if (changed) {
                                const p = getCurrentPath();
                                const factionPages = ['/index.html', '/chain.html', '/armory.html', '/payout.html', '/oc.html', '/dashboard.html', '/gym-stats.html'];
                                if (factionPages.some(fp => p === fp || p.endsWith(fp.replace('/', '')))) {
                                    window.location.reload();
                                }
                            }
                        } else if (data && !data.authenticated) {
                            purgeFactionCaches('0');
                            sessionStorage.removeItem('sv_user');
                            localStorage.removeItem('sv_user');
                            localStorage.removeItem('sv_session_token');
                            window.currentUser = null;
                            handleUnauthenticated();
                        }
                    }).catch(() => {});
                    return;
                }
            } catch(e) {}
        }

        if (!token) {
            handleUnauthenticated();
            return;
        }

        try {
            const res = await fetch('/api/auth/me', {
                headers: { 'x-session-token': token }
            });
            const data = await res.json();

            if (data && data.authenticated && data.user) {
                currentUser = data.user;
                persistCanonicalProfile(currentUser);
                handleAuthenticated(currentUser);
            } else {
                localStorage.removeItem('sv_session_token');
                localStorage.removeItem('sv_user');
                sessionStorage.removeItem('sv_user');
                window.currentUser = null;
                handleUnauthenticated();
            }
        } catch(err) {
            console.warn('[Torn Auth] Auth verification failed:', err);
            handleUnauthenticated();
        }
    }

    function handleAuthenticated(user) {
        persistCanonicalProfile(user);
        injectUserBadge(user);

        const p = getCurrentPath();
        const strictFactionAaPages = ['/index.html', '/chain.html', '/armory.html', '/payout.html', '/oc.html'];
        const isStrictAaPage = strictFactionAaPages.some(fp => p === fp || p.endsWith(fp.replace('/', '')));
        if (isStrictAaPage && !window.hasFactionApiAccess()) {
            // Zero/hide stale warboard tab badges & timers if present
            document.querySelectorAll('#nav-targets-badge, #war-countdown-timer, #wb-war-timer, #wb-phase-pill').forEach(el => {
                if (el.id === 'nav-targets-badge') { el.textContent = '0'; el.style.display = 'none'; }
                else { el.textContent = ''; }
            });
            const container = document.querySelector('#warboard-main-content, .wb-main-stage, #main-content, .main-content, main, .container');
            if (container) {
                window.renderFactionApiRequiredCard(container, user);
            }
            return;
        }

        const isRestricted = isSpiderVerseRestrictedPage();
        const hasFaction = user && user.factionId && String(user.factionId) !== '0';
        if (isRestricted && !user.isSpiderVerse && !hasFaction) {
            renderRestrictedBanner(user);
        } else {
            // Authorized! Trigger page initialization functions if present (avoid duplicate calls via __svInitRan flag on handlers if desired)
            if (typeof window.startPolling === 'function') window.startPolling();
            if (typeof window.initPage === 'function') window.initPage();
            if (typeof window.loadAll === 'function') window.loadAll();
            if (typeof window.loadRoster === 'function') window.loadRoster();
        }
    }

    function handleUnauthenticated() {
        // Clear any stale cached data from previous users on this browser
        try {
            sessionStorage.removeItem('sv_cache_dashboard');
            sessionStorage.removeItem('sv_cache_wars');
            sessionStorage.removeItem('sv_cache_discord_cfg');
            sessionStorage.removeItem('sv_user');
            localStorage.removeItem('sv_user');
            localStorage.removeItem('sv_cache_gym_dash_v2');
            Object.keys(localStorage).forEach(k => {
                if (k.startsWith('sv_cache_')) localStorage.removeItem(k);
            });
        } catch(e) {}
        window.currentUser = null;

        // Inject a clean "Connect Torn Key" button in header
        injectConnectButton();

        const path = getCurrentPath();
        const requiresAuthPages = ['/dashboard.html', '/armory.html', '/gym-stats.html', '/index.html', '/oc.html', '/payout.html', '/discord.html', '/chain.html', '/company.html'];
        const isAuthRequired = requiresAuthPages.some(rp => path === rp || path.endsWith(rp.replace('/', '')));

        // Immediately prompt with the Connect Account modal. For required pages, disallow closing (strict gate).
        showConnectModal(!isAuthRequired);

        if (!isAuthRequired) {
            // Only trigger initialization on public non-faction pages (e.g. travel, gamble)
            if (typeof window.startPolling === 'function') window.startPolling();
            if (typeof window.initPage === 'function') window.initPage();
            if (typeof window.loadRoster === 'function') window.loadRoster();
        } else {
            // For dashboard, ensure unauthenticated state is displayed cleanly without broken fetches
            if (typeof window.renderUnauthenticatedHero === 'function') window.renderUnauthenticatedHero();
        }
    }

    function renderRestrictedBanner(user) {
        if (document.getElementById('sv-restricted-banner')) return;

        const mainContent = document.querySelector('.main-content') || document.querySelector('#main-content') || document.querySelector('.container') || document.body;
        const banner = document.createElement('div');
        banner.id = 'sv-restricted-banner';
        banner.className = 'sv-restricted-banner';
        banner.innerHTML = `
            <div class="sv-restricted-header">
                <span>🔒 Faction Restricted Module</span>
            </div>
            <div class="sv-restricted-body">
                Hello <strong>${user.playerName} [${user.playerId}]</strong>! You are currently connected with <strong>${user.factionName || 'Factionless'} [ID: ${user.factionId || '0'}]</strong>. 
                This tactical module is dedicated to verified faction members. As a visitor, you have unrestricted access to all our public Torn operations tools below!
            </div>
            <div class="sv-restricted-actions">
                <a href="/dashboard.html" class="sv-restricted-btn">📊 Personal Dashboard</a>
                <a href="/travel.html" class="sv-restricted-btn">✈️ Travel Calculator</a>
                <a href="/discord.html#market" class="sv-restricted-btn">🛒 Market &amp; Bazaar Sniper</a>
                <a href="/gamble.html" class="sv-restricted-btn">🎲 Casino Tools</a>
                <a href="/company.html" class="sv-restricted-btn">🏢 Company Tools</a>
                <a href="#" id="sv-banner-switch-btn" class="sv-restricted-btn" style="border-color: rgba(255,107,129,0.5); color: #ff6b81;">🔄 Switch Account / Logout</a>
            </div>
        `;

        if (mainContent.firstChild) {
            mainContent.insertBefore(banner, mainContent.firstChild);
        } else {
            mainContent.appendChild(banner);
        }

        const switchBtn = document.getElementById('sv-banner-switch-btn');
        if (switchBtn) {
            switchBtn.addEventListener('click', (e) => {
                e.preventDefault();
                logout();
            });
        }
    }

    function injectUserBadge(user) {
        // Keep user callsign badge, connection indicator, Settings gear & Logout strictly in top-right header bar
        const staleFooter = document.getElementById('sidebar-user-footer');
        if (staleFooter) staleFooter.remove();

        if (document.getElementById('sv-user-badge')) return;

        // Strictly target topbar-right or header-controls. NEVER inject into .sidebar-header!
        const container = document.querySelector('.topbar-right') || document.querySelector('.header-controls');
        if (!container) {
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', () => injectUserBadge(user), { once: true });
            }
            return;
        }

        const badge = document.createElement('div');
        badge.id = 'sv-user-badge';
        badge.className = 'sv-badge-container';
        const facDisplay = user.factionId && user.factionId !== '0'
            ? `<span class="sv-badge-fac-name">${user.factionName || 'Faction'} [${user.factionId}]</span>`
            : '<span class="sv-badge-fac-none">Factionless</span>';

        badge.innerHTML = `
            <div class="sv-badge-user-info" style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 165px;">
                <div class="sv-badge-name">${user.playerName} [${user.playerId}]</div>
                <div class="sv-badge-fac" style="font-size: 0.68rem;">${facDisplay}</div>
            </div>
            <a href="#" id="sv-logout-link" title="Logout" style="color: #ff6b81; text-decoration: none; font-size: 0.72rem; padding: 3px 8px; border: 1px solid rgba(255,107,129,0.35); border-radius: 4px; transition: all 0.2s; white-space: nowrap; flex-shrink: 0;">Logout</a>
        `;

        container.insertBefore(badge, container.firstChild);

        const logoutLink = document.getElementById('sv-logout-link');
        if (logoutLink) {
            logoutLink.addEventListener('click', (e) => {
                e.preventDefault();
                if (confirm('Log out of FactionOS?')) {
                    logout();
                }
            });
        }
    }

    function injectConnectButton() {
        if (document.getElementById('sv-connect-badge')) return;

        const container = document.querySelector('.topbar-right') || document.querySelector('.header-controls');
        if (!container) {
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', injectConnectButton, { once: true });
            }
            return;
        }

        const btn = document.createElement('div');
        btn.id = 'sv-connect-badge';
        btn.className = 'sv-badge-container';
        btn.style.cursor = 'pointer';
        btn.innerHTML = `
            <div style="display:flex; align-items:center; gap:6px; color:#00cec9; font-weight:700; white-space:nowrap; overflow:hidden;">
                <span>🔑</span> <span class="sv-connect-label">Connect Torn Key</span>
            </div>
            <span style="color:#a4b0be; font-size:0.75rem; flex-shrink:0;">&rarr;</span>
        `;
        btn.addEventListener('click', () => showConnectModal(true));
        container.insertBefore(btn, container.firstChild);
    }

    function showConnectModal(allowClose = true) {
        if (document.getElementById('sv-auth-modal-overlay')) return;

        const overlay = document.createElement('div');
        overlay.id = 'sv-auth-modal-overlay';
        overlay.innerHTML = `
            <div class="sv-auth-card">
                ${allowClose ? '<button class="sv-auth-close-btn" id="sv-modal-close">&times;</button>' : ''}
                <img src="/friday_avatar.jpg" alt="Portal Sentinel" class="sv-auth-avatar" onerror="this.src='/favicon.ico'">
                <div class="sv-auth-title">🕷️ FactionOS</div>
                <div class="sv-auth-subtitle">Connect Your Torn Account</div>
                <p class="sv-auth-desc">
                    Enter your Torn API Key to access personal analytics, market tracking, and tactical modules. 
                    Your API key is saved securely to power real-time warboard, scouting, and faction tools.
                </p>
                <div class="sv-auth-input-group">
                    <label>Torn API Key (Public / Read-Only or Limited)</label>
                    <input type="password" id="sv-modal-key-input" class="sv-auth-input" placeholder="Paste your 16-character Torn API key..." autocomplete="off">
                </div>
                <button id="sv-modal-connect-btn" class="sv-auth-btn">
                    <span>⚡ Connect & Verify Account</span>
                </button>
                <div id="sv-modal-alert" class="sv-auth-alert"></div>
            </div>
        `;
        document.body.appendChild(overlay);

        const closeBtn = document.getElementById('sv-modal-close');
        if (closeBtn) {
            closeBtn.addEventListener('click', () => overlay.remove());
        }

        const input = document.getElementById('sv-modal-key-input');
        if (input) {
            input.value = ''; // Always clean — never pre-fill stored keys
        }
        const submitBtn = document.getElementById('sv-modal-connect-btn');
        const alertBox = document.getElementById('sv-modal-alert');

        async function doConnect() {
            const key = input.value.trim();
            if (!key) {
                alertBox.className = 'sv-auth-alert error';
                alertBox.innerHTML = '⚠️ Please paste a valid Torn API key.';
                return;
            }

            submitBtn.disabled = true;
            submitBtn.innerHTML = '<span>⏳ Authenticating with Torn API...</span>';
            alertBox.className = 'sv-auth-alert';
            alertBox.style.display = 'none';

            try {
                const res = await fetch('/api/auth/connect', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ apiKey: key })
                });
                const data = await res.json();

                if (!res.ok || !data.success) {
                    throw new Error(data.error || 'Authentication failed');
                }

                // Success! Store session token + canonical profile metadata (no raw plaintext key in localStorage)
                localStorage.setItem('sv_session_token', data.sessionToken);
                inMemoryFallbackKey = '';
                scrubLegacyTornKeys();
                persistCanonicalProfile(data.user);
                currentUser = data.user;

                alertBox.className = 'sv-auth-alert success';
                alertBox.innerHTML = `✅ Welcome, <strong>${data.user.playerName}</strong>! Redirecting...`;

                setTimeout(() => {
                    overlay.remove();
                    window.location.reload();
                }, 700);

            } catch(err) {
                alertBox.className = 'sv-auth-alert error';
                alertBox.innerHTML = `⚠️ ${err.message}`;
                submitBtn.disabled = false;
                submitBtn.innerHTML = '<span>⚡ Connect & Verify Account</span>';
            }
        }

        submitBtn.addEventListener('click', doConnect);
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') doConnect(); });
        input.focus();
    }

    async function logout() {
        const token = localStorage.getItem('sv_session_token');
        if (token) {
            try {
                await fetch('/api/auth/logout', {
                    method: 'POST',
                    headers: { 'x-session-token': token }
                });
            } catch(e) {}
        }
        inMemoryFallbackKey = '';
        localStorage.removeItem('sv_session_token');
        localStorage.removeItem('sv_session');
        localStorage.removeItem('sv_user');
        purgeFactionCaches('0');
        localStorage.removeItem('warboard_lastFactionId');
        localStorage.removeItem('warboard_myname');
        localStorage.removeItem('warboard_myPlayerId');
        localStorage.removeItem('warboard_myFactionId');
        localStorage.removeItem('warboard_myFactionName');
        scrubLegacyTornKeys();
        sessionStorage.clear();
        window.currentUser = null;
        window.location.reload();
    }

    // Public API
    window.showConnectModal = showConnectModal;
    window.svAuth = {
        getUser: () => window.getUserProfile(),
        getToken: () => window.getSessionToken(),
        hasAccess: () => window.hasTornAccess(),
        persistProfile: persistCanonicalProfile,
        openModal: () => showConnectModal(true),
        logout
    };
    window.svLogout = logout;

    // Run on DOM ready
    if (document.readyState === 'loading') {
        window.addEventListener('DOMContentLoaded', checkAuth);
    } else {
        checkAuth();
    }
})();
