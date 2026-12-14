'use strict';

const fs = require('fs');
const path = require('path');
const { VALUATION_CONFIG, classifyItemCategory, enrichAuctionListing } = require('../utils/auctionValuation');

const POLL_INTERVAL_MS = 90_000;
const BB_CACHE_TTL_MS = 30 * 60 * 1000;
const MANUAL_REFRESH_COOLDOWN_MS = 15_000;
const MAX_ONGOING_PAGES = 10;
const MAX_HISTORY_RECORDS = 2500;

let dataDir = path.join(__dirname, '..', 'data');
let historyFilePath = path.join(dataDir, 'auction_history.json');
let getCandidateKeysFn = () => [];

let cachedRawAuctions = [];
let cachedEnrichedAuctions = [];
let lastUpdated = 0;
let auctionhouseTimestamp = 0;
let delaySec = 0;
let lastError = null;
let isRefreshing = false;
let pollTimer = null;
let pollCycleCount = 0;

let liveBBValue = VALUATION_CONFIG.fallbackBBValue;
let liveBBUpdatedAt = 0;
let bbCacheBreakdown = [];

// In-memory history store: array of sales sorted newest first, plus dedup set by auction_id
let auctionHistory = [];
const recordedAuctionIds = new Set();

function isWeaponOrArmorListing(raw) {
    const item = raw?.item;
    if (!item) return false;
    const t = String(item.type || '').toLowerCase();
    const rarity = String(item.rarity || '').toLowerCase();
    const hasBonuses = Array.isArray(item.bonuses) && item.bonuses.length > 0;
    const isRwRarity = ['yellow', 'orange', 'red'].includes(rarity);

    if (t === 'weapon' || t === 'armor' || t === 'defensive') {
        return true;
    }
    return hasBonuses || isRwRarity;
}

function loadHistoryFromDisk() {
    try {
        if (!fs.existsSync(historyFilePath)) return;
        const parsed = JSON.parse(fs.readFileSync(historyFilePath, 'utf8'));
        if (Array.isArray(parsed)) {
            auctionHistory = parsed;
            for (const row of auctionHistory) {
                if (row?.auction_id) recordedAuctionIds.add(String(row.auction_id));
            }
            console.log(`[AuctionService] Loaded ${auctionHistory.length} historical auction sale(s).`);
        }
    } catch (err) {
        console.warn('[AuctionService] Failed to load auction history:', err.message);
    }
}

let pendingHistoryWrite = false;
async function saveHistoryToDisk() {
    if (pendingHistoryWrite) return;
    pendingHistoryWrite = true;
    try {
        await fs.promises.mkdir(path.dirname(historyFilePath), { recursive: true });
        await fs.promises.writeFile(historyFilePath, JSON.stringify(auctionHistory, null, 2), 'utf8');
    } catch (err) {
        console.warn('[AuctionService] Failed to save auction history:', err.message);
    } finally {
        pendingHistoryWrite = false;
    }
}

function recordCompletedSale(raw) {
    if (!raw || !raw.id || !raw.item) return false;
    const aid = String(raw.id);
    if (recordedAuctionIds.has(aid)) return false;
    if (!isWeaponOrArmorListing(raw)) return false;

    const price = Number(raw.price || 0);
    if (price <= 0) return false;

    const item = raw.item;
    const bonuses = Array.isArray(item.bonuses) ? item.bonuses : [];
    const primaryBonus = bonuses[0] || null;

    const record = {
        auction_id: aid,
        item_id: Number(item.id || 0),
        item_name: item.name || 'Unknown Item',
        category: classifyItemCategory(item),
        rarity: String(item.rarity || 'yellow').toLowerCase(),
        quality: Number(item.stats?.quality || 0),
        bonus_name: primaryBonus?.title || 'None',
        bonus_value: Number(primaryBonus?.value || 0),
        bonuses: bonuses.map(b => ({
            title: b.title || '',
            value: Number(b.value || 0),
            description: b.description || ''
        })),
        final_price: price,
        bids: Number(raw.bids || 0),
        timestamp: Number(raw.timestamp || Math.floor(Date.now() / 1000))
    };

    recordedAuctionIds.add(aid);
    auctionHistory.unshift(record);
    if (auctionHistory.length > MAX_HISTORY_RECORDS) {
        const removed = auctionHistory.splice(MAX_HISTORY_RECORDS);
        for (const r of removed) {
            if (r?.auction_id) recordedAuctionIds.delete(String(r.auction_id));
        }
    }
    return true;
}

function buildKeyUrl(baseUrl, apiKey) {
    const clean = String(baseUrl || '');
    if (!clean) return '';
    const sep = clean.includes('?') ? '&' : '?';
    if (/[?&]key=/.test(clean)) return clean;
    return `${clean}${sep}key=${encodeURIComponent(apiKey)}`;
}

async function fetchTornJsonWithKeyPool(urlOrBuilder) {
    const keys = [...new Set((getCandidateKeysFn() || []).filter(k => typeof k === 'string' && k.trim().length >= 16))];
    if (!keys.length) throw new Error('No Torn API key available for Auction House polling.');

    let lastErr = 'Unknown Torn API error';
    for (const k of keys) {
        const url = typeof urlOrBuilder === 'function' ? urlOrBuilder(k) : buildKeyUrl(urlOrBuilder, k);
        try {
            const res = await fetch(url, { signal: AbortSignal.timeout(9000) });
            const json = await res.json();
            if (json && !json.error) {
                return { data: json, key: k };
            }
            const errCode = Number(json?.error?.code || 0);
            lastErr = json?.error?.error || `Torn error ${errCode}`;
            if ([2, 5, 7, 13, 14, 16, 18].includes(errCode)) {
                continue; // rotate to next key in pool
            }
            throw new Error(lastErr);
        } catch (err) {
            lastErr = err.message || lastErr;
        }
    }
    throw new Error(lastErr);
}

async function fetchOngoingAuctions() {
    const all = [];
    const seenIds = new Set();
    let nextUrl = 'https://api.torn.com/v2/market/auctionhouse?cat=ongoing&limit=100&sort=asc';
    let page = 0;
    let activeKey = null;
    let metaTimestamp = 0;
    let metaDelay = 0;

    while (nextUrl && page < MAX_ONGOING_PAGES) {
        page++;
        const { data, key } = await fetchTornJsonWithKeyPool(
            activeKey && page > 1 ? buildKeyUrl(nextUrl, activeKey) : (k) => buildKeyUrl(nextUrl, k)
        );
        activeKey = key;
        if (data.auctionhouse_timestamp) metaTimestamp = Number(data.auctionhouse_timestamp);
        if (data.auctionhouse_delay !== undefined) metaDelay = Number(data.auctionhouse_delay);

        const batch = Array.isArray(data.auctionhouse) ? data.auctionhouse : [];
        for (const row of batch) {
            if (!row || !row.id) continue;
            const idKey = String(row.id);
            if (seenIds.has(idKey)) continue;
            seenIds.add(idKey);
            if (isWeaponOrArmorListing(row)) {
                all.push(row);
            }
        }

        const rawNext = data?._metadata?.links?.next || null;
        if (!rawNext || batch.length === 0) {
            nextUrl = null;
        } else {
            nextUrl = rawNext;
        }
    }

    return {
        listings: all,
        auctionhouseTimestamp: metaTimestamp,
        delaySec: metaDelay
    };
}

async function fetchCompletedAuctionsForHistory() {
    try {
        const { data } = await fetchTornJsonWithKeyPool(
            (k) => `https://api.torn.com/v2/market/auctionhouse?cat=complete&limit=100&sort=desc&key=${encodeURIComponent(k)}`
        );
        const batch = Array.isArray(data.auctionhouse) ? data.auctionhouse : [];
        let added = 0;
        for (const row of batch) {
            if (recordCompletedSale(row)) added++;
        }
        if (added > 0) {
            auctionHistory.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
            await saveHistoryToDisk();
        }
        return added;
    } catch (err) {
        console.warn('[AuctionService] Completed auctions history sync skipped:', err.message);
        return 0;
    }
}

async function refreshLiveBBValueIfStale(force = false) {
    if (!force && liveBBUpdatedAt > 0 && (Date.now() - liveBBUpdatedAt) < BB_CACHE_TTL_MS) {
        return liveBBValue;
    }
    const cacheCfg = VALUATION_CONFIG.cacheBBItems || {};
    const ids = Object.keys(cacheCfg).join(',');
    if (!ids) return liveBBValue;

    try {
        const { data } = await fetchTornJsonWithKeyPool(
            (k) => `https://api.torn.com/v2/torn/${ids}/items?key=${encodeURIComponent(k)}`
        );
        const itemsList = Array.isArray(data?.items) ? data.items : [];
        const breakdown = [];
        let maxRate = 0;

        for (const it of itemsList) {
            const cfg = cacheCfg[it?.id];
            if (!cfg) continue;
            const mktPrice = Number(it?.value?.market_price || it?.market_value || 0);
            if (mktPrice > 0 && cfg.bbCost > 0) {
                const rate = Math.round(mktPrice / cfg.bbCost);
                breakdown.push({
                    id: it.id,
                    name: cfg.name,
                    bbCost: cfg.bbCost,
                    marketPrice: mktPrice,
                    ratePerBB: rate
                });
                if (rate > maxRate) maxRate = rate;
            }
        }

        if (maxRate > 0) {
            liveBBValue = maxRate;
            liveBBUpdatedAt = Date.now();
            bbCacheBreakdown = breakdown.sort((a, b) => b.ratePerBB - a.ratePerBB);
        }
    } catch (err) {
        console.warn('[AuctionService] Live BB rate refresh failed (using cached/fallback):', err.message);
        if (!liveBBValue) liveBBValue = VALUATION_CONFIG.fallbackBBValue;
    }
    return liveBBValue;
}

async function refreshAuctions(force = false) {
    if (isRefreshing) {
        return getEnrichedAuctions();
    }

    if (force && lastUpdated > 0 && (Date.now() - lastUpdated) < MANUAL_REFRESH_COOLDOWN_MS) {
        return getEnrichedAuctions();
    }

    isRefreshing = true;
    try {
        await refreshLiveBBValueIfStale(false);
        const prevOngoing = cachedRawAuctions;
        const { listings, auctionhouseTimestamp: ts, delaySec: delay } = await fetchOngoingAuctions();

        // Check if any previously cached ongoing listings just ended
        const nowSec = Math.floor(Date.now() / 1000);
        const currentIds = new Set(listings.map(l => String(l.id)));
        let historyChanged = false;
        for (const prev of prevOngoing) {
            if (prev?.id && !currentIds.has(String(prev.id)) && Number(prev.timestamp || 0) <= nowSec + 5) {
                if (recordCompletedSale(prev)) historyChanged = true;
            }
        }

        // Sync official completed endpoint on first boot and every 2nd cycle (~3 min)
        pollCycleCount++;
        if (pollCycleCount === 1 || pollCycleCount % 2 === 0 || force) {
            await fetchCompletedAuctionsForHistory();
        } else if (historyChanged) {
            auctionHistory.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
            await saveHistoryToDisk();
        }

        cachedRawAuctions = listings;
        cachedEnrichedAuctions = listings.map(raw => enrichAuctionListing(raw, auctionHistory, liveBBValue));
        lastUpdated = Date.now();
        auctionhouseTimestamp = ts;
        delaySec = delay;
        lastError = null;
    } catch (err) {
        lastError = err.message || 'Failed to poll Torn Auction House';
        console.warn('[AuctionService] Poll error (serving cached listings):', lastError);
    } finally {
        isRefreshing = false;
    }

    return getEnrichedAuctions();
}

function getEnrichedAuctions() {
    const nowSec = Math.floor(Date.now() / 1000);
    // Filter out expired items cleanly on read while keeping cached data intact
    const active = cachedEnrichedAuctions.filter(a => !a.end_timestamp || a.end_timestamp > (nowSec - 15));
    return {
        lastUpdated,
        auctionhouseTimestamp,
        delaySec,
        liveBBValue,
        liveBBUpdatedAt,
        bbCacheBreakdown,
        count: active.length,
        listings: active,
        isRefreshing,
        lastError
    };
}

function getItemHistory(itemId, limit = 15) {
    const targetId = Number(itemId);
    if (!targetId) return [];
    return auctionHistory
        .filter(h => Number(h.item_id) === targetId)
        .slice(0, Math.max(1, Math.min(30, Number(limit) || 15)));
}

function initAuctionService(options = {}) {
    if (options.dataDir) {
        dataDir = options.dataDir;
        historyFilePath = path.join(dataDir, 'auction_history.json');
    }
    if (typeof options.getCandidateKeys === 'function') {
        getCandidateKeysFn = options.getCandidateKeys;
    }

    loadHistoryFromDisk();

    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(() => {
        refreshAuctions(false).catch(() => {});
    }, POLL_INTERVAL_MS);
    if (pollTimer.unref) pollTimer.unref();

    // Warm up 5 seconds after boot so server startup stays instant
    const bootWarm = setTimeout(() => {
        refreshAuctions(false).catch(() => {});
    }, 5000);
    if (bootWarm.unref) bootWarm.unref();
}

module.exports = {
    initAuctionService,
    refreshAuctions,
    getEnrichedAuctions,
    getItemHistory
};
