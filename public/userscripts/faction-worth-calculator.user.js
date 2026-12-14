// ==UserScript==
// @name         FactionOS Faction Worth Calculator
// @namespace    https://faction-os.duckdns.org/
// @version      1.2.1
// @description  Estimates how much a Torn faction is worth to buy or sell based on respect, member capacity, and shell value. Built for both Desktop Tampermonkey and Mobile TornPDA.
// @author       FactionOS
// @match        https://www.torn.com/factions.php*
// @grant        GM_xmlhttpRequest
// @connect      api.torn.com
// @updateURL    https://faction-os.duckdns.org/userscripts/faction-worth-calculator.user.js
// @downloadURL  https://faction-os.duckdns.org/userscripts/faction-worth-calculator.user.js
// ==/UserScript==

(function () {
    'use strict';

    const PDA_KEY = '###PDA-APIKEY###';
    const STORAGE_KEY = 'factionos_fwc_apikey';
    const RESPECT_VALUE_TIERS = [
        { min: 5000000, perRespect: 9500 },
        { min: 2000000, perRespect: 8000 },
        { min: 1000000, perRespect: 6500 },
        { min: 500000,  perRespect: 5000 },
        { min: 100000,  perRespect: 3500 },
        { min: 0,       perRespect: 2200 }
    ];

    function getApiKey() {
        if (PDA_KEY && !PDA_KEY.includes('PDA-APIKEY') && PDA_KEY.length >= 16) return PDA_KEY;
        return (localStorage.getItem(STORAGE_KEY) || '').trim();
    }

    function getFactionIdFromPage() {
        const params = new URLSearchParams(window.location.search);
        return params.get('ID') || params.get('id') || '';
    }

    function fmtMoney(n) {
        const v = Number(n) || 0;
        if (v >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
        if (v >= 1e6) return '$' + (v / 1e6).toFixed(2) + 'M';
        return '$' + Math.round(v).toLocaleString();
    }

    function estimateWorth(fac) {
        const respect = Number(fac.respect || 0);
        const tier = RESPECT_VALUE_TIERS.find(t => respect >= t.min) || RESPECT_VALUE_TIERS[RESPECT_VALUE_TIERS.length - 1];
        const respectVal = respect * tier.perRespect;
        const capacity = Number(fac.capacity || Object.keys(fac.members || {}).length || 0);
        const capBonus = capacity * 2500000;
        const low = Math.round((respectVal + capBonus) * 0.85);
        const high = Math.round((respectVal + capBonus) * 1.15);
        return { respect, perRespect: tier.perRespect, capacity, low, high, mid: Math.round((low + high) / 2) };
    }

    function injectWidget() {
        if (document.getElementById('fos-worth-box')) return;
        const target = document.querySelector('.faction-info-wrap, .content-wrapper, #faction-info, .faction-title');
        if (!target) return;

        const box = document.createElement('div');
        box.id = 'fos-worth-box';
        box.style.cssText = 'margin:10px 0;padding:12px 14px;border-radius:8px;background:#111827;border:1px solid #334155;color:#e2e8f0;font-family:Inter,Arial,sans-serif;font-size:13px;';
        box.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                <strong style="color:#38bdf8;">FactionOS Worth Estimator</strong>
                <button id="fos-worth-calc-btn" style="padding:5px 10px;border-radius:6px;border:1px solid #38bdf8;background:rgba(56,189,248,0.15);color:#38bdf8;font-weight:700;cursor:pointer;">Calculate Faction Worth</button>
            </div>
            <div id="fos-worth-out" style="margin-top:8px;color:#94a3b8;font-size:12px;">Click to estimate buyout value from live respect &amp; capacity.</div>
        `;
        target.parentNode.insertBefore(box, target);

        document.getElementById('fos-worth-calc-btn').addEventListener('click', async () => {
            let key = getApiKey();
            if (!key) {
                key = (prompt('Enter a Public/Limited Torn API Key (saved locally):') || '').trim();
                if (!key) return;
                localStorage.setItem(STORAGE_KEY, key);
            }
            const out = document.getElementById('fos-worth-out');
            out.textContent = 'Fetching faction telemetry...';
            const fid = getFactionIdFromPage();
            const url = `https://api.torn.com/faction/${encodeURIComponent(fid)}?selections=basic&key=${encodeURIComponent(key)}`;
            try {
                const data = await new Promise((resolve, reject) => {
                    if (typeof GM_xmlhttpRequest === 'function') {
                        GM_xmlhttpRequest({
                            method: 'GET',
                            url,
                            onload: (r) => { try { resolve(JSON.parse(r.responseText)); } catch (e) { reject(e); } },
                            onerror: () => reject(new Error('Network error'))
                        });
                    } else {
                        fetch(url).then(r => r.json()).then(resolve).catch(reject);
                    }
                });
                if (data.error) { out.textContent = 'Torn API Error: ' + data.error.error; return; }
                const est = estimateWorth(data);
                out.innerHTML = `<strong style="color:#10b981;font-size:14px;">Est. Worth: ${fmtMoney(est.low)} – ${fmtMoney(est.high)}</strong> (Mid: ${fmtMoney(est.mid)})<br>` +
                    `Respect: ${est.respect.toLocaleString()} (~${fmtMoney(est.perRespect)}/respect) · Capacity: ${est.capacity} slots`;
            } catch (e) {
                out.textContent = 'Request failed: ' + e.message;
            }
        });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', injectWidget);
    else injectWidget();
})();
