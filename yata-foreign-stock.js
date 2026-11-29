'use strict';

/**
 * F.R.I.D.A.Y. — Live YATA Foreign Stock + Torn Item Market Profit Engine
 *
 * 1. Fetches crowdsourced overseas shop inventory from YATA (`https://yata.yt/api/v1/travel/export/`, 75s cache).
 * 2. Fetches official Torn item market prices from `https://api.torn.com/v2/torn/items` (45m cache, v1 fallback).
 * 3. Pre-computes exact profit metrics in Node.js (5% Item Market tax vs 0% Bazaar, $/bag, $/hr using exact round-trip times).
 * 4. Strictly partitions IN_STOCK (`quantity > 0`) vs SOLD_OUT (`quantity === 0`) so stocked items are NEVER misclassified as sold out.
 */

const YATA_EXPORT_URL = 'https://yata.yt/api/v1/travel/export/';
const YATA_MIRROR_URL = 'https://www.yata.yt/api/v1/travel/export/';
const TORN_ITEMS_V2_URL = 'https://api.torn.com/v2/torn/items';
const TORN_ITEMS_V1_URL = 'https://api.torn.com/torn/?selections=items';
const YATA_USER_AGENT = 'FactionOS-FRIDAY/2.1 (Torn Faction Ops; +https://faction-os.duckdns.org)';
const YATA_REQUEST_TIMEOUT_MS = 7000;
const YATA_CACHE_TTL_MS = 75 * 1000; // 75 seconds (within 60-90s freshness window)
const YATA_MAX_STALE_MS = 10 * 60 * 1000;
const TORN_ITEMS_CACHE_TTL_MS = 45 * 60 * 1000; // 45 minutes (within 30-60m window)

// Canonical 11 Torn travel destinations in YATA travel/export
const YATA_COUNTRIES = Object.freeze({
    mex: 'Mexico',
    cay: 'Cayman Islands',
    can: 'Canada',
    haw: 'Hawaii',
    uni: 'United Kingdom',
    arg: 'Argentina',
    swi: 'Switzerland',
    jap: 'Japan',
    chi: 'China',
    uae: 'UAE',
    sou: 'South Africa'
});

// Verified Torn Travel 2.0 one-way flight times in minutes (multiply by 2 for round-trip)
const FLIGHT_ONE_WAY_MINUTES = Object.freeze({
    mex: { Standard: 24, Airstrip: 17, WLT: 12 },
    cay: { Standard: 33, Airstrip: 23, WLT: 17 },
    can: { Standard: 39, Airstrip: 27, WLT: 19 },
    haw: { Standard: 127, Airstrip: 89, WLT: 63 },
    uni: { Standard: 151, Airstrip: 106, WLT: 75 },
    arg: { Standard: 158, Airstrip: 111, WLT: 79 },
    swi: { Standard: 166, Airstrip: 116, WLT: 83 },
    jap: { Standard: 213, Airstrip: 149, WLT: 107 },
    chi: { Standard: 229, Airstrip: 160, WLT: 114 },
    uae: { Standard: 257, Airstrip: 180, WLT: 128 },
    sou: { Standard: 282, Airstrip: 197, WLT: 141 }
});

const FLOWER_NAMES = new Set([
    'dahlia',
    'banana orchid',
    'crocus',
    'orchid',
    'heather',
    'ceibo flower',
    'edelweiss',
    'cherry blossom',
    'peony',
    'tribulus omanense',
    'african violet'
]);

const MAJOR_PLUSHIE_NAMES = new Set([
    'jaguar plushie',
    'stingray plushie',
    'wolverine plushie',
    'nessie plushie',
    'red fox plushie',
    'monkey plushie',
    'chamois plushie',
    'panda plushie',
    'lion plushie',
    'camel plushie'
]);

const KEY_TRAVEL_EXTRA_NAMES = new Set([
    'xanax',
    'vicodin',
    'ketamine',
    'speed',
    'ecstasy',
    'lsd',
    'shrooms',
    'cannabis',
    'opium',
    'pcp',
    'shark fin',
    'turtle shell',
    'love juice',
    'bottle of sake',
    'box of sweet hearts',
    'dual samurai swords',
    'senet game',
    'egyptian amulet',
    'jade buddha',
    'silver necklace',
    'gold ring',
    'diamond ring',
    'business class ticket'
]);

const TRIGGER_REGEX = /\b(?:yata|stocks?|in[- ]stock|restocks?|fly|flying|flights?|travel(?:ing|ling)?|abroad|overseas|shelf|plushies?|flowers?|xanax|opium|peony|peonies|dahlia|banana\s+orchid|crocus|orchid|heather|ceibo|edelweiss|cherry\s+blossom|tribulus|african\s+violet|jaguar|stingray|wolverine|nessie|red\s+fox|monkey|chamois|panda|lion|camel|ketamine|vicodin|lsd|shrooms|cannabis|shark\s+fin|turtle\s+shell|profit\s+analysis|bag\s+of|mexico|cayman(?:\s+islands)?|canada|hawaii|united\s+kingdom|\buk\b|argentina|switzerland|japan|china|\buae\b|dubai|south\s+africa)\b/i;

let cachedSnapshot = null;
let cacheTimestamp = 0;
let inFlightPromise = null;

let cachedItemMarketMap = null; // { byId: Map, byName: Map, count: number }
let itemMarketCacheTs = 0;
let itemMarketInFlight = null;

function classifyForeignItem(name = '') {
    const low = String(name || '').trim().toLowerCase();
    if (!low) return 'other';
    if (MAJOR_PLUSHIE_NAMES.has(low) || /\bplushie\b/i.test(low)) return 'plushie';
    if (FLOWER_NAMES.has(low) || /\bflower\b/i.test(low)) return 'flower';
    if (low === 'xanax') return 'xanax';
    if (KEY_TRAVEL_EXTRA_NAMES.has(low)) return 'key_travel';
    return 'other';
}

function shouldTriggerYataForeignStock(query = '') {
    if (!query || typeof query !== 'string') return false;
    return TRIGGER_REGEX.test(query);
}

async function fetchTornItemMarketMap(apiKey = '') {
    const now = Date.now();
    if (cachedItemMarketMap && (now - itemMarketCacheTs) < TORN_ITEMS_CACHE_TTL_MS) {
        return cachedItemMarketMap;
    }
    if (itemMarketInFlight) {
        return itemMarketInFlight;
    }
    if (!apiKey) {
        return cachedItemMarketMap || { byId: new Map(), byName: new Map(), count: 0 };
    }

    itemMarketInFlight = (async () => {
        const byId = new Map();
        const byName = new Map();

        const indexItem = (idNum, nameStr, typeStr, mktPrice) => {
            const name = String(nameStr || '').trim();
            if (!name) return;
            const entry = {
                id: Number(idNum || 0),
                name,
                type: String(typeStr || ''),
                marketPrice: Math.max(0, Math.round(Number(mktPrice || 0)))
            };
            if (entry.id > 0) byId.set(entry.id, entry);
            byName.set(name.toLowerCase(), entry);
        };

        try {
            const v2Url = `${TORN_ITEMS_V2_URL}?key=${encodeURIComponent(apiKey)}`;
            const v2Res = await fetch(v2Url, {
                headers: { 'User-Agent': YATA_USER_AGENT, 'Accept': 'application/json' },
                signal: AbortSignal.timeout(8000)
            });
            if (v2Res.ok) {
                const v2Json = await v2Res.json();
                if (!v2Json?.error && v2Json?.items) {
                    const list = Array.isArray(v2Json.items) ? v2Json.items : Object.values(v2Json.items);
                    for (const it of list) {
                        if (!it || typeof it !== 'object') continue;
                        const mkt = it.value?.market_price ?? it.market_price ?? it.market_value ?? 0;
                        indexItem(it.id ?? it.ID, it.name, it.type, mkt);
                    }
                }
            }
        } catch (v2Err) {
            console.warn(`[YATA Foreign Stock] v2/torn/items notice: ${v2Err.message}`);
        }

        // Fallback to v1 torn/?selections=items if v2 yielded 0 items
        if (byId.size === 0) {
            try {
                const v1Url = `${TORN_ITEMS_V1_URL}&key=${encodeURIComponent(apiKey)}`;
                const v1Res = await fetch(v1Url, {
                    headers: { 'User-Agent': YATA_USER_AGENT, 'Accept': 'application/json' },
                    signal: AbortSignal.timeout(8000)
                });
                if (v1Res.ok) {
                    const v1Json = await v1Res.json();
                    if (!v1Json?.error && v1Json?.items && typeof v1Json.items === 'object') {
                        for (const [idStr, it] of Object.entries(v1Json.items)) {
                            if (!it || typeof it !== 'object') continue;
                            indexItem(Number(idStr), it.name, it.type, it.market_value ?? it.value?.market_price ?? 0);
                        }
                    }
                }
            } catch (v1Err) {
                console.warn(`[YATA Foreign Stock] v1 items fallback notice: ${v1Err.message}`);
            }
        }

        if (byId.size > 0) {
            const mapObj = { byId, byName, count: byId.size };
            cachedItemMarketMap = mapObj;
            itemMarketCacheTs = Date.now();
            console.log(`[YATA Foreign Stock] Torn Item Market catalog loaded (${byId.size} items, cache TTL 45m)`);
            return mapObj;
        }

        return cachedItemMarketMap || { byId: new Map(), byName: new Map(), count: 0 };
    })().finally(() => {
        itemMarketInFlight = null;
    });

    return itemMarketInFlight;
}

function getOneWayFlightMinutes(countryCode, flightTier = 'Airstrip') {
    const profile = FLIGHT_ONE_WAY_MINUTES[String(countryCode || '').toLowerCase()];
    if (!profile) return null;
    const tier = /wlt/i.test(flightTier) ? 'WLT' : (/standard/i.test(flightTier) ? 'Standard' : 'Airstrip');
    return profile[tier] ?? profile.Airstrip;
}

function parseYataPayload(rawData) {
    const nowSec = Math.floor(Date.now() / 1000);
    const rawStocks = rawData && rawData.stocks && typeof rawData.stocks === 'object' ? rawData.stocks : {};
    const countries = [];
    const allItems = [];

    for (const [code, countryName] of Object.entries(YATA_COUNTRIES)) {
        const entry = rawStocks[code];
        if (!entry || typeof entry !== 'object') continue;

        const updateTs = Number(entry.update || 0);
        const ageMinutes = updateTs > 0 ? Math.max(0, Math.round((nowSec - updateTs) / 60)) : null;
        const itemListRaw = Array.isArray(entry.stocks) ? entry.stocks : [];

        const items = [];
        for (const row of itemListRaw) {
            if (!row || typeof row !== 'object') continue;
            const name = String(row.name || '').trim();
            if (!name) continue;
            const quantity = Math.max(0, Number(row.quantity ?? 0) || 0);
            const cost = Math.max(0, Number(row.cost ?? 0) || 0);
            const category = classifyForeignItem(name);
            const itemObj = {
                id: Number(row.id || 0),
                name,
                quantity,
                cost,
                countryCode: code,
                country: countryName,
                updateTs,
                ageMinutes,
                category
            };
            items.push(itemObj);
            allItems.push(itemObj);
        }

        countries.push({
            code,
            country: countryName,
            updateTs,
            ageMinutes,
            items
        });
    }

    return {
        countries,
        allItems,
        countryCount: countries.length,
        totalItems: allItems.length,
        fetchedAt: Date.now(),
        rawTimestamp: Number(rawData?.timestamp || nowSec)
    };
}

function enrichItemsWithProfitMath(items = [], itemMarketMap = null, userTravelCapacity = 27, flightTier = 'Airstrip') {
    const cap = Math.max(1, Number(userTravelCapacity || 27) || 27);
    const byId = itemMarketMap?.byId instanceof Map ? itemMarketMap.byId : new Map();
    const byName = itemMarketMap?.byName instanceof Map ? itemMarketMap.byName : new Map();

    return items.map((it) => {
        const ref = (it.id && byId.get(it.id)) || byName.get(String(it.name || '').toLowerCase()) || null;
        const marketPrice = ref ? Number(ref.marketPrice || 0) : 0;
        const oneWayMinutes = getOneWayFlightMinutes(it.countryCode, flightTier);
        const roundTripMinutes = oneWayMinutes !== null ? oneWayMinutes * 2 : null;

        const cashToBring = it.cost * cap;
        const grossProfitPerItem = marketPrice > 0 ? (marketPrice - it.cost) : null;
        const netProfitItemMarket = marketPrice > 0 ? Math.round((marketPrice * 0.95) - it.cost) : null;
        const netProfitBazaar = marketPrice > 0 ? (marketPrice - it.cost) : null;
        const profitPerBagNet = netProfitItemMarket !== null ? (netProfitItemMarket * cap) : null;
        const profitPerBagBazaar = netProfitBazaar !== null ? (netProfitBazaar * cap) : null;
        const profitPerHourNet = (profitPerBagNet !== null && roundTripMinutes > 0)
            ? Math.round(profitPerBagNet / (roundTripMinutes / 60))
            : null;
        const profitPerHourBazaar = (profitPerBagBazaar !== null && roundTripMinutes > 0)
            ? Math.round(profitPerBagBazaar / (roundTripMinutes / 60))
            : null;

        return {
            ...it,
            marketPrice,
            oneWayMinutes,
            roundTripMinutes,
            flightTierUsed: flightTier,
            capacityUsed: cap,
            cashToBring,
            grossProfitPerItem,
            netProfitItemMarket,
            netProfitBazaar,
            profitPerBagNet,
            profitPerBagBazaar,
            profitPerHourNet,
            profitPerHourBazaar
        };
    });
}

async function fetchYataJsonFromEndpoints() {
    const urls = [YATA_EXPORT_URL, YATA_MIRROR_URL];
    let lastError = null;

    for (const url of urls) {
        const startedAt = Date.now();
        try {
            const res = await fetch(url, {
                method: 'GET',
                headers: {
                    'User-Agent': YATA_USER_AGENT,
                    'Accept': 'application/json',
                    'Cache-Control': 'no-cache'
                },
                signal: AbortSignal.timeout(YATA_REQUEST_TIMEOUT_MS)
            });
            if (!res.ok) {
                throw new Error(`HTTP ${res.status} from ${url}`);
            }
            const json = await res.json();
            if (!json || !json.stocks || typeof json.stocks !== 'object') {
                throw new Error(`Invalid YATA payload schema from ${url}`);
            }
            return { json, url, elapsedMs: Date.now() - startedAt };
        } catch (err) {
            lastError = err;
            console.warn(`[YATA Foreign Stock] Endpoint attempt failed (${url}): ${err.message}`);
        }
    }

    throw lastError || new Error('All YATA endpoints failed');
}

async function fetchYataForeignStock({ forceRefresh = false, query = '' } = {}) {
    const now = Date.now();
    const cacheAgeMs = now - cacheTimestamp;

    if (!forceRefresh && cachedSnapshot && cacheAgeMs < YATA_CACHE_TTL_MS) {
        const ageSec = Math.max(0, Math.round(cacheAgeMs / 1000));
        console.log(`[YATA Foreign Stock] Trigger=YES | Source=CACHE_HIT (age=${ageSec}s, ttl=75s) | Countries=${cachedSnapshot.countryCount} | TotalItems=${cachedSnapshot.totalItems}`);
        return {
            ok: true,
            source: 'cache',
            cacheAgeSeconds: ageSec,
            ...cachedSnapshot
        };
    }

    if (inFlightPromise) {
        return inFlightPromise;
    }

    inFlightPromise = (async () => {
        try {
            const { json, url, elapsedMs } = await fetchYataJsonFromEndpoints();
            const parsed = parseYataPayload(json);
            cachedSnapshot = parsed;
            cacheTimestamp = Date.now();
            console.log(`[YATA Foreign Stock] Trigger=YES | Source=LIVE_FETCH (${elapsedMs}ms via ${url}) | Countries=${parsed.countryCount} | TotalItems=${parsed.totalItems}`);
            return {
                ok: true,
                source: 'live',
                cacheAgeSeconds: 0,
                ...parsed
            };
        } catch (err) {
            console.error(`[YATA Foreign Stock] Trigger=YES | Fetch ERROR: ${err.message} | Query="${String(query || '').slice(0, 80)}"`);
            if (cachedSnapshot && (Date.now() - cacheTimestamp) < YATA_MAX_STALE_MS) {
                const staleSec = Math.round((Date.now() - cacheTimestamp) / 1000);
                console.warn(`[YATA Foreign Stock] Falling back to stale cache (${staleSec}s old)`);
                return {
                    ok: true,
                    source: 'stale_cache',
                    stale: true,
                    cacheAgeSeconds: staleSec,
                    ...cachedSnapshot
                };
            }
            return {
                ok: false,
                source: 'error',
                error: err.message,
                countries: [],
                allItems: [],
                countryCount: 0,
                totalItems: 0
            };
        } finally {
            inFlightPromise = null;
        }
    })();

    return inFlightPromise;
}

function formatUsd(n) {
    const val = Math.round(Number(n || 0));
    return val < 0 ? `-$${Math.abs(val).toLocaleString('en-US')}` : `$${val.toLocaleString('en-US')}`;
}

function findMatchedItemNamesInQuery(allItems = [], queryLower = '') {
    if (!queryLower) return [];
    const matchedNames = new Set();
    const uniqueNames = new Set(allItems.map(it => it.name));

    for (const name of uniqueNames) {
        const low = name.toLowerCase();
        // Match full name ("xanax", "peony", "opium", "banana orchid", "jaguar plushie")
        const escaped = low.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (new RegExp(`\\b${escaped}s?\\b`, 'i').test(queryLower)) {
            matchedNames.add(low);
            continue;
        }
        // Handle plural irregular "peonies" -> "peony"
        if (low.endsWith('y')) {
            const stem = low.slice(0, -1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            if (new RegExp(`\\b${stem}ies\\b`, 'i').test(queryLower)) {
                matchedNames.add(low);
            }
        }
    }
    return Array.from(matchedNames);
}

function formatEnrichedItemLine(it, capacity) {
    const ageTxt = it.ageMinutes !== null ? `updated ${it.ageMinutes}m ago via YATA` : 'age unknown';
    const qtyTxt = it.quantity === 0 ? '0 (SOLD OUT)' : it.quantity.toLocaleString();
    const parts = [
        `${it.name} (${it.country})`,
        `qty ${qtyTxt}`,
        `buy ${formatUsd(it.cost)}`,
        `cashToBring(${capacity}) ${formatUsd(it.cashToBring)}`
    ];
    if (it.marketPrice > 0) {
        parts.push(`tornMarketPrice ${formatUsd(it.marketPrice)}`);
        parts.push(`netProfitItemMarket(5% tax) ${formatUsd(it.netProfitItemMarket)}/ea`);
        parts.push(`netProfitBazaar(0% fee) ${formatUsd(it.netProfitBazaar)}/ea`);
        parts.push(`profitPerBagNet ${formatUsd(it.profitPerBagNet)}`);
        parts.push(`profitPerBagBazaar ${formatUsd(it.profitPerBagBazaar)}`);
        if (it.profitPerHourNet !== null) {
            parts.push(`profitPerHourNet ${formatUsd(it.profitPerHourNet)}/hr`);
            parts.push(`profitPerHourBazaar ${formatUsd(it.profitPerHourBazaar)}/hr`);
        }
    } else {
        parts.push('tornMarketPrice N/A');
    }
    if (it.roundTripMinutes !== null) {
        parts.push(`RT ${it.roundTripMinutes}m (${it.oneWayMinutes}m each way on ${it.flightTierUsed})`);
    }
    parts.push(ageTxt);
    return parts.join(' | ');
}

async function buildYataPromptContext(query = '', options = {}) {
    const cleanQuery = String(query || '').trim();
    const triggered = shouldTriggerYataForeignStock(cleanQuery);
    if (!triggered) {
        return { triggered: false, ok: false, countryCount: 0, itemsInjected: 0, contextBlock: '', snapshot: null };
    }

    const { apiKey = '', travelCapacityInfo = null } = options || {};
    const capacity = Math.max(1, Number(travelCapacityInfo?.totalCapacity || 27) || 27);
    const flightTier = travelCapacityInfo?.flightTier || 'Airstrip';

    const [snap, itemMarketMap] = await Promise.all([
        fetchYataForeignStock({ query: cleanQuery }),
        fetchTornItemMarketMap(apiKey).catch(() => ({ byId: new Map(), byName: new Map(), count: 0 }))
    ]);

    if (!snap.ok || !Array.isArray(snap.countries) || snap.countries.length === 0) {
        return {
            triggered: true,
            ok: false,
            error: snap.error || 'YATA foreign stock endpoint unreachable.',
            countryCount: 0,
            itemsInjected: 0,
            contextBlock: `═══ LIVE_YATA_FOREIGN_STOCK (FETCH ERROR) ═══\nYATA endpoint (https://yata.yt/api/v1/travel/export/) failed: ${snap.error || 'timeout/unavailable'}. Inform the user live YATA stock could not be fetched right now and do NOT invent stock counts.\n═════════════════════════════════════════════\n\n`,
            snapshot: null
        };
    }

    const enrichedAll = enrichItemsWithProfitMath(snap.allItems, itemMarketMap, capacity, flightTier);
    const qLow = cleanQuery.toLowerCase();
    const matchedItemNames = findMatchedItemNamesInQuery(enrichedAll, qLow);
    const countryFilterCodes = Object.entries(YATA_COUNTRIES)
        .filter(([code, cName]) => {
            const cLow = cName.toLowerCase();
            if (qLow.includes(cLow)) return true;
            if (code === 'uni' && /\buk\b/i.test(qLow)) return true;
            if (code === 'uae' && /\b(?:uae|dubai)\b/i.test(qLow)) return true;
            if (code === 'cay' && /\bcayman\b/i.test(qLow)) return true;
            return false;
        })
        .map(([code]) => code);

    const isProfitOrRankingQuery = /\b(?:profit|margin|best|top|worth|compare|vs\b|versus|analysis|per\s+hour|per\s+bag|\$\/hr)\b/i.test(qLow);

    const lines = [];
    lines.push('═══ LIVE_YATA_FOREIGN_STOCK + TORN ITEM MARKET PROFIT MATH ═══');
    lines.push(
        `Feed Status: ${snap.source.toUpperCase()}${snap.stale ? ' (STALE FALLBACK)' : ''} | Countries Scanned: ${snap.countryCount}/11 | YATA Cache Age: ${snap.cacheAgeSeconds}s | Torn Market Catalog: ${itemMarketMap?.count || 0} items`
    );
    lines.push(
        `Profit Math Basis: capacity = ${capacity} items | flightTier = ${flightTier} | Item Market 2.0 net = (marketPrice × 0.95) - buyCost | Bazaar net = marketPrice - buyCost`
    );
    lines.push(
        'STRICT PARTITION RULE: NEVER move an IN_STOCK (quantity > 0) country/item into a "Sold Out" section. ONLY items with quantity === 0 belong under Sold Out. YATA data is crowdsourced (restock ticks at :00/:15/:30/:45); always cite each country\'s exact snapshot age ("updated Xm ago via YATA"). Use the pre-computed numbers below verbatim rather than doing mental math.'
    );

    // Section A: Strict per-item query partition (e.g. Xanax across all countries, or Peony vs Opium in China)
    if (matchedItemNames.length > 0) {
        let queryItems = enrichedAll.filter(it => matchedItemNames.includes(it.name.toLowerCase()));
        if (countryFilterCodes.length > 0) {
            const filtered = queryItems.filter(it => countryFilterCodes.includes(it.countryCode));
            if (filtered.length > 0) queryItems = filtered;
        }
        const queryInStock = queryItems
            .filter(it => it.quantity > 0)
            .sort((a, b) => {
                if (matchedItemNames.length >= 2 || isProfitOrRankingQuery) {
                    return (b.profitPerHourNet ?? -Infinity) - (a.profitPerHourNet ?? -Infinity) || a.cost - b.cost;
                }
                return a.cost - b.cost || b.quantity - a.quantity;
            });
        const querySoldOut = queryItems
            .filter(it => it.quantity === 0)
            .sort((a, b) => a.cost - b.cost || a.country.localeCompare(b.country));

        lines.push('');
        lines.push(`QUERY-MATCHED ITEMS (${matchedItemNames.map(s => s.toUpperCase()).join(', ')}) — STRICT STOCK PARTITION:`);
        lines.push('  [IN_STOCK (quantity > 0 — NEVER put any of these under Sold Out!)]:');
        if (queryInStock.length > 0) {
            queryInStock.forEach((it, idx) => {
                lines.push(`    #${idx + 1}: ${formatEnrichedItemLine(it, capacity)}`);
            });
        } else {
            lines.push('    NONE — All matching countries currently show 0 stock.');
        }

        lines.push('  [SOLD_OUT (quantity === 0 ONLY)]:');
        if (querySoldOut.length > 0) {
            for (const it of querySoldOut) {
                lines.push(`    • ${formatEnrichedItemLine(it, capacity)}`);
            }
        } else {
            lines.push('    NONE — No matching country currently has 0 stock.');
        }
    }

    // Section B: Top IN_STOCK items sorted by real profitPerHourNet (with >= 200 shelf section preserved too)
    const inStockGoods = enrichedAll.filter(
        it => it.quantity > 0 && (it.category === 'plushie' || it.category === 'flower' || it.category === 'xanax' || it.category === 'key_travel')
    );
    const byProfitHr = [...inStockGoods]
        .filter(it => (it.profitPerHourNet ?? 0) > 0)
        .sort((a, b) => (b.profitPerHourNet ?? -Infinity) - (a.profitPerHourNet ?? -Infinity));
    const ge200ByProfitHr = inStockGoods
        .filter(it => it.quantity >= 200 && (it.category === 'plushie' || it.category === 'flower'))
        .sort((a, b) => (b.profitPerHourNet ?? -Infinity) - (a.profitPerHourNet ?? -Infinity) || b.quantity - a.quantity);
    const ge200ByQty = inStockGoods
        .filter(it => it.quantity >= 200 && (it.category === 'plushie' || it.category === 'flower'))
        .sort((a, b) => b.quantity - a.quantity || a.cost - b.cost);
    const soldOutMajor = enrichedAll
        .filter(it => it.quantity === 0 && (it.category === 'plushie' || it.category === 'flower' || it.category === 'xanax'))
        .sort((a, b) => a.country.localeCompare(b.country) || a.name.localeCompare(b.name));

    lines.push('');
    lines.push(`IN_STOCK TOP PROFITABLE RUNS SORTED BY PROFIT/HR (5% Item Market Net & 0% Bazaar, cap=${capacity}, tier=${flightTier}):`);
    if (byProfitHr.length > 0) {
        for (const it of byProfitHr.slice(0, 12)) {
            lines.push(`  • ${formatEnrichedItemLine(it, capacity)}`);
        }
    } else {
        lines.push('  Unavailable (Torn Item Market prices did not load; check YATA shelf list below).');
    }

    lines.push('');
    lines.push('IN_STOCK PLUSHIES & FLOWERS WITH >= 200 UNITS ON SHELF (RANKED BY PROFIT/HR; QTY ALSO SHOWN):');
    if (ge200ByProfitHr.length > 0) {
        const list = isProfitOrRankingQuery ? ge200ByProfitHr : ge200ByQty;
        list.forEach((it, idx) => {
            lines.push(`  #${idx + 1}: ${formatEnrichedItemLine(it, capacity)}`);
        });
    } else {
        lines.push('  NONE — Zero plushies or flowers currently have >= 200 units on YATA.');
    }

    lines.push('');
    lines.push('SOLD_OUT MAJOR PLUSHIES, FLOWERS & XANAX (STRICTLY quantity === 0 ONLY):');
    if (soldOutMajor.length > 0) {
        for (const it of soldOutMajor) {
            const ageTxt = it.ageMinutes !== null ? `updated ${it.ageMinutes}m ago via YATA` : 'age unknown';
            lines.push(`  • ${it.name} (${it.country}): qty 0 (SOLD OUT) | shopPrice ${formatUsd(it.cost)}${it.marketPrice > 0 ? ` | tornMarketPrice ${formatUsd(it.marketPrice)}` : ''} | ${ageTxt}`);
        }
    } else {
        lines.push('  NONE — All major plushies, flowers, and Xanax currently have > 0 stock.');
    }

    // Section C: All 11 countries strictly split into IN_STOCK (qty > 0) vs SOLD_OUT (qty === 0)
    const enrichedByCountry = new Map();
    for (const it of enrichedAll) {
        if (!enrichedByCountry.has(it.countryCode)) enrichedByCountry.set(it.countryCode, []);
        enrichedByCountry.get(it.countryCode).push(it);
    }

    lines.push('');
    lines.push('ALL 11 COUNTRIES — STRICT IN_STOCK VS SOLD_OUT SUMMARY:');
    let injectedItemCount = 0;
    for (const c of snap.countries) {
        const list = (enrichedByCountry.get(c.code) || []).filter(
            it => it.category !== 'other' || matchedItemNames.includes(it.name.toLowerCase())
        );
        const target = list.length > 0 ? list : (enrichedByCountry.get(c.code) || []).slice(0, 8);
        injectedItemCount += target.length;
        const inStk = target.filter(it => it.quantity > 0);
        const outStk = target.filter(it => it.quantity === 0);
        const ow = getOneWayFlightMinutes(c.code, flightTier);
        const ageTxt = c.ageMinutes !== null ? `updated ${c.ageMinutes}m ago` : 'age unknown';
        const rtTxt = ow !== null ? `RT ${ow * 2}m` : '';
        const inStr = inStk.length > 0
            ? inStk.map(it => `${it.name}: ${it.quantity.toLocaleString()} @ buy ${formatUsd(it.cost)}${it.marketPrice > 0 ? ` (mkt ${formatUsd(it.marketPrice)}, net ${formatUsd(it.profitPerHourNet)}/hr)` : ''}`).join(' | ')
            : 'None';
        const outStr = outStk.length > 0
            ? outStk.map(it => `${it.name}: 0 @ ${formatUsd(it.cost)}`).join(' | ')
            : 'None';
        lines.push(`  • ${c.country} [${c.code}] (${ageTxt} via YATA${rtTxt ? `, ${rtTxt}` : ''})`);
        lines.push(`      IN_STOCK (>0): ${inStr}`);
        lines.push(`      SOLD_OUT (0):  ${outStr}`);
    }
    lines.push('══════════════════════════════════════════════════════════════════════════════\n');

    console.log(
        `[YATA Foreign Stock] Injected LIVE_YATA_FOREIGN_STOCK | Countries=${snap.countryCount} | ItemsInjected=${injectedItemCount} | MktCatalog=${itemMarketMap?.count || 0} | Cap=${capacity}(${flightTier}) | SoldOut=${soldOutMajor.length}`
    );

    return {
        triggered: true,
        ok: true,
        countryCount: snap.countryCount,
        itemsInjected: injectedItemCount,
        ge200Count: ge200ByProfitHr.length,
        soldOutCount: soldOutMajor.length,
        contextBlock: lines.join('\n') + '\n',
        snapshot: { ...snap, enrichedAll }
    };
}

module.exports = {
    YATA_EXPORT_URL,
    YATA_CACHE_TTL_MS,
    TORN_ITEMS_CACHE_TTL_MS,
    YATA_COUNTRIES,
    FLIGHT_ONE_WAY_MINUTES,
    shouldTriggerYataForeignStock,
    fetchTornItemMarketMap,
    fetchYataForeignStock,
    enrichItemsWithProfitMath,
    buildYataPromptContext,
    parseYataPayload
};
