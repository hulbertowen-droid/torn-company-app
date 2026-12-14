'use strict';

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const CACHE_FILE = path.join(DATA_DIR, 'greasyfork_torn_scripts.json');
const COMMUNITY_DB_FILE = path.join(DATA_DIR, 'community_scripts.json');
const INSTALL_COUNTS_FILE = path.join(DATA_DIR, 'script_installs.json');
const COMMUNITY_SCRIPTS_DIR = path.join(__dirname, '..', 'public', 'userscripts', 'community');
const CUSTOM_MANIFEST = path.join(__dirname, '..', 'public', 'userscripts', 'custom-scripts.json');
const REFRESH_INTERVAL_MS = 12 * 60 * 60 * 1000; // 12 hours
const PAGE_DELAY_MS = 850;

const CURATED_GF_IDS = [
    535292 // FF Scouter V2
];

const TORN_GITHUB_ORGS = [
    'xedx',
    'Kwack-Torn',
    'Weav3r',
    'f2404',
    'Heasleys',
    'DeKleineKobini',
    'tdup-torn',
    'sid-the-sloth1',
    'cryosis7',
    'sulsay',
    'Mephiles',
    'Allenone'
];

const STATIC_TORN_REPOS = [
    ['f2404/torn-userscripts', 'f2404'],
    ['tdup-torn/userscripts', 'tdup-torn'],
    ['sid-the-sloth1/torn-qol-scripts', 'sid-the-sloth1'],
    ['cryosis7/torn_userscripts', 'cryosis7'],
    ['mikihisa123/Torn-Cracking-Helper', 'mikihisa123'],
    ['kzon94/torn-cracking-tool', 'kzon94'],
    ['thedanielgoodwin/torn-item-market-pricer', 'thedanielgoodwin'],
    ['cryosis7/torn-bazaar-listings-scanner', 'cryosis7'],
    ['JustWeaver/W3T-Bazaars', 'JustWeaver'],
    ['BettyButcher/TornCentral-TravelRun', 'BettyButcher'],
    ['kotek14/tornprice', 'kotek14'],
    ['Quantarallax/Torn-City-Racing-Commentary', 'Quantarallax'],
    ['autumn-grey/tornScripts', 'autumn-grey'],
    ['Annosz/torn-userscripts', 'Annosz'],
    ['doitsburger/doits-scripts', 'doitsburger'],
    ['hitful/torn-userscripts', 'hitful'],
    ['michal-stefaniak/torn-scripts', 'michal-stefaniak'],
    ['citizen-123/TornUserScripts', 'citizen-123'],
    ['jgonyea/torncat-userscripts', 'jgonyea'],
    ['Snxhit/torn-userscripts', 'Snxhit'],
    ['spiffer10/wartorn-companion', 'spiffer10'],
    ['indiana/torn-auto-pricer', 'indiana'],
    ['XeiDaMoKa/Torn', 'XeiDaMoKa'],
    ['LittleBigDev/TornCrimeHelper', 'LittleBigDev'],
    ['swervelord/torn-cracker', 'swervelord'],
    ['Eaglewing91/crimes-2-slow', 'Eaglewing91'],
    ['AvengerRed/torn-crime-item-tagger', 'AvengerRed'],
    ['mnuck/torn-scamless', 'mnuck'],
    ['Eaglewing91/OC-Item-Audit', 'Eaglewing91'],
    ['Grussniffer/Warbuddy', 'Grussniffer'],
    ['campbell996/RWPH', 'campbell996'],
    ['Voidsmith-Industries/Torn-Company-Training-Manager', 'Voidsmith-Industries'],
    ['Morrakiu/torn-company-manager', 'Morrakiu']
];

const STOP_WORDS = new Set([
    'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'am',
    'can', 'could', 'do', 'does', 'did', 'will', 'would', 'should',
    'if', 'i', 'me', 'my', 'we', 'our', 'you', 'your', 'they', 'it',
    'to', 'for', 'of', 'in', 'on', 'at', 'by', 'with', 'from', 'as',
    'get', 'getting', 'make', 'making', 'see', 'look', 'find', 'want',
    'how', 'much', 'many', 'what', 'which', 'who', 'when', 'where', 'why',
    'script', 'scripts', 'userscript', 'torn', 'city', 'use', 'using', 'help', 'helper', 'that', 'this'
]);

const GENERIC_INTENT_NOISE = new Set(['money', 'cash', 'item', 'items', 'fast', 'quick', 'best', 'good', 'easy', 'auto', 'tool', 'tools']);

let _cachedCommunityScripts = [];
let _lastUpdated = 0;
let _syncing = false;
let _syncPromise = null;
let _idfMap = new Map();

const _syncStatus = {
    state: 'ready', // 'syncing' | 'ready' | 'error'
    current_source: '',
    current_page: 0,
    total_indexed: 0,
    counts_by_source: { greasyfork: 0, github: 0, factionos: 0, community: 0 },
    needs_browser_sync: false,
    last_error: null,
    started_at: null,
    last_completed_at: null,
    warnings: []
};

const INTENT_CLUSTERS = [
    {
        label: 'Stats & Scouting',
        triggers: ['beat', 'stronger', 'win', 'who to attack', 'enemy stats', 'battle stats', 'bs', 'fair fight', 'ff', 'ff scouter', 'scouter', 'spy', 'estimate', 'stat', 'target'],
        expansions: ['battle stats', 'bs', 'ff scouter', 'fair fight', 'spy', 'stat estimator', 'target', 'attack', 'tornstats', 'yata']
    },
    {
        label: 'Faction Worth & Valuation',
        triggers: ['faction worth', 'how much is a faction', 'buy a faction', 'sell faction', 'faction price', 'faction value', 'shell'],
        expansions: ['faction worth', 'valuation', 'respect', 'cache', 'oc revenue', 'networth', 'value', 'buy', 'shell']
    },
    {
        label: 'Travel & Flying',
        triggers: ['flying', 'fly', 'abroad', 'plushie', 'plushies', 'flower', 'flowers', 'foreign', 'travel'],
        expansions: ['travel', 'abroad', 'yata', 'plushie', 'flower', 'flight', 'foreign', 'stock', 'run', 'profit', 'cayman', 'mexico', 'uk', 'japan', 'china']
    },
    {
        label: 'Market & Anti-Mug',
        triggers: ['mug', 'mugged', 'buy mug', 'bazaar', 'undercut', 'cheap items', 'snipe', 'sell items', 'market', 'auction', 'bunker', 'rw', 'price'],
        expansions: ['bazaar', 'item market', 'mug', 'buy mug', 'price', 'snipe', 'trader', 'receipt', 'auction', 'bunker', 'rw', 'shield', 'self hosp']
    },
    {
        label: 'Crimes & OC',
        triggers: ['crime', 'crimes', 'cracking', 'crack', 'shoplift', 'shoplifting', 'burglary', 'graffiti', 'pickpocket', 'scamming', 'nerve', 'oc', 'organized crime', 'cpr'],
        expansions: ['crimes 2.0', 'cracking', 'shoplifting', 'burglary', 'graffiti', 'pickpocketing', 'scamming', 'nerve', 'oc', 'organized crime', 'cpr']
    },
    {
        label: 'War & Chains',
        triggers: ['war', 'ranked war', 'chain', 'hospital', 'hosp', 'retal', 'retaliate', 'revive', 'wall', 'assist', 'dibs', 'claim', 'med out'],
        expansions: ['ranked war', 'rw', 'chain', 'hospital', 'hosp', 'timer', 'retal', 'retaliation', 'revive', 'faction', 'wall', 'assist', 'claim']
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
        triggers: ['gamble', 'casino', 'poker', 'blackjack', 'roulette', 'rr', 'slots', 'bookie', 'racing', 'race', 'car', 'track', 'lap'],
        expansions: ['casino', 'poker', 'blackjack', 'rr', 'russian roulette', 'slots', 'bookie', 'racing', 'race', 'car', 'track', 'lap']
    },
    {
        label: 'Mobile & TornPDA',
        triggers: ['phone', 'mobile', 'pda', 'tornpda', 'android', 'ios'],
        expansions: ['tornpda', 'pda', 'mobile', 'pda-apikey']
    }
];

const CATEGORY_RULES = [
    { tag: 'Casino & Racing', re: /\b(casino|poker|blackjack|roulette|slots|bookie|racing|race|races|pitwall|telemetry|lap)\b/i },
    { tag: 'War & Chains', re: /\b(war|ranked war|rw|chain|retal|retaliation|revive|hosp|hospital|wall|dibs|med.?out)\b/i },
    { tag: 'Stats & Scouting', re: /\b(battle stat|scouter|ff scouter|\bff\b|fair fight|spy|tornstats|estimate|stat estimator)\b/i },
    { tag: 'Market & Trading', re: /\b(bazaar|item market|mug|snipe|auction|trader|pricer|receipt|bunker|worth|valuation)\b/i },
    { tag: 'Travel & Flying', re: /\b(travel|abroad|fly|flight|plushie|flower|foreign|airstrip)\b/i },
    { tag: 'Crimes & OC', re: /\b(crime|crimes|cracking|crack\b|shoplift|shoplifting|burglary|graffiti|pickpocket|scamming|nerve|organized crime|\boc\b|cpr)\b/i },
    { tag: 'Gym & Training', re: /\b(gym|happy jump|edvd|xanax|energy|cooldown|booster|drug|refill)\b/i },
    { tag: 'Company & Jobs', re: /\b(company|director|employee|payroll|addiction|rehab)\b/i }
];

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function tokenize(str, stripStopWords = false) {
    const toks = String(str || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
        .split(/\s+/)
        .filter(t => t.length >= 2);
    return stripStopWords ? toks.filter(t => !STOP_WORDS.has(t)) : toks;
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

function compareSemver(a, b) {
    const pa = String(a || '0').replace(/^v/i, '').split(/[^\d]+/).filter(Boolean).map(Number);
    const pb = String(b || '0').replace(/^v/i, '').split(/[^\d]+/).filter(Boolean).map(Number);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
        const va = pa[i] || 0, vb = pb[i] || 0;
        if (va !== vb) return va - vb;
    }
    return 0;
}

function resolveSource(pageUrl, installUrl, isCustom, isCommunity) {
    if (isCustom) return 'factionos';
    if (isCommunity) return 'community';
    const combined = `${pageUrl || ''} ${installUrl || ''}`.toLowerCase();
    if (combined.includes('greasyfork.org')) return 'greasyfork';
    if (combined.includes('github.com') || combined.includes('githubusercontent.com')) return 'github';
    return 'greasyfork';
}

function autoTagScript(s) {
    const text = `${s.name || ''} ${s.description || ''} ${s.semantic_notes || ''}`;
    const isRacing = /\b(racing|race|races|pitwall|telemetry|lap)\b/i.test(text);
    const tags = new Set(Array.isArray(s.tags) ? s.tags : []);
    if (s.is_custom) tags.add('FactionOS Originals');
    if (s.is_community) tags.add('User Submitted');
    tags.delete('Community');
    for (const rule of CATEGORY_RULES) {
        if (isRacing && (rule.tag === 'Crimes & OC' || rule.tag === 'Travel & Flying')) continue;
        if (rule.re.test(text)) tags.add(rule.tag);
    }
    if (tags.size === 0 || (tags.size === 1 && (tags.has('FactionOS Originals') || tags.has('User Submitted')))) {
        tags.add('UI & QoL');
    }
    const pdaCompat = Boolean(s.pda_compatible) || /\b(tornpda|torn\s*pda|pda)\b/i.test(text);
    const tmCompat = s.tampermonkey_compatible !== false;
    const source = resolveSource(s.page_url, s.install_url, s.is_custom, s.is_community);
    return { tags: [...tags], pda_compatible: pdaCompat, tampermonkey_compatible: tmCompat, source };
}

function normalizeGreasyForkScript(raw) {
    const users = Array.isArray(raw.users) ? raw.users : [];
    const base = {
        id: `gf-${raw.id}`,
        gf_id: raw.id,
        name: String(raw.name || 'Untitled Script'),
        description: String(raw.description || ''),
        version: String(raw.version || '1.0'),
        author: String(raw.author || users[0]?.name || 'Unknown'),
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
        tampermonkey_compatible: true,
        semantic_notes: ''
    };
    return { ...base, ...autoTagScript(base) };
}

function getGitHubHeaders() {
    const h = {
        'User-Agent': 'FactionOS-ScriptsHub',
        'Accept': 'application/vnd.github+json'
    };
    if (process.env.GITHUB_TOKEN) {
        h['Authorization'] = `Bearer ${process.env.GITHUB_TOKEN}`;
    }
    return h;
}

let _lastRateLimitRemaining = null;
async function githubApiFetch(url, timeoutMs = 8000) {
    const res = await fetch(url, { headers: getGitHubHeaders(), signal: AbortSignal.timeout(timeoutMs) });
    const rem = res.headers.get('x-ratelimit-remaining');
    if (rem !== null) _lastRateLimitRemaining = rem;
    return res;
}

function targetsTornCom(code) {
    return /\/\/\s*@(?:match|include)\s+[^\r\n]*torn\.com/i.test(String(code || ''));
}

function parseUserScriptHeader(code, fallbackName, downloadUrl, pageUrl, authorFallback, pdaCompat = false, updatedAt = null) {
    const getMeta = (tag) => {
        const m = String(code || '').match(new RegExp(`//\\s*@${tag}\\s+([^\\r\\n]+)`, 'i'));
        return m ? m[1].trim() : '';
    };
    const name = getMeta('name') || fallbackName;
    const description = getMeta('description') || 'Community Torn City userscript.';
    const version = getMeta('version') || '1.0';
    const author = getMeta('author') || authorFallback || 'Community';
    const hasPdaToken = /###PDA-APIKEY###/i.test(code || '');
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
        code_updated_at: updatedAt || new Date().toISOString(),
        page_url: pageUrl,
        install_url: downloadUrl,
        source: resolveSource(pageUrl, downloadUrl, false, false),
        is_custom: false,
        tampermonkey_compatible: true,
        pda_compatible: pdaCompat || hasPdaToken,
        semantic_notes: ''
    };
    return { ...base, ...autoTagScript(base) };
}

function deduplicateScripts(list) {
    const byKey = new Map();
    for (const s of list) {
        if (!s || !s.name) continue;
        const normName = String(s.name).toLowerCase().replace(/\bv?\d+(?:\.\d+)+\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
        const normAuthor = String(s.author || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
        const key = s.gf_id ? `gf:${s.gf_id}` : `${normName}::${normAuthor}`;
        const prev = byKey.get(key);
        if (!prev) {
            byKey.set(key, s);
            continue;
        }
        const sv = compareSemver(s.version, prev.version);
        if (sv > 0) {
            byKey.set(key, s);
        } else if (sv === 0) {
            const tNew = new Date(s.code_updated_at || 0).getTime();
            const tOld = new Date(prev.code_updated_at || 0).getTime();
            if (tNew > tOld || (s.source === 'greasyfork' && prev.source !== 'greasyfork')) {
                byKey.set(key, s);
            }
        }
    }
    return [...byKey.values()];
}

function loadInstallCounts() {
    try {
        if (fs.existsSync(INSTALL_COUNTS_FILE)) {
            return JSON.parse(fs.readFileSync(INSTALL_COUNTS_FILE, 'utf8')) || {};
        }
    } catch (_) {}
    return {};
}

function recordScriptInstall(idOrUrl) {
    if (!idOrUrl) return 0;
    const key = String(idOrUrl).trim();
    const counts = loadInstallCounts();
    counts[key] = Number(counts[key] || 0) + 1;
    try {
        if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
        fs.writeFileSync(INSTALL_COUNTS_FILE, JSON.stringify(counts, null, 2));
    } catch (_) {}
    return counts[key];
}

function loadCustomScripts() {
    try {
        if (!fs.existsSync(CUSTOM_MANIFEST)) return [];
        const raw = JSON.parse(fs.readFileSync(CUSTOM_MANIFEST, 'utf8'));
        const counts = loadInstallCounts();
        return (Array.isArray(raw) ? raw : []).map(item => ({
            ...item,
            total_installs: Number(counts[item.id] ?? counts[item.install_url] ?? 0),
            is_custom: true,
            ...autoTagScript({ ...item, is_custom: true })
        }));
    } catch (e) {
        console.warn('[ScriptsService] Failed reading custom-scripts.json:', e.message);
        return [];
    }
}

function loadCommunityScripts() {
    try {
        if (!fs.existsSync(COMMUNITY_DB_FILE)) return [];
        const raw = JSON.parse(fs.readFileSync(COMMUNITY_DB_FILE, 'utf8'));
        const counts = loadInstallCounts();
        return (Array.isArray(raw) ? raw : []).map(item => ({
            ...item,
            total_installs: Number(counts[item.id] ?? counts[item.install_url] ?? item.total_installs ?? 0),
            is_community: true,
            source: 'community',
            author: item.author_torn_id ? `${item.author_name} [${item.author_torn_id}]` : (item.author_name || 'Community'),
            code_updated_at: item.updated_at || item.created_at,
            ...autoTagScript({ ...item, is_community: true })
        }));
    } catch (e) {
        console.warn('[ScriptsService] Failed reading community_scripts.json:', e.message);
        return [];
    }
}

function saveCommunityScripts(list) {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(COMMUNITY_DB_FILE, JSON.stringify(list, null, 2));
    rebuildIdf(getAllScripts());
    updateSyncCounts();
}

function makeUniqueSlug(name, existingSlugs) {
    let base = String(name || 'script').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'torn-script';
    let slug = base;
    let i = 2;
    while (existingSlugs.has(slug)) {
        slug = `${base}-${i++}`;
    }
    return slug;
}

function rebuildIdf(scripts) {
    const df = new Map();
    const n = Math.max(1, scripts.length);
    for (const s of scripts) {
        const toks = new Set(tokenize(`${s.name} ${s.author || ''} ${s.description} ${(s.tags || []).join(' ')} ${s.semantic_notes || ''}`, true));
        for (const t of toks) df.set(t, (df.get(t) || 0) + 1);
    }
    const idf = new Map();
    for (const [t, c] of df.entries()) {
        idf.set(t, Math.log((n + 1) / (c + 1)) + 1);
    }
    _idfMap = idf;
}

function updateSyncCounts() {
    const all = getAllScripts();
    const counts = { greasyfork: 0, github: 0, factionos: 0, community: 0 };
    for (const s of all) {
        if (s.source === 'factionos') counts.factionos++;
        else if (s.source === 'community') counts.community++;
        else if (s.source === 'github') counts.github++;
        else counts.greasyfork++;
    }
    _syncStatus.total_indexed = all.length;
    _syncStatus.counts_by_source = counts;
}

function checkpointCacheToDisk(collected) {
    try {
        const deduped = deduplicateScripts([..._cachedCommunityScripts, ...collected]);
        _cachedCommunityScripts = deduped;
        _lastUpdated = Date.now();
        if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
        fs.writeFileSync(CACHE_FILE, JSON.stringify({ lastUpdated: _lastUpdated, scripts: _cachedCommunityScripts }));
        updateSyncCounts();
    } catch (_) {}
}

function loadDiskCache() {
    try {
        if (fs.existsSync(CACHE_FILE)) {
            const parsed = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
            if (Array.isArray(parsed.scripts)) {
                _cachedCommunityScripts = deduplicateScripts(parsed.scripts.map(s => ({ ...s, ...autoTagScript(s) })));
                _lastUpdated = Number(parsed.lastUpdated || 0);
                _syncStatus.last_completed_at = _lastUpdated ? new Date(_lastUpdated).toISOString() : null;
                rebuildIdf(getAllScripts());
                updateSyncCounts();
                return true;
            }
        }
    } catch (e) {
        console.warn('[ScriptsService] Disk cache read warning:', e.message);
    }
    return false;
}

async function fetchWithRetry429(url, headers = {}, retries = 4) {
    const backoffs = [5000, 15000, 30000, 45000];
    for (let attempt = 0; attempt <= retries; attempt++) {
        try {
            const res = await fetch(url, { headers, signal: AbortSignal.timeout(12000) });
            if ((res.status === 429 || res.status === 503) && attempt < retries) {
                const retryAfter = Number(res.headers.get('retry-after') || 0);
                const waitMs = retryAfter > 0 ? retryAfter * 1000 : backoffs[Math.min(attempt, backoffs.length - 1)];
                console.warn(`[ScriptsService] HTTP ${res.status} on ${url}, retrying in ${waitMs}ms...`);
                await sleep(waitMs);
                continue;
            }
            return res;
        } catch (err) {
            if (attempt < retries) {
                await sleep(backoffs[Math.min(attempt, backoffs.length - 1)]);
                continue;
            }
            return null;
        }
    }
    return null;
}

async function discoverGitHubRepos() {
    const repoMap = new Map();
    for (const [repo, author] of STATIC_TORN_REPOS) {
        repoMap.set(repo, { author, updatedAt: null, defaultBranch: 'HEAD' });
    }
    // Discover repos from Torn author orgs/accounts
    for (const org of TORN_GITHUB_ORGS) {
        try {
            const r = await githubApiFetch(`https://api.github.com/users/${org}/repos?per_page=100`, 7000);
            if (!r.ok) continue;
            const repos = await r.json();
            for (const repo of (Array.isArray(repos) ? repos : [])) {
                const txt = `${repo.name || ''} ${repo.description || ''}`;
                if (/torn|userscript|tampermonkey|pda|crime|war|bazaar|oc/i.test(txt)) {
                    repoMap.set(repo.full_name, {
                        author: org,
                        updatedAt: repo.pushed_at || repo.updated_at || null,
                        defaultBranch: repo.default_branch || 'HEAD'
                    });
                }
            }
        } catch (_) {}
    }
    // Official GitHub Repository Search API for newly published Torn script repos
    const searchUrls = [
        'https://api.github.com/search/repositories?q=torn+userscript+in:name,description,topics&sort=updated&per_page=100',
        'https://api.github.com/search/repositories?q=torn.com+userscript&sort=updated&per_page=100'
    ];
    for (const sUrl of searchUrls) {
        try {
            const r = await githubApiFetch(sUrl, 9000);
            if (!r.ok) continue;
            const data = await r.json();
            for (const item of (data.items || [])) {
                repoMap.set(item.full_name, {
                    author: item.owner?.login || 'Community',
                    updatedAt: item.pushed_at || item.updated_at || null,
                    defaultBranch: item.default_branch || 'HEAD'
                });
            }
        } catch (_) {}
    }
    return repoMap;
}

async function refreshGitHubCatalog() {
    if (_syncing && _syncPromise) return _syncPromise;
    _syncing = true;
    _syncStatus.state = 'syncing';
    _syncStatus.started_at = new Date().toISOString();
    _syncStatus.warnings = [];
    _syncStatus.current_source = 'GitHub (TornPDA & Torn Userscript Repos)';
    _syncStatus.current_page = 1;

    _syncPromise = (async () => {
        const newlyCollected = [];
        let reposScanned = 0;
        try {
            try {
                const pdaRes = await githubApiFetch('https://api.github.com/repos/Manuito83/torn-pda/contents/userscripts', 8000);
                if (pdaRes.ok) {
                    reposScanned++;
                    const files = await pdaRes.json();
                    const jsFiles = (Array.isArray(files) ? files : []).filter(f => f.name && f.name.endsWith('.js') && !f.name.startsWith('TornPDA_') && !f.name.startsWith('GMforPDA'));
                    const pdaBatch = [];
                    await Promise.all(jsFiles.map(async (f) => {
                        try {
                            const cr = await fetch(f.download_url, { signal: AbortSignal.timeout(6000) });
                            if (!cr.ok) return;
                            const code = await cr.text();
                            const s = parseUserScriptHeader(code, f.name.replace(/\.user\.js$|\.js$/i, ''), f.download_url, f.html_url, 'TornPDA Community', true);
                            s.total_installs = Math.max(s.total_installs, 1200);
                            pdaBatch.push(s);
                        } catch (_) {}
                    }));
                    newlyCollected.push(...pdaBatch);
                    checkpointCacheToDisk(pdaBatch);
                }
            } catch (_) {}

            const repoMap = await discoverGitHubRepos();
            let repoIdx = 0;
            for (const [repo, meta] of repoMap.entries()) {
                repoIdx++;
                _syncStatus.current_page = repoIdx;
                const branch = meta.defaultBranch || 'HEAD';
                try {
                    const tr = await githubApiFetch(`https://api.github.com/repos/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`, 8000);
                    if (!tr.ok) continue;
                    reposScanned++;
                    const treeData = await tr.json();
                    const userJs = (treeData.tree || []).filter(f => f.type === 'blob' && f.path && f.path.endsWith('.user.js')).slice(0, 25);
                    const repoBatch = [];
                    await Promise.all(userJs.map(async (f) => {
                        try {
                            const rawUrl = `https://raw.githubusercontent.com/${repo}/${branch}/${f.path}`;
                            const htmlUrl = `https://github.com/${repo}/blob/${branch}/${f.path}`;
                            const cr = await fetch(rawUrl, { signal: AbortSignal.timeout(6000) });
                            if (!cr.ok) return;
                            const code = await cr.text();
                            if (!targetsTornCom(code)) return;
                            const s = parseUserScriptHeader(code, path.basename(f.path, '.user.js'), rawUrl, htmlUrl, meta.author, false, meta.updatedAt);
                            s.total_installs = Math.max(s.total_installs, 350);
                            repoBatch.push(s);
                        } catch (_) {}
                    }));
                    if (repoBatch.length > 0) {
                        newlyCollected.push(...repoBatch);
                        checkpointCacheToDisk(repoBatch);
                    }
                } catch (_) {}
            }

            checkpointCacheToDisk(newlyCollected);
            rebuildIdf(getAllScripts());
            updateSyncCounts();
            _syncStatus.state = 'ready';
            _syncStatus.current_source = 'Complete';
            _syncStatus.last_completed_at = new Date().toISOString();
            _syncStatus.repos_scanned = reposScanned;
            _syncStatus.github_authenticated = Boolean(process.env.GITHUB_TOKEN);
            _syncStatus.rate_limit_remaining = _lastRateLimitRemaining;
            const c = _syncStatus.counts_by_source;
            console.log(`[ScriptsService] GitHub Sync Complete (auth=${Boolean(process.env.GITHUB_TOKEN)}, X-RateLimit-Remaining=${_lastRateLimitRemaining}) — Repos: ${reposScanned} | Greasy Fork: ${c.greasyfork} | GitHub: ${c.github} | FactionOS: ${c.factionos} | Community: ${c.community} | Total Unique: ${_syncStatus.total_indexed}`);
        } catch (err) {
            _syncStatus.state = 'error';
            _syncStatus.warnings.push(err.message);
            console.warn('[ScriptsService] GitHub sync error:', err.message);
        } finally {
            _syncing = false;
            _syncPromise = null;
        }
        return getSyncStatus();
    })();
    return _syncPromise;
}

async function refreshGreasyForkCatalog() {
    if (_syncing && _syncPromise) return _syncPromise;
    _syncing = true;
    _syncStatus.state = 'syncing';
    _syncStatus.started_at = new Date().toISOString();
    _syncStatus.warnings = [];
    _syncStatus.current_page = 0;

    _syncPromise = (async () => {
        const newlyCollected = [];
        try {
            // Source 1 & 2: Uncapped Greasy Fork Crawls (filter_locale=0)
            const gfSources = [
                { label: 'Greasy Fork (by-site/torn.com)', maxPages: 40, url: (p) => `https://greasyfork.org/en/scripts/by-site/torn.com.json?filter_locale=0&sort=updated&page=${p}` },
                { label: 'Greasy Fork (by-site/www.torn.com)', maxPages: 25, url: (p) => `https://greasyfork.org/en/scripts/by-site/www.torn.com.json?filter_locale=0&page=${p}` },
                { label: 'Greasy Fork (search q=torn)', maxPages: 25, url: (p) => `https://greasyfork.org/en/scripts.json?q=torn&filter_locale=0&page=${p}` }
            ];

            for (const src of gfSources) {
                _syncStatus.current_source = src.label;
                for (let page = 1; page <= src.maxPages; page++) {
                    _syncStatus.current_page = page;
                    const res = await fetchWithRetry429(src.url(page), {
                        'User-Agent': 'FactionOS-ScriptsHub/1.0 (+https://faction-os.duckdns.org)',
                        'Accept': 'application/json'
                    });
                    if (!res || !res.ok) {
                        const code = res?.status || 'NETWORK_ERR';
                        _syncStatus.warnings.push(`${src.label} page ${page} returned HTTP ${code}`);
                        if (code === 403) {
                            _syncStatus.needs_browser_sync = true;
                            _syncStatus.last_error = 'Greasy Fork blocked server IP (403) — use Browser Sync';
                        }
                        break;
                    }
                    const arr = await res.json();
                    if (!Array.isArray(arr) || arr.length === 0) break;
                    const pageBatch = [];
                    for (const item of arr) {
                        const text = `${item.name || ''} ${item.description || ''}`;
                        const applies = Array.isArray(item.script_applies_to) ? item.script_applies_to.map(a => a.name).join(' ') : '';
                        if (src.label.includes('q=torn') && !/torn/i.test(text + ' ' + applies)) continue;
                        const norm = normalizeGreasyForkScript(item);
                        newlyCollected.push(norm);
                        pageBatch.push(norm);
                    }
                    checkpointCacheToDisk(pageBatch);
                    await sleep(PAGE_DELAY_MS);
                }
            }

            // Source 3: TornPDA official scripts + GitHub Torn repositories
            _syncStatus.current_source = 'GitHub (TornPDA & Torn Userscript Repos)';
            _syncStatus.current_page = 1;
            try {
                const pdaRes = await fetch('https://api.github.com/repos/Manuito83/torn-pda/contents/userscripts', {
                    headers: { 'User-Agent': 'FactionOS-ScriptsHub/1.0' },
                    signal: AbortSignal.timeout(8000)
                });
                if (pdaRes.ok) {
                    const files = await pdaRes.json();
                    const jsFiles = (Array.isArray(files) ? files : []).filter(f => f.name && f.name.endsWith('.js') && !f.name.startsWith('TornPDA_') && !f.name.startsWith('GMforPDA'));
                    const pdaBatch = [];
                    await Promise.all(jsFiles.map(async (f) => {
                        try {
                            const cr = await fetch(f.download_url, { signal: AbortSignal.timeout(6000) });
                            if (!cr.ok) return;
                            const code = await cr.text();
                            const s = parseUserScriptHeader(code, f.name.replace(/\.user\.js$|\.js$/i, ''), f.download_url, f.html_url, 'TornPDA Community', true);
                            s.total_installs = Math.max(s.total_installs, 1200);
                            pdaBatch.push(s);
                        } catch (_) {}
                    }));
                    newlyCollected.push(...pdaBatch);
                    checkpointCacheToDisk(pdaBatch);
                }
            } catch (_) {}

            const repoMap = await discoverGitHubRepos();
            let repoIdx = 0;
            for (const [repo, author] of repoMap.entries()) {
                repoIdx++;
                _syncStatus.current_page = repoIdx;
                try {
                    const tr = await fetch(`https://api.github.com/repos/${repo}/git/trees/HEAD?recursive=1`, {
                        headers: { 'User-Agent': 'FactionOS-ScriptsHub/1.0' },
                        signal: AbortSignal.timeout(8000)
                    });
                    if (!tr.ok) continue;
                    const treeData = await tr.json();
                    const userJs = (treeData.tree || []).filter(f => f.type === 'blob' && f.path && f.path.endsWith('.user.js')).slice(0, 25);
                    const repoBatch = [];
                    await Promise.all(userJs.map(async (f) => {
                        try {
                            const rawUrl = `https://raw.githubusercontent.com/${repo}/HEAD/${f.path}`;
                            const htmlUrl = `https://github.com/${repo}/blob/HEAD/${f.path}`;
                            const cr = await fetch(rawUrl, { signal: AbortSignal.timeout(6000) });
                            if (!cr.ok) return;
                            const code = await cr.text();
                            if (!/torn\.com/i.test(code)) return;
                            const s = parseUserScriptHeader(code, path.basename(f.path, '.user.js'), rawUrl, htmlUrl, author, false);
                            s.total_installs = Math.max(s.total_installs, 350);
                            repoBatch.push(s);
                        } catch (_) {}
                    }));
                    if (repoBatch.length > 0) {
                        newlyCollected.push(...repoBatch);
                        checkpointCacheToDisk(repoBatch);
                    }
                } catch (_) {}
            }

            checkpointCacheToDisk(newlyCollected);
            rebuildIdf(getAllScripts());
            updateSyncCounts();
            _syncStatus.state = 'ready';
            _syncStatus.current_source = 'Complete';
            _syncStatus.last_completed_at = new Date().toISOString();
            const c = _syncStatus.counts_by_source;
            console.log(`[ScriptsService] Sync Complete — Greasy Fork: ${c.greasyfork} | GitHub: ${c.github} | FactionOS: ${c.factionos} | Community: ${c.community} | Total Unique: ${_syncStatus.total_indexed}`);
        } catch (err) {
            _syncStatus.state = 'error';
            _syncStatus.warnings.push(err.message);
            console.warn('[ScriptsService] Catalog crawl error:', err.message);
        } finally {
            _syncing = false;
            _syncPromise = null;
        }
        return getSyncStatus();
    })();
    return _syncPromise;
}

function getAllScripts() {
    const custom = loadCustomScripts();
    const community = loadCommunityScripts();
    const customUrls = new Set(custom.map(s => String(s.install_url || '')).filter(Boolean));
    const customKeys = new Set(custom.map(s => `${String(s.name || '').toLowerCase().trim()}::${String(s.author || '').toLowerCase().trim()}`));
    const cached = _cachedCommunityScripts.filter(s => {
        if (s.install_url && customUrls.has(String(s.install_url))) return false;
        const k = `${String(s.name || '').toLowerCase().trim()}::${String(s.author || '').toLowerCase().trim()}`;
        return !customKeys.has(k);
    });
    return [...custom, ...community, ...cached];
}

function expandIntentQuery(rawQuery) {
    const qLower = String(rawQuery || '').toLowerCase().trim();
    const rawTokens = tokenize(qLower, true);
    const matchedClusters = [];
    const expandedTokens = new Set();

    for (const cluster of INTENT_CLUSTERS) {
        let hit = false;
        for (const trig of cluster.triggers) {
            if (qLower.includes(trig) || (rawTokens.length > 0 && trigramSim(rawTokens.join(' '), trig) >= 0.46)) {
                hit = true;
                break;
            }
        }
        if (hit) {
            matchedClusters.push(cluster.label);
            for (const exp of cluster.expansions) {
                for (const tok of tokenize(exp, true)) expandedTokens.add(tok);
            }
        }
    }

    for (const rt of rawTokens) {
        if (matchedClusters.length > 0 && GENERIC_INTENT_NOISE.has(rt)) continue;
        expandedTokens.add(rt);
    }

    return { qLower, rawTokens, expandedTokens: [...expandedTokens], matchedClusters };
}

function matchesStarterPack(s, pack) {
    if (!pack || pack === 'all') return true;
    const text = `${s.name || ''} ${s.description || ''} ${(s.tags || []).join(' ')}`.toLowerCase();
    if (pack === 'war') return (s.tags || []).includes('War & Chains') || (s.tags || []).includes('Stats & Scouting') || /\b(ff scouter|chain|retal|hospital|war)\b/.test(text);
    if (pack === 'crimes') return (s.tags || []).includes('Crimes & OC') || /\b(crime|cracking|shoplift|burglary|pickpocket|nerve|oc)\b/.test(text);
    if (pack === 'market') return (s.tags || []).includes('Market & Trading') || /\b(bazaar|market|mug|auction|price|trader)\b/.test(text);
    if (pack === 'travel') return (s.tags || []).includes('Travel & Flying') || /\b(travel|abroad|fly|flight|plushie|flower)\b/.test(text);
    return true;
}

function searchScriptsWithMeta(query, opts = {}) {
    const all = getAllScripts();
    const {
        category = 'All',
        platform = 'all',
        source = 'all',
        author = '',
        pack = 'all',
        hideTornTools = false,
        updatedWithinYear = false,
        sort = 'semantic'
    } = opts;
    const nowMs = Date.now();
    const oneYearMs = 365 * 86400 * 1000;

    let filtered = all.filter(s => {
        if (category && category !== 'All') {
            if (category === 'User Submitted' || category === 'Community') {
                if (!s.is_community) return false;
            } else if (!(s.tags || []).includes(category)) {
                return false;
            }
        }
        if (source && source !== 'all' && s.source !== source) return false;
        if (platform === 'tornpda' && !s.pda_compatible) return false;
        if (platform === 'tampermonkey' && s.tampermonkey_compatible === false) return false;
        if (hideTornTools && (/^torn:\s*torntools/i.test(s.name || '') || String(s.id || '').startsWith('torntools.'))) return false;
        if (author && String(s.author || '').toLowerCase() !== String(author).toLowerCase()) return false;
        if (pack && pack !== 'all' && !matchesStarterPack(s, pack)) return false;
        if (updatedWithinYear) {
            const upd = s.code_updated_at ? new Date(s.code_updated_at).getTime() : 0;
            if (!upd || (nowMs - upd) > oneYearMs) return false;
        }
        return true;
    });

    const q = String(query || '').trim();
    let hasExactTitleMatch = false;
    let primaryIntentLabel = null;

    if (q) {
        const { qLower, rawTokens, expandedTokens, matchedClusters } = expandIntentQuery(q);
        const effRawTokens = matchedClusters.length > 0
            ? rawTokens.filter(t => !GENERIC_INTENT_NOISE.has(t))
            : rawTokens;
        primaryIntentLabel = matchedClusters[0] || null;
        const scored = [];

        for (const s of filtered) {
            const titleLower = String(s.name || '').toLowerCase();
            const authorLower = String(s.author || '').toLowerCase();
            const descLower = String(s.description || '').toLowerCase();
            const semLower = String(s.semantic_notes || '').toLowerCase();
            const fullText = `${titleLower} ${authorLower} ${descLower} ${(s.tags || []).join(' ').toLowerCase()} ${semLower}`;
            const docTokens = tokenize(fullText, true);
            const docTokenSet = new Set(docTokens);

            let exactScore = 0;
            if (titleLower.includes(qLower)) {
                exactScore += 40;
                hasExactTitleMatch = true;
            }
            if (authorLower && qLower.length >= 2) {
                if (authorLower === qLower) {
                    exactScore += 45;
                    hasExactTitleMatch = true;
                } else if (authorLower.includes(qLower)) {
                    exactScore += 32;
                    hasExactTitleMatch = true;
                }
            }
            if (descLower.includes(qLower)) exactScore += 14;

            let tfidfScore = 0;
            let matchedRawCount = 0;
            for (const rt of effRawTokens) {
                if (docTokenSet.has(rt)) {
                    matchedRawCount++;
                    tfidfScore += (_idfMap.get(rt) || 1.5) * (titleLower.includes(rt) ? 3.5 : 1.6);
                } else {
                    let bestFuzz = 0;
                    for (const dt of docTokenSet) {
                        if (Math.abs(dt.length - rt.length) > 3) continue;
                        const sim = trigramSim(rt, dt);
                        if (sim > bestFuzz) bestFuzz = sim;
                    }
                    if (bestFuzz >= 0.48) tfidfScore += bestFuzz * 3.0;
                }
            }

            let intentScore = 0;
            for (const et of expandedTokens) {
                if (docTokenSet.has(et)) {
                    intentScore += (_idfMap.get(et) || 1.2) * (titleLower.includes(et) ? 2.0 : 1.0);
                }
            }

            const titleFuzz = Math.max(trigramSim(qLower, titleLower), trigramSim(qLower, authorLower)) * 12;
            const totalRel = exactScore + tfidfScore + intentScore + titleFuzz;
            if (totalRel < 2.8) continue;

            const customBoost = (s.is_custom && totalRel >= 5) ? 4 : 0;
            const popTieBreaker = Math.log10((s.total_installs || 0) + 1) * 1.1;
            const finalScore = totalRel + customBoost + popTieBreaker;

            const isIntentSurface = matchedRawCount === 0 && matchedClusters.length > 0;
            scored.push({
                ...s,
                _score: Number(finalScore.toFixed(2)),
                _exact: exactScore > 0,
                intent_match: (isIntentSurface || (matchedClusters.length > 0 && exactScore === 0)) ? `Intent match: ${matchedClusters[0]}` : null
            });
        }

        if (hasExactTitleMatch && scored.length > 0) {
            const topScore = Math.max(...scored.map(x => x._score));
            filtered = scored.filter(x => x._exact || x._score >= topScore * 0.45);
        } else {
            filtered = scored;
        }
    }

    filtered.sort((a, b) => {
        if (sort === 'installs') return (b.total_installs || 0) - (a.total_installs || 0);
        if (sort === 'daily') return (b.daily_installs || 0) - (a.daily_installs || 0);
        if (sort === 'rating') return (b.fan_score || b.good_ratings || 0) - (a.fan_score || a.good_ratings || 0);
        if (sort === 'updated') return new Date(b.code_updated_at || 0).getTime() - new Date(a.code_updated_at || 0).getTime();
        if (q) return (b._score || 0) - (a._score || 0);
        if (a.is_custom !== b.is_custom) return a.is_custom ? -1 : 1;
        return (b.total_installs || 0) - (a.total_installs || 0);
    });

    return { scripts: filtered, hasExactTitleMatch, primaryIntentLabel };
}

function searchScripts(query, opts = {}) {
    return searchScriptsWithMeta(query, opts).scripts;
}

function initScriptsService() {
    loadDiskCache();
    rebuildIdf(getAllScripts());
    updateSyncCounts();
    const age = Date.now() - _lastUpdated;
    if (_cachedCommunityScripts.length === 0 || age > REFRESH_INTERVAL_MS) {
        refreshGitHubCatalog().catch(() => {});
    }
    const timer = setInterval(() => {
        refreshGitHubCatalog().catch(() => {});
    }, REFRESH_INTERVAL_MS);
    if (timer.unref) timer.unref();
}

function ingestGreasyForkBatch(rawList) {
    const list = Array.isArray(rawList) ? rawList : [];
    const received = list.length;
    if (received === 0) {
        updateSyncCounts();
        return {
            ok: true,
            received: 0,
            added: 0,
            updated: 0,
            skipped: 0,
            skip_reasons: {},
            ingested: 0,
            total_indexed: _syncStatus.total_indexed,
            counts_by_source: _syncStatus.counts_by_source
        };
    }
    const existingGfIds = new Set(_cachedCommunityScripts.filter(s => s.gf_id).map(s => String(s.gf_id)));
    const existingInstallUrls = new Set(_cachedCommunityScripts.filter(s => s.install_url).map(s => String(s.install_url)));
    const existingKeys = new Set(_cachedCommunityScripts.map(s => {
        const normName = String(s.name || '').toLowerCase().replace(/\bv?\d+(?:\.\d+)+\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
        const normAuthor = String(s.author || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
        return s.gf_id ? `gf:${s.gf_id}` : `${normName}::${normAuthor}`;
    }));

    const normalized = [];
    let added = 0;
    let updated = 0;
    let skipped = 0;
    const skip_reasons = {};
    const addSkip = (reason) => {
        skipped++;
        skip_reasons[reason] = (skip_reasons[reason] || 0) + 1;
    };

    for (const item of list) {
        if (!item || typeof item !== 'object') { addSkip('invalid_item'); continue; }
        const itemId = item.id ?? item.gf_id ?? null;
        if (!itemId && !item.code_url && !item.install_url) { addSkip('missing_id_and_url'); continue; }
        if (!item.name) { addSkip('missing_name'); continue; }

        const norm = normalizeGreasyForkScript({
            ...item,
            id: itemId || item.code_url || item.install_url,
            code_url: item.code_url || item.install_url
        });
        normalized.push(norm);
        const key = norm.gf_id ? `gf:${norm.gf_id}` : '';
        if (
            (itemId && existingGfIds.has(String(itemId))) ||
            (norm.install_url && existingInstallUrls.has(String(norm.install_url))) ||
            (key && existingKeys.has(key))
        ) {
            updated++;
        } else {
            added++;
            if (itemId) existingGfIds.add(String(itemId));
            if (norm.install_url) existingInstallUrls.add(String(norm.install_url));
            if (key) existingKeys.add(key);
        }
    }
    if (normalized.length > 0) {
        checkpointCacheToDisk(normalized);
        rebuildIdf(getAllScripts());
        updateSyncCounts();
        if ((_syncStatus.counts_by_source.greasyfork || 0) >= 300) {
            _syncStatus.needs_browser_sync = false;
            _syncStatus.last_error = null;
        }
        _syncStatus.last_completed_at = new Date().toISOString();
    }
    console.log(`[ScriptsService] Ingest batch: received=${received}, added=${added}, updated=${updated}, skipped=${skipped}, total_indexed=${_syncStatus.total_indexed}, gf=${_syncStatus.counts_by_source.greasyfork || 0}`);
    return {
        ok: true,
        received,
        added,
        updated,
        skipped,
        skip_reasons,
        ingested: normalized.length,
        total_indexed: _syncStatus.total_indexed,
        counts_by_source: _syncStatus.counts_by_source
    };
}

async function tryServerGreasyForkResync() {
    try {
        const probe = await fetch('https://greasyfork.org/en/scripts/by-site/torn.com.json?filter_locale=0&page=1', {
            headers: {
                'User-Agent': 'FactionOS-ScriptsHub/1.0 (+https://faction-os.duckdns.org)',
                'Accept': 'application/json'
            },
            signal: AbortSignal.timeout(10000)
        });
        if (probe.status === 403 || probe.status === 429) {
            _syncStatus.needs_browser_sync = true;
            _syncStatus.last_error = `Greasy Fork blocked server IP (${probe.status})`;
            updateSyncCounts();
            return {
                ok: false,
                blocked_by_cloudflare: true,
                status: probe.status,
                total_indexed: _syncStatus.total_indexed,
                counts_by_source: _syncStatus.counts_by_source
            };
        }
        if (!probe.ok) {
            updateSyncCounts();
            return {
                ok: false,
                blocked_by_cloudflare: false,
                status: probe.status,
                error: `HTTP ${probe.status}`,
                total_indexed: _syncStatus.total_indexed,
                counts_by_source: _syncStatus.counts_by_source
            };
        }
        refreshGreasyForkCatalog().catch(() => {});
        return {
            ok: true,
            blocked_by_cloudflare: false,
            started: true,
            ...getSyncStatus()
        };
    } catch (err) {
        updateSyncCounts();
        return {
            ok: false,
            blocked_by_cloudflare: false,
            status: 0,
            error: err.message,
            total_indexed: _syncStatus.total_indexed,
            counts_by_source: _syncStatus.counts_by_source
        };
    }
}

function getSyncStatus() {
    updateSyncCounts();
    if ((_syncStatus.counts_by_source.greasyfork || 0) < 300) {
        _syncStatus.needs_browser_sync = true;
    }
    return { ..._syncStatus };
}

function getStatus() {
    return {
        lastUpdated: _lastUpdated,
        syncing: _syncing,
        totalCount: getAllScripts().length,
        gfCount: _cachedCommunityScripts.length
    };
}

module.exports = {
    COMMUNITY_SCRIPTS_DIR,
    initScriptsService,
    refreshGitHubCatalog,
    refreshGreasyForkCatalog,
    getAllScripts,
    loadCommunityScripts,
    saveCommunityScripts,
    recordScriptInstall,
    makeUniqueSlug,
    searchScripts,
    searchScriptsWithMeta,
    ingestGreasyForkBatch,
    tryServerGreasyForkResync,
    getSyncStatus,
    getStatus
};
