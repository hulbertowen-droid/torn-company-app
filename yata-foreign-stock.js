'use strict';

/**
 * F.R.I.D.A.Y. — Live YATA Foreign Stock Integration
 *
 * Fetches crowdsourced overseas shop inventory from YATA's public travel export
 * endpoint (`https://yata.yt/api/v1/travel/export/`), caches for 75 seconds,
 * preserves 0-stock items so sold-out plushies/flowers/Xanax are never lost,
 * and builds deterministic context for F.R.I.D.A.Y. & freeroam tools.
 */

const YATA_EXPORT_URL = 'https://yata.yt/api/v1/travel/export/';
const YATA_MIRROR_URL = 'https://www.yata.yt/api/v1/travel/export/';
const YATA_USER_AGENT = 'FactionOS-FRIDAY/2.0 (Torn Faction Ops; +https://faction-os.duckdns.org)';
const YATA_REQUEST_TIMEOUT_MS = 7000;
const YATA_CACHE_TTL_MS = 75 * 1000; // 75 seconds (within 60-90s freshness window)
const YATA_MAX_STALE_MS = 10 * 60 * 1000;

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

const TRIGGER_REGEX = /\b(?:yata|stocks?|in[- ]stock|restocks?|fly|flying|flights?|travel(?:ing|ling)?|abroad|overseas|shelf|plushies?|flowers?|xanax|shark\s+fin|turtle\s+shell|mexico|cayman(?:\s+islands)?|canada|hawaii|united\s+kingdom|\buk\b|argentina|switzerland|japan|china|\buae\b|dubai|south\s+africa)\b/i;

let cachedSnapshot = null;
let cacheTimestamp = 0;
let inFlightPromise = null;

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
    return `$${Math.round(Number(n || 0)).toLocaleString('en-US')}`;
}

function queryMatchesItem(itemName, queryLower) {
    if (!queryLower) return false;
    const low = itemName.toLowerCase();
    if (queryLower.includes(low)) return true;
    const tokens = low.split(/\s+/).filter(w => w.length >= 4 && w !== 'plushie' && w !== 'flower');
    return tokens.some(tok => queryLower.includes(tok));
}

async function buildYataPromptContext(query = '') {
    const cleanQuery = String(query || '').trim();
    const triggered = shouldTriggerYataForeignStock(cleanQuery);
    if (!triggered) {
        return { triggered: false, ok: false, countryCount: 0, itemsInjected: 0, contextBlock: '', snapshot: null };
    }

    const snap = await fetchYataForeignStock({ query: cleanQuery });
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

    const qLow = cleanQuery.toLowerCase();
    const plushiesAndFlowers = snap.allItems.filter(it => it.category === 'plushie' || it.category === 'flower');
    const ge200 = plushiesAndFlowers
        .filter(it => it.quantity >= 200)
        .sort((a, b) => b.quantity - a.quantity || a.cost - b.cost);
    const under200InStock = plushiesAndFlowers
        .filter(it => it.quantity > 0 && it.quantity < 200)
        .sort((a, b) => b.quantity - a.quantity);
    const soldOutMajor = snap.allItems
        .filter(it => it.quantity === 0 && (it.category === 'plushie' || it.category === 'flower' || it.category === 'xanax'))
        .sort((a, b) => a.country.localeCompare(b.country) || a.name.localeCompare(b.name));

    const lines = [];
    lines.push('═══ LIVE_YATA_FOREIGN_STOCK (CROWDSOURCED SNAPSHOT FROM https://yata.yt/api/v1/travel/export/) ═══');
    lines.push(`Feed Status: ${snap.source.toUpperCase()}${snap.stale ? ' (STALE FALLBACK)' : ''} | Countries Scanned: ${snap.countryCount}/11 | YATA Snapshot Cache Age: ${snap.cacheAgeSeconds}s`);
    lines.push('Rule: Crowdsourced by traveling players (not guaranteed real-time on Torn servers; restock ticks align with 15-minute clock marks :00, :15, :30, :45, never exact countdowns). ALWAYS cite each country\'s snapshot age ("updated Xm ago via YATA").');

    lines.push('');
    lines.push('PRE-SORTED PLUSHIES & FLOWERS WITH >= 200 UNITS ON SHELF (HIGHEST STOCK FIRST):');
    if (ge200.length > 0) {
        ge200.forEach((it, idx) => {
            lines.push(`  #${idx + 1}: ${it.name} (${it.country}) — qty ${it.quantity.toLocaleString()} | buy ${formatUsd(it.cost)} each | updated ${it.ageMinutes !== null ? `${it.ageMinutes}m ago` : 'unknown age'} via YATA`);
        });
    } else {
        lines.push('  NONE — Zero plushies or flowers currently have >= 200 units on YATA.');
    }

    if (under200InStock.length > 0) {
        lines.push('');
        lines.push('OTHER IN-STOCK PLUSHIES & FLOWERS (1–199 UNITS):');
        for (const it of under200InStock) {
            lines.push(`  • ${it.name} (${it.country}): qty ${it.quantity.toLocaleString()} | buy ${formatUsd(it.cost)} | updated ${it.ageMinutes !== null ? `${it.ageMinutes}m ago` : 'unknown'}`);
        }
    }

    lines.push('');
    lines.push('SOLD-OUT (0 STOCK) MAJOR PLUSHIES, FLOWERS & XANAX:');
    if (soldOutMajor.length > 0) {
        for (const it of soldOutMajor) {
            lines.push(`  • ${it.name} (${it.country}): qty 0 (SOLD OUT) | shop price ${formatUsd(it.cost)} | updated ${it.ageMinutes !== null ? `${it.ageMinutes}m ago` : 'unknown'}`);
        }
    } else {
        lines.push('  NONE — All major plushies, flowers, and Xanax currently report > 0 stock.');
    }

    lines.push('');
    lines.push('ALL 11 COUNTRIES — KEY TRAVEL ITEMS (PLUSHIES, FLOWERS, XANAX, SHARK FIN, TURTLE SHELL, QUERY MATCHES):');
    let injectedItemCount = 0;
    for (const c of snap.countries) {
        const keyItems = c.items.filter(it =>
            it.category !== 'other' || queryMatchesItem(it.name, qLow)
        );
        const listToShow = keyItems.length > 0 ? keyItems : c.items.slice(0, 8);
        injectedItemCount += listToShow.length;
        const formatted = listToShow.map(it =>
            `${it.name}: ${it.quantity === 0 ? '0 (SOLD OUT)' : it.quantity.toLocaleString()} @ ${formatUsd(it.cost)}`
        ).join(' | ');
        const ageTxt = c.ageMinutes !== null ? `updated ${c.ageMinutes}m ago` : 'age unknown';
        lines.push(`  • ${c.country} [${c.code}] (${ageTxt} via YATA): ${formatted || 'No items reported'}`);
    }
    lines.push('═══════════════════════════════════════════════════════════════════════════════════════════\n');

    console.log(`[YATA Foreign Stock] Injected LIVE_YATA_FOREIGN_STOCK into LLM prompt | Countries=${snap.countryCount} | ItemsInjected=${injectedItemCount} | >=200=${ge200.length} | 0Stock=${soldOutMajor.length}`);

    return {
        triggered: true,
        ok: true,
        countryCount: snap.countryCount,
        itemsInjected: injectedItemCount,
        ge200Count: ge200.length,
        soldOutCount: soldOutMajor.length,
        contextBlock: lines.join('\n') + '\n',
        snapshot: snap
    };
}

module.exports = {
    YATA_EXPORT_URL,
    YATA_CACHE_TTL_MS,
    YATA_COUNTRIES,
    shouldTriggerYataForeignStock,
    fetchYataForeignStock,
    buildYataPromptContext,
    parseYataPayload
};
