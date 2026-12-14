// ==UserScript==
// @name         FactionOS Catalog Syncer
// @namespace    https://faction-os.duckdns.org/
// @version      1.3.0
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
    const CHUNK_SIZE = 25;
    const BACKOFFS_SEC = [5, 15, 30];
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
        'font-family:system-ui,-apple-system,sans-serif', 'width:360px', 'font-size:13px'
    ].join(';');

    wrap.innerHTML = `
        <div style="font-weight:800;margin-bottom:6px;display:flex;align-items:center;justify-content:space-between;">
            <span>FactionOS Catalog Syncer</span>
            <span id="fos-gf-badge" style="font-size:11px;color:#38bdf8;">Ready</span>
        </div>
        <div id="fos-gf-status" style="font-size:12px;color:#94a3b8;margin-bottom:6px;word-break:break-word;">Click below to sync all Torn scripts to FactionOS.</div>
        <div id="fos-gf-stats" style="font-size:11px;color:#cbd5e1;font-family:ui-monospace,monospace;margin-bottom:8px;">Page 0 · Unique Fetched: 0 · Added: +0 · Updated: 0 · FactionOS GF Total: —</div>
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

    async function fetchHtmlWithRetry(url, page) {
        for (let attempt = 0; attempt <= 3; attempt++) {
            const res = await fetch(url, { credentials: 'include' });
            if (res.ok) return res.text();
            if (res.status === 429 || res.status === 503) {
                if (attempt >= 3) throw new Error(`Greasy Fork HTTP ${res.status} on page ${page} after retries`);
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

    function parseAuthor(li) {
        const rawAuthors = li.dataset.scriptAuthors;
        if (rawAuthors) {
            try {
                const parsed = JSON.parse(rawAuthors);
                if (parsed && typeof parsed === 'object') {
                    const first = Object.values(parsed)[0];
                    if (first) return String(first).trim();
                }
            } catch (_) {}
        }
        return li.querySelector('.script-list-author a')?.textContent?.trim() || 'Unknown';
    }

    function extractPageScripts(html) {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const items = [...doc.querySelectorAll('li[data-script-id]')];
        return items.map((li) => {
            const id = Number(li.dataset.scriptId);
            if (!id) return null;
            const name = (li.dataset.scriptName || li.querySelector('.script-link')?.textContent || '').trim();
            if (!name) return null;
            return {
                id,
                name,
                description: (li.querySelector('.script-description')?.textContent || '').trim(),
                version: (li.dataset.scriptVersion || '').trim(),
                author: parseAuthor(li),
                total_installs: Number(li.dataset.scriptTotalInstalls || 0),
                daily_installs: Number(li.dataset.scriptDailyInstalls || 0),
                created_at: li.dataset.scriptCreatedDate || '',
                code_updated_at: li.dataset.scriptUpdatedDate || '',
                url: `https://greasyfork.org/en/scripts/${id}`,
                code_url: `https://update.greasyfork.org/scripts/${id}/${encodeURIComponent(name.replace(/\s+/g, ' '))}.user.js`
            };
        }).filter(Boolean);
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

        const seenIds = new Set();
        let currentPage = 0;
        let totalUnique = 0;
        let totalAdded = 0;
        let totalUpdated = 0;
        let initialGfTotal = null;
        let finalGfTotal = 0;
        const allSkipReasons = {};

        const renderStats = () => {
            statsEl.textContent = `Page ${currentPage} · Unique Fetched: ${totalUnique} · Added: +${totalAdded} · Updated: ${totalUpdated} · FactionOS GF Total: ${finalGfTotal || '—'}`;
        };

        try {
            for (let page = 1; page <= 100; page++) {
                currentPage = page;
                statusEl.textContent = `Fetching Greasy Fork HTML page ${page}...`;
                barEl.style.width = `${Math.min(95, page * 3)}%`;

                const url = `https://greasyfork.org/en/scripts/by-site/torn.com?language=all&sort=total_installs&page=${page}`;
                const html = await fetchHtmlWithRetry(url, page);
                const pageScripts = extractPageScripts(html);
                if (pageScripts.length === 0) break;

                const newScripts = [];
                for (const s of pageScripts) {
                    if (!seenIds.has(s.id)) {
                        seenIds.add(s.id);
                        newScripts.push(s);
                    }
                }
                if (newScripts.length === 0) break;

                totalUnique += newScripts.length;
                for (let i = 0; i < newScripts.length; i += CHUNK_SIZE) {
                    const chunk = newScripts.slice(i, i + CHUNK_SIZE);
                    const out = await postBatch(chunk);
                    totalAdded += Number(out.added || 0);
                    totalUpdated += Number(out.updated || 0);
                    for (const [k, v] of Object.entries(out.skip_reasons || {})) {
                        allSkipReasons[k] = (allSkipReasons[k] || 0) + Number(v || 0);
                    }
                    const gfNow = Number(out.counts_by_source?.greasyfork || 0);
                    if (initialGfTotal === null) initialGfTotal = Math.max(0, gfNow - Number(out.added || 0));
                    finalGfTotal = gfNow;
                    renderStats();
                }

                statusEl.textContent = `Page ${page} synced (${newScripts.length} unique scripts).`;
                await sleep(DELAY_MS);
            }

            if (totalUnique === 0 || (totalAdded + totalUpdated === 0 && finalGfTotal <= (initialGfTotal || 0))) {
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
            statusEl.textContent = `Synced ${totalUnique} unique scripts (+${totalAdded} new, ${totalUpdated} updated).`;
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
