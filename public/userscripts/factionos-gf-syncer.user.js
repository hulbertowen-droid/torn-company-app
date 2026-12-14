// ==UserScript==
// @name         FactionOS Catalog Syncer
// @namespace    https://faction-os.duckdns.org/
// @version      1.1.0
// @description  Adds a 1-click button on Greasy Fork's Torn page to sync all Torn City userscripts directly into FactionOS.
// @author       FactionOS
// @match        https://greasyfork.org/en/scripts/by-site/torn.com*
// @grant        GM_xmlhttpRequest
// @connect      faction-os.duckdns.org
// @downloadURL  https://faction-os.duckdns.org/userscripts/factionos-gf-syncer.user.js
// @updateURL    https://faction-os.duckdns.org/userscripts/factionos-gf-syncer.user.js
// ==/UserScript==

(function () {
    'use strict';

    const INGEST_URL = 'https://faction-os.duckdns.org/api/scripts/ingest-batch';
    const SYNC_TOKEN = 'factionos-gf-sync-v1';
    const DELAY_MS = 1200;
    const BACKOFFS_SEC = [5, 15, 30, 45];
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

    function postBatch(scripts) {
        return new Promise((resolve, reject) => {
            GM_xmlhttpRequest({
                method: 'POST',
                url: INGEST_URL,
                headers: {
                    'Content-Type': 'application/json',
                    'X-Sync-Token': SYNC_TOKEN
                },
                data: JSON.stringify({ scripts }),
                onload: (res) => {
                    if (res.status >= 200 && res.status < 300) {
                        try { resolve(JSON.parse(res.responseText)); } catch (_) { resolve({ ok: true }); }
                    } else {
                        const snippet = String(res.responseText || '').slice(0, 140);
                        reject(new Error(`Ingest HTTP ${res.status}${snippet ? ': ' + snippet : ''}`));
                    }
                },
                onerror: (err) => {
                    reject(new Error(`Ingest network error${err && err.error ? ': ' + err.error : ''}`));
                }
            });
        });
    }

    const wrap = document.createElement('div');
    wrap.style.cssText = [
        'position:fixed', 'right:18px', 'bottom:18px', 'z-index:99999',
        'background:#0f172a', 'color:#f8fafc', 'border:1px solid #334155',
        'border-radius:12px', 'padding:12px 14px', 'box-shadow:0 12px 32px rgba(0,0,0,0.45)',
        'font-family:system-ui,-apple-system,sans-serif', 'width:320px', 'font-size:13px'
    ].join(';');

    wrap.innerHTML = `
        <div style="font-weight:800;margin-bottom:6px;display:flex;align-items:center;justify-content:space-between;">
            <span>FactionOS Catalog Syncer</span>
            <span id="fos-gf-badge" style="font-size:11px;color:#38bdf8;">Ready</span>
        </div>
        <div id="fos-gf-status" style="font-size:12px;color:#94a3b8;margin-bottom:8px;word-break:break-word;">Click below to sync all Torn scripts to FactionOS.</div>
        <div style="height:6px;background:#1e293b;border-radius:999px;overflow:hidden;margin-bottom:10px;">
            <div id="fos-gf-bar" style="height:100%;width:0%;background:#38bdf8;transition:width 0.25s;"></div>
        </div>
        <button id="fos-gf-btn" type="button" style="width:100%;padding:8px 12px;border-radius:8px;border:none;background:#2563eb;color:#fff;font-weight:700;cursor:pointer;font-size:13px;">
            ⚡ Sync ALL Torn Scripts → FactionOS
        </button>
    `;
    document.body.appendChild(wrap);

    const btn = document.getElementById('fos-gf-btn');
    const statusEl = document.getElementById('fos-gf-status');
    const badgeEl = document.getElementById('fos-gf-badge');
    const barEl = document.getElementById('fos-gf-bar');

    async function fetchGreasyForkWithRetry(url, page) {
        for (let attempt = 0; attempt <= 4; attempt++) {
            const res = await fetch(url, { credentials: 'same-origin' });
            if (res.ok) return res;
            if (res.status === 429 || res.status === 503) {
                if (attempt >= 4) throw new Error(`Greasy Fork HTTP ${res.status} on page ${page} after retries`);
                const ra = parseInt(res.headers.get('Retry-After') || '', 10);
                const waitSec = (!Number.isNaN(ra) && ra > 0) ? Math.min(ra, 60) : BACKOFFS_SEC[Math.min(attempt, BACKOFFS_SEC.length - 1)];
                badgeEl.textContent = 'Rate Limited';
                badgeEl.style.color = '#fbbf24';
                statusEl.textContent = `Rate limited — waiting ${waitSec}s before retrying page ${page}...`;
                await sleep(waitSec * 1000);
                badgeEl.textContent = 'Running';
                badgeEl.style.color = '#38bdf8';
                continue;
            }
            throw new Error(`Greasy Fork HTTP ${res.status} on page ${page}`);
        }
        throw new Error(`Greasy Fork failed on page ${page}`);
    }

    let running = false;
    btn.addEventListener('click', async () => {
        if (running) return;
        running = true;
        btn.disabled = true;
        btn.textContent = 'Syncing...';
        badgeEl.textContent = 'Running';
        badgeEl.style.color = '#38bdf8';
        barEl.style.background = '#38bdf8';

        let totalSent = 0;
        let lastServerTotal = 0;
        const passes = [
            {
                label: 'by-site/torn.com',
                maxPages: 60,
                url: (p) => `/en/scripts/by-site/torn.com.json?filter_locale=0&sort=updated&page=${p}`,
                filterTorn: false
            },
            {
                label: 'search q=torn',
                maxPages: 20,
                url: (p) => `/en/scripts.json?q=torn&filter_locale=0&page=${p}`,
                filterTorn: true
            }
        ];

        try {
            for (let pi = 0; pi < passes.length; pi++) {
                const pass = passes[pi];
                for (let page = 1; page <= pass.maxPages; page++) {
                    statusEl.textContent = `Fetching ${pass.label} · Page ${page} · ${totalSent} synced...`;
                    const pct = Math.min(95, Math.round(((pi * 20 + page) / 40) * 100));
                    barEl.style.width = `${pct}%`;

                    const res = await fetchGreasyForkWithRetry(pass.url(page), page);
                    const arr = await res.json();
                    if (!Array.isArray(arr) || arr.length === 0) break;

                    const filtered = pass.filterTorn
                        ? arr.filter((x) => /torn/i.test(`${x.name || ''} ${x.description || ''} ${(x.script_applies_to || []).map((a) => a.name).join(' ')}`))
                        : arr;

                    if (filtered.length > 0) {
                        const out = await postBatch(filtered);
                        totalSent += filtered.length;
                        lastServerTotal = out.total_indexed || lastServerTotal;
                        statusEl.textContent = `Page ${page} · ${totalSent} scripts synced to FactionOS (DB: ${lastServerTotal})`;
                    }
                    await sleep(DELAY_MS);
                }
            }
            barEl.style.width = '100%';
            barEl.style.background = '#22c55e';
            badgeEl.textContent = 'Done';
            badgeEl.style.color = '#22c55e';
            statusEl.textContent = `Synced ${totalSent} scripts! FactionOS DB total: ${lastServerTotal}.`;
            btn.textContent = '✓ Sync Complete';
        } catch (err) {
            badgeEl.textContent = 'Error';
            badgeEl.style.color = '#ef4444';
            statusEl.textContent = `Stopped: ${err.message}`;
            btn.textContent = 'Retry Sync';
        } finally {
            running = false;
            btn.disabled = false;
        }
    });
})();
