'use strict';

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const CACHE_FILE = path.join(DATA_DIR, 'greasyfork_torn_scripts.json');
const CUSTOM_MANIFEST = path.join(__dirname, '..', 'public', 'userscripts', 'custom-scripts.json');
const REFRESH_INTERVAL_MS = 8 * 60 * 60 * 1000; // 8 hours
const PAGE_DELAY_MS = 350;

let _cachedGfScripts = [];
let _lastUpdated = 0;
let _syncing = false;
let _syncPromise = null;
let _idfMap = new Map();

// ─── Layer 1: Torn Domain Concept & Synonym Expansion Map ────────────────────
const INTENT_CLUSTERS = [
    {
        label: 'Stats & Scouting',
        triggers: ['beat', 'stronger', 'win', 'who to attack', 'enemy stats', 'battle stats', 'bs', 'fair fight', 'ff', 'spy', 'scouter', 'estimate', 'stat', 'target'],
        expansions: ['battle stats', 'bs', 'ff scouter', 'fair fight', 'spy', 'stat estimator', 'target', 'attack', 'war', 'tornstats', 'yata']
    },
    {
        label: 'Faction Worth & Valuation',
        triggers: ['faction worth', 'how much is a faction', 'buy a faction', 'sell faction', 'faction price', 'faction value', 'shell'],
        expansions: ['faction worth', 'valuation', 'respect', 'cache', 'oc revenue', 'networth', 'value', 'buy', 'shell']
    },
    {
        label: 'Travel & Flying',
        triggers: ['flying', 'fly', 'abroad', 'plushie', 'plushies', 'flower', 'flowers', 'foreign', 'make money flying', 'cheap', 'travel'],
        expansions: ['travel', 'abroad', 'yata', 'plushie', 'flower', 'flight', 'foreign', 'stock', 'run', 'profit', 'cayman', 'mexico', 'uk', 'japan', 'china']
    },
    {
        label: 'Market & Anti-Mug',
        triggers: ['mug', 'mugged', 'buy mug', 'bazaar', 'undercut', 'cheap items', 'snipe', 'sell items', 'market', 'auction', 'bunker', 'rw', 'price'],
        expansions: ['bazaar', 'item market', 'mug', 'buy mug', 'price', 'snipe', 'trader', 'receipt', 'auction', 'bunker', 'rw', 'shield', 'self hosp']
    },
    {
        label: 'Crimes & OC',
        triggers: ['crime', 'crimes', 'cracking', 'shoplift', 'shoplifting', 'burglary', 'graffiti', 'pickpocket', 'scamming', 'nerve', 'oc', 'organized crime', 'cpr'],
        expansions: ['crimes 2.0', 'cracking', 'shoplifting', 'burglary', 'graffiti', 'pickpocketing', 'scamming', 'nerve', 'oc', 'organized crime', 'cpr']
    },
    {
        label: 'War & Chains',
        triggers: ['war', 'ranked war', 'chain', 'hospital', 'hosp', 'retal', 'retaliate', 'revive', 'wall', 'assist', 'dibs', 'claim', 'med out'],
        expansions: ['ranked war', 'rw', 'chain', 'hospital', 'hosp', 'timer', 'retal', 'retaliation', 'revive', 'faction', 'wall', 'assist', 'dibs', 'claim']
    },
    {
        label: 'Gym & Training',
        triggers: ['gym', 'train', 'happy jump', 'edvd', 'xanax', 'energy', 'cooldown', 'booster', 'drug', 'refill', 'gains'],
        expansions: ['gym', 'train', 'happy jump', 'edvd', 'xanax', 'energy', 'cooldown', 'booster', 'drug', 'refill', 'steadfast']
    },
    {
        label: 'Company & Director',
        triggers: ['company', 'director', 'employee', 'addiction', 'rehab', 'trains', 'payroll', 'stock', 'restock'],
        expansions: ['company', 'director', 'employee', 'addiction', 'rehab', 'trains', 'stock', 'payroll', 'effectiveness']
    },
    {
        label: 'Casino & Racing',
        triggers: ['gamble', 'casino', 'poker', 'blackjack', 'roulette', 'rr', 'slots', 'bookie', 'racing', 'car', 'track', 'lap'],
        expansions: ['casino', 'poker', 'blackjack', 'rr', 'russian roulette', 'slots', 'bookie', 'racing', 'car', 'track', 'lap']
    },
    {
        label: 'Mobile & TornPDA',
        triggers: ['phone', 'mobile', 'pda', 'tornpda', 'android', 'ios'],
        expansions: ['tornpda', 'pda', 'mobile', 'pda-apikey']
    }
];

const CATEGORY_RULES = [
    { tag: 'War & Chains', re: /\b(war|ranked war|rw|chain|retal|retaliation|revive|hosp|hospital|wall|dibs|med.?out|elimination|halloween)\b/i },
    { tag: 'Stats & Scouting', re: /\b(battle stat|stat|scouter|ff|fair fight|spy|tornstats|estimate|target)\b/i },
    { tag: 'Market & Trading', re: /\b(bazaar|market|mug|snipe|auction|trade|trader|price|receipt|bunker|worth|valuation)\b/i },
    { tag: 'Travel & Flying', re: /\b(travel|abroad|fly|flight|plushie|flower|foreign|yata|airstrip)\b/i },
    { tag: 'Crimes & OC', re: /\b(crime|crimes|cracking|shoplift|burglary|graffiti|pickpocket|scamming|nerve|organized crime|\boc\b|cpr)\b/i },
    { tag: 'Gym & Training', re: /\b(gym|train|happy jump|edvd|xanax|energy|cooldown|booster|drug|refill)\b/i },
    { tag: 'Company & Jobs', re: /\b(company|director|employee|payroll|addiction|rehab|job)\b/i },
    { tag: 'Casino & Racing', re: /\b(casino|poker|blackjack|roulette|slots|bookie|racing|race|track|lap)\b/i }
];

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function tokenize(str) {
    return String(str || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
        .split(/\s+/)
        .filter(t => t.length >= 2);
}

function trigrams(s) {
    const clean = '  ' + String(s || '').toLowerCase() + '  ';
    const set = new Set();
    for (let i = 0; i <= clean.length - 3; i++) set.add(clean.slice(i, i + 3));
    return set;
}

function trigramSim(a, b) {
    if (!a || !b) return 0;
    const ta = trigrams(a), tb = trigrams(b);
    let inter = 0;
    for (const x of ta) if (tb.has(x)) inter++;
    return (2 * inter) / (ta.size + tb.size || 1);
}

function autoTagScript(s) {
    const text = `${s.name || ''} ${s.description || ''} ${s.semantic_notes || ''}`;
    const tags = new Set(Array.isArray(s.tags) ? s.tags : []);
    if (s.is_custom) tags.add('FactionOS Originals');
    for (const rule of CATEGORY_RULES) {
        if (rule.re.test(text)) tags.add(rule.tag);
    }
    if (tags.size === 0 || (tags.size === 1 && tags.has('FactionOS Originals'))) {
        tags.add('UI & QoL');
    }
    const pdaCompat = Boolean(s.pda_compatible) || /\b(tornpda|torn\s*pda|pda)\b/i.test(text);
    return { tags: [...tags], pda_compatible: pdaCompat };
}

function normalizeGreasyForkScript(raw) {
    const users = Array.isArray(raw.users) ? raw.users : [];
    const base = {
        id: `gf-${raw.id}`,
        gf_id: raw.id,
        name: String(raw.name || 'Untitled Script'),
        description: String(raw.description || ''),
        version: String(raw.version || '1.0'),
        author: String(users[0]?.name || 'Unknown'),
        total_installs: Number(raw.total_installs || 0),
        daily_installs: Number(raw.daily_installs || 0),
        good_ratings: Number(raw.good_ratings || 0),
        ok_ratings: Number(raw.ok_ratings || 0),
        bad_ratings: Number(raw.bad_ratings || 0),
        fan_score: Number(raw.fan_score || 0),
        created_at: raw.created_at || null,
        code_updated_at: raw.code_updated_at || raw.created_at || null,
        page_url: raw.url || `https://greasyfork.org/en/scripts/${raw.id}`,
        install_url: raw.code_url || `https://greasyfork.org/en/scripts/${raw.id}/code/script.user.js`,
        source: 'greasyfork',
        is_custom: false,
        semantic_notes: ''
    };
    const tagged = autoTagScript(base);
    return { ...base, ...tagged };
}

function loadCustomScripts() {
    try {
        if (!fs.existsSync(CUSTOM_MANIFEST)) return [];
        const raw = JSON.parse(fs.readFileSync(CUSTOM_MANIFEST, 'utf8'));
        return (Array.isArray(raw) ? raw : []).map(item => {
            const tagged = autoTagScript(item);
            return {
                ...item,
                source: 'factionos',
                is_custom: true,
                tags: tagged.tags,
                pda_compatible: tagged.pda_compatible
            };
        });
    } catch (e) {
        console.warn('[ScriptsService] Failed reading custom-scripts.json:', e.message);
        return [];
    }
}

function rebuildIdf(scripts) {
    const df = new Map();
    const n = Math.max(1, scripts.length);
    for (const s of scripts) {
        const toks = new Set(tokenize(`${s.name} ${s.description} ${(s.tags || []).join(' ')} ${s.semantic_notes || ''}`));
        for (const t of toks) df.set(t, (df.get(t) || 0) + 1);
    }
    const idf = new Map();
    for (const [t, c] of df.entries()) {
        idf.set(t, Math.log((n + 1) / (c + 1)) + 1);
    }
    _idfMap = idf;
}

function loadDiskCache() {
    try {
        if (fs.existsSync(CACHE_FILE)) {
            const parsed = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
            if (Array.isArray(parsed.scripts)) {
                _cachedGfScripts = parsed.scripts.map(s => ({ ...s, ...autoTagScript(s) }));
                _lastUpdated = Number(parsed.lastUpdated || 0);
                rebuildIdf(getAllScripts());
                return true;
            }
        }
    } catch (e) {
        console.warn('[ScriptsService] Disk cache read warning:', e.message);
    }
    return false;
}

function parseUserScriptHeader(code, fallbackName, downloadUrl, pageUrl, authorFallback, pdaCompat = false) {
    const getMeta = (tag) => {
        const m = String(code || '').match(new RegExp(`//\\s*@${tag}\\s+([^\\r\\n]+)`, 'i'));
        return m ? m[1].trim() : '';
    };
    const name = getMeta('name') || fallbackName;
    const description = getMeta('description') || 'Community Torn City userscript.';
    const version = getMeta('version') || '1.0';
    const author = getMeta('author') || authorFallback || 'Community';
    const base = {
        id: 'gh-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
        name,
        description,
        version,
        author,
        total_installs: 0,
        daily_installs: 0,
        good_ratings: 0,
        ok_ratings: 0,
        bad_ratings: 0,
        fan_score: 0,
        created_at: null,
        code_updated_at: new Date().toISOString(),
        page_url: pageUrl,
        install_url: downloadUrl,
        source: 'greasyfork',
        is_custom: false,
        pda_compatible: pdaCompat,
        semantic_notes: ''
    };
    const tagged = autoTagScript(base);
    return { ...base, ...tagged };
}

async function fetchCommunityFallbackCatalog() {
    const collected = [];
    const seenIds = new Set();

    // Source A: TornPDA TornTools Greasy Fork catalog + live Greasy Fork JSON hydration
    try {
        const ttRes = await fetch('https://raw.githubusercontent.com/Manuito83/torn-pda/master/userscripts/catalog/torntools.json', {
            signal: AbortSignal.timeout(10000)
        });
        if (ttRes.ok) {
            const ttData = await ttRes.json();
            const list = Array.isArray(ttData.scripts) ? ttData.scripts : [];
            const batchSize = 5;
            for (let i = 0; i < list.length; i += batchSize) {
                const batch = list.slice(i, i + batchSize);
                const results = await Promise.all(batch.map(async (item) => {
                    const gfId = item.greasyforkId;
                    if (gfId) {
                        try {
                            const r = await fetch(`https://greasyfork.org/en/scripts/${gfId}.json`, { signal: AbortSignal.timeout(6000) });
                            if (r.ok) {
                                const raw = await r.json();
                                const norm = normalizeGreasyForkScript(raw);
                                if (!norm.description && item.description) norm.description = item.description;
                                return norm;
                            }
                        } catch (_) {}
                    }
                    const base = {
                        id: gfId ? `gf-${gfId}` : item.id,
                        gf_id: gfId || null,
                        name: `TORN: TornTools - ${item.name}`,
                        description: item.description || '',
                        version: '1.0',
                        author: 'DeKleineKobini & TornTools',
                        total_installs: 500,
                        daily_installs: 2,
                        good_ratings: 10,
                        ok_ratings: 0,
                        bad_ratings: 0,
                        fan_score: 10,
                        created_at: null,
                        code_updated_at: ttData.updated || new Date().toISOString(),
                        page_url: item.pageUrl || '',
                        install_url: item.downloadUrl || '',
                        source: 'greasyfork',
                        is_custom: false,
                        pda_compatible: true,
                        semantic_notes: item.category || ''
                    };
                    return { ...base, ...autoTagScript(base) };
                }));
                for (const s of results) {
                    if (s && !seenIds.has(s.id)) { seenIds.add(s.id); collected.push(s); }
                }
                await sleep(150);
            }
        }
    } catch (e) {
        console.warn('[ScriptsService] TornTools catalog warning:', e.message);
    }

    // Source B: TornPDA official userscripts folder on GitHub
    try {
        const pdaRes = await fetch('https://api.github.com/repos/Manuito83/torn-pda/contents/userscripts', {
            headers: { 'User-Agent': 'FactionOS-ScriptsHub/1.0' },
            signal: AbortSignal.timeout(8000)
        });
        if (pdaRes.ok) {
            const files = await pdaRes.json();
            const jsFiles = (Array.isArray(files) ? files : []).filter(f => f.name && f.name.endsWith('.js') && !f.name.startsWith('TornPDA_') && !f.name.startsWith('GMforPDA'));
            await Promise.all(jsFiles.map(async (f) => {
                try {
                    const codeRes = await fetch(f.download_url, { signal: AbortSignal.timeout(6000) });
                    if (!codeRes.ok) return;
                    const code = await codeRes.text();
                    const s = parseUserScriptHeader(code, f.name.replace(/\.user\.js$|\.js$/i, ''), f.download_url, f.html_url, 'TornPDA Community', true);
                    s.total_installs = Math.max(s.total_installs, 1200);
                    s.good_ratings = Math.max(s.good_ratings, 15);
                    if (!seenIds.has(s.id)) { seenIds.add(s.id); collected.push(s); }
                } catch (_) {}
            }));
        }
    } catch (_) {}

    // Source C: Public Torn GitHub userscript repositories
    const ghRepos = [
        { repo: 'f2404/torn-userscripts', author: 'f2404' },
        { repo: 'tdup-torn/userscripts', author: 'tdup-torn' },
        { repo: 'sid-the-sloth1/torn-qol-scripts', author: 'sid-the-sloth1' },
        { repo: 'cryosis7/torn_userscripts', author: 'cryosis7' }
    ];
    for (const { repo, author } of ghRepos) {
        try {
            const r = await fetch(`https://api.github.com/repos/${repo}/contents`, {
                headers: { 'User-Agent': 'FactionOS-ScriptsHub/1.0' },
                signal: AbortSignal.timeout(8000)
            });
            if (!r.ok) continue;
            const entries = await r.json();
            const userJs = (Array.isArray(entries) ? entries : []).filter(f => f.name && f.name.endsWith('.user.js')).slice(0, 20);
            await Promise.all(userJs.map(async (f) => {
                try {
                    const cr = await fetch(f.download_url, { signal: AbortSignal.timeout(6000) });
                    if (!cr.ok) return;
                    const code = await cr.text();
                    const s = parseUserScriptHeader(code, f.name.replace(/\.user\.js$/i, ''), f.download_url, f.html_url, author, false);
                    s.total_installs = Math.max(s.total_installs, 350);
                    if (!seenIds.has(s.id)) { seenIds.add(s.id); collected.push(s); }
                } catch (_) {}
            }));
        } catch (_) {}
    }

    return collected;
}

async function refreshGreasyForkCatalog() {
    if (_syncing && _syncPromise) return _syncPromise;
    _syncing = true;
    _syncPromise = (async () => {
        let collected = [];
        const MAX_PAGES = 45;
        try {
            for (let page = 1; page <= MAX_PAGES; page++) {
                const url = `https://greasyfork.org/en/scripts/by-site/torn.com.json?page=${page}`;
                const res = await fetch(url, {
                    headers: { 'User-Agent': 'FactionOS-ScriptsHub/1.0 (+https://faction-os.duckdns.org)' },
                    signal: AbortSignal.timeout(12000)
                });
                if (!res.ok) {
                    console.warn(`[ScriptsService] Greasy Fork page ${page} returned HTTP ${res.status}`);
                    break;
                }
                const arr = await res.json();
                if (!Array.isArray(arr) || arr.length === 0) break;
                for (const item of arr) {
                    collected.push(normalizeGreasyForkScript(item));
                }
                if (arr.length < 20) break;
                await sleep(PAGE_DELAY_MS);
            }

            if (collected.length === 0) {
                console.log('[ScriptsService] Falling back to TornTools/GreasyFork-ID + TornPDA + GitHub Torn script catalog...');
                collected = await fetchCommunityFallbackCatalog();
            }

            if (collected.length > 0) {
                _cachedGfScripts = collected;
                _lastUpdated = Date.now();
                if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
                fs.writeFileSync(CACHE_FILE, JSON.stringify({ lastUpdated: _lastUpdated, scripts: _cachedGfScripts }));
                rebuildIdf(getAllScripts());
                console.log(`[ScriptsService] Indexed ${_cachedGfScripts.length} community Torn scripts.`);
            }
        } catch (err) {
            console.warn('[ScriptsService] Catalog crawl error:', err.message);
        } finally {
            _syncing = false;
            _syncPromise = null;
        }
        return { count: _cachedGfScripts.length, lastUpdated: _lastUpdated };
    })();
    return _syncPromise;
}

function getAllScripts() {
    const custom = loadCustomScripts();
    return [...custom, ..._cachedGfScripts];
}

function expandIntentQuery(rawQuery) {
    const qLower = String(rawQuery || '').toLowerCase().trim();
    const matchedClusters = [];
    const expandedTokens = new Set(tokenize(qLower));

    for (const cluster of INTENT_CLUSTERS) {
        let hit = false;
        for (const trig of cluster.triggers) {
            if (qLower.includes(trig) || trigramSim(qLower, trig) >= 0.45) {
                hit = true;
                break;
            }
        }
        if (hit) {
            matchedClusters.push(cluster.label);
            for (const exp of cluster.expansions) {
                for (const tok of tokenize(exp)) expandedTokens.add(tok);
            }
        }
    }
    return { qLower, rawTokens: tokenize(qLower), expandedTokens: [...expandedTokens], matchedClusters };
}

function searchScripts(query, opts = {}) {
    const all = getAllScripts();
    const { category, pdaOnly, updatedWithinYear, sort = 'semantic' } = opts;
    const nowMs = Date.now();
    const oneYearMs = 365 * 86400 * 1000;

    let filtered = all.filter(s => {
        if (category && category !== 'All' && !(s.tags || []).includes(category)) return false;
        if (pdaOnly && !s.pda_compatible) return false;
        if (updatedWithinYear) {
            const upd = s.code_updated_at ? new Date(s.code_updated_at).getTime() : 0;
            if (!upd || (nowMs - upd) > oneYearMs) return false;
        }
        return true;
    });

    const q = String(query || '').trim();
    if (q) {
        const { qLower, rawTokens, expandedTokens, matchedClusters } = expandIntentQuery(q);
        const scored = [];

        for (const s of filtered) {
            const titleLower = String(s.name || '').toLowerCase();
            const descLower = String(s.description || '').toLowerCase();
            const semLower = String(s.semantic_notes || '').toLowerCase();
            const fullText = `${titleLower} ${descLower} ${(s.tags || []).join(' ').toLowerCase()} ${semLower}`;
            const docTokens = tokenize(fullText);
            const docTokenSet = new Set(docTokens);

            let exactScore = 0;
            if (titleLower.includes(qLower)) exactScore += 28;
            if (descLower.includes(qLower)) exactScore += 14;

            let tfidfScore = 0;
            let matchedRawCount = 0;
            for (const rt of rawTokens) {
                if (docTokenSet.has(rt)) {
                    matchedRawCount++;
                    tfidfScore += (_idfMap.get(rt) || 1.5) * (titleLower.includes(rt) ? 3.2 : 1.6);
                } else {
                    // Fuzzy typo tolerance against doc tokens
                    let bestFuzz = 0;
                    for (const dt of docTokenSet) {
                        if (Math.abs(dt.length - rt.length) > 3) continue;
                        const sim = trigramSim(rt, dt);
                        if (sim > bestFuzz) bestFuzz = sim;
                    }
                    if (bestFuzz >= 0.42) tfidfScore += bestFuzz * 3.0;
                }
            }

            let intentScore = 0;
            for (const et of expandedTokens) {
                if (docTokenSet.has(et)) {
                    intentScore += (_idfMap.get(et) || 1.2) * (titleLower.includes(et) ? 1.8 : 0.9);
                }
            }

            const titleFuzz = trigramSim(qLower, titleLower) * 12;
            const totalRel = exactScore + tfidfScore + intentScore + titleFuzz;
            if (totalRel < 2.2) continue;

            const customBoost = s.is_custom ? 8 : 0;
            const popTieBreaker = Math.log10((s.total_installs || 0) + 1) * 1.4;
            const finalScore = totalRel + customBoost + popTieBreaker;

            const isIntentSurface = matchedRawCount === 0 && matchedClusters.length > 0;
            scored.push({
                ...s,
                _score: Number(finalScore.toFixed(2)),
                intent_match: isIntentSurface ? `Intent match: ${matchedClusters[0]}` : (matchedClusters.length > 0 && exactScore === 0 ? `Intent match: ${matchedClusters[0]}` : null)
            });
        }

        filtered = scored;
    }

    // Sorting
    filtered.sort((a, b) => {
        if (sort === 'installs') return (b.total_installs || 0) - (a.total_installs || 0);
        if (sort === 'daily') return (b.daily_installs || 0) - (a.daily_installs || 0);
        if (sort === 'rating') return (b.fan_score || b.good_ratings || 0) - (a.fan_score || a.good_ratings || 0);
        if (sort === 'updated') return new Date(b.code_updated_at || 0).getTime() - new Date(a.code_updated_at || 0).getTime();
        if (q) return (b._score || 0) - (a._score || 0);
        if (a.is_custom !== b.is_custom) return a.is_custom ? -1 : 1;
        return (b.total_installs || 0) - (a.total_installs || 0);
    });

    return filtered;
}

function initScriptsService() {
    loadDiskCache();
    rebuildIdf(getAllScripts());
    const age = Date.now() - _lastUpdated;
    if (_cachedGfScripts.length === 0 || age > REFRESH_INTERVAL_MS) {
        refreshGreasyForkCatalog().catch(() => {});
    }
    const timer = setInterval(() => {
        refreshGreasyForkCatalog().catch(() => {});
    }, REFRESH_INTERVAL_MS);
    if (timer.unref) timer.unref();
}

function getStatus() {
    return {
        lastUpdated: _lastUpdated,
        syncing: _syncing,
        totalCount: getAllScripts().length,
        gfCount: _cachedGfScripts.length
    };
}

module.exports = {
    initScriptsService,
    refreshGreasyForkCatalog,
    getAllScripts,
    searchScripts,
    getStatus
};
