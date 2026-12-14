// ==UserScript==
// @name         FactionOS Catalog Syncer
// @namespace    https://faction-os.duckdns.org/
// @version      1.2.0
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
    const SCRIPTS_HUB_URL = 'https://faction-os.duckdns.org/scripts.html';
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
                    const snippet = String(res.responseText || '').slice(0, 120);
                    if (res.status < 200 || res.status >= 300) {
                        reject(new Error(`HTTP ${res.status}${snippet ? ': ' + snippet : ''}`));
                        return;
                    }
                    let data;
                    try {
                        data = JSON.parse(res.responseText);
                    } catch (_) {
                        reject(new Error(`Invalid JSON (HTTP ${res.status}): ${snippet}`));
                        return;
                    }
                    if (!data || data.ok !== true) {
                        reject(new Error(`Ingest rejected (HTTP ${res.status}): ${snippet}`));
                        return;
                    }
                    resolve(data);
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
        'font-family:system-ui,-apple-system,sans-serif', 'width:340px', 'font-size:13px'
    ].join(';');

    wrap.innerHTML = `
        <div style="font-weight:800;margin-bottom:6px;display:flex;align-items:center;justify-content:space-between;">
            <span>FactionOS Catalog Syncer</span>
            <span id="fos-gf-badge" style="font-size:11px;color:#38bdf8;">Ready</span>
        </div>
        <div id="fos-gf-status" style="font-size:12px;color:#94a3b8;margin-bottom:6px;word-break:break-word;">Click below to sync all Torn scripts to FactionOS.</div>
        <div id="fos-gf-stats" style="font-size:11px;color:#cbd5e1;font-family:ui-monospace,monospace;margin-bottom:8px;">Fetched from GF: 0 · Added: +0 · Updated: 0 · Skipped: 0 · FactionOS GF Total: —</div>
        <div style="height:6px;background:#1e293b;border-radius:999px;overflow:hidden;margin-bottom:10px;">
            <div id="fos-gf-bar" style="height:100%;width:0%;background:#38bdf8;transition:width 0.25s;"></div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;">
            <button id="fos-gf-btn" type="button" style="flex:1;padding:8px 12px;border-radius:8px;border:none;background:#2563eb;color:#fff;font-weight:700;cursor:pointer;font-size:13px;">
                ⚡ Sync ALL Torn Scripts → FactionOS
            </button>
            <button id="fos-gf-resync" type="button" style="display:none;padding:8px 10px;border-radius:8px;border:1px solid #334155;background:transparent;color:#cbd5e1;font-weight:600;cursor:pointer;font-size:12px;">
                Re-Sync
            </button>
        </div>
    `;
    document.body.appendChild(wrap);

    const btn = document.getElementById('fos-gf-btn');
    const resyncBtn = document.getElementById('fos-gf-resync');
    const statusEl = document.getElementById('fos-gf-status');
    const statsEl = document.getElementById('fos-gf-stats');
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
    let completed = false;

    async function runSync() {
        if (running) return;
        running = true;
        completed = false;
        btn.disabled = true;
        btn.style.background = '#2563eb';
        btn.textContent = 'Syncing...';
        resyncBtn.style.display = 'none';
        badgeEl.textContent = 'Running';
        badgeEl.style.color = '#38bdf8';
        barEl.style.background = '#38bdf8';
        barEl.style.width = '2%';

        let totalFetched = 0;
        let totalAdded = 0;
        let totalUpdated = 0;
        let totalSkipped = 0;
        let initialGfTotal = null;
        let finalGfTotal = 0;
        const allSkipReasons = {};

        const renderStats = () => {
            statsEl.textContent = `Fetched from GF: ${totalFetched} · Added: +${totalAdded} · Updated: ${totalUpdated} · Skipped: ${totalSkipped} · FactionOS GF Total: ${finalGfTotal || '—'}`;
        };

        const passes = [
            {
                label: 'by-site/torn.com',
                maxPages: 60,
                url: (p) => `/en/scripts/by-site/torn.com.json?filter_locale=0&sort=updated&page=${p}`
            },
            {
                label: 'search q=torn',
                maxPages: 20,
                url: (p) => `/en/scripts.json?q=torn&filter_locale=0&page=${p}`
            }
        ];

        try {
            for (let pi = 0; pi < passes.length; pi++) {
                const pass = passes[pi];
                for (let page = 1; page <= pass.maxPages; page++) {
                    statusEl.textContent = `Fetching ${pass.label} · Page ${page}...`;
                    const pct = Math.min(95, Math.round(((pi * 20 + page) / 45) * 100));
                    barEl.style.width = `${pct}%`;

                    const res = await fetchGreasyForkWithRetry(pass.url(page), page);
                    const raw = await res.json();
                    const arr = Array.isArray(raw) ? raw : (Array.isArray(raw?.scripts) ? raw.scripts : []);
                    if (arr.length === 0) break;

                    totalFetched += arr.length;
                    const out = await postBatch(arr);
                    totalAdded += Number(out.added || 0);
                    totalUpdated += Number(out.updated || 0);
                    totalSkipped += Number(out.skipped || 0);
                    for (const [k, v] of Object.entries(out.skip_reasons || {})) {
                        allSkipReasons[k] = (allSkipReasons[k] || 0) + Number(v || 0);
                    }
                    const gfNow = Number(out.counts_by_source?.greasyfork || 0);
                    if (initialGfTotal === null) initialGfTotal = Math.max(0, gfNow - Number(out.added || 0));
                    finalGfTotal = gfNow;
                    renderStats();
                    statusEl.textContent = `Page ${page} (${pass.label}) ingested into FactionOS.`;
                    await sleep(DELAY_MS);
                }
            }

            if (totalFetched === 0 || (totalAdded + totalUpdated === 0 && finalGfTotal <= (initialGfTotal || 0))) {
                const reasonsStr = Object.keys(allSkipReasons).length
                    ? JSON.stringify(allSkipReasons)
                    : 'No scripts ingested';
                barEl.style.width = '100%';
                barEl.style.background = '#f59e0b';
                badgeEl.textContent = 'Warning';
                badgeEl.style.color = '#fbbf24';
                statusEl.textContent = `Sync finished with 0 changes (${reasonsStr}).`;
                btn.textContent = 'Retry Sync';
                resyncBtn.style.display = 'inline-block';
                return;
            }

            completed = true;
            barEl.style.width = '100%';
            barEl.style.background = '#22c55e';
            badgeEl.textContent = 'Complete';
            badgeEl.style.color = '#22c55e';
            statusEl.textContent = `Synced ${totalFetched} scripts (+${totalAdded} new, ${totalUpdated} updated).`;
            btn.style.background = '#16a34a';
            btn.textContent = '✓ Open FactionOS Scripts Hub ↗';
            resyncBtn.style.display = 'inline-block';
        } catch (err) {
            badgeEl.textContent = 'Error';
            badgeEl.style.color = '#ef4444';
            barEl.style.background = '#ef4444';
            statusEl.textContent = `Stopped: ${err.message}`;
            btn.textContent = 'Retry Sync';
            resyncBtn.style.display = 'inline-block';
        } finally {
            running = false;
            btn.disabled = false;
        }
    }

    btn.addEventListener('click', () => {
        if (completed) {
            window.open(SCRIPTS_HUB_URL, '_blank', 'noopener,noreferrer');
            return;
        }
        runSync();
    });

    resyncBtn.addEventListener('click', () => {
        runSync();
    });
})();
