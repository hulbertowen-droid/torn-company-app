// ==UserScript==
// @name         FactionOS Profile X-Ray — Tale of the Tape
// @namespace    https://faction-os.duckdns.org/
// @version      1.1.0
// @description  Injects a Tale of the Tape threat gauge, RPG playstyle tags, RW gear tier scan, and 6-stat You-vs-Them comparison bars on Torn player profiles.
// @author       FactionOS
// @match        https://www.torn.com/profiles.php*
// @grant        GM_xmlhttpRequest
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// @connect      api.torn.com
// @downloadURL  https://faction-os.duckdns.org/userscripts/factionos-profile-xray.user.js
// @updateURL    https://faction-os.duckdns.org/userscripts/factionos-profile-xray.user.js
// ==/UserScript==

(function () {
    'use strict';

    const PDA_API_KEY = '###PDA-APIKEY###';
    const KEY_STORAGE = 'fos_xray_api_key';
    const COLLAPSE_STORAGE = 'fos_xray_collapsed';
    const SELF_CACHE_KEY = 'fos_xray_self_cache_v1';
    const TARGET_TTL_MS = 10 * 60 * 1000;
    const SELF_TTL_MS = 30 * 60 * 1000;

    function storeGet(k, fallback = '') {
        try {
            if (typeof GM_getValue === 'function') {
                const v = GM_getValue(k, null);
                if (v !== null && v !== undefined) return v;
            }
        } catch (_) {}
        try {
            const v = localStorage.getItem(k);
            return v !== null ? v : fallback;
        } catch (_) {
            return fallback;
        }
    }

    function storeSet(k, v) {
        try { if (typeof GM_setValue === 'function') GM_setValue(k, v); } catch (_) {}
        try { localStorage.setItem(k, String(v)); } catch (_) {}
    }

    function getApiKey() {
        if (PDA_API_KEY && !PDA_API_KEY.startsWith('###')) return PDA_API_KEY.trim();
        return String(storeGet(KEY_STORAGE, '') || '').trim();
    }

    function injectCss(css) {
        try {
            if (typeof GM_addStyle === 'function') {
                GM_addStyle(css);
                return;
            }
        } catch (_) {}
        const st = document.createElement('style');
        st.textContent = css;
        (document.head || document.documentElement).appendChild(st);
    }

    function apiGet(url) {
        return new Promise((resolve, reject) => {
            if (typeof GM_xmlhttpRequest === 'function') {
                GM_xmlhttpRequest({
                    method: 'GET',
                    url,
                    onload: (res) => {
                        try {
                            const data = JSON.parse(res.responseText);
                            if (data && data.error) reject(new Error(data.error.error || `Torn API Error ${data.error.code}`));
                            else resolve(data);
                        } catch (_) {
                            reject(new Error(`Invalid JSON (HTTP ${res.status})`));
                        }
                    },
                    onerror: () => reject(new Error('Network error contacting Torn API'))
                });
                return;
            }
            fetch(url)
                .then((r) => r.json())
                .then((data) => {
                    if (data && data.error) reject(new Error(data.error.error || `Torn API Error ${data.error.code}`));
                    else resolve(data);
                })
                .catch((err) => reject(err));
        });
    }

    function getTargetXid() {
        const params = new URLSearchParams(window.location.search);
        const raw = params.get('XID') || params.get('xid') || '';
        const num = parseInt(raw, 10);
        return Number.isFinite(num) && num > 0 ? num : null;
    }

    function fmtNum(n) {
        const num = Number(n || 0);
        if (num >= 1e12) return `${(num / 1e12).toFixed(2)}T`;
        if (num >= 1e9) return `${(num / 1e9).toFixed(2)}B`;
        if (num >= 1e6) return `${(num / 1e6).toFixed(2)}M`;
        if (num >= 1e3) return `${(num / 1e3).toFixed(1)}K`;
        return num.toLocaleString();
    }

    function fmtMoney(n) {
        return '$' + fmtNum(n);
    }

    function esc(str) {
        return String(str || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    function classifyArchetypes(p) {
        const ps = p.personalstats || {};
        const age = Math.max(1, Number(p.age || 1));
        const attacksWon = Number(ps.attackswon || 0);
        const mugs = Number(ps.moneymugged || 0);
        const mugCount = Number(ps.attackssteal || ps.mugs || 0);
        const travels = Number(ps.traveltimes || 0);
        const xanax = Number(ps.xantaken || 0);
        const refills = Number(ps.refills || 0);
        const networth = Number(ps.networth || 0);
        const bazaarSales = Number(ps.bazaarsales || 0);
        const revives = Number(ps.revives || 0);
        const crimes = Number(ps.criminaloffenses || 0);

        const tags = [];
        if (attacksWon >= 400 || (attacksWon / age) >= 0.6) tags.push({ label: '⚔️ War Fighter', color: '#ef4444' });
        if (mugs >= 50000000 || mugCount >= 150) tags.push({ label: '🥷 Mugger', color: '#f97316' });
        if (travels >= 250 || (travels / age) >= 0.4) tags.push({ label: '✈️ Frequent Flyer', color: '#38bdf8' });
        if ((xanax + refills) >= 200 || ((xanax + refills) / age) >= 0.8) tags.push({ label: '🏋️ Gym Rat', color: '#22c55e' });
        if (networth >= 2000000000 || bazaarSales >= 200) tags.push({ label: '💰 Trader / Whale', color: '#eab308' });
        if (revives >= 150) tags.push({ label: '🩺 Reviver', color: '#ec4899' });
        if (crimes >= 5000) tags.push({ label: '🕵️ Crime Grinder', color: '#a855f7' });
        if (tags.length === 0) tags.push({ label: '🧩 All-Rounder', color: '#94a3b8' });
        return tags.slice(0, 5);
    }

    function computeThreatScore(p) {
        const ps = p.personalstats || {};
        const level = Number(p.level || 1);
        const age = Number(p.age || 1);
        const xan = Number(ps.xantaken || 0);
        const refills = Number(ps.refills || 0);
        const won = Number(ps.attackswon || 0);
        const nw = Number(ps.networth || 0);

        const sLevel = Math.min(18, (level / 100) * 18);
        const sAge = Math.min(12, (Math.log10(age + 1) / 3.7) * 12);
        const sXan = Math.min(28, (Math.log10(xan + 1) / 3.5) * 28);
        const sRef = Math.min(16, (Math.log10(refills + 1) / 3.3) * 16);
        const sWon = Math.min(14, (Math.log10(won + 1) / 3.8) * 14);
        const sNw = Math.min(12, (Math.log10(Math.max(1, nw)) / 11.5) * 12);

        const score = Math.max(1, Math.min(100, Math.round(sLevel + sAge + sXan + sRef + sWon + sNw)));
        let tier = 'ROOKIE';
        let color = '#22c55e';
        if (score >= 80) { tier = 'APEX WHALE'; color = '#ef4444'; }
        else if (score >= 60) { tier = 'HEAVY HITTER'; color = '#f97316'; }
        else if (score >= 40) { tier = 'DANGEROUS'; color = '#f59e0b'; }
        else if (score >= 20) { tier = 'SOLID'; color = '#38bdf8'; }
        return { score, tier, color };
    }

    function scanProfileRwGear() {
        const root = document.querySelector('.user-profile, .profile-wrapper, #profileroot') || document.body;
        const htmlBlob = root ? root.innerHTML : '';
        const nodes = [...document.querySelectorAll('[class*="glow"], [class*="rarity"], [data-rarity], img[src*="/images/items/"]')];
        let hasRed = false;
        let hasOrange = false;
        let hasYellow = false;

        for (const el of nodes) {
            const cls = `${el.className || ''} ${el.getAttribute('data-rarity') || ''} ${el.parentElement?.className || ''}`.toLowerCase();
            const bg = (() => {
                try { return getComputedStyle(el).boxShadow + ' ' + getComputedStyle(el).backgroundImage; } catch (_) { return ''; }
            })().toLowerCase();
            const combined = cls + ' ' + bg;
            if (/\bred\b|rarity-red|glow-red|255,\s*0,\s*0|#e53|#ef4444/.test(combined)) hasRed = true;
            else if (/\borange\b|rarity-orange|glow-orange|255,\s*140|255,\s*165|#f97316/.test(combined)) hasOrange = true;
            else if (/\byellow\b|rarity-yellow|glow-yellow|255,\s*215|255,\s*255,\s*0|#eab308/.test(combined)) hasYellow = true;
        }
        if (!hasRed && /glow-red|rarity-red/i.test(htmlBlob)) hasRed = true;
        if (!hasOrange && /glow-orange|rarity-orange/i.test(htmlBlob)) hasOrange = true;
        if (!hasYellow && /glow-yellow|rarity-yellow/i.test(htmlBlob)) hasYellow = true;

        if (hasRed) return { label: '🔴 Red RW Gear Detected', bg: 'rgba(239,68,68,0.16)', border: 'rgba(239,68,68,0.5)', color: '#f87171' };
        if (hasOrange) return { label: '🟠 Orange RW Gear', bg: 'rgba(249,115,22,0.16)', border: 'rgba(249,115,22,0.5)', color: '#fb923c' };
        if (hasYellow) return { label: '🟡 Yellow RW Gear', bg: 'rgba(234,179,8,0.16)', border: 'rgba(234,179,8,0.5)', color: '#facc15' };
        return { label: 'Standard Gear', bg: 'rgba(148,163,184,0.12)', border: 'rgba(148,163,184,0.35)', color: '#cbd5e1' };
    }

    async function fetchTargetData(xid, apiKey) {
        const cacheKey = `fos_xray_t_${xid}`;
        try {
            const raw = sessionStorage.getItem(cacheKey);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && (Date.now() - parsed.ts) < TARGET_TTL_MS) return parsed.data;
            }
        } catch (_) {}
        const data = await apiGet(`https://api.torn.com/user/${xid}?selections=profile,personalstats&key=${encodeURIComponent(apiKey)}`);
        try { sessionStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), data })); } catch (_) {}
        return data;
    }

    async function fetchSelfData(apiKey) {
        try {
            const raw = localStorage.getItem(SELF_CACHE_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && (Date.now() - parsed.ts) < SELF_TTL_MS) return parsed.data;
            }
        } catch (_) {}
        const data = await apiGet(`https://api.torn.com/user/?selections=profile,personalstats&key=${encodeURIComponent(apiKey)}`);
        try { localStorage.setItem(SELF_CACHE_KEY, JSON.stringify({ ts: Date.now(), data })); } catch (_) {}
        return data;
    }

    injectCss(`
        #fos-xray-root {
            display: block;
            width: 100%;
            box-sizing: border-box;
            clear: both;
            float: none;
            position: relative;
            z-index: 1;
            margin: 10px 0 14px 0;
        }
        #fos-xray-root * { box-sizing: border-box; }
        .fos-xray-card {
            background: linear-gradient(145deg, #0b1220 0%, #111827 100%);
            border: 1px solid rgba(56, 189, 248, 0.35);
            border-radius: 10px;
            padding: 12px 14px;
            color: #e2e8f0;
            font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
            box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45);
        }
        .fos-xray-head {
            display: flex; align-items: center; justify-content: space-between;
            gap: 8px; flex-wrap: wrap;
        }
        .fos-xray-title {
            display: flex; align-items: center; gap: 8px;
            font-weight: 800; font-size: 13px; color: #38bdf8; letter-spacing: 0.3px;
        }
        .fos-xray-actions {
            display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
        }
        .fos-xray-btn {
            padding: 4px 10px; border-radius: 6px; font-size: 11px; font-weight: 700;
            border: 1px solid rgba(148,163,184,0.3); background: rgba(15,23,42,0.85);
            color: #e2e8f0; cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; gap: 4px;
        }
        .fos-xray-btn:hover { border-color: #38bdf8; color: #38bdf8; }
        .fos-xray-btn-atk {
            background: rgba(239,68,68,0.18); border-color: rgba(239,68,68,0.5); color: #fca5a5;
        }
        .fos-xray-btn-atk:hover { background: rgba(239,68,68,0.3); color: #fff; }
        .fos-xray-body { margin-top: 10px; }
        .fos-xray-pills { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
        .fos-xray-pill {
            font-size: 11px; font-weight: 700; padding: 3px 8px; border-radius: 999px;
            border: 1px solid rgba(148,163,184,0.3); background: rgba(15,23,42,0.7);
        }
        .fos-xray-threat-row {
            display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
            padding: 8px 10px; border-radius: 8px; background: rgba(15,23,42,0.7);
            border: 1px solid rgba(51,65,85,0.7); margin-bottom: 10px;
        }
        .fos-xray-meter {
            flex: 1; min-width: 140px; height: 8px; background: #1e293b; border-radius: 999px; overflow: hidden;
        }
        .fos-xray-meter-fill { height: 100%; border-radius: 999px; transition: width 0.35s ease; }
        .fos-xray-tape-grid {
            display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 8px;
        }
        .fos-xray-tape-item {
            background: rgba(15,23,42,0.65); border: 1px solid rgba(51,65,85,0.65);
            border-radius: 7px; padding: 7px 9px;
        }
        .fos-xray-tape-top {
            display: flex; justify-content: space-between; font-size: 11px; margin-bottom: 4px;
            color: #94a3b8; font-weight: 600;
        }
        .fos-xray-tape-vals {
            display: flex; justify-content: space-between; font-size: 11px; font-weight: 800;
            font-family: ui-monospace, monospace; margin-bottom: 4px;
        }
        .fos-xray-tape-bar {
            height: 5px; background: #1e293b; border-radius: 999px; overflow: hidden; display: flex;
        }
    `);

    function findMountTarget() {
        const profileContainer = document.querySelector('.user-profile, .profile-wrapper, #profileroot');
        if (profileContainer && profileContainer.parentNode && !profileContainer.closest('.content-title')) {
            return { mode: 'before', node: profileContainer };
        }
        const titleBar = document.querySelector('.content-wrapper > .content-title.m-bottom10, .content-wrapper > .content-title');
        if (titleBar && titleBar.parentNode) {
            return { mode: 'after', node: titleBar };
        }
        return null;
    }

    function waitForProfileMount() {
        return new Promise((resolve) => {
            const immediate = findMountTarget();
            if (immediate) { resolve(immediate); return; }
            const obs = new MutationObserver(() => {
                const found = findMountTarget();
                if (found) {
                    obs.disconnect();
                    resolve(found);
                }
            });
            obs.observe(document.documentElement, { childList: true, subtree: true });
            setTimeout(() => {
                obs.disconnect();
                resolve(findMountTarget());
            }, 8000);
        });
    }

    function ensureRoot(mount) {
        let root = document.getElementById('fos-xray-root');
        if (root) return root;
        root = document.createElement('div');
        root.id = 'fos-xray-root';
        if (mount && mount.mode === 'before' && mount.node.parentNode) {
            mount.node.parentNode.insertBefore(root, mount.node);
        } else if (mount && mount.mode === 'after' && mount.node.parentNode) {
            mount.node.parentNode.insertBefore(root, mount.node.nextSibling);
        } else {
            const wrapper = document.querySelector('.content-wrapper') || document.body;
            wrapper.prepend(root);
        }
        return root;
    }

    async function render() {
        const xid = getTargetXid();
        if (!xid) return;
        const mount = await waitForProfileMount();
        const root = ensureRoot(mount);
        let collapsed = storeGet(COLLAPSE_STORAGE, '0') === '1';
        const apiKey = getApiKey();

        const renderHeader = (bodyHtml) => {
            root.innerHTML = `
                <section class="fos-xray-card">
                    <div class="fos-xray-head">
                        <div class="fos-xray-title">
                            <span>⚡ FACTIONOS PROFILE X-RAY</span>
                            <span style="font-size:11px;color:#64748b;font-weight:600;">[${xid}]</span>
                        </div>
                        <div class="fos-xray-actions">
                            <a href="https://www.torn.com/loader.php?sid=attack&user2ID=${xid}" class="fos-xray-btn fos-xray-btn-atk">⚔️ Attack</a>
                            <button type="button" class="fos-xray-btn" id="fos-xray-key-btn">⚙️ Set Public API Key</button>
                            <button type="button" class="fos-xray-btn" id="fos-xray-toggle-btn">${collapsed ? 'Expand' : 'Collapse'}</button>
                        </div>
                    </div>
                    <div class="fos-xray-body" id="fos-xray-body" style="display:${collapsed ? 'none' : 'block'};">
                        ${bodyHtml}
                    </div>
                </section>
            `;
            document.getElementById('fos-xray-toggle-btn').addEventListener('click', () => {
                collapsed = !collapsed;
                storeSet(COLLAPSE_STORAGE, collapsed ? '1' : '0');
                document.getElementById('fos-xray-body').style.display = collapsed ? 'none' : 'block';
                document.getElementById('fos-xray-toggle-btn').textContent = collapsed ? 'Expand' : 'Collapse';
            });
            document.getElementById('fos-xray-key-btn').addEventListener('click', () => {
                const cur = getApiKey();
                const next = window.prompt('Enter your Torn Public API Key (used only for api.torn.com):', cur);
                if (next !== null) {
                    storeSet(KEY_STORAGE, next.trim());
                    render();
                }
            });
        };

        if (!apiKey) {
            renderHeader(`<div style="font-size:12px;color:#94a3b8;">Click <strong>⚙️ Set Public API Key</strong> above to load Tale of the Tape stats & Threat Gauge (works with Public-access Torn API keys).</div>`);
            return;
        }

        renderHeader(`<div style="font-size:12px;color:#94a3b8;">Scanning Torn profile & Tale of the Tape...</div>`);

        try {
            const [target, self] = await Promise.all([
                fetchTargetData(xid, apiKey),
                fetchSelfData(apiKey).catch(() => null)
            ]);

            const archetypes = classifyArchetypes(target);
            const threat = computeThreatScore(target);
            const gear = scanProfileRwGear();

            const tp = target.personalstats || {};
            const sp = self?.personalstats || {};
            const rows = [
                { label: 'Level', you: Number(self?.level || 0), them: Number(target.level || 0), fmt: (v) => String(v) },
                { label: 'Xanax Taken', you: Number(sp.xantaken || 0), them: Number(tp.xantaken || 0), fmt: fmtNum },
                { label: 'Energy Refills', you: Number(sp.refills || 0), them: Number(tp.refills || 0), fmt: fmtNum },
                { label: 'Attacks Won', you: Number(sp.attackswon || 0), them: Number(tp.attackswon || 0), fmt: fmtNum },
                { label: 'Networth', you: Number(sp.networth || 0), them: Number(tp.networth || 0), fmt: fmtMoney },
                { label: 'Account Age', you: Number(self?.age || 0), them: Number(target.age || 0), fmt: (v) => `${fmtNum(v)}d` }
            ];

            const tapeHtml = rows.map((r) => {
                const total = Math.max(1, r.you + r.them);
                const youPct = self ? Math.round((r.you / total) * 100) : 50;
                const lead = self ? r.you >= r.them : true;
                const fillColor = lead ? '#22c55e' : '#ef4444';
                return `
                    <div class="fos-xray-tape-item">
                        <div class="fos-xray-tape-top"><span>${r.label}</span><span>${self ? (lead ? 'YOU LEAD' : 'TARGET LEADS') : 'TARGET'}</span></div>
                        <div class="fos-xray-tape-vals">
                            <span style="color:${lead ? '#4ade80' : '#94a3b8'};">You: ${self ? r.fmt(r.you) : '—'}</span>
                            <span style="color:${!lead ? '#f87171' : '#e2e8f0'};">Them: ${r.fmt(r.them)}</span>
                        </div>
                        <div class="fos-xray-tape-bar">
                            <div style="width:${youPct}%;background:${fillColor};"></div>
                            <div style="width:${100 - youPct}%;background:#334155;"></div>
                        </div>
                    </div>
                `;
            }).join('');

            const pillsHtml = archetypes.map((t) => `<span class="fos-xray-pill" style="color:${t.color};border-color:${t.color}55;">${esc(t.label)}</span>`).join('') +
                `<span class="fos-xray-pill" style="background:${gear.bg};border-color:${gear.border};color:${gear.color};">${esc(gear.label)}</span>`;

            renderHeader(`
                <div class="fos-xray-pills">${pillsHtml}</div>
                <div class="fos-xray-threat-row">
                    <div style="font-size:12px;font-weight:800;color:${threat.color};min-width:155px;">
                        THREAT: ${threat.score}/100 · ${threat.tier}
                    </div>
                    <div class="fos-xray-meter">
                        <div class="fos-xray-meter-fill" style="width:${threat.score}%;background:${threat.color};"></div>
                    </div>
                </div>
                <div class="fos-xray-tape-grid">${tapeHtml}</div>
            `);
        } catch (err) {
            renderHeader(`<div style="font-size:12px;color:#f87171;">X-Ray Error: ${esc(err.message)}</div>`);
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', render);
    } else {
        render();
    }
})();
