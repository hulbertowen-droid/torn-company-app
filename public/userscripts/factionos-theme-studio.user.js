// ==UserScript==
// @name         FactionOS Theme Studio — Live Torn Skin Engine
// @namespace    https://faction-os.duckdns.org/
// @version      1.0.0
// @description  Instant live Torn City UI theme engine (Stark HUD, Comic Glitch, Midnight OLED, Synthwave Outrun, Vanilla Off) with animated neon bars and custom accent picker. Zero API calls.
// @author       FactionOS
// @match        https://www.torn.com/*
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// @downloadURL  https://faction-os.duckdns.org/userscripts/factionos-theme-studio.user.js
// @updateURL    https://faction-os.duckdns.org/userscripts/factionos-theme-studio.user.js
// ==/UserScript==

(function () {
    'use strict';

    const STATE_KEY = 'fos_theme_studio_v1';
    const THEMES = {
        stark: {
            label: 'Stark HUD',
            bg: '#060d18',
            surface: '#0c1729',
            surfaceAlt: '#112038',
            text: '#e2e8f0',
            muted: '#94a3b8',
            accent: '#00e5ff',
            accent2: '#f59e0b',
            border: 'rgba(0, 229, 255, 0.35)',
            shadow: '0 0 18px rgba(0, 229, 255, 0.14)',
            extra: ''
        },
        glitch: {
            label: 'Comic Glitch (Spider-Verse)',
            bg: '#09090f',
            surface: '#12121d',
            surfaceAlt: '#191928',
            text: '#f8fafc',
            muted: '#a1a1aa',
            accent: '#00f0ff',
            accent2: '#ff003c',
            border: 'rgba(0, 240, 255, 0.45)',
            shadow: '-2px 2px 0 #ff003c, 2px -2px 0 #00f0ff',
            extra: ''
        },
        oled: {
            label: 'Pure Midnight OLED',
            bg: '#000000',
            surface: '#0d0d0d',
            surfaceAlt: '#141414',
            text: '#f1f5f9',
            muted: '#94a3b8',
            accent: '#10b981',
            accent2: '#334155',
            border: 'rgba(16, 185, 129, 0.28)',
            shadow: 'none',
            extra: ''
        },
        synthwave: {
            label: 'Synthwave Outrun',
            bg: '#0d061a',
            surface: '#160b2b',
            surfaceAlt: '#211040',
            text: '#fdf2f8',
            muted: '#c4b5fd',
            accent: '#ff2a85',
            accent2: '#00f5d4',
            border: 'rgba(255, 42, 133, 0.42)',
            shadow: '0 0 18px rgba(255, 42, 133, 0.2)',
            extra: ''
        },
        off: {
            label: 'Vanilla Torn (Off)'
        }
    };

    function loadState() {
        const def = { theme: 'off', neonBars: false, customAccent: '', compact: false };
        try {
            if (typeof GM_getValue === 'function') {
                const raw = GM_getValue(STATE_KEY, '');
                if (raw) return { ...def, ...JSON.parse(raw) };
            }
        } catch (_) {}
        try {
            const raw = localStorage.getItem(STATE_KEY);
            if (raw) return { ...def, ...JSON.parse(raw) };
        } catch (_) {}
        return def;
    }

    function saveState(st) {
        const str = JSON.stringify(st);
        try { if (typeof GM_setValue === 'function') GM_setValue(STATE_KEY, str); } catch (_) {}
        try { localStorage.setItem(STATE_KEY, str); } catch (_) {}
    }

    function addDockStyle(css) {
        try {
            if (typeof GM_addStyle === 'function') {
                GM_addStyle(css);
                return;
            }
        } catch (_) {}
        const s = document.createElement('style');
        s.textContent = css;
        (document.head || document.documentElement).appendChild(s);
    }

    addDockStyle(`
        #fos-ts-dock {
            position: fixed; left: 14px; bottom: 54px; z-index: 99998;
            font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
        }
        #fos-ts-toggle {
            width: 40px; height: 40px; border-radius: 999px; border: 1px solid rgba(56,189,248,0.5);
            background: #0f172a; color: #f8fafc; font-size: 18px; cursor: pointer;
            box-shadow: 0 8px 24px rgba(0,0,0,0.45); display: flex; align-items: center; justify-content: center;
        }
        #fos-ts-drawer {
            display: none; position: absolute; left: 0; bottom: 48px; width: 270px;
            background: #0b1220; color: #e2e8f0; border: 1px solid #334155;
            border-radius: 12px; padding: 12px; box-shadow: 0 14px 36px rgba(0,0,0,0.6);
            font-size: 12px;
        }
        #fos-ts-drawer.open { display: block; }
        .fos-ts-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
        .fos-ts-theme-btn {
            width: 100%; text-align: left; padding: 6px 9px; margin-bottom: 5px;
            border-radius: 7px; border: 1px solid #334155; background: #111827; color: #e2e8f0;
            cursor: pointer; font-weight: 600; font-size: 12px;
        }
        .fos-ts-theme-btn.active { border-color: #38bdf8; background: rgba(56,189,248,0.16); color: #38bdf8; }
        @keyframes fosNeonPulse {
            0% { filter: brightness(1) drop-shadow(0 0 2px currentColor); }
            50% { filter: brightness(1.22) drop-shadow(0 0 7px currentColor); }
            100% { filter: brightness(1) drop-shadow(0 0 2px currentColor); }
        }
    `);

    function buildThemeCss(st) {
        if (!st.theme || st.theme === 'off' || !THEMES[st.theme]) {
            let offCss = '';
            if (st.neonBars) {
                offCss += `
                    [class*="bar-"] [class*="progress"], [class*="energy"] [class*="bar"],
                    [class*="nerve"] [class*="bar"], [class*="happy"] [class*="bar"], [class*="life"] [class*="bar"] {
                        animation: fosNeonPulse 2.2s ease-in-out infinite !important;
                    }
                `;
            }
            return offCss;
        }
        const t = THEMES[st.theme];
        const accent = st.customAccent || t.accent;
        const compactCss = st.compact ? `
            .content-wrapper .cont-gray, .content-wrapper .info-msg-cont, .content-wrapper .title-black {
                padding-top: 6px !important; padding-bottom: 6px !important;
            }
        ` : '';
        const neonCss = st.neonBars ? `
            [class*="bar-"] [class*="progress"], [class*="energy"] [class*="bar"],
            [class*="nerve"] [class*="bar"], [class*="happy"] [class*="bar"], [class*="life"] [class*="bar"] {
                animation: fosNeonPulse 2.2s ease-in-out infinite !important;
                box-shadow: 0 0 10px ${accent}66 !important;
            }
        ` : '';

        return `
            body, #body, .d .main-wrap, .content-wrapper {
                background-color: ${t.bg} !important;
                color: ${t.text} !important;
            }
            .d .header-wrapper-top, .d .header-wrapper-bottom, #sidebar, #sidebarroot,
            .content-wrapper .cont-gray, .content-wrapper .bg-gray, .content-wrapper .info-msg-cont,
            .content-wrapper .profile-wrapper .profile-container {
                background: ${t.surface} !important;
                color: ${t.text} !important;
                border-color: ${t.border} !important;
            }
            .content-wrapper .title-black, .content-wrapper .title-gray, .d .title-black {
                background: ${t.surfaceAlt} !important;
                color: ${accent} !important;
                border-bottom: 1px solid ${t.border} !important;
                box-shadow: ${t.shadow} !important;
            }
            .content-wrapper a:not(.torn-btn), #sidebar a {
                color: ${accent} !important;
            }
            .content-wrapper .cont-gray, .content-wrapper .profile-wrapper > div {
                box-shadow: ${t.shadow} !important;
            }
            .content-wrapper canvas, #attack canvas, .leaflet-container, .leaflet-container * {
                box-shadow: none !important;
                background-color: initial;
            }
            ${compactCss}
            ${neonCss}
        `;
    }

    let styleEl = null;
    function applyTheme(st) {
        const css = buildThemeCss(st);
        if (!css.trim()) {
            if (styleEl && styleEl.parentNode) styleEl.parentNode.removeChild(styleEl);
            styleEl = null;
            return;
        }
        if (!styleEl) {
            styleEl = document.createElement('style');
            styleEl.id = 'fos-theme-studio-style';
            (document.head || document.documentElement).appendChild(styleEl);
        }
        styleEl.textContent = css;
    }

    function mountDock() {
        if (document.getElementById('fos-ts-dock')) return;
        let state = loadState();
        applyTheme(state);

        const dock = document.createElement('div');
        dock.id = 'fos-ts-dock';
        const themeBtns = Object.entries(THEMES).map(([id, info]) =>
            `<button type="button" class="fos-ts-theme-btn ${state.theme === id ? 'active' : ''}" data-theme="${id}">${info.label}</button>`
        ).join('');

        dock.innerHTML = `
            <div id="fos-ts-drawer">
                <div style="font-weight:800;font-size:13px;color:#38bdf8;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;">
                    <span>🎨 Theme Studio</span>
                    <button type="button" id="fos-ts-close" style="background:none;border:none;color:#94a3b8;cursor:pointer;font-size:13px;">✕</button>
                </div>
                <div style="margin-bottom:8px;">${themeBtns}</div>
                <div class="fos-ts-row">
                    <label for="fos-ts-neon" style="cursor:pointer;">Neon Resource Bars</label>
                    <input type="checkbox" id="fos-ts-neon" ${state.neonBars ? 'checked' : ''}>
                </div>
                <div class="fos-ts-row">
                    <label for="fos-ts-compact" style="cursor:pointer;">Compact / Clean UI</label>
                    <input type="checkbox" id="fos-ts-compact" ${state.compact ? 'checked' : ''}>
                </div>
                <div class="fos-ts-row" style="margin-bottom:0;">
                    <span>Custom Accent</span>
                    <div style="display:flex;gap:6px;align-items:center;">
                        <input type="color" id="fos-ts-color" value="${state.customAccent || '#00e5ff'}" style="width:28px;height:22px;padding:0;border:none;background:none;cursor:pointer;">
                        <button type="button" id="fos-ts-reset-color" style="padding:2px 6px;border-radius:4px;border:1px solid #334155;background:#111827;color:#cbd5e1;font-size:11px;cursor:pointer;">Reset</button>
                    </div>
                </div>
            </div>
            <button type="button" id="fos-ts-toggle" title="FactionOS Theme Studio">🎨</button>
        `;
        document.body.appendChild(dock);

        const drawer = document.getElementById('fos-ts-drawer');
        document.getElementById('fos-ts-toggle').addEventListener('click', () => drawer.classList.toggle('open'));
        document.getElementById('fos-ts-close').addEventListener('click', () => drawer.classList.remove('open'));

        dock.querySelectorAll('.fos-ts-theme-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.theme = btn.dataset.theme;
                saveState(state);
                applyTheme(state);
                dock.querySelectorAll('.fos-ts-theme-btn').forEach((b) => b.classList.toggle('active', b === btn));
            });
        });

        document.getElementById('fos-ts-neon').addEventListener('change', (e) => {
            state.neonBars = e.target.checked;
            saveState(state);
            applyTheme(state);
        });

        document.getElementById('fos-ts-compact').addEventListener('change', (e) => {
            state.compact = e.target.checked;
            saveState(state);
            applyTheme(state);
        });

        document.getElementById('fos-ts-color').addEventListener('input', (e) => {
            state.customAccent = e.target.value;
            saveState(state);
            applyTheme(state);
        });

        document.getElementById('fos-ts-reset-color').addEventListener('click', () => {
            state.customAccent = '';
            saveState(state);
            applyTheme(state);
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', mountDock);
    } else {
        mountDock();
    }
})();
