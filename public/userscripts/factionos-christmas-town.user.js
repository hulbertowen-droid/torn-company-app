// ==UserScript==
// @name         Christmas Town Helper Smooth
// @namespace    https://faction-os.duckdns.org/
// @version      1.17.3
// @description  Fast, GPU-smooth rewrite of Christmas Town Helper + with Smart Prompt Navigator, Live Compass, Manual Waypoint, Auto-Track Nearest, Prompt Log, AC-3 Garland solver, minimax Chest Decoder, all 7 minigame helpers, Extended View, Joystick, and Loot Tracker (PC + TornPDA).
// @author       FactionOS (based on Father [2131687], Heasleys4hemp, zstorm [2268511])
// @match        https://www.torn.com/christmas_town.php*
// @grant        GM_addStyle
// @grant        unsafeWindow
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @grant        GM_setClipboard
// @connect      script.google.com
// @connect      script.googleusercontent.com
// @icon         https://www.google.com/s2/favicons?sz=64&domain=torn.com
// @downloadURL  https://faction-os.duckdns.org/userscripts/factionos-christmas-town.user.js
// @updateURL    https://faction-os.duckdns.org/userscripts/factionos-christmas-town.user.js
// @run-at       document-start
// @license      MIT
// ==/UserScript==

(function () {
    'use strict';

    const SCRIPT_VERSION = '1.17.3';
    const rootWin = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

    // Prevent duplicate initialization (especially on TornPDA)
    if (rootWin.__ctHelperSmoothLoaded) return;
    rootWin.__ctHelperSmoothLoaded = true;

    // =========================================================================
    // 1. UNIVERSAL STORAGE / STYLE / NETWORK SHIMS (Tampermonkey + TornPDA)
    // =========================================================================
    const gmGet = (key, fallback = null) => {
        try {
            if (typeof GM_getValue === 'function') return GM_getValue(key, fallback);
        } catch (_) {}
        try {
            const raw = localStorage.getItem(`cths_${key}`);
            return raw === null ? fallback : JSON.parse(raw);
        } catch (_) {
            return fallback;
        }
    };

    const gmSet = (key, value) => {
        try {
            if (typeof GM_setValue === 'function') {
                GM_setValue(key, value);
                return;
            }
        } catch (_) {}
        try {
            localStorage.setItem(`cths_${key}`, JSON.stringify(value));
        } catch (_) {}
    };

    const injectStyle = (id, css) => {
        const parent = document.head || document.documentElement;
        if (!parent) return;
        let el = document.getElementById(id);
        if (!el) {
            el = document.createElement('style');
            el.id = id;
            parent.appendChild(el);
        }
        if (el.textContent !== css) el.textContent = css;
    };

    const copyText = (text) => {
        try {
            if (typeof GM_setClipboard === 'function') {
                GM_setClipboard(text);
                return;
            }
        } catch (_) {}
        try {
            navigator.clipboard?.writeText(text);
        } catch (_) {}
    };

    const httpGet = (url, timeoutMs = 15000) => new Promise((resolve, reject) => {
        if (typeof GM_xmlhttpRequest === 'function') {
            GM_xmlhttpRequest({
                method: 'GET',
                url,
                timeout: timeoutMs,
                onload: (res) => resolve(res.responseText),
                onerror: (err) => reject(err),
                ontimeout: () => reject(new Error('Request timed out'))
            });
            return;
        }
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
        fetch(url, ctrl ? { signal: ctrl.signal } : undefined)
            .then((r) => r.text())
            .then((t) => { if (timer) clearTimeout(timer); resolve(t); })
            .catch((e) => { if (timer) clearTimeout(timer); reject(e); });
    });

    const waitForElement = (selector, timeoutMs = 15000, root = null) =>
        new Promise((resolve, reject) => {
            const existing = document.querySelector(selector);
            if (existing) return resolve(existing);

            const target = root || document.documentElement;
            if (!target) return reject(new Error('No document root'));

            let settled = false;
            const obs = new MutationObserver(() => {
                const found = document.querySelector(selector);
                if (found) {
                    settled = true;
                    obs.disconnect();
                    clearTimeout(timer);
                    resolve(found);
                }
            });

            const timer = setTimeout(() => {
                if (!settled) {
                    obs.disconnect();
                    reject(new Error(`Timeout waiting for ${selector}`));
                }
            }, timeoutMs);

            obs.observe(target, { childList: true, subtree: true });
        });

    const escapeHtml = (str) => String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const formatNumber = (num) => Number(num || 0).toLocaleString('en-US');

    // =========================================================================
    // 2. CONFIGURATION, PREFERENCES & STATIC DATA
    // =========================================================================
    const OPTION_SCHEMA = {
        items: { name: 'Highlight Items', def: 'yes', color: '#e4e461', group: 'Highlighter' },
        gold_chest: { name: 'Highlight Golden Chests', def: 'yes', color: '#ffd700', group: 'Highlighter' },
        silver_chest: { name: 'Highlight Silver Chests', def: 'yes', color: '#cfd8dc', group: 'Highlighter' },
        bronze_chest: { name: 'Highlight Bronze Chests', def: 'yes', color: '#e08e52', group: 'Highlighter' },
        combo_chest: { name: 'Highlight Combination Chests', def: 'yes', color: '#4fc3f7', group: 'Highlighter' },
        chest_keys: { name: 'Highlight Keys', def: 'yes', color: '#e4e461', group: 'Highlighter' },
        highlight_santa: { name: 'Highlight Santa', def: 'yes', color: '#ff6200', group: 'Highlighter' },
        highlight_hostile: { name: 'Highlight Hostile / Guard NPCs', def: 'yes', color: '#ef4444', group: 'Highlighter' },
        highlight_npc: { name: 'Highlight Friendly / Quest NPCs', def: 'yes', color: '#22c55e', group: 'Highlighter' },
        wreath: { name: 'Christmas Wreath Helper', def: 'yes', group: 'Games Helper' },
        snowball_shooter: { name: 'Snowball Shooter Helper', def: 'yes', group: 'Games Helper' },
        santa_clawz: { name: 'Santa Clawz Helper', def: 'yes', group: 'Games Helper' },
        word_fixer: { name: 'Word Fixer Helper', def: 'yes', group: 'Games Helper' },
        hangman: { name: 'Hangman Helper', def: 'yes', group: 'Games Helper' },
        typoGame: { name: 'Typocalypse Helper', def: 'yes', group: 'Games Helper' },
        garland: { name: 'Garland Assemble Helper', def: 'yes', group: 'Games Helper' },
        prompt_navigator: { name: 'Smart Prompt Navigator & Compass', def: 'yes', group: 'Navigation & Smoothness' },
        compact_prompt: { name: 'Compact Prompt / Status Panel', def: 'yes', group: 'Navigation & Smoothness' },
        auto_track_nearest: { name: 'Auto-Track Nearest Chest / Item', def: 'no', group: 'Navigation & Smoothness' },
        visited_breadcrumbs: { name: 'Visited Breadcrumb Trail', def: 'yes', group: 'Navigation & Smoothness' },
        guard_sight_zones: { name: 'Guard Sight Zones', def: 'yes', group: 'Navigation & Smoothness' },
        show_route_line: { name: 'Show Route / Guide Line on Map', def: 'yes', group: 'Navigation & Smoothness' },
        loot_range_box: { name: 'Loot Spawn Range Box (Follows Player)', def: 'yes', group: 'Navigation & Smoothness' },
        joystick_unlocked: { name: 'Unlock Joystick Position (Drag to Move)', def: 'no', group: 'Navigation & Smoothness' },
        loot_wave_timer: { name: 'Loot Wave & Dry-Spell Timer', def: 'yes', group: 'Navigation & Smoothness' },
        daily_checklist: { name: 'Daily CT Checklist (00:00 TCT Reset)', def: 'yes', group: 'Navigation & Smoothness' },
        key_chest_matcher: { name: 'Key-to-Chest Smart Matcher', def: 'yes', group: 'Navigation & Smoothness' },
        combo_chest_autoreader: { name: 'Auto-Read Combination Chest', def: 'yes', group: 'Games Helper' },
        debug_blocked_tiles: { name: 'Show Blocked Tiles (Debug)', def: 'no', group: 'Navigation & Smoothness' },
        tile_memory: { name: 'Tile Memory (Fog-of-War Persistence)', def: 'yes', group: 'Navigation & Smoothness' },
        smooth_transitions: { name: 'Smooth Map & UI Transitions', def: 'yes', group: 'Navigation & Smoothness' },
        gfx_color_boost: { name: 'Color & Contrast Boost', def: 'yes', group: 'Graphics' },
        gfx_night_mode: { name: 'Cozy Winter Night Mode', def: 'no', group: 'Graphics' },
        gfx_snowfall: { name: 'Lightweight Falling Snow', def: 'no', group: 'Graphics' },
        gfx_modern_ui: { name: 'Modern Dark-Glass CT Panels', def: 'yes', group: 'Graphics' },
        gfx_player_halo: { name: 'Player Halo & Flowing A* Route', def: 'yes', group: 'Graphics' },
        chirp_alert_ct: { name: 'Chirp Alert on Item Found', def: 'no', group: 'Alerts' },
        vibrate_alert_ct: { name: 'Vibrate on Item Found (Mobile)', def: 'yes', group: 'Alerts' }
    };

    const MINI_GAMES = [
        'christmas wreath', 'gingerbread men', 'hangman', 'present pick',
        'santa claws', 'snowball shooter', 'word fixer', 'garland assemble',
        'spin the wheel', 'typocalypse', 'coupon exchange', 'gift shop',
        'status area', 'pick your present'
    ];

    const WORD_LIST = [
        'holly and ivy', 'elf', 'eve', 'fir', 'ham', 'icy', 'ivy', 'joy', 'pie', 'toy',
        'gift', 'gold', 'list', 'love', 'nice', 'sled', 'star', 'wish', 'wrap', 'xmas',
        'yule', 'angel', 'bells', 'cider', 'elves', 'goose', 'holly', 'jesus', 'merry',
        'myrrh', 'party', 'skate', 'visit', 'candle', 'creche', 'cookie', 'eggnog',
        'family', 'frosty', 'icicle', 'joyful', 'manger', 'season', 'spirit', 'tinsel',
        'turkey', 'unwrap', 'wonder', 'winter', 'wreath', 'charity', 'chimney', 'festive',
        'holiday', 'krampus', 'mittens', 'naughty', 'package', 'pageant', 'rejoice',
        'rudolph', 'scrooge', 'snowman', 'sweater', 'tidings', 'firewood', 'nativity',
        'reindeer', 'shopping', 'snowball', 'stocking', 'toboggan', 'trimming', 'vacation',
        'wise men', 'workshop', 'yuletide', 'chestnuts', 'christmas', 'fruitcake',
        'greetings', 'mince pie', 'mistletoe', 'ornaments', 'snowflake', 'tradition',
        'candy cane', 'decoration', 'ice skates', 'jack frost', 'north pole', 'nutcracker',
        'saint nick', 'yule log', 'card', 'jolly', 'hope', 'scarf', 'candy', 'sleigh',
        'parade', 'snowy', 'wassail', 'blizzard', 'noel', 'partridge', 'give', 'carols',
        'tree', 'fireplace', 'socks', 'lights', 'kings', 'goodwill', 'sugarplum', 'bonus',
        'coal', 'snow', 'happy', 'presents', 'pinecone'
    ];

    const WORD_FIXER_MAP = new Map();
    const sortLetters = (w) => w.toUpperCase().split('').sort().join('');
    for (const w of WORD_LIST) {
        WORD_FIXER_MAP.set(sortLetters(w), w.toUpperCase());
    }

    const SANTA_CLAWZ_PREFIX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGQAAABkCAMAAABHPGVmAAA';
    const SANTA_CLAWZ_BAD_SUFFIXES = [
        'DAFBMVEUAAADuy', 'DAFBMVEUAAADu4', 'DAFBMVEUAAADms', 'DAFBMVEUAAADjr',
        'DAFBMVEUAAADj4', 'DAFBMVEUAAADSx', 'DAFBMVEUAAADPy', 'DAFBMVEUAAADOx',
        'DAFBMVEUAAADLx', 'DAFBMVEUAAADKq', 'DAFBMVEUAAADCS', 'DAFBMVEUAAAD03',
        'DAFBMVEUAAACun', 'DAFBMVEUAAACnk', 'DAFBMVEUAAACmg', 'DAFBMVEUAAACSe',
        'DAFBMVEUAAACGL', 'DAFBMVEUAAAC1U', 'DAFBMVEUAAAC0w', 'DAFBMVEUAAAByX',
        'DAFBMVEUAAABsX', 'DAFBMVEUAAAB7g', 'CzVBMVEUAAACTM', 'C9FBMVEUAAADlw',
        'C9FBMVEUAAAD67', 'C9FBMVEUAAACnR', 'C91BMVEUAAADy2', 'C91BMVEUAAADrw',
        'C91BMVEUAAADlt', 'C91BMVEUAAADl5', 'C91BMVEUAAADgp', 'C91BMVEUAAADgo',
        'C91BMVEUAAADak', 'C91BMVEUAAADKx', 'C91BMVEUAAADJn', 'C91BMVEUAAAD9+',
        'C91BMVEUAAAD57', 'C91BMVEUAAAD16', 'C91BMVEUAAAClR', 'C91BMVEUAAACdN',
        'C91BMVEUAAAC0R', 'C91BMVEUAAABxW', 'C8VBMVEUAAADKe', 'C8VBMVEUAAADKc',
        'C7lBMVEUAAACXN', 'C/VBMVEUAAADy1', 'C/VBMVEUAAADw7', 'C/VBMVEUAAADvz',
        'C/VBMVEUAAADu6', 'C/VBMVEUAAADsx', 'C/VBMVEUAAADrx', 'C/VBMVEUAAADr1',
        'C/VBMVEUAAADpv', 'C/VBMVEUAAADnt', 'C/VBMVEUAAADe6', 'C/VBMVEUAAADc2',
        'C/VBMVEUAAADVg', 'C/VBMVEUAAADOv', 'C/VBMVEUAAADLh', 'C/VBMVEUAAADFV',
        'C/VBMVEUAAADEx', 'C/VBMVEUAAAD68', 'C/VBMVEUAAAD28', 'C/VBMVEUAAACup',
        'C/VBMVEUAAACQN', 'C/VBMVEUAAAC0p', 'C/VBMVEUAAAC0l', 'C/VBMVEUAAABsX',
        'C/VBMVEUAAABpe', 'C/VBMVEUAAAB2V', 'C/VBMVEUAAAB/e', 'C+lBMVEUAAADy1',
        'C+lBMVEUAAADt5', 'C+lBMVEUAAADj4', 'C+lBMVEUAAADf0', 'C+lBMVEUAAADcr',
        'C+lBMVEUAAADal', 'C+lBMVEUAAADLv', 'C+lBMVEUAAADJx', 'C+lBMVEUAAAD9+',
        'C+lBMVEUAAACnl', 'C+lBMVEUAAACWM', 'C+lBMVEUAAACMh', 'C+lBMVEUAAAC+Y'
    ];

    const state = {
        prefs: { checkbox: {}, color: {} },
        hudReady: false,
        bufferedMapData: null,
        spawnRate: 0,
        speedRate: 0,
        lastChirp: 0,
        hadNearbyItems: false,
        lastNearbyEntries: [], // [{ name, x, y, priority }]
        playerPos: null,       // { x, y }
        lastMoveVec: null,     // { dx, dy }
        lastMoveAttempt: null, // { dx, dy, fromX, fromY, ts }
        blockedTiles: new Set(),
        bumpBlockedTiles: new Set(),
        walkableTiles: new Set(),
        confirmedWalkableTiles: new Set(),
        roadTiles: new Set(),
        hazardTiles: new Set(),
        guardSightTiles: new Set(),
        doorTiles: new Set(),
        visitedTiles: new Set(),
        mapPois: [],
        guardPositions: [],
        guardSightRadius: 1,
        hasExplicitTileGrid: false,
        lastMapDataKeys: [],
        activeMapName: '',
        tileMemoryMaps: new Map(),   // mapName -> Map(key -> record)
        tileMemoryNodes: new Map(),  // key -> DOM element currently mounted
        tileMemoryLoadedMaps: new Set(),
        tileMemoryDirtyMaps: new Set(),
        tileMemorySaveTimer: 0,
        tileMemoryDbPromise: null,
        tileMemorySeq: 0,
        tileMemoryCap: 6000,
        objectsObserver: null,
        objectsLayerRef: null,
        tileMemoryRaf: 0,
        overlayRaf: 0,
        pinMode: false,
        tileSize: 30,
        activePath: null,
        activePathMeta: null,
        lootRangeRadius: 7,
        activeWaypoint: null,  // { kind: 'coord'|'dir'|'hint'|'warn', x?, y?, angle?, label, detail, pois?, selectedPoiIdx?, source }
        lastPromptText: '',
        dismissedPromptTexts: new Set(),
        dismissedCoords: new Set(),
        promptLog: [],         // Last 5 useful prompts/clues [{ label, detail, ts, kind }]
        promptLogOpen: false,
        promptExpandedOverride: false,
        inInteractiveStatus: false,
        recentLoot: [],
        sessionLootCount: 0,
        sessionLootValue: 0,
        lastLootSig: '',
        lastLootTs: 0,
        hangman: { list: [], chars: new Set(), len: null },
        keys: { gold: 0, silver: 0, bronze: 0 },
        lootWave: null,
        lootWaveInterval: 0,
        dailyChecklist: null,
        dailyOpen: false,
        dailyFinishedSigs: new Set(),
        chestPanelApi: null,
        comboSeenTurns: new Set(),
        comboChestActive: false,
        comboSolved: false,
        comboObserver: null,
        comboObservedEl: null,
        itemObserver: null,
        statusObserver: null,
        typoObserver: null,
        wordFixerCleanup: null,
        garlandCleanup: null,
        highlightRaf: 0,
        statusRaf: 0,
        atlasData: null,
        atlasSaveTimer: 0
    };

    // === PERSISTENT EXPLORER ATLAS (localStorage: cths_atlas_v1) ===
    const ATLAS_STORAGE_KEY = 'cths_atlas_v1';
    const ATLAS_MAX_VISITED = 8000;
    const ATLAS_MAX_LOOT = 1500;

    function loadAtlasData() {
        if (state.atlasData) return state.atlasData;
        const maps = {};
        try {
            const raw = JSON.parse(localStorage.getItem(ATLAS_STORAGE_KEY) || 'null');
            if (raw && typeof raw === 'object' && raw.maps && typeof raw.maps === 'object') {
                for (const [name, entry] of Object.entries(raw.maps)) {
                    if (!entry || typeof entry !== 'object') continue;
                    const vSet = new Set();
                    if (Array.isArray(entry.visited)) {
                        for (const p of entry.visited) {
                            if (Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])) {
                                vSet.add(`${Math.round(p[0])},${Math.round(p[1])}`);
                            }
                        }
                    }
                    const lMap = new Map();
                    if (Array.isArray(entry.loot)) {
                        for (const it of entry.loot) {
                            if (!it || !Number.isFinite(it.x) || !Number.isFinite(it.y)) continue;
                            const kind = String(it.kind || 'gift');
                            const x = Math.round(it.x);
                            const y = Math.round(it.y);
                            const key = `${kind}|${x}|${y}`;
                            lMap.set(key, {
                                kind,
                                name: String(it.name || 'Mystery Gift'),
                                x,
                                y,
                                count: Math.max(1, Number(it.count) || 1),
                                lastTs: Number(it.lastTs) || 0
                            });
                        }
                    }
                    maps[name] = { visited: vSet, loot: lMap };
                }
            }
        } catch (_) {}
        state.atlasData = { maps };
        return state.atlasData;
    }

    function ensureAtlasMap(mapName) {
        const key = String(mapName || '').trim() || 'default';
        const data = loadAtlasData();
        if (!data.maps[key]) data.maps[key] = { visited: new Set(), loot: new Map() };
        return { name: key, entry: data.maps[key] };
    }

    function scheduleAtlasSave() {
        if (state.atlasSaveTimer) return;
        state.atlasSaveTimer = setTimeout(() => {
            state.atlasSaveTimer = 0;
            try {
                const data = loadAtlasData();
                const out = { version: 1, maps: {} };
                for (const [name, entry] of Object.entries(data.maps)) {
                    const visited = [];
                    for (const k of entry.visited) {
                        const [xs, ys] = k.split(',');
                        visited.push([Number(xs), Number(ys)]);
                    }
                    out.maps[name] = {
                        visited,
                        loot: Array.from(entry.loot.values())
                    };
                }
                localStorage.setItem(ATLAS_STORAGE_KEY, JSON.stringify(out));
            } catch (_) {}
        }, 1200);
    }

    function atlasKindFromItemInfo(info) {
        if (!info) return 'gift';
        if (info.type === 'combo_chest') return 'combo_chest';
        if (info.type === 'chest_keys') return 'key';
        if (info.type === 'chests') {
            const n = String(info.name || '').toLowerCase();
            if (n.includes('gold')) return 'gold_chest';
            if (n.includes('silver')) return 'silver_chest';
            return 'bronze_chest';
        }
        return 'gift';
    }

    function recordAtlasVisited(mapName, x, y) {
        if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
        const { entry } = ensureAtlasMap(mapName);
        const rx = Math.round(x);
        const ry = Math.round(y);
        const k = `${rx},${ry}`;
        if (entry.visited.has(k)) return false;
        if (entry.visited.size >= ATLAS_MAX_VISITED) {
            const oldest = entry.visited.values().next().value;
            if (oldest !== undefined) entry.visited.delete(oldest);
        }
        entry.visited.add(k);
        scheduleAtlasSave();
        return true;
    }

    function recordAtlasLootSpot(mapName, kind, name, x, y, increment = false) {
        if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
        const { entry } = ensureAtlasMap(mapName);
        const rx = Math.round(x);
        const ry = Math.round(y);
        const cleanKind = String(kind || 'gift');
        const k = `${cleanKind}|${rx}|${ry}`;
        const existing = entry.loot.get(k);
        const now = Date.now();
        if (existing) {
            if (increment) existing.count += 1;
            existing.lastTs = now;
            if (name) existing.name = String(name);
            scheduleAtlasSave();
            return true;
        }
        if (entry.loot.size >= ATLAS_MAX_LOOT) {
            const oldest = entry.loot.keys().next().value;
            if (oldest !== undefined) entry.loot.delete(oldest);
        }
        entry.loot.set(k, { kind: cleanKind, name: String(name || 'Mystery Gift'), x: rx, y: ry, count: 1, lastTs: now });
        scheduleAtlasSave();
        return true;
    }

    function clearAtlasMap(mapName) {
        const data = loadAtlasData();
        if (mapName && data.maps[mapName]) {
            data.maps[mapName] = { visited: new Set(), loot: new Map() };
            scheduleAtlasSave();
        }
    }

    const loadPrefs = () => {
        const raw = gmGet('cthelper_hardy_prefs', null);
        let parsed = null;
        if (raw) {
            try { parsed = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (_) {}
        }
        const prefs = {
            checkbox: (parsed && parsed.checkbox) ? { ...parsed.checkbox } : {},
            color: (parsed && parsed.color) ? { ...parsed.color } : {},
            itemScale: (parsed && parsed.itemScale) ? String(parsed.itemScale) : '2',
            tileMemoryOpacity: (parsed && parsed.tileMemoryOpacity) ? String(parsed.tileMemoryOpacity) : '1',
            guardSightRadius: (parsed && parsed.guardSightRadius) ? Number(parsed.guardSightRadius) : 1,
            lootRangeRadius: (parsed && parsed.lootRangeRadius) ? Number(parsed.lootRangeRadius) : 7,
            lootRangeColor: (parsed && parsed.lootRangeColor) ? String(parsed.lootRangeColor) : '#38bdf8',
            lootRangeOpacity: (parsed && parsed.lootRangeOpacity !== undefined) ? Number(parsed.lootRangeOpacity) : 0.4,
            joystickPosMobile: (parsed && parsed.joystickPosMobile && Number.isFinite(parsed.joystickPosMobile.left) && Number.isFinite(parsed.joystickPosMobile.top))
                ? { left: Number(parsed.joystickPosMobile.left), top: Number(parsed.joystickPosMobile.top) }
                : null,
            joystickPosDesktop: (parsed && parsed.joystickPosDesktop && Number.isFinite(parsed.joystickPosDesktop.left) && Number.isFinite(parsed.joystickPosDesktop.top))
                ? { left: Number(parsed.joystickPosDesktop.left), top: Number(parsed.joystickPosDesktop.top) }
                : null
        };
        for (const [key, cfg] of Object.entries(OPTION_SCHEMA)) {
            if (!prefs.checkbox[key]) prefs.checkbox[key] = cfg.def;
            if (cfg.color && !prefs.color[`color_${key}`]) prefs.color[`color_${key}`] = cfg.color;
        }
        state.prefs = prefs;
        state.guardSightRadius = prefs.guardSightRadius === 2 ? 2 : 1;
        state.lootRangeRadius = Math.max(4, Math.min(10, Number(prefs.lootRangeRadius) || 7));
        state.prefs.lootRangeOpacity = Math.max(0.1, Math.min(1, Number.isFinite(prefs.lootRangeOpacity) ? prefs.lootRangeOpacity : 0.4));
        state.lastChirp = Number(gmGet('last_chirp', 0)) || 0;
        savePrefs();
    };

    const savePrefs = () => {
        gmSet('cthelper_hardy_prefs', JSON.stringify(state.prefs));
    };

    const chirpAudio = typeof Audio !== 'undefined'
        ? new Audio('https://www.torn.com/js/chat/sounds/Chirp_1.mp3')
        : null;

    const playItemAlert = () => {
        if (state.prefs.checkbox.chirp_alert_ct === 'yes' && chirpAudio) {
            const now = Math.floor(Date.now() / 1000);
            if (now - state.lastChirp >= 60) {
                chirpAudio.play().catch(() => {});
                state.lastChirp = now;
                gmSet('last_chirp', now);
            }
        }
        if (state.prefs.checkbox.vibrate_alert_ct === 'yes' && navigator.vibrate) {
            navigator.vibrate(20);
        }
    };

    // =========================================================================
    // 3. SMART PROMPT NAVIGATOR & COMPASS PARSER
    // =========================================================================
    // Torn Christmas Town coordinates: +X = East, -X = West, +Y = North, -Y = South
    const COMPASS_ANGLES = {
        north: 0, n: 0, up: 0, northward: 0, northern: 0,
        northeast: 45, 'north-east': 45, ne: 45, northeastern: 45,
        east: 90, e: 90, right: 90, eastward: 90, eastern: 90,
        southeast: 135, 'south-east': 135, se: 135, southeastern: 135,
        south: 180, s: 180, down: 180, southward: 180, southern: 180,
        southwest: 225, 'south-west': 225, sw: 225, southwestern: 225,
        west: 270, w: 270, left: 270, westward: 270, western: 270,
        northwest: 315, 'north-west': 315, nw: 315, northwestern: 315
    };

    const COMPASS_LABELS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

    function calcBearing(fromX, fromY, toX, toY) {
        const dx = toX - fromX;
        const dy = toY - fromY;
        const dist = Math.hypot(dx, dy);
        const manhattan = Math.abs(dx) + Math.abs(dy);
        const angle = ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
        const octant = Math.round(angle / 45) % 8;
        const compass = COMPASS_LABELS[octant];
        const parts = [];
        if (dy !== 0) parts.push(`${Math.abs(dy)} ${dy > 0 ? 'N' : 'S'}`);
        if (dx !== 0) parts.push(`${Math.abs(dx)} ${dx > 0 ? 'E' : 'W'}`);
        return { dx, dy, dist, manhattan, angle, compass, deltaText: parts.join(', ') || 'Here!' };
    }

    const POI_HIGH_RX = /\b(dvd|key|keys|chest|gift|present|snowglobe|globe|note|letter|paper|code|combo|lever|switch|button|console|computer|monitor|terminal|elf|santa|rudolph|reindeer|penguin|tape|badge|card|id|item|tool|document|file|clue|coupon|scroll|book|map|phone|radio)\b/i;
    const POI_MED_RX = /\b(doors?|gates?|stairs?|staircase|hole|vents?|portal|teleporter|cave|bridge|passage|exit|entrance|ladder|tunnel|control\s+room|throne\s+room|office|chamber|vault|lab|garage|museum|basement|attic|workshop|house|cabin|shop|shack|shed|tent)\b/i;
    const POI_LOW_RX = /\b(vomit|trail|smell|odor|noise|sound|drone|blood|puddle|stain|shadow|smoke|fog|wind|draft|mess|trash|garbage|debris)\b/i;
    const AMBIENT_WALK_RX = /^(?:as\s+)?you\s+(?:walk|are\s+walking|continue|stroll|wander|head|step|move|pass|trudge)\s+(?:along|down|up|across|through|by|past)\b/i;
    const AMBIENT_SCENERY_RX = /\b(?:snow\s+falls?|snow\s+drifts?|wind\s+blows?|cold\s+breeze|chilly\s+air|quiet\s+street|frost[- ]tipped\s+leaves?)\b/i;
    const FRAGMENT_WORD_RX = /^(?:as|you|we|they|your|it|its|this|that|there|here|walk|walking|walked|are|is|was|were|be|been|being|continue|continues|continuing|head|heading|move|moving|step|stepping|stroll|strolling|wander|wandering|go|going|look|looking|find|spot|see|notice|feel|hear|pass|passing|trudge|trudging|along|down|up|over|across|through|into|onto|toward|towards|around|by|past|from|for|with|at|in|on|of|to|the|a|an|some|and|or|but|very|quite|just|still|now|then|drifts?|blows?|falls?|cold|warm|quiet|road|path|street|alley|breeze|snow|wind|air|clue|leaves?|ground)$/i;

    function scorePoiText(clause) {
        if (POI_HIGH_RX.test(clause)) return { priority: 3, kind: 'obj', icon: '⭐' };
        if (POI_MED_RX.test(clause)) return { priority: 2, kind: 'exit', icon: '🚪' };
        if (POI_LOW_RX.test(clause)) return { priority: 1, kind: 'flavor', icon: '•' };
        return { priority: 1, kind: 'flavor', icon: '•' };
    }

    function shortPoiLabel(clause) {
        let cleaned = String(clause || '').trim();
        // If a movement intro leads into a perception phrase ("As you walk along the road you see a golden door"), start from the sighting
        cleaned = cleaned.replace(/^(?:as\s+)?(?:you|we|they)\s+(?:walk|are\s+walking|walking|continue|head|move|step|stroll|wander|go|going|pass|trudge)\b.*?\b(?:you\s+(?:think\s+you\s+)?(?:see|spot|notice|find|hear|feel)|there\s+(?:is|are))\b/i, ' ');
        // Strip leading pronouns and movement/perception filler
        cleaned = cleaned.replace(/^(?:as\s+)?(?:you|we|they)\s+(?:are\s+)?(?:walk|walking|continue|head|move|step|stroll|wander|go|going|look|looking|find|spot|see|notice|feel|hear|pass|trudge)(?:\s+(?:along|down|up|over|across|through|into|onto|toward|towards|around|by|past))?\b/i, ' ');
        cleaned = cleaned
            .replace(/\b(you think you spot|you spot|you see|you notice|there is|there are|leads?|leading|appears? to be|seems? to be|can be seen|to the|in the|on the|toward the|towards the)\b/gi, ' ')
            .replace(/\b(north-?east|north-?west|south-?east|south-?west|northward|southward|eastward|westward|northern|southern|eastern|western|north|south|east|west)\b/gi, ' ')
            .replace(/\b(a|an|the|some|very|quite|interesting)\b/gi, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        // Keep clean concise noun phrases (e.g. "control room for flower misting system" -> "Control Room")
        cleaned = cleaned.replace(/\b(for|with|from)\b.*$/i, '').trim();
        // Strip leading/trailing stop-words & punctuation
        cleaned = cleaned
            .replace(/^(is|are|was|were|and|or|to|of|in|at|on|by|for|along|down|up|across|through|past|,)+\s+/gi, '')
            .replace(/\s+(is|are|was|were|and|or|to|of|in|at|on|by|for|along|down|up|across|through|past|,)+$/gi, '')
            .trim();
        if (!cleaned) return null;
        // Truncate ONLY on whole word boundaries (never mid-word)
        const words = cleaned.split(/\s+/);
        const kept = [];
        let len = 0;
        for (const w of words) {
            if (kept.length > 0 && len + w.length + 1 > 22) break;
            if (kept.length >= 3) break;
            kept.push(w);
            len += w.length + 1;
        }
        const result = kept.join(' ').replace(/\s+(is|are|was|were|and|or|to|of|in|at|on|by|for|along|down|up|across|through|past)$/i, '').trim();
        if (!result || result.toLowerCase() === 'clue') return null;
        const resultWords = result.split(/\s+/).map((w) => w.replace(/[^a-z0-9'-]/gi, '')).filter(Boolean);
        if (!resultWords.length || resultWords.every((w) => FRAGMENT_WORD_RX.test(w))) return null;
        return result.split(' ').map((w) => w.length <= 3 && w === w.toUpperCase() ? w : (w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
    }

    const GUARDED_CLAUSE_RX = /\b(guarded|blocked|officers?|police|patrol(?:ling)?|guards?|sentr(?:y|ies)|grinch|hostile|trap)\b/i;

    function extractClausePois(text) {
        const dirWordRx = /\b(north-?east|north-?west|south-?east|south-?west|northward|southward|eastward|westward|northern|southern|eastern|western|north|south|east|west)\b/gi;
        // Split sentences and comma clauses first, keeping sentence boundaries so we can propagate "guarded by ..." to the previous comma-clause
        const sentences = String(text || '').split(/[.!?;]+/).map((s) => s.trim()).filter(Boolean);
        const pois = [];

        for (const sent of sentences) {
            const rawSegments = sent.split(/,+/).map((s) => s.trim()).filter(Boolean);
            const clauses = [];
            for (const seg of rawSegments) {
                const parts = seg.split(/\s+and\s+(?=(?:you\s|there\s|a\s|an\s|the\s|some\s|to\s+the\s+(?!north|south|east|west)))/i);
                for (const p of parts) {
                    const t = p.trim();
                    if (t) clauses.push(t);
                }
            }

            for (let ci = 0; ci < clauses.length; ci++) {
                const clause = clauses[ci];
                const dirs = [];
                let m;
                dirWordRx.lastIndex = 0;
                while ((m = dirWordRx.exec(clause)) !== null) {
                    const angle = COMPASS_ANGLES[m[1].toLowerCase()];
                    if (angle !== undefined) {
                        const label = COMPASS_LABELS[Math.round(angle / 45) % 8];
                        if (!dirs.some((d) => d.label === label)) dirs.push({ label, angle });
                    }
                }
                if (!dirs.length) continue;

                // Reject ambient walking/scenery narration unless the clause also contains a concrete objective, exit, coordinate, or code
                const hasConcretePoi = POI_HIGH_RX.test(clause) || POI_MED_RX.test(clause);
                const hasCoordOrCode = /(?<!\d)-?\d{1,3}\s*,\s*-?\d{1,3}(?!\d)/.test(clause) || /\b(?:code|combo|password|passphrase|pin)\b/i.test(clause);
                if ((AMBIENT_WALK_RX.test(clause) || AMBIENT_SCENERY_RX.test(clause)) && !hasConcretePoi && !hasCoordOrCode) {
                    continue;
                }

                // Check if this clause OR a trailing directionless modifier clause (e.g., ", guarded by Police Navidad officers") flags it as guarded
                const nextClause = clauses[ci + 1] || '';
                const nextHasDir = nextClause ? (dirWordRx.lastIndex = 0, dirWordRx.test(nextClause)) : false;
                const isGuarded = GUARDED_CLAUSE_RX.test(clause) || (Boolean(nextClause) && !nextHasDir && GUARDED_CLAUSE_RX.test(nextClause));

                if (isGuarded) {
                    const label = shortPoiLabel(clause);
                    if (!label) continue;
                    pois.push({
                        label: `Guarded ${label}`.trim(),
                        icon: '🚫',
                        kind: 'guarded',
                        priority: 0,
                        guarded: true,
                        dirs: dirs.map((d) => d.label),
                        dirText: dirs.map((d) => d.label).join(', '),
                        angle: dirs[0].angle,
                        compass: dirs[0].label,
                        detail: clause
                    });
                    continue;
                }

                const { priority, kind, icon } = scorePoiText(clause);
                const label = shortPoiLabel(clause);
                if (!label) continue;
                pois.push({
                    label,
                    icon,
                    kind,
                    priority,
                    guarded: false,
                    dirs: dirs.map((d) => d.label),
                    dirText: dirs.map((d) => d.label).join(', '),
                    angle: dirs[0].angle,
                    compass: dirs[0].label,
                    detail: clause
                });
            }
        }

        // Put unguarded HIGH (3) > MEDIUM (2) first; keep guarded (0) ONLY as non-primary dimmed warning chips
        pois.sort((a, b) => b.priority - a.priority);
        const keep = pois.filter((p) => p.priority >= 2 || p.guarded);
        return keep.length ? keep : [];
    }

    function compressPathToLegs(path) {
        if (!Array.isArray(path) || path.length < 2) return [];
        const legs = [];
        for (let i = 1; i < path.length; i++) {
            const dx = path[i].x - path[i - 1].x;
            const dy = path[i].y - path[i - 1].y;
            let dir = '';
            if (dx === 0 && dy > 0) dir = 'N';
            else if (dx === 0 && dy < 0) dir = 'S';
            else if (dx > 0 && dy === 0) dir = 'E';
            else if (dx < 0 && dy === 0) dir = 'W';
            else {
                const b = calcBearing(0, 0, dx, dy);
                dir = b.compass;
            }
            if (legs.length && legs[legs.length - 1].dir === dir) {
                legs[legs.length - 1].steps += 1;
            } else {
                legs.push({ dir, steps: 1, angle: COMPASS_ANGLES[dir.toLowerCase()] ?? 0 });
            }
        }
        return legs;
    }

    function formatLegsSummary(legs) {
        if (!Array.isArray(legs) || !legs.length) return '';
        return legs.slice(0, 6).map((l) => `${l.dir} ${l.steps}`).join(' → ');
    }

    function hasLineOfSight(x0, y0, x1, y1) {
        let cx = x0;
        let cy = y0;
        const dx = Math.abs(x1 - x0);
        const dy = Math.abs(y1 - y0);
        const sx = x0 < x1 ? 1 : -1;
        const sy = y0 < y1 ? 1 : -1;
        let err = dx - dy;
        while (cx !== x1 || cy !== y1) {
            const e2 = 2 * err;
            if (e2 > -dy) { err -= dy; cx += sx; }
            if (e2 < dx) { err += dx; cy += sy; }
            if (cx === x1 && cy === y1) return true;
            if (state.blockedTiles.has(`${cx},${cy}`)) return false;
        }
        return true;
    }

    function computeGuardSightZones(radius = state.guardSightRadius || 1) {
        const next = new Set();
        const key = (x, y) => `${x},${y}`;
        for (const g of state.guardPositions) {
            for (let dx = -radius; dx <= radius; dx++) {
                for (let dy = -radius; dy <= radius; dy++) {
                    const tx = g.x + dx;
                    const ty = g.y + dy;
                    if (dx === 0 && dy === 0) {
                        next.add(key(tx, ty));
                    } else if (!state.blockedTiles.has(key(tx, ty)) && hasLineOfSight(g.x, g.y, tx, ty)) {
                        next.add(key(tx, ty));
                    }
                }
            }
        }
        state.guardSightTiles = next;
        return next;
    }

    function isTileGuarded(x, y) {
        const key = (a, b) => `${a},${b}`;
        if (state.guardSightTiles.has(key(x, y))) return true;
        // Flanking check: ANY guard within Chebyshev distance <= 2 marks the door/exit GUARDED
        for (const g of state.guardPositions) {
            if (Math.max(Math.abs(g.x - x), Math.abs(g.y - y)) <= 2) return true;
        }
        // Check 4-way approach tiles against guard sight box
        if (
            state.guardSightTiles.has(key(x + 1, y)) ||
            state.guardSightTiles.has(key(x - 1, y)) ||
            state.guardSightTiles.has(key(x, y + 1)) ||
            state.guardSightTiles.has(key(x, y - 1))
        ) {
            return true;
        }
        return false;
    }

    function getNegLayer() {
        return document.querySelector('#christmastownroot #world .negative-coordinates')
            || document.querySelector('#christmastownroot #world');
    }

    function getLocalPlayerEl() {
        const root = document.querySelector('#christmastownroot');
        if (!root) return null;
        try {
            const byHas = root.querySelector('.ct-user:has(.you)');
            if (byHas) return byHas;
        } catch (_) {}
        const users = root.querySelectorAll('.ct-user');
        for (let i = 0; i < users.length; i++) {
            if (users[i].querySelector && users[i].querySelector('.you')) return users[i];
        }
        return root.querySelector('.ct-user:not(.npc)');
    }

    function parseElNegCoords(el) {
        if (!el || !el.style) return null;
        const sl = parseFloat(el.style.left);
        const st = parseFloat(el.style.top);
        if (Number.isFinite(sl) && Number.isFinite(st)) {
            return { x: sl, y: st };
        }
        const tr = el.style.transform || '';
        const tm = tr.match(/translate(?:3d)?\(\s*(-?[\d.]+)px\s*,\s*(-?[\d.]+)px/i);
        if (tm) {
            const tx = parseFloat(tm[1]);
            const ty = parseFloat(tm[2]);
            if (Number.isFinite(tx) && Number.isFinite(ty)) return { x: tx, y: ty };
        }
        return null;
    }

    function findPathAStar(fromX, fromY, goalX, goalY, maxRadius = 40, forbidHazards = false) {
        const key = (x, y) => `${x},${y}`;
        if (fromX === goalX && fromY === goalY) return [{ x: fromX, y: fromY }];

        const isPassable = (x, y) => {
            const k = key(x, y);
            if (state.confirmedWalkableTiles && state.confirmedWalkableTiles.has(k)) {
                if (forbidHazards && (state.hazardTiles.has(k) || state.guardSightTiles.has(k))) return false;
                return true;
            }
            if (state.blockedTiles.has(k)) return false;
            if (forbidHazards && (state.hazardTiles.has(k) || state.guardSightTiles.has(k))) return false;
            // ONLY enforce walkableTiles whitelist when mapData.tiles explicitly populated a tile grid
            if (state.hasExplicitTileGrid && !state.walkableTiles.has(k) && !(x === fromX && y === fromY)) {
                return state.doorTiles.has(k);
            }
            return true;
        };

        // Lightweight binary min-heap keyed by f-score for fast 6,000-iteration routing
        const heap = [];
        const heapPush = (node) => {
            heap.push(node);
            let i = heap.length - 1;
            while (i > 0) {
                const p = (i - 1) >> 1;
                if (heap[p].f <= heap[i].f) break;
                const tmp = heap[p];
                heap[p] = heap[i];
                heap[i] = tmp;
                i = p;
            }
        };
        const heapPop = () => {
            const top = heap[0];
            const last = heap.pop();
            if (heap.length > 0) {
                heap[0] = last;
                let i = 0;
                const n = heap.length;
                while (true) {
                    const l = (i << 1) + 1;
                    const r = l + 1;
                    let s = i;
                    if (l < n && heap[l].f < heap[s].f) s = l;
                    if (r < n && heap[r].f < heap[s].f) s = r;
                    if (s === i) break;
                    const tmp = heap[i];
                    heap[i] = heap[s];
                    heap[s] = tmp;
                    i = s;
                }
            }
            return top;
        };

        const gScore = new Map([[key(fromX, fromY), 0]]);
        const cameFrom = new Map();
        const closed = new Set();
        const dirs = [
            { dx: 0, dy: 1 }, { dx: 1, dy: 0 }, { dx: 0, dy: -1 }, { dx: -1, dy: 0 }
        ];

        const startH = Math.abs(goalX - fromX) + Math.abs(goalY - fromY);
        heapPush({ x: fromX, y: fromY, f: startH });

        let bestNode = { x: fromX, y: fromY };
        let bestDist = startH;
        let iters = 0;

        while (heap.length && iters < 6000) {
            const cur = heapPop();
            const ck = key(cur.x, cur.y);
            if (closed.has(ck)) continue;
            iters++;
            closed.add(ck);

            const curDist = Math.abs(goalX - cur.x) + Math.abs(goalY - cur.y);
            if (curDist < bestDist) {
                bestDist = curDist;
                bestNode = { x: cur.x, y: cur.y };
            }

            if (cur.x === goalX && cur.y === goalY) {
                const path = [];
                let trace = ck;
                while (trace) {
                    const [tx, ty] = trace.split(',').map(Number);
                    path.push({ x: tx, y: ty });
                    trace = cameFrom.get(trace);
                }
                path.reverse();
                return path;
            }

            const cg = gScore.get(ck) ?? 0;
            for (const d of dirs) {
                const nx = cur.x + d.dx;
                const ny = cur.y + d.dy;
                if (Math.abs(nx - fromX) > maxRadius || Math.abs(ny - fromY) > maxRadius) continue;
                const nk = key(nx, ny);
                if (closed.has(nk)) continue;
                if (!(nx === goalX && ny === goalY) && !isPassable(nx, ny)) continue;
                // Admissible costs >= 1.0 so Manhattan heuristic h NEVER overestimates (guarantees shortest valid path!)
                const isDanger = state.hazardTiles.has(nk) || state.guardSightTiles.has(nk);
                if (forbidHazards && isDanger) continue;
                const stepCost = isDanger ? 13 : (state.roadTiles && state.roadTiles.has(nk) ? 1.0 : 1.04);
                const tentG = cg + stepCost;
                if (tentG < (gScore.get(nk) ?? Infinity)) {
                    cameFrom.set(nk, ck);
                    gScore.set(nk, tentG);
                    const h = Math.abs(goalX - nx) + Math.abs(goalY - ny);
                    heapPush({ x: nx, y: ny, f: tentG + h });
                }
            }
        }

        // Fallback: return path to closest reachable tile toward goal
        if (bestNode.x !== fromX || bestNode.y !== fromY) {
            const path = [];
            let trace = key(bestNode.x, bestNode.y);
            while (trace) {
                const [tx, ty] = trace.split(',').map(Number);
                path.push({ x: tx, y: ty });
                trace = cameFrom.get(trace);
            }
            path.reverse();
            return path;
        }
        return null;
    }

    function findDirectionalGoal(fromX, fromY, angle) {
        const rad = (angle * Math.PI) / 180;
        const vx = Math.sin(rad);
        const vy = Math.cos(rad);
        const key = (x, y) => `${x},${y}`;

        // 1. Prefer explicit UNGUARDED doorway/opening tiles in the target direction
        let bestDoor = null;
        let bestDoorScore = -Infinity;
        for (const dk of state.doorTiles) {
            const [dx, dy] = dk.split(',').map(Number);
            if (isTileGuarded(dx, dy)) continue;
            const dot = (dx - fromX) * vx + (dy - fromY) * vy;
            if (dot <= 0.5) continue;
            const dist = Math.abs(dx - fromX) + Math.abs(dy - fromY);
            const score = dot * 10 - dist;
            if (score > bestDoorScore) {
                bestDoorScore = score;
                bestDoor = { x: dx, y: dy };
            }
        }
        if (bestDoor) return { x: bestDoor.x, y: bestDoor.y, isRealTarget: true };

        // 2. Otherwise pick the furthest reachable walkable frontier tile along the target vector
        if (state.walkableTiles.size > 0) {
            let bestTile = null;
            let bestScore = -Infinity;
            for (const wk of state.walkableTiles) {
                if (state.blockedTiles.has(wk)) continue;
                const [wx, wy] = wk.split(',').map(Number);
                const dot = (wx - fromX) * vx + (wy - fromY) * vy;
                if (dot <= 0.5) continue;
                const perp = Math.abs((wx - fromX) * (-vy) + (wy - fromY) * vx);
                const score = dot * 10 - perp * 0.5;
                if (score > bestScore) {
                    bestScore = score;
                    bestTile = { x: wx, y: wy };
                }
            }
            if (bestTile) return { x: bestTile.x, y: bestTile.y, isRealTarget: false };
        }

        // 3. No exact target tile: return a 6-tile directional ray marker (never draw as a green arrival circle!)
        return {
            x: fromX + Math.round(vx * 6),
            y: fromY + Math.round(vy * 6),
            isRealTarget: false
        };
    }

    function ingestMapGridData(mapData) {
        if (!mapData || typeof mapData !== 'object') return;
        const key = (x, y) => `${x},${y}`;

        // Explicit walls / obstacles / blocked arrays
        const rawBlocked = mapData.obstacles || mapData.walls || mapData.blocked || mapData.collisions;
        if (Array.isArray(rawBlocked)) {
            for (const t of rawBlocked) {
                const tx = Number(t?.x ?? t?.position?.x);
                const ty = Number(t?.y ?? t?.position?.y);
                if (!Number.isNaN(tx) && !Number.isNaN(ty)) state.blockedTiles.add(key(tx, ty));
            }
        }

        // Tiles matrix or list
        if (Array.isArray(mapData.tiles) && mapData.tiles.length > 0) {
            state.hasExplicitTileGrid = true;
            for (const t of mapData.tiles) {
                const tx = Number(t?.x ?? t?.position?.x);
                const ty = Number(t?.y ?? t?.position?.y);
                if (Number.isNaN(tx) || Number.isNaN(ty)) continue;
                const k = key(tx, ty);
                if (t.walkable === false || t.blocked === true || t.solid === true || t.passable === false) {
                    state.blockedTiles.add(k);
                    state.walkableTiles.delete(k);
                } else {
                    state.walkableTiles.add(k);
                }
                if (t.door || t.portal || t.teleport || t.type === 'door' || t.type === 'portal') {
                    state.doorTiles.add(k);
                }
                if (t.hazard || t.trap || t.alarm || t.danger) {
                    state.hazardTiles.add(k);
                }
            }
        }

        // Triggers & objects (doors, hazards, alarms)
        const objs = [].concat(
            Array.isArray(mapData.objects) ? mapData.objects : [],
            Array.isArray(mapData.triggers) ? mapData.triggers : []
        );
        for (const o of objs) {
            const ox = Number(o?.x ?? o?.position?.x);
            const oy = Number(o?.y ?? o?.position?.y);
            if (Number.isNaN(ox) || Number.isNaN(oy)) continue;
            const k = key(ox, oy);
            const hint = `${o.type || ''} ${o.name || ''} ${o.image?.url || ''} ${o.message || ''}`.toLowerCase();
            if (/\b(door|portal|teleport|exit|entrance|stairs|gate|passage|control room)\b/.test(hint)) {
                state.doorTiles.add(k);
                state.walkableTiles.add(k);
                state.blockedTiles.delete(k);
            } else if (/\b(alarm|sensor|laser|trap|hazard|grinch|guard|police|enemy)\b/.test(hint)) {
                state.hazardTiles.add(k);
            } else if (o.solid === true || o.walkable === false || o.passable === false || o.blocked === true) {
                if (!state.doorTiles.has(k) && !(state.confirmedWalkableTiles && state.confirmedWalkableTiles.has(k))) {
                    state.blockedTiles.add(k);
                }
            }
        }

        // Explicit solid/walkable flags inside mapData.cells or mapData.map (flat array or 2D grid)
        const extraCellLists = [mapData.cells, mapData.map];
        for (const list of extraCellLists) {
            if (!Array.isArray(list)) continue;
            for (const entry of list) {
                const row = Array.isArray(entry) ? entry : [entry];
                for (const c of row) {
                    if (!c || typeof c !== 'object') continue;
                    const cx = Number(c.x ?? c.position?.x);
                    const cy = Number(c.y ?? c.position?.y);
                    if (Number.isNaN(cx) || Number.isNaN(cy)) continue;
                    const ck = key(cx, cy);
                    if (c.passable === false || c.walkable === false || c.solid === true || c.blocked === true) {
                        if (!state.doorTiles.has(ck) && !(state.confirmedWalkableTiles && state.confirmedWalkableTiles.has(ck))) {
                            state.blockedTiles.add(ck);
                        }
                    }
                }
            }
        }

        // Hostile / patrol NPC positions + 1-tile danger aura, plus clickable mapPois
        const nextMapPois = [];
        for (const o of objs) {
            const ox = Number(o?.x ?? o?.position?.x);
            const oy = Number(o?.y ?? o?.position?.y);
            if (Number.isNaN(ox) || Number.isNaN(oy)) continue;
            const labelRaw = String(o.name || o.type || '').trim();
            const hint = `${labelRaw} ${o.image?.url || ''} ${o.message || ''}`.toLowerCase();
            if (/\b(sparkle|glow|switch|lever|button|console|computer|note|bookcase|piano|chest|gift|present|key|dvd|glint)\b/.test(hint)) {
                nextMapPois.push({ x: ox, y: oy, icon: '✨', label: labelRaw ? labelRaw.slice(0, 14) : 'Object', kind: 'obj' });
            }
        }
        const nextGuards = [];
        if (Array.isArray(mapData.npcs)) {
            for (const n of mapData.npcs) {
                const nx = Number(n?.x ?? n?.position?.x);
                const ny = Number(n?.y ?? n?.position?.y);
                if (Number.isNaN(nx) || Number.isNaN(ny)) continue;
                const name = String(n.name || n.type || 'NPC').trim();
                const hint = `${name} ${n.type || ''} ${n.role || ''}`;
                if (HOSTILE_NPC_RX.test(hint)) {
                    nextGuards.push({ x: nx, y: ny, name });
                    nextMapPois.push({ x: nx, y: ny, icon: '⚠️', label: name.slice(0, 14) || 'Guard', kind: 'hostile' });
                } else {
                    const icon = /\bsanta\b/i.test(hint) ? '🎅' : '🧝';
                    nextMapPois.push({ x: nx, y: ny, icon, label: name.slice(0, 14) || 'Elf', kind: 'npc' });
                }
            }
        }
        state.lastMapDataKeys = Object.keys(mapData);
        scanDomWorldTerrain();
        const domGuards = scanDomGuardSprites();
        for (const dg of domGuards) {
            if (!nextGuards.some((g) => g.x === dg.x && g.y === dg.y)) nextGuards.push(dg);
        }
        state.guardPositions = nextGuards;
        computeGuardSightZones(state.guardSightRadius || 1);
        state.mapPois = nextMapPois;
    }

    const GUARD_SPRITE_RX = /(?:^|[^a-z])(elf|guard|grinch|police|officer|enemy|monster|patrol|santa_evil|krampus|skeleton|slime|goose|navidad|cop)(?:[^a-z]|$)/i;

    function scanDomGuardSprites() {
        const found = [];
        if (!state.playerPos) return found;
        const neg = getNegLayer();
        if (!neg) return found;
        const playerEl = getLocalPlayerEl();
        const ts = state.tileSize || 30;
        const nodes = neg.querySelectorAll('.users-layer .ct-user.npc, .objects-layer .ct-object, .items-layer img');

        for (let i = 0; i < nodes.length; i++) {
            const el = nodes[i];
            if (el === playerEl || (el.classList && el.classList.contains('ct-user') && !el.classList.contains('npc'))) continue;
            if (el.closest && el.closest('.ct-user:not(.npc)')) continue;
            const svg = el.querySelector && el.querySelector('svg');
            if (svg && String(svg.getAttribute('fill') || '').toUpperCase() === '#FA5B27') continue;

            const img = el.tagName === 'IMG' ? el : (el.querySelector && el.querySelector('img'));
            const src = img ? (img.getAttribute('src') || '') : '';
            const alt = img ? (img.getAttribute('alt') || '') : (el.getAttribute?.('alt') || '');
            const bg = (el.style && el.style.backgroundImage) || '';
            const hint = `${src} ${bg} ${alt} ${el.getAttribute?.('title') || ''} ${el.className || ''}`;
            if (/\/(chests|keys|combinationChest|items)\//i.test(hint) && !GUARD_SPRITE_RX.test(hint)) continue;
            if (!GUARD_SPRITE_RX.test(hint)) continue;

            const pos = parseElNegCoords(el);
            if (!pos) continue;

            const gx = Math.round(pos.x / ts);
            const gy = Math.round(-pos.y / ts);
            if (gx === state.playerPos.x && gy === state.playerPos.y) continue;
            if (!found.some((g) => g.x === gx && g.y === gy)) {
                found.push({ x: gx, y: gy, name: alt || 'Guard' });
            }
        }
        return found;
    }

    // === TERRAIN, OBSTACLE & MULTI-LAYER TILE MEMORY CLASSIFIERS ===
    const ROAD_BLOCK_RX = /(?:^|[^a-z])road[\s_-]+blocks?(?:[^a-z]|$)/i;
    const BASE_TERRAIN_RX = /(?:^|[^a-z])(ground|road(?!\s*block|_block|-block)|street|highway|avenue|lane|paths?|sidewalk|pavement|asphalt|tarmac|cobble|floor|carpet|grass|lawn|yard|park|field|meadow|courtyard|garden|plaza|dirt|soil|sand|concrete)(?:[^a-z]|$)/i;
    const SURFACE_OVERLAY_RX = /(?:^|[^a-z])(snow[\s_-]*patch(?:es)?|crosswalk|zebra|lines?|markings?|stripes?|arrows?|lighting|shadows?|footprints?|puddles?|decals?|tracks?)(?:[^a-z]|$)/i;
    const WALKABLE_SURFACE_RX = /(?:^|\/|\b)(ground|road(?!\s*block)|street|highway|avenue|lane|intersection|junction|crossroad|crosswalk|zebra|curb|sidewalk|pavement|asphalt|tarmac|concrete|cobble|paths?|walkway|trail|floor|carpet|grass|lawn|snow|ice|rug|mat|plaza|bridge|stairs?|door|portal|exit|entrance|shadow|lighting|footprint|line|marking|stripe|puddle|decal|patch)(?:\/|\b|$)/i;
    const WALKABLE_EXCLUDE_RX = /(?:^|\/|\b)(road\s*block|wall|fence|fencing|picket|housing|house|building|hospital|vehicle|car|truck|tree|bush|bench|lamp|pole|statue|fountain|swing)(?:\/|\b|$)/i;
    const ROAD_PREFER_RX = /(?:^|\/|\b)(road(?!\s*block)|paths?|sidewalk|pavement|asphalt|tarmac|crosswalk|zebra|street|highway|avenue|lane|intersection|junction|crossroad|walkway|trail)(?:\/|\b|$)/i;
    const SOLID_OBSTACLE_RX = /(?:^|\/|\b)(wall|fence|fencing|picket|railing|hedge|barrier|barricade|road\s*block|bollard|housing|house|building|hospital|cottage|cabin|shop|store|garage|museum|grotto|roof|tent|booth|stall|ornament|garland|wheel|tree|pine|fir|spruce|bush|shrub|vehicle|car|truck|van|police|sleigh|cart|trolley|bench|statue|fountain|snowman|swing|playground|lamp|post|pole|pillar|column|crate|box|barrel|rock|boulder|water|pond|river|lake|canal|pool|trash|bin|dumpster|table|desk|counter|shelf|bookcase|display|piano|chair|sofa|bed)(?:\/|\b|$)/i;
    const CANOPY_TRIM_RX = /(?:^|[^a-z])(tree|pine|fir|spruce|bush|lamp|post|pole)(?:[^a-z]|$)/i;

    function decodeSrcSafe(src) {
        const s = String(src || '');
        try { return decodeURIComponent(s); } catch (_) { return s; }
    }

    function classifyTileMemoryObject(imgSrc, isTopLevel = false) {
        const decoded = decodeSrcSafe(imgSrc);
        if (isTopLevel) return 3;
        if (ROAD_BLOCK_RX.test(decoded)) return 2;
        if (SURFACE_OVERLAY_RX.test(decoded)) return 1;
        if (BASE_TERRAIN_RX.test(decoded)) return 0;
        return 2;
    }

    function classifyTerrainObject(imgSrc) {
        const decoded = decodeSrcSafe(imgSrc);
        // Strip area-prefix folders like "Area Santa's Grotto/" or "Police Navidad/" so map names never falsely block roads
        const stripped = decoded
            .replace(/\/area\s+[^/]+\//i, '/')
            .replace(/\/police\s+navidad\//i, '/');
        const norm = stripped.replace(/[_-]+/g, ' ');
        const isRoadBlock = ROAD_BLOCK_RX.test(norm);
        const isWalkable = !isRoadBlock && WALKABLE_SURFACE_RX.test(norm) && !WALKABLE_EXCLUDE_RX.test(norm);
        if (isWalkable) {
            return {
                classification: ROAD_PREFER_RX.test(norm) ? 'road' : 'walkable',
                norm
            };
        }
        if (isRoadBlock || SOLID_OBSTACLE_RX.test(norm)) {
            return { classification: 'solid', norm };
        }
        return { classification: 'unknown', norm };
    }

    function applyObjectToTerrain(left, top, width, height, imgSrc, isTopLevel = false, solidCovered = null) {
        if (!imgSrc) return 'unknown';
        const ts = state.tileSize || 30;
        const x0 = Math.round(left / ts);
        const cols = Math.max(1, Math.round(width / ts));
        const yTop = Math.round(-top / ts);
        const rows = Math.max(1, Math.round(height / ts));

        const { classification, norm } = classifyTerrainObject(imgSrc);
        if (classification === 'unknown') return 'unknown';

        if (classification === 'road' || classification === 'walkable') {
            for (let c = 0; c < cols; c++) {
                for (let r = 0; r < rows; r++) {
                    const tx = x0 + c;
                    const ty = yTop - r;
                    const k = `${tx},${ty}`;
                    if (classification === 'road') state.roadTiles.add(k);
                    const coveredBySolid = solidCovered && solidCovered.has(k);
                    const bumpBlocked = state.bumpBlockedTiles && state.bumpBlockedTiles.has(k);
                    if (!coveredBySolid && !bumpBlocked) state.blockedTiles.delete(k);
                }
            }
            return classification;
        }

        // Solid obstacle: NEVER trim fences, walls, hedges, houses, buildings, road blocks, or vehicles!
        // Only trim tall .top-level trees, bushes, and lampposts to their bottom base row.
        const baseOnly = isTopLevel && rows >= 2 && CANOPY_TRIM_RX.test(norm);
        const rStart = baseOnly ? (rows - 1) : 0;

        for (let c = 0; c < cols; c++) {
            for (let r = rStart; r < rows; r++) {
                const tx = x0 + c;
                const ty = yTop - r;
                const k = `${tx},${ty}`;
                if (solidCovered) solidCovered.add(k);
                if (state.playerPos && tx === state.playerPos.x && ty === state.playerPos.y) continue;
                if (state.doorTiles.has(k)) continue;
                if (state.confirmedWalkableTiles && state.confirmedWalkableTiles.has(k)) continue;
                state.blockedTiles.add(k);
            }
        }
        return 'solid';
    }

    function scanDomWorldTerrain() {
        if (!state.playerPos) return;
        const ts = state.tileSize || 30;
        const neg = getNegLayer();
        const solidCovered = new Set();

        // 1. Scan live .objects-layer > .ct-object nodes
        if (neg) {
            const objs = neg.querySelectorAll('.objects-layer > .ct-object');
            for (let i = 0; i < objs.length; i++) {
                const el = objs[i];
                const img = el.querySelector && el.querySelector('img');
                const src = img ? (img.getAttribute('src') || '') : '';
                if (!src) continue;
                const pos = parseElNegCoords(el);
                if (!pos) continue;
                const w = parseFloat(el.style.width) || ts;
                const h = parseFloat(el.style.height) || ts;
                const isTopLevel = Boolean(el.classList && el.classList.contains('top-level'));
                applyObjectToTerrain(pos.x, pos.y, w, h, src, isTopLevel, solidCovered);
            }
        }

        // 2. Also scan cached objects from active map Tile Memory (so roads & fences just walked past persist)
        const cache = state.activeMapName ? state.tileMemoryMaps.get(state.activeMapName) : null;
        if (cache) {
            for (const rec of cache.values()) {
                applyObjectToTerrain(rec.left, rec.top, rec.width, rec.height, rec.imgSrc, Boolean(rec.isTopLevel), solidCovered);
            }
        }
    }

    function renderGuardSightOverlay() {
        const old = document.getElementById('cths-guard-sight-svg');
        const enabled = state.prefs.checkbox.guard_sight_zones === 'yes';
        if (!enabled || !state.playerPos || !state.guardSightTiles.size) {
            if (old) old.remove();
            return;
        }
        const neg = getNegLayer();
        if (!neg) return;
        const ts = state.tileSize || 30;

        let svg = old;
        if (!svg || svg.parentElement !== neg) {
            if (old) old.remove();
            svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            svg.id = 'cths-guard-sight-svg';
            svg.style.cssText = 'position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible;pointer-events:none;z-index:42;';
            neg.appendChild(svg);
        }

        const rects = [];
        for (const gk of state.guardSightTiles) {
            const [gx, gy] = gk.split(',').map(Number);
            const sx = gx * ts;
            const sy = -gy * ts;
            rects.push(`<rect x="${sx.toFixed(1)}" y="${sy.toFixed(1)}" width="${ts}" height="${ts}" rx="3" fill="rgba(239,68,68,0.22)" stroke="rgba(239,68,68,0.85)" stroke-width="1.5" stroke-dasharray="4 3" />`);
        }
        const sig = `${ts}|${rects.length}|${Array.from(state.guardSightTiles).join(';')}`;
        if (svg.getAttribute('data-cths-sig') === sig) return;
        svg.setAttribute('data-cths-sig', sig);
        svg.innerHTML = rects.join('');
    }

    function getCurrentMapName() {
        const el = document.querySelector('#christmastownroot .status-title');
        let raw = '';
        if (el) {
            // Read ONLY direct text nodes so nested coordinate spans (e.g. "61,454") never pollute the map name!
            for (let i = 0; i < el.childNodes.length; i++) {
                const n = el.childNodes[i];
                if (n.nodeType === 3) raw += n.nodeValue;
            }
            raw = raw.replace(/\s+/g, ' ').trim();
        }
        if (!raw || raw.length > 60) return state.activeMapName || 'default';
        const low = raw.toLowerCase();
        if (low === 'status area' || MINI_GAMES.some((g) => g !== 'status area' && low.includes(g))) {
            return state.activeMapName || 'default';
        }
        return raw;
    }

    // === PERSISTENT MULTI-MAP TILE MEMORY STORAGE (IndexedDB + compact URL palette) ===
    const TM_DB_NAME = 'cths_tile_memory_v1';
    const TM_STORE = 'maps';

    function openTileMemoryDb() {
        if (state.tileMemoryDbPromise) return state.tileMemoryDbPromise;
        state.tileMemoryDbPromise = new Promise((resolve) => {
            try {
                if (typeof indexedDB === 'undefined') { resolve(null); return; }
                const req = indexedDB.open(TM_DB_NAME, 1);
                req.onupgradeneeded = (e) => {
                    const db = e.target.result;
                    if (!db.objectStoreNames.contains(TM_STORE)) {
                        db.createObjectStore(TM_STORE, { keyPath: 'mapName' });
                    }
                };
                req.onsuccess = (e) => resolve(e.target.result);
                req.onerror = () => resolve(null);
            } catch (_) {
                resolve(null);
            }
        });
        return state.tileMemoryDbPromise;
    }

    function encodeMapCache(mapName, cache) {
        const urls = [];
        const urlIdx = new Map();
        const tiles = [];
        for (const rec of cache.values()) {
            let idx = urlIdx.get(rec.imgSrc);
            if (idx === undefined) {
                idx = urls.length;
                urlIdx.set(rec.imgSrc, idx);
                urls.push(rec.imgSrc);
            }
            tiles.push([
                rec.left,
                rec.top,
                rec.width,
                rec.height,
                idx,
                Number(rec.zBucket) || 0,
                rec.isTopLevel ? 1 : 0,
                Number(rec.order) || 0
            ]);
        }
        return { mapName, updatedAt: Date.now(), urls, tiles };
    }

    function decodeMapCache(payload, targetCache) {
        if (!payload || !Array.isArray(payload.urls) || !Array.isArray(payload.tiles)) return 0;
        let maxOrder = 0;
        let added = 0;
        for (let i = 0; i < payload.tiles.length; i++) {
            const t = payload.tiles[i];
            if (!Array.isArray(t) || t.length < 7) continue;
            const imgSrc = payload.urls[t[4]];
            if (!imgSrc) continue;
            const left = Number(t[0]);
            const top = Number(t[1]);
            const width = Number(t[2]) || 30;
            const height = Number(t[3]) || 30;
            if (!Number.isFinite(left) || !Number.isFinite(top)) continue;
            const zBucket = Number(t[5]) || 0;
            const isTopLevel = Boolean(t[6]);
            const order = Number(t[7]) || i;
            if (order > maxOrder) maxOrder = order;
            const k = `${left},${top},${width},${height},${imgSrc}`;
            if (!targetCache.has(k)) {
                if (targetCache.size >= state.tileMemoryCap) break;
                targetCache.set(k, {
                    k, left, top, width, height, imgSrc,
                    zBucket,
                    isTopLevel,
                    order,
                    zIndex: String(zBucket)
                });
                added++;
            }
        }
        if (maxOrder > (state.tileMemorySeq || 0)) state.tileMemorySeq = maxOrder;
        return added;
    }

    function persistMapCacheNow(mapName) {
        if (!mapName || mapName === 'default') return Promise.resolve(false);
        const cache = state.tileMemoryMaps.get(mapName);
        if (!cache || !cache.size) return Promise.resolve(false);
        const payload = encodeMapCache(mapName, cache);
        return openTileMemoryDb().then((db) => {
            if (!db) {
                try { gmSet(`tm_map_${mapName}`, payload); } catch (_) {}
                return true;
            }
            return new Promise((resolve) => {
                try {
                    const tx = db.transaction(TM_STORE, 'readwrite');
                    tx.objectStore(TM_STORE).put(payload);
                    tx.oncomplete = () => resolve(true);
                    tx.onerror = () => resolve(false);
                } catch (_) {
                    resolve(false);
                }
            });
        });
    }

    function schedulePersistTileMemory(mapName) {
        if (!mapName || mapName === 'default') return;
        state.tileMemoryDirtyMaps.add(mapName);
        if (state.tileMemorySaveTimer) return;
        state.tileMemorySaveTimer = setTimeout(() => {
            state.tileMemorySaveTimer = 0;
            flushDirtyTileMemory();
        }, 1200);
    }

    function flushDirtyTileMemory() {
        if (state.tileMemorySaveTimer) {
            clearTimeout(state.tileMemorySaveTimer);
            state.tileMemorySaveTimer = 0;
        }
        if (!state.tileMemoryDirtyMaps.size) return;
        const names = Array.from(state.tileMemoryDirtyMaps);
        state.tileMemoryDirtyMaps.clear();
        for (const n of names) persistMapCacheNow(n);
    }

    function loadSavedMapCache(mapName, onLoaded = null) {
        if (!mapName || mapName === 'default') return;
        if (state.tileMemoryLoadedMaps.has(mapName)) {
            if (typeof onLoaded === 'function') onLoaded();
            return;
        }
        state.tileMemoryLoadedMaps.add(mapName);
        const applyLoaded = (payload) => {
            if (!payload) {
                if (typeof onLoaded === 'function') onLoaded();
                return;
            }
            let cache = state.tileMemoryMaps.get(mapName);
            if (!cache) {
                cache = new Map();
                state.tileMemoryMaps.set(mapName, cache);
            }
            const added = decodeMapCache(payload, cache);
            if (added > 0 && state.activeMapName === mapName) {
                scanDomWorldTerrain();
                scheduleTileMemoryRefresh();
                if (state.activeWaypoint) renderGuidanceUI();
            }
            if (typeof onLoaded === 'function') onLoaded();
        };
        openTileMemoryDb().then((db) => {
            if (!db) {
                try { applyLoaded(gmGet(`tm_map_${mapName}`, null)); } catch (_) {}
                return;
            }
            try {
                const tx = db.transaction(TM_STORE, 'readonly');
                const req = tx.objectStore(TM_STORE).get(mapName);
                req.onsuccess = () => applyLoaded(req.result || null);
                req.onerror = () => {};
            } catch (_) {}
        });
    }

    function getSavedMapSummary() {
        return openTileMemoryDb().then((db) => {
            if (!db) {
                return { mapCount: state.tileMemoryMaps.size, totalTiles: Array.from(state.tileMemoryMaps.values()).reduce((s, m) => s + m.size, 0) };
            }
            return new Promise((resolve) => {
                try {
                    const tx = db.transaction(TM_STORE, 'readonly');
                    const req = tx.objectStore(TM_STORE).getAll();
                    req.onsuccess = () => {
                        const rows = Array.isArray(req.result) ? req.result : [];
                        let total = 0;
                        const names = new Set();
                        for (const r of rows) {
                            names.add(r.mapName);
                            total += Array.isArray(r.tiles) ? r.tiles.length : 0;
                        }
                        for (const [k, m] of state.tileMemoryMaps.entries()) {
                            if (!names.has(k) && m.size > 0) { names.add(k); total += m.size; }
                        }
                        resolve({ mapCount: names.size, totalTiles: total });
                    };
                    req.onerror = () => resolve({ mapCount: state.tileMemoryMaps.size, totalTiles: 0 });
                } catch (_) {
                    resolve({ mapCount: state.tileMemoryMaps.size, totalTiles: 0 });
                }
            });
        });
    }

    function clearSavedMapCache(mapName = null) {
        if (mapName) {
            state.tileMemoryMaps.delete(mapName);
            state.tileMemoryDirtyMaps.delete(mapName);
            state.tileMemoryLoadedMaps.delete(mapName);
            if (state.activeMapName === mapName) {
                clearTileMemoryDOM();
                state.blockedTiles.clear();
                state.bumpBlockedTiles.clear();
            }
        } else {
            state.tileMemoryMaps.clear();
            state.tileMemoryDirtyMaps.clear();
            state.tileMemoryLoadedMaps.clear();
            clearTileMemoryDOM();
            state.blockedTiles.clear();
            state.bumpBlockedTiles.clear();
        }
        return openTileMemoryDb().then((db) => {
            if (!db) {
                if (mapName) { try { gmSet(`tm_map_${mapName}`, null); } catch (_) {} }
                return;
            }
            return new Promise((resolve) => {
                try {
                    const tx = db.transaction(TM_STORE, 'readwrite');
                    const store = tx.objectStore(TM_STORE);
                    if (mapName) store.delete(mapName);
                    else store.clear();
                    tx.oncomplete = () => resolve();
                    tx.onerror = () => resolve();
                } catch (_) {
                    resolve();
                }
            });
        });
    }

    function getActiveTileCache() {
        const name = getCurrentMapName();
        if (name !== state.activeMapName) {
            if (state.activeMapName && state.tileMemoryDirtyMaps.has(state.activeMapName)) {
                persistMapCacheNow(state.activeMapName);
                state.tileMemoryDirtyMaps.delete(state.activeMapName);
            }
            state.activeMapName = name;
            state.blockedTiles.clear();
            state.bumpBlockedTiles.clear();
            state.confirmedWalkableTiles.clear();
            state.roadTiles.clear();
            state.walkableTiles.clear();
            state.hasExplicitTileGrid = false;
            // Clear stale waypoints/prompts from the previous map so nothing points to empty tiles here
            state.activeWaypoint = null;
            state.activePath = null;
            state.activePathMeta = null;
            state.lastPromptText = '';
            state.lastNearbyEntries = [];
            state.dismissedPromptTexts.clear();
            state.dismissedCoords.clear();
            clearTileMemoryDOM();
            loadSavedMapCache(name);
        }
        let cache = state.tileMemoryMaps.get(name);
        if (!cache) {
            cache = new Map();
            state.tileMemoryMaps.set(name, cache);
        }
        return cache;
    }

    function clearTileMemoryDOM() {
        const base = document.getElementById('cths-tile-memory-base');
        if (base) base.innerHTML = '';
        const overlays = document.getElementById('cths-tile-memory-overlays');
        if (overlays) {
            for (let zb = 1; zb <= 3; zb++) {
                const sub = overlays.querySelector(`.cths-tm-zb${zb}`);
                if (sub) sub.innerHTML = '';
            }
        }
        const legacyBase = document.getElementById('cths-tile-memory-layer');
        if (legacyBase) legacyBase.remove();
        const legacyTop = document.getElementById('cths-tile-memory-top');
        if (legacyTop) legacyTop.remove();
        state.tileMemoryNodes.clear();
    }

    function captureCtObjectElement(el, cache, liveKeys) {
        if (!el || !el.classList || !el.classList.contains('ct-object')) return false;
        const ts = state.tileSize || 30;
        const left = parseFloat(el.style.left);
        const top = parseFloat(el.style.top);
        if (!Number.isFinite(left) || !Number.isFinite(top)) return false;
        const width = parseFloat(el.style.width) || ts;
        const height = parseFloat(el.style.height) || ts;
        const img = el.querySelector && el.querySelector('img');
        const imgSrc = img ? (img.getAttribute('src') || '') : '';
        if (!imgSrc) return false;
        if (GUARD_SPRITE_RX.test(imgSrc)) return false;
        if (/\/(chests|keys|combinationChest|items)\//i.test(imgSrc)) return false;

        const isTopLevel = el.classList.contains('top-level');
        const k = `${left},${top},${width},${height},${imgSrc}`;
        if (liveKeys) liveKeys.add(k);
        if (!cache.has(k)) {
            if (cache.size >= state.tileMemoryCap) {
                const oldest = cache.keys().next().value;
                if (oldest !== undefined) cache.delete(oldest);
            }
            const zBucket = classifyTileMemoryObject(imgSrc, isTopLevel);
            state.tileMemorySeq = (state.tileMemorySeq || 0) + 1;
            cache.set(k, {
                k, left, top, width, height, imgSrc,
                zBucket,
                isTopLevel,
                order: state.tileMemorySeq,
                zIndex: String(zBucket)
            });
            schedulePersistTileMemory(state.activeMapName);
            return true;
        }
        return false;
    }

    function scheduleTileMemoryRefresh() {
        if (state.tileMemoryRaf) return;
        state.tileMemoryRaf = requestAnimationFrame(() => {
            state.tileMemoryRaf = 0;
            updateTileMemoryLayer();
        });
    }

    function startObjectsObserver() {
        const neg = getNegLayer();
        if (!neg) return;
        const objLayer = neg.querySelector('.objects-layer');
        if (!objLayer) return;
        if (state.objectsObserver && state.objectsLayerRef === objLayer) return;
        if (state.objectsObserver) {
            state.objectsObserver.disconnect();
            state.objectsObserver = null;
        }
        state.objectsLayerRef = objLayer;
        state.objectsObserver = new MutationObserver((mutations) => {
            if (state.prefs.checkbox.tile_memory !== 'yes') return;
            const cache = getActiveTileCache();
            let captured = false;
            for (let m = 0; m < mutations.length; m++) {
                const mut = mutations[m];
                if (mut.addedNodes && mut.addedNodes.length) {
                    for (let i = 0; i < mut.addedNodes.length; i++) {
                        if (captureCtObjectElement(mut.addedNodes[i], cache, null)) captured = true;
                    }
                }
                if (mut.removedNodes && mut.removedNodes.length) {
                    for (let i = 0; i < mut.removedNodes.length; i++) {
                        if (captureCtObjectElement(mut.removedNodes[i], cache, null)) captured = true;
                    }
                }
            }
            if (captured || mutations.length > 0) {
                scheduleTileMemoryRefresh();
            }
        });
        state.objectsObserver.observe(objLayer, { childList: true });
    }

    function ensureTileMemoryLayers(neg, objLayer) {
        // Clean up legacy containers from earlier versions if present
        const legacyBase = document.getElementById('cths-tile-memory-layer');
        if (legacyBase) legacyBase.remove();
        const legacyTop = document.getElementById('cths-tile-memory-top');
        if (legacyTop) legacyTop.remove();

        // 1. Base layer BEFORE .objects-layer (z-index: 0) — holds ONLY zBucket === 0 (ground/grass/road asphalt/sidewalks)
        let baseLayer = document.getElementById('cths-tile-memory-base');
        if (!baseLayer || baseLayer.parentElement !== neg || baseLayer.nextElementSibling !== objLayer) {
            if (baseLayer) baseLayer.remove();
            baseLayer = document.createElement('div');
            baseLayer.id = 'cths-tile-memory-base';
            baseLayer.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;overflow:visible;pointer-events:none;z-index:0;';
            neg.insertBefore(baseLayer, objLayer);
            for (const [k, node] of state.tileMemoryNodes.entries()) {
                if (node.dataset && node.dataset.zbucket === '0') state.tileMemoryNodes.delete(k);
            }
        }

        // 2. Overlays layer AFTER .objects-layer and BEFORE .items-layer (z-index: 4)
        //    Holds zBucket 1 (snow patches, road stripes, shadows), 2 (fences, walls, houses, props), 3 (.top-level trees/roofs)
        //    so cached snow patches/fences/trees ALWAYS render above live base grass in .objects-layer!
        const itemsLayer = neg.querySelector('.items-layer');
        let overlayLayer = document.getElementById('cths-tile-memory-overlays');
        if (!overlayLayer || overlayLayer.parentElement !== neg) {
            if (overlayLayer) overlayLayer.remove();
            overlayLayer = document.createElement('div');
            overlayLayer.id = 'cths-tile-memory-overlays';
            overlayLayer.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;overflow:visible;pointer-events:none;z-index:4;';
            for (let zb = 1; zb <= 3; zb++) {
                const sub = document.createElement('div');
                sub.className = `cths-tm-zb${zb}`;
                sub.dataset.zb = String(zb);
                sub.style.cssText = `position:absolute;left:0;top:0;width:0;height:0;overflow:visible;pointer-events:none;z-index:${zb};`;
                overlayLayer.appendChild(sub);
            }
            if (itemsLayer) neg.insertBefore(overlayLayer, itemsLayer);
            else if (objLayer.nextSibling) neg.insertBefore(overlayLayer, objLayer.nextSibling);
            else neg.appendChild(overlayLayer);
            for (const [k, node] of state.tileMemoryNodes.entries()) {
                if (node.dataset && node.dataset.zbucket !== '0') state.tileMemoryNodes.delete(k);
            }
        }
        return { baseLayer, overlayLayer };
    }

    function updateTileMemoryLayer() {
        const enabled = state.prefs.checkbox.tile_memory === 'yes';
        if (!enabled) {
            clearTileMemoryDOM();
            return;
        }
        const neg = getNegLayer();
        if (!neg || !state.playerPos) return;
        const objLayer = neg.querySelector('.objects-layer');
        if (!objLayer) return;

        startObjectsObserver();

        const cache = getActiveTileCache();
        const ts = state.tileSize || 30;
        const liveKeys = new Set();

        // 1. Fast zero-reflow capture directly from .objects-layer > .ct-object
        const objects = objLayer.children;
        for (let i = 0; i < objects.length; i++) {
            captureCtObjectElement(objects[i], cache, liveKeys);
        }

        // 2. Mount base layer (zBucket 0 ONLY, before .objects-layer) and overlays layer (zBucket 1-3, after .objects-layer & before .items-layer)
        const { baseLayer, overlayLayer } = ensureTileMemoryLayers(neg, objLayer);
        const opacity = String(state.prefs.tileMemoryOpacity || '1');
        const filter = opacity === '1' ? 'none' : 'saturate(0.78)';
        if (baseLayer.style.opacity !== opacity) baseLayer.style.opacity = opacity;
        if (baseLayer.style.filter !== filter) baseLayer.style.filter = filter;
        if (overlayLayer.style.opacity !== opacity) overlayLayer.style.opacity = opacity;
        if (overlayLayer.style.filter !== filter) overlayLayer.style.filter = filter;

        // 3. Generous viewport culling (+4 tiles / 120px beyond each edge; account for mobile Extended View zoom)
        const vp = document.querySelector('#christmastownroot .map-overview') || document.querySelector('#christmastownroot .user-map-container');
        const vpW = (vp && vp.clientWidth) ? vp.clientWidth : 784;
        const vpH = (vp && vp.clientHeight) ? vp.clientHeight : 600;
        const mobileZoom = (window.innerWidth <= 784 && isToggleOn('wb_ct_ex_on')) ? 0.67 : 1;
        const centerX = state.playerPos.x * ts;
        const centerY = -state.playerPos.y * ts;
        const pad = 4 * ts; // 120px
        const halfW = ((vpW / mobileZoom) / 2) + pad;
        const halfH = ((vpH / mobileZoom) / 2) + pad;
        const minX = centerX - halfW;
        const maxX = centerX + halfW;
        const minY = centerY - halfH;
        const maxY = centerY + halfH;

        // 4. AUTO-CULL any mounted node that is now outside the viewport OR rendered live by Torn
        for (const [k, node] of state.tileMemoryNodes.entries()) {
            const rec = cache.get(k);
            if (!rec || liveKeys.has(k) || rec.left + rec.width < minX || rec.left > maxX || rec.top + rec.height < minY || rec.top > maxY) {
                node.remove();
                state.tileMemoryNodes.delete(k);
            }
        }

        // 5. Render only cached tiles inside the visible box that Torn has currently unmounted, sorted by (zBucket, order)
        const pending = [];
        for (const [k, rec] of cache.entries()) {
            if (liveKeys.has(k) || state.tileMemoryNodes.has(k)) continue;
            if (rec.left + rec.width < minX || rec.left > maxX || rec.top + rec.height < minY || rec.top > maxY) continue;
            pending.push(rec);
        }
        if (!pending.length) return;
        pending.sort((a, b) => (a.zBucket - b.zBucket) || ((a.order || 0) - (b.order || 0)));

        const frags = [
            document.createDocumentFragment(),
            document.createDocumentFragment(),
            document.createDocumentFragment(),
            document.createDocumentFragment()
        ];
        const counts = [0, 0, 0, 0];
        for (let i = 0; i < pending.length; i++) {
            const rec = pending[i];
            const zb = Math.min(3, Math.max(0, Number(rec.zBucket) || 0));
            const node = document.createElement('img');
            node.src = rec.imgSrc;
            node.alt = '';
            node.decoding = 'async';
            node.dataset.zbucket = String(zb);
            node.dataset.order = String(rec.order || 0);
            node.style.position = 'absolute';
            node.style.left = `${rec.left}px`;
            node.style.top = `${rec.top}px`;
            node.style.width = `${rec.width}px`;
            node.style.height = `${rec.height}px`;
            node.style.zIndex = String(zb);
            node.style.pointerEvents = 'none';
            state.tileMemoryNodes.set(rec.k, node);
            frags[zb].appendChild(node);
            counts[zb]++;
        }
        if (counts[0] > 0) baseLayer.appendChild(frags[0]);
        for (let zb = 1; zb <= 3; zb++) {
            if (counts[zb] > 0) {
                const sub = overlayLayer.querySelector(`.cths-tm-zb${zb}`);
                if (sub) sub.appendChild(frags[zb]);
            }
        }
    }

    function hexToRgbTuple(hex, fallback = '56,189,248') {
        const clean = String(hex || '').trim().replace('#', '');
        const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
        if (!/^[0-9a-fA-F]{6}$/.test(full)) return fallback;
        const n = parseInt(full, 16);
        return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
    }

    function renderLootRangeOverlay() {
        const old = document.getElementById('cths-loot-range-svg');
        const enabled = state.prefs.checkbox.loot_range_box === 'yes';
        const r = Math.max(4, Math.min(10, Number(state.lootRangeRadius ?? state.prefs.lootRangeRadius ?? 7)));
        if (!enabled || !state.playerPos) {
            if (old) old.remove();
            return;
        }
        const ts = state.tileSize || 30;
        const size = (2 * r + 1) * ts;
        const span = 2 * r + 1;
        const tick = 14;
        const rgb = hexToRgbTuple(state.prefs.lootRangeColor || '#38bdf8');
        const op = Math.max(0.1, Math.min(1, Number.isFinite(Number(state.prefs.lootRangeOpacity)) ? Number(state.prefs.lootRangeOpacity) : 0.4));
        const opStrong = Math.min(1, op * 1.65);

        // Mount DIRECTLY inside the local player element so the browser compositor locks
        // the loot box to the player's glide frame-for-frame at the exact same speed!
        const playerEl = typeof getLocalPlayerEl === 'function' ? getLocalPlayerEl() : null;
        const mountParent = playerEl || getNegLayer();
        if (!mountParent) return;
        const mountedOnPlayer = Boolean(playerEl && mountParent === playerEl);

        if (mountedOnPlayer) {
            playerEl.classList.add('cths-player-host');
            if (playerEl.dataset?.cthsCenterDone !== '1') {
                const spriteEl = playerEl.querySelector('svg, img');
                if (spriteEl && typeof playerEl.getBoundingClientRect === 'function') {
                    const pRect = playerEl.getBoundingClientRect();
                    const sRect = spriteEl.getBoundingClientRect();
                    if (pRect.width > 0 && sRect.width > 0) {
                        const cx = (sRect.left + sRect.width / 2) - pRect.left;
                        const cy = (sRect.top + sRect.height / 2) - pRect.top;
                        playerEl.style.setProperty('--cths-player-cx', `${cx.toFixed(1)}px`);
                        playerEl.style.setProperty('--cths-player-cy', `${cy.toFixed(1)}px`);
                        if (playerEl.dataset) playerEl.dataset.cthsCenterDone = '1';
                    }
                }
            }
        }

        let svg = old;
        if (!svg || svg.parentElement !== mountParent) {
            if (old) old.remove();
            svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            svg.id = 'cths-loot-range-svg';
            svg.setAttribute('data-cths-wf-ui', '1');
            mountParent.appendChild(svg);
        }

        const visualKey = `${size}|${rgb}|${op.toFixed(2)}`;
        if (svg.dataset?.visualKey !== visualKey) {
            svg.style.width = `${size}px`;
            svg.style.height = `${size}px`;
            svg.setAttribute('width', String(size));
            svg.setAttribute('height', String(size));
            svg.innerHTML = `
                <rect x="0" y="0" width="${size}" height="${size}" rx="4" fill="none" stroke="rgba(${rgb},${op.toFixed(2)})" stroke-width="1.5" stroke-dasharray="7 6" />
                <path d="M 0 ${tick} V 0 H ${tick} M ${size - tick} 0 H ${size} V ${tick} M 0 ${size - tick} V ${size} H ${tick} M ${size - tick} ${size} H ${size} V ${size - tick}" fill="none" stroke="rgba(${rgb},${opStrong.toFixed(2)})" stroke-width="2" />
                <text x="6" y="12" fill="rgba(${rgb},${opStrong.toFixed(2)})" font-size="9.5" font-weight="600" font-family="system-ui, sans-serif">Loot view ${span}×${span}</text>
            `;
            if (svg.dataset) svg.dataset.visualKey = visualKey;
        }

        svg.style.position = 'absolute';
        svg.style.pointerEvents = 'none';
        svg.style.overflow = 'visible';
        svg.style.zIndex = '41';
        if (mountedOnPlayer) {
            svg.style.transition = 'none';
            svg.style.left = 'var(--cths-player-cx, 50%)';
            svg.style.top = 'var(--cths-player-cy, 50%)';
            svg.style.transform = 'translate(-50%, -50%)';
        } else {
            const half = size / 2;
            const tx = state.playerPos.x * ts + ts / 2 - half;
            const ty = -state.playerPos.y * ts + ts / 2 - half;
            svg.style.left = '0';
            svg.style.top = '0';
            svg.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
        }
    }

    function renderBlockedDebugOverlay() {
        const old = document.getElementById('cths-blocked-debug-svg');
        const enabled = state.prefs.checkbox.debug_blocked_tiles === 'yes';
        if (!enabled || !state.playerPos || !state.blockedTiles.size) {
            if (old) old.remove();
            return;
        }
        const neg = getNegLayer();
        if (!neg) return;
        const ts = state.tileSize || 30;
        let svg = old;
        if (!svg || svg.parentElement !== neg) {
            if (old) old.remove();
            svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            svg.id = 'cths-blocked-debug-svg';
            svg.style.cssText = 'position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible;pointer-events:none;z-index:43;';
            neg.appendChild(svg);
        }
        const sigParts = [];
        const rects = [];
        for (const bk of state.blockedTiles) {
            const [bx, by] = bk.split(',').map(Number);
            if (Math.abs(bx - state.playerPos.x) > 28 || Math.abs(by - state.playerPos.y) > 28) continue;
            sigParts.push(bk);
            const sx = bx * ts;
            const sy = -by * ts;
            rects.push(`<rect x="${sx}" y="${sy}" width="${ts}" height="${ts}" fill="rgba(168,85,247,0.28)" stroke="rgba(192,132,252,0.55)" stroke-width="1" />`);
        }
        const sig = `${ts}|${sigParts.length}|${sigParts.join(';')}`;
        if (svg.getAttribute('data-cths-sig') === sig) return;
        svg.setAttribute('data-cths-sig', sig);
        svg.innerHTML = rects.join('');
    }

    function scheduleOverlays(path, meta = undefined) {
        state.activePath = path || null;
        if (meta !== undefined) state.activePathMeta = meta;
        else if (!path) state.activePathMeta = null;
        if (state.overlayRaf) return;
        state.overlayRaf = requestAnimationFrame(() => {
            state.overlayRaf = 0;
            updateTileMemoryLayer();
            renderLootRangeOverlay();
            renderGuardSightOverlay();
            renderBlockedDebugOverlay();
            renderBreadcrumbOverlay();
            renderMapPathOverlay(state.activePath, state.activePathMeta);
        });
    }

    function scanAutoNavPills() {
        if (!state.playerPos) return [];
        const px = state.playerPos.x;
        const py = state.playerPos.y;
        const pills = [];

        // 1. Visible NPCs & Interactive Objects
        for (const p of state.mapPois) {
            const dist = Math.abs(p.x - px) + Math.abs(p.y - py);
            if (dist < 1 || dist > 26) continue;
            const b = calcBearing(px, py, p.x, p.y);
            pills.push({ x: p.x, y: p.y, icon: p.icon, label: p.label, dirText: `${b.compass} (${dist}t)`, kind: p.kind, dist });
        }

        // 2. Room Exits / Doorways
        let doorCount = 0;
        const sortedDoors = Array.from(state.doorTiles).map((dk) => {
            const [dx, dy] = dk.split(',').map(Number);
            return { x: dx, y: dy, dist: Math.abs(dx - px) + Math.abs(dy - py) };
        }).filter((d) => d.dist >= 1 && d.dist <= 26).sort((a, b) => a.dist - b.dist);
        for (const d of sortedDoors) {
            if (doorCount >= 3) break;
            const b = calcBearing(px, py, d.x, d.y);
            const guarded = isTileGuarded(d.x, d.y);
            pills.push({
                x: d.x, y: d.y,
                icon: guarded ? '🚫' : '🚪',
                label: guarded ? 'Guarded Door' : 'Exit',
                dirText: `${b.compass} (${d.dist}t)`,
                kind: guarded ? 'guarded' : 'exit',
                dist: d.dist
            });
            doorCount++;
        }

        // 3. Hidden walkable pockets separated by a 1-tile wall/bookcase
        if (state.walkableTiles.size > 0 && state.blockedTiles.size > 0) {
            const dirs = [{ dx: 0, dy: 1 }, { dx: 1, dy: 0 }, { dx: 0, dy: -1 }, { dx: -1, dy: 0 }];
            let hiddenCount = 0;
            for (const bk of state.blockedTiles) {
                if (hiddenCount >= 2) break;
                const [bx, by] = bk.split(',').map(Number);
                const dist = Math.abs(bx - px) + Math.abs(by - py);
                if (dist > 14) continue;
                for (const d of dirs) {
                    const sideA = `${bx + d.dx},${by + d.dy}`;
                    const sideB = `${bx - d.dx},${by - d.dy}`;
                    if (state.walkableTiles.has(sideA) && state.walkableTiles.has(sideB)) {
                        const b = calcBearing(px, py, bx, by);
                        pills.push({ x: bx, y: by, icon: '🔍', label: 'Hidden Path', dirText: `${b.compass} (${dist}t)`, kind: 'hidden', dist });
                        hiddenCount++;
                        break;
                    }
                }
            }
        }

        return pills.slice(0, 6);
    }

    function renderBreadcrumbOverlay() {
        const old = document.getElementById('cths-breadcrumbs-svg');
        const enabled = state.prefs.checkbox.visited_breadcrumbs === 'yes';
        if (!enabled || !state.playerPos || state.visitedTiles.size < 2) {
            if (old) old.remove();
            return;
        }
        const neg = getNegLayer();
        if (!neg) return;
        const ts = state.tileSize || 30;
        const half = ts / 2;

        let svg = old;
        if (!svg || svg.parentElement !== neg) {
            if (old) old.remove();
            svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            svg.id = 'cths-breadcrumbs-svg';
            svg.style.cssText = 'position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible;pointer-events:none;z-index:40;';
            neg.appendChild(svg);
        }

        const sigParts = [];
        const dots = [];
        for (const vk of state.visitedTiles) {
            const [vx, vy] = vk.split(',').map(Number);
            if (vx === state.playerPos.x && vy === state.playerPos.y) continue;
            sigParts.push(vk);
            const sx = vx * ts + half;
            const sy = -vy * ts + half;
            dots.push(`<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="2.6" fill="rgba(148,163,184,0.38)" />`);
        }
        const sig = `${ts}|${state.playerPos.x},${state.playerPos.y}|${sigParts.length}|${sigParts.join(';')}`;
        if (svg.getAttribute('data-cths-sig') === sig) return;
        svg.setAttribute('data-cths-sig', sig);
        svg.innerHTML = dots.join('');
    }

    function renderMapPathOverlay(path, meta = null) {
        const old = document.getElementById('cths-path-svg');
        if (state.prefs.checkbox.show_route_line !== 'yes') {
            if (old) old.remove();
            return;
        }
        const hasTarget = meta && typeof meta.targetX === 'number' && typeof meta.targetY === 'number';
        if ((!Array.isArray(path) || path.length < 2) && !hasTarget) {
            if (old) old.remove();
            return;
        }
        if (!state.playerPos) {
            if (old) old.remove();
            return;
        }
        const neg = getNegLayer();
        if (!neg) return;

        const ts = state.tileSize || 30;

        let svg = old;
        if (!svg || svg.parentElement !== neg) {
            if (old) old.remove();
            svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            svg.id = 'cths-path-svg';
            svg.setAttribute('class', 'cths-path-svg');
            svg.style.cssText = 'position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible;pointer-events:none;z-index:45;';
            neg.appendChild(svg);
        }

        const half = ts / 2;
        const isPartial = Boolean(meta && meta.isPartial);
        const isDirRay = Boolean(meta && meta.isDirectionRay);
        const pathKey = Array.isArray(path) && path.length >= 2
            ? path.map((p) => `${p.x},${p.y}`).join(';')
            : '';
        const targetKey = hasTarget ? `${meta.targetX},${meta.targetY}` : '';
        const sig = `${ts}|${isPartial ? 1 : 0}|${isDirRay ? 1 : 0}|${targetKey}|${pathKey}`;
        if (svg.getAttribute('data-cths-sig') === sig) return;
        svg.setAttribute('data-cths-sig', sig);

        let html = '';

        if (Array.isArray(path) && path.length >= 2) {
            const pts = path.map((p) => ({
                x: p.x * ts + half,
                y: -p.y * ts + half
            }));
            const polyPts = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
            const endPt = pts[pts.length - 1];
            const prevPt = pts[pts.length - 2];
            const dotsHtml = pts.slice(1, -1).map((p) => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.2" fill="#38bdf8" opacity="0.85" />`).join('');
            html += `<polyline class="cths-route-line" points="${polyPts}" fill="none" stroke="rgba(56,189,248,0.88)" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="6 5" />${dotsHtml}`;

            if (isDirRay) {
                // Directional hint ray: draw a clean directional arrow chevron, NEVER a misleading green arrival circle!
                const ang = Math.atan2(endPt.y - prevPt.y, endPt.x - prevPt.x);
                const ax1 = endPt.x - Math.cos(ang - 0.55) * 11;
                const ay1 = endPt.y - Math.sin(ang - 0.55) * 11;
                const ax2 = endPt.x - Math.cos(ang + 0.55) * 11;
                const ay2 = endPt.y - Math.sin(ang + 0.55) * 11;
                html += `<polyline points="${ax1.toFixed(1)},${ay1.toFixed(1)} ${endPt.x.toFixed(1)},${endPt.y.toFixed(1)} ${ax2.toFixed(1)},${ay2.toFixed(1)}" fill="none" stroke="#38bdf8" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />`;
            } else {
                const endFill = isPartial ? 'rgba(245,158,11,0.28)' : 'rgba(34,197,94,0.28)';
                const endStroke = isPartial ? '#f59e0b' : '#22c55e';
                html += `<circle class="cths-goal-ring" cx="${endPt.x.toFixed(1)}" cy="${endPt.y.toFixed(1)}" r="7" fill="${endFill}" stroke="${endStroke}" stroke-width="2.5" />`;
            }
            if (isPartial && hasTarget) {
                const tx = meta.targetX * ts + half;
                const ty = -meta.targetY * ts + half;
                html += `
                    <line x1="${endPt.x.toFixed(1)}" y1="${endPt.y.toFixed(1)}" x2="${tx.toFixed(1)}" y2="${ty.toFixed(1)}" stroke="rgba(245,158,11,0.75)" stroke-width="2.2" stroke-dasharray="4 5" />
                `;
            }
        }

        if (isPartial && hasTarget) {
            const tx = meta.targetX * ts + half;
            const ty = -meta.targetY * ts + half;
            html += `
                <circle cx="${tx.toFixed(1)}" cy="${ty.toFixed(1)}" r="9" fill="rgba(34,197,94,0.22)" stroke="#22c55e" stroke-width="2.5" />
                <line x1="${(tx - 13).toFixed(1)}" y1="${ty.toFixed(1)}" x2="${(tx + 13).toFixed(1)}" y2="${ty.toFixed(1)}" stroke="#22c55e" stroke-width="1.8" />
                <line x1="${tx.toFixed(1)}" y1="${(ty - 13).toFixed(1)}" x2="${tx.toFixed(1)}" y2="${(ty + 13).toFixed(1)}" stroke="#22c55e" stroke-width="1.8" />
                <text x="${tx.toFixed(1)}" y="${(ty - 14).toFixed(1)}" text-anchor="middle" fill="#86efac" font-size="10" font-weight="700" font-family="system-ui, sans-serif">(${meta.targetX}, ${meta.targetY})</text>
            `;
        }

        svg.innerHTML = html;
    }

    function findWalkableStepBFS(fromX, fromY, targetX, targetY, maxRadius = 40) {
        // HARD REJECTION: never route through guard tiles or guard sight zones
        if (isTileGuarded(targetX, targetY) && state.doorTiles.has(`${targetX},${targetY}`)) {
            return null;
        }
        const path = findPathAStar(fromX, fromY, targetX, targetY, maxRadius, true);
        if (!path || path.length < 2) return null;
        const legs = compressPathToLegs(path);
        if (!legs.length) return null;
        const first = legs[0];
        const last = path[path.length - 1];
        const isPartial = (last.x !== targetX || last.y !== targetY);
        const directB = calcBearing(fromX, fromY, targetX, targetY);
        return {
            firstDx: Math.sign(path[1].x - fromX),
            firstDy: Math.sign(path[1].y - fromY),
            angle: first.angle,
            compass: first.dir,
            thenCompass: directB.compass,
            legs,
            summary: formatLegsSummary(legs),
            path,
            isPartial,
            targetX,
            targetY,
            guardedWarning: false,
            detoured: first.dir !== directB.compass
        };
    }

    function summarizeCoordHint(text, tx, ty) {
        const l = String(text || '').toLowerCase();
        const hasKey = /\bkeys?\b/.test(l);
        const hasNote = /\b(paper|note|scrap|slip|card|letter|message|scroll|clue|numbers?)\b/.test(l);
        if (hasKey && hasNote) return `🔑 Key note → (${tx}, ${ty})`;
        if (hasKey) return `🔑 Key → (${tx}, ${ty})`;
        if (/\b(chest|box|crate|safe|vault)\b/.test(l)) return `🧰 Chest → (${tx}, ${ty})`;
        if (/\b(snowglobe|globe)\b/.test(l)) return `🔮 Snowglobe → (${tx}, ${ty})`;
        if (/\b(gift|present)\b/.test(l)) return `🎁 Gift → (${tx}, ${ty})`;
        if (/\b(dvd|tape|disc|video)\b/.test(l)) return `📀 DVD → (${tx}, ${ty})`;
        if (/\b(elf|santa|officer|guard|npc)\b/.test(l)) return `🧝 NPC clue → (${tx}, ${ty})`;
        if (/\b(bookcase|bookshelf|shelf|piano|switch|lever|button|console|computer|door|gate)\b/.test(l)) {
            const m = l.match(/\b(bookcase|bookshelf|piano|switch|lever|button|console|computer|door|gate)\b/);
            const w = m ? m[1].charAt(0).toUpperCase() + m[1].slice(1) : 'Object';
            return `🔍 ${w} → (${tx}, ${ty})`;
        }
        if (hasNote) return `📝 Note → (${tx}, ${ty})`;
        return `📍 (${tx}, ${ty})`;
    }

    function parsePromptGuidance(rawText, lastMoveVec = null) {
        const text = String(rawText || '').replace(/\s+/g, ' ').trim();
        if (!text || text.length < 4) return null;

        if (/^(status area|christmas town|loading|you are at|welcome to christmas town|no new notifications?|nearby items|nearby chests)$/i.test(text)) {
            return null;
        }

        // 0. Multi-number tile sequences BEFORE coordinate matching (prevents "1, 4, 6, 8" -> coord (1, 4))
        const seqMatchEarly = text.match(/\b(\d(?:\s*,\s*\d){2,})\b/);
        if (seqMatchEarly) {
            return {
                kind: 'hint',
                angle: null,
                label: `Sequence: ${seqMatchEarly[1].replace(/\s+/g, ' ')}`,
                detail: text,
                source: 'prompt'
            };
        }

        // 1. Explicit Coordinates (including quoted "67, 441", parenthesized (49, 72), "numbers 67, 441", x:14 y:-22)
        // Currency-safe bare pair requires a space after comma and forbids $, £, €, or preceding digits.
        const coordPatterns = [
            /(?:x\s*[:=]\s*(-?\d{1,3})\s*[,;\s]+y\s*[:=]\s*(-?\d{1,3}))/i,
            /[\(\[]\s*(-?\d{1,3})\s*,\s*(-?\d{1,3})\s*[\)\]]/,
            /["'“”‘’]\s*(-?\d{1,3})\s*,\s*(-?\d{1,3})\s*["'“”‘’]/,
            /\b(?:at|to|near|coords?|coordinates?|position|location|spot|head to|go to|numbers?|reads?|says?|written|mark(?:ed)?|labelled|labeled)\s*(?:are|is|:|=)?\s*["'“”‘’]?\s*(?<![$£€\d])(-?\d{1,3})\s*,\s*(-?\d{1,3})(?!\d)/i,
            /(?<![$£€\d])(-?\d{1,3})\s*,\s+(-?\d{1,3})(?!\d)/
        ];
        for (const rx of coordPatterns) {
            const m = text.match(rx);
            if (m) {
                const tx = Number(m[1]);
                const ty = Number(m[2]);
                if (!Number.isNaN(tx) && !Number.isNaN(ty) && Math.abs(tx) <= 600 && Math.abs(ty) <= 600) {
                    return {
                        kind: 'coord',
                        x: tx,
                        y: ty,
                        label: summarizeCoordHint(text, tx, ty),
                        detail: text,
                        source: 'prompt'
                    };
                }
            }
        }

        // 2. Clause-level POI extraction (NEVER select a guarded POI as primary guidance)
        const pois = extractClausePois(text);
        if (pois.length) {
            const safePois = pois.filter((p) => !p.guarded);
            if (safePois.length > 0) {
                const top = safePois[0];
                const selectedPoiIdx = pois.indexOf(top);
                return {
                    kind: top.kind === 'flavor' ? 'hint' : 'dir',
                    angle: top.angle,
                    compass: top.compass,
                    label: `${top.icon} ${top.label} → ${top.dirText}`,
                    detail: text,
                    pois,
                    selectedPoiIdx,
                    source: 'prompt'
                };
            }
            return {
                kind: 'warn',
                angle: null,
                label: '⚠️ All visible exits guarded — look for cover or hidden path',
                pois,
                selectedPoiIdx: -1,
                detail: text,
                source: 'prompt'
            };
        }

        // 2b. Shorthand directions like "4W, 3N, 2SE"
        const shortMatches = [];
        const shortRx = /\b(\d+)\s*(NE|NW|SE|SW|N|S|E|W)\b/g;
        let sh;
        while ((sh = shortRx.exec(text)) !== null) {
            const angle = COMPASS_ANGLES[sh[2].toLowerCase()];
            if (angle !== undefined) {
                shortMatches.push({ count: Number(sh[1]), label: sh[2], angle });
            }
        }
        if (shortMatches.length) {
            const first = shortMatches[0];
            const stepsStr = shortMatches.map((s) => `${s.count}${s.label}`).join(' → ');
            return {
                kind: 'dir',
                angle: first.angle,
                compass: first.label,
                label: `Route: ${stepsStr}`,
                detail: text,
                source: 'prompt'
            };
        }

        // 3. Hotter / Colder / Proximity hints
        const lower = text.toLowerCase();
        if (/\b(warmer|hotter|burning|closer|very close|almost there|right nearby|getting near)\b/.test(lower)) {
            let angle = null;
            let label = 'Getting Warmer — Keep Going!';
            if (lastMoveVec && (lastMoveVec.dx !== 0 || lastMoveVec.dy !== 0)) {
                const b = calcBearing(0, 0, lastMoveVec.dx, lastMoveVec.dy);
                angle = b.angle;
                label = `Warmer! Keep heading ${b.compass}`;
            }
            return { kind: 'dir', angle, label, detail: text, source: 'prompt' };
        }
        if (/\b(colder|freezing|further away|farther away|wrong way|turn back|moving away)\b/.test(lower)) {
            let angle = null;
            let label = 'Getting Colder — Turn Around!';
            if (lastMoveVec && (lastMoveVec.dx !== 0 || lastMoveVec.dy !== 0)) {
                const b = calcBearing(0, 0, -lastMoveVec.dx, -lastMoveVec.dy);
                angle = b.angle;
                label = `Colder! Turn back ${b.compass}`;
            }
            return { kind: 'warn', angle, label, detail: text, source: 'prompt' };
        }

        // 4. Codes / Passwords
        const pwMatch = text.match(/\b(?:code|combo|combination|pin|password|passphrase)\s*(?:is|:|=)?\s*["'“”‘’]([^"'“”‘’]{2,24})["'“”‘’]/i);
        if (pwMatch) {
            return {
                kind: 'hint',
                angle: null,
                label: `Code: ${pwMatch[1].trim()}`,
                detail: text,
                source: 'prompt'
            };
        }
        const codeMatch = text.match(/\b(\d{3,8})\b/);
        if (codeMatch && /\b(code|combo|combination|pin|password|order|number|sequence|dial|lock|pad)\b/.test(lower)) {
            return {
                kind: 'hint',
                angle: null,
                label: `Code: ${codeMatch[1]}`,
                detail: text,
                source: 'prompt'
            };
        }

        // 5. Explicit Hazards / Warnings OR Short Imperative Actions (no generic flavor dumping)
        const warnRx = /\b(avoid|don't touch|do not touch|careful|watch out|trap|grinch|lose|stole|steal|mug|hospital|poison|fell|fall|slip|hole|back to the start|respawn|dead end|locked|blocked|patrol|guard)\b/i;
        if (warnRx.test(text)) {
            const distilled = extractDistilledClue(text, warnRx);
            if (distilled) {
                return {
                    kind: 'warn',
                    angle: null,
                    label: distilled,
                    detail: text,
                    source: 'prompt'
                };
            }
        }

        const actionRx = /\b(step on|press|pull|push|turn|use the|need (?:a|the) .{1,24}?key|check behind)\b/i;
        if (actionRx.test(text)) {
            const distilled = extractDistilledClue(text, actionRx);
            if (distilled) {
                return {
                    kind: 'hint',
                    angle: null,
                    label: distilled,
                    detail: text,
                    source: 'prompt'
                };
            }
        }

        return null;
    }

    function extractDistilledClue(text, matchRx) {
        const sentences = String(text || '')
            .split(/(?<=[.!?])\s+/)
            .map((s) => s.trim())
            .filter(Boolean);
        const target = sentences.find((s) => matchRx.test(s)) || '';
        if (!target) return null;
        let clean = target
            .replace(/^(this is|it looks like|it seems like|it appears|you notice that|you notice|you realize|you think you|you see|there is|there are|here is|welcome to)\s+/i, '')
            .replace(/[.!?]+$/g, '')
            .replace(/\s+/g, ' ')
            .trim();
        if (!clean || clean.length < 4) return null;
        // Truncate strictly on whole word boundary (max ~52 chars)
        if (clean.length > 52) {
            const cut = clean.slice(0, 52);
            const lastSp = cut.lastIndexOf(' ');
            clean = (lastSp > 16 ? cut.slice(0, lastSp) : cut).trim() + '…';
        }
        return clean.charAt(0).toUpperCase() + clean.slice(1);
    }

    function pushPromptLog(wp) {
        if (!wp || wp.source !== 'prompt') return;
        const text = String(wp.detail || wp.label || '').trim();
        if (!text) return;
        if (state.promptLog.length && state.promptLog[0].detail === text) return;
        const now = new Date();
        const ts = `${String(now.getUTCHours()).padStart(2, '0')}:${String(now.getUTCMinutes()).padStart(2, '0')} TCT`;
        state.promptLog.unshift({ label: wp.label, detail: text, kind: wp.kind, ts });
        if (state.promptLog.length > 5) state.promptLog.length = 5;
        renderPromptLog();
    }

    function renderPromptLog() {
        const btn = document.getElementById('cths-log-toggle');
        const list = document.getElementById('cths-prompt-log');
        if (btn) {
            btn.textContent = `Log (${state.promptLog.length})${state.promptLogOpen ? ' ▴' : ' ▾'}`;
        }
        if (!list) return;
        list.style.display = state.promptLogOpen ? 'flex' : 'none';
        if (!state.promptLog.length) {
            list.innerHTML = '<div class="cths-log-empty">No clues detected yet.</div>';
            return;
        }
        list.innerHTML = state.promptLog.map((e) => `
            <div class="cths-log-entry" data-kind="${escapeHtml(e.kind)}">
                <div class="cths-log-head"><strong>${escapeHtml(e.label)}</strong><span>${escapeHtml(e.ts)}</span></div>
                <div class="cths-log-body">${escapeHtml(e.detail)}</div>
            </div>
        `).join('');
    }

    // =========================================================================
    // 4. FAST BITMASK + AC-3 GARLAND SOLVER (<1ms)
    // =========================================================================
    const DIR_BIT = { t: 1, r: 2, b: 4, l: 8 };
    const DIR_DELTA = [
        { bit: 1, opp: 4, dr: -1, dc: 0 },
        { bit: 2, opp: 8, dr: 0, dc: 1 },
        { bit: 4, opp: 1, dr: 1, dc: 0 },
        { bit: 8, opp: 2, dr: 0, dc: -1 }
    ];

    const ANGLE_ROTATIONS = [
        { rot: 0, mask: DIR_BIT.r | DIR_BIT.t },
        { rot: 90, mask: DIR_BIT.b | DIR_BIT.r },
        { rot: 180, mask: DIR_BIT.b | DIR_BIT.l },
        { rot: 270, mask: DIR_BIT.t | DIR_BIT.l }
    ];
    const STRAIGHT_ROTATIONS = [
        { rot: 0, mask: DIR_BIT.r | DIR_BIT.l },
        { rot: 90, mask: DIR_BIT.t | DIR_BIT.b }
    ];
    const CROSS_ROTATIONS = [
        { rot: 0, mask: DIR_BIT.t | DIR_BIT.r | DIR_BIT.b | DIR_BIT.l }
    ];

    function normaliseRotation(rotation, img) {
        const rot = ((Number(rotation) % 360) + 360) % 360;
        if (img.includes('straight')) {
            return (rot === 0 || rot === 180) ? 0 : 90;
        }
        return rot;
    }

    function solveGarlandFast(grid) {
        if (!grid || !Array.isArray(grid.tails) || grid.tails.length !== 5 || !Array.isArray(grid.ends)) {
            throw new Error('Invalid Garland grid');
        }

        const N = 5;
        const endMask = new Uint8Array(25);
        for (const end of grid.ends) {
            const [r, c] = end.position;
            const bit = DIR_BIT[end.side];
            if (r >= 0 && r < N && c >= 0 && c < N && bit) {
                endMask[r * N + c] |= bit;
            }
        }

        const isCell = (r, c) => r >= 0 && r < N && c >= 0 && c < N && grid.tails[r][c] !== null;

        const domains = new Array(25).fill(null);
        for (let r = 0; r < N; r++) {
            for (let c = 0; c < N; c++) {
                const cell = grid.tails[r][c];
                if (!cell) continue;
                const idx = r * N + c;
                const img = cell.imageName || '';
                const base = img.includes('cross')
                    ? CROSS_ROTATIONS
                    : img.includes('straight')
                        ? STRAIGHT_ROTATIONS
                        : ANGLE_ROTATIONS;

                let allowedMask = endMask[idx];
                for (const d of DIR_DELTA) {
                    if (isCell(r + d.dr, c + d.dc)) allowedMask |= d.bit;
                }
                const requiredMask = endMask[idx];

                const valid = base.filter(
                    (opt) => (opt.mask & ~allowedMask) === 0 && (opt.mask & requiredMask) === requiredMask
                );
                if (valid.length === 0) return null;
                domains[idx] = valid;
            }
        }

        const propagate = (doms) => {
            const queue = [];
            const inQueue = new Uint8Array(25);
            for (let i = 0; i < 25; i++) {
                if (doms[i]) {
                    queue.push(i);
                    inQueue[i] = 1;
                }
            }

            while (queue.length > 0) {
                const idx = queue.pop();
                inQueue[idx] = 0;
                const dom = doms[idx];
                if (!dom || dom.length === 0) return false;

                const r = (idx / N) | 0;
                const c = idx % N;

                let anyBit = 0;
                let allBit = 15;
                for (let k = 0; k < dom.length; k++) {
                    anyBit |= dom[k].mask;
                    allBit &= dom[k].mask;
                }

                for (const d of DIR_DELTA) {
                    const nr = r + d.dr;
                    const nc = c + d.dc;
                    if (!isCell(nr, nc)) continue;
                    const nIdx = nr * N + nc;
                    const nDom = doms[nIdx];
                    if (!nDom) continue;

                    const mustHave = (allBit & d.bit) !== 0;
                    const cannotHave = (anyBit & d.bit) === 0;
                    if (!mustHave && !cannotHave) continue;

                    const filtered = nDom.filter((opt) => {
                        const hasOpp = (opt.mask & d.opp) !== 0;
                        return mustHave ? hasOpp : !hasOpp;
                    });
                    if (filtered.length === 0) return false;
                    if (filtered.length !== nDom.length) {
                        doms[nIdx] = filtered;
                        if (!inQueue[nIdx]) {
                            queue.push(nIdx);
                            inQueue[nIdx] = 1;
                        }
                    }
                }
            }
            return true;
        };

        const search = (doms) => {
            if (!propagate(doms)) return null;

            let bestIdx = -1;
            let bestLen = 99;
            for (let i = 0; i < 25; i++) {
                const d = doms[i];
                if (d && d.length > 1 && d.length < bestLen) {
                    bestLen = d.length;
                    bestIdx = i;
                }
            }
            if (bestIdx === -1) return doms;

            for (const opt of doms[bestIdx]) {
                const nextDoms = doms.slice();
                nextDoms[bestIdx] = [opt];
                const res = search(nextDoms);
                if (res) return res;
            }
            return null;
        };

        const solved = search(domains);
        if (!solved) return null;

        const clicks = [];
        for (let r = 0; r < N; r++) {
            for (let c = 0; c < N; c++) {
                const cell = grid.tails[r][c];
                if (!cell) continue;
                const img = cell.imageName || '';
                if (img.includes('cross')) continue;

                const origRot = normaliseRotation(cell.rotation, img);
                const solRot = solved[r * N + c][0].rot;
                if (origRot === solRot) continue;

                const count = img.includes('straight')
                    ? 1
                    : (((solRot - origRot) % 360) + 360) % 360 / 90;
                if (count > 0) clicks.push([r, c, count]);
            }
        }
        return clicks;
    }

    // =========================================================================
    // 5. MINIMAX COMBINATION CHEST SOLVER (3 distinct digits, 1-9)
    // =========================================================================
    const ALL_CHEST_CODES = [];
    for (let a = 1; a <= 9; a++) {
        for (let b = 1; b <= 9; b++) {
            if (b === a) continue;
            for (let c = 1; c <= 9; c++) {
                if (c === a || c === b) continue;
                ALL_CHEST_CODES.push([a, b, c]);
            }
        }
    }

    function scoreChestFeedback(secret, guess) {
        let code = 0;
        for (let i = 0; i < 3; i++) {
            const g = guess[i];
            let v = 0;
            if (secret[i] === g) v = 2;
            else if (secret[0] === g || secret[1] === g || secret[2] === g) v = 1;
            code = code * 3 + v;
        }
        return code;
    }

    const FB_CODE = { red: 0, orange: 1, green: 2 };

    class ChestSolver {
        constructor() { this.reset(); }
        reset() {
            this.possibilities = ALL_CHEST_CODES.slice();
            this.turnCount = 0;
        }
        applyFeedback(guessDigits, feedbackArr) {
            const target = FB_CODE[feedbackArr[0]] * 9 + FB_CODE[feedbackArr[1]] * 3 + FB_CODE[feedbackArr[2]];
            this.possibilities = this.possibilities.filter((p) => scoreChestFeedback(p, guessDigits) === target);
            this.turnCount++;
            return this.possibilities.length;
        }
        getBestGuess() {
            const n = this.possibilities.length;
            if (n === 0) return { type: 'error', text: 'NO MATCH - RESET' };
            if (n === 1) return { type: 'solved', digits: this.possibilities[0], text: `MUST BE: ${this.possibilities[0].join(' ')}` };
            if (this.turnCount === 0) return { type: 'try', digits: [1, 5, 9], text: 'TRY: 1 5 9' };
            if (n === 2) return { type: 'try', digits: this.possibilities[0], text: `TRY: ${this.possibilities[0].join(' ')}` };

            const possSet = new Set(this.possibilities.map((p) => p[0] * 100 + p[1] * 10 + p[2]));
            const buckets = new Int16Array(27);
            let bestGuess = this.possibilities[0];
            let bestSq = Infinity;
            let bestWorst = Infinity;
            let bestInPoss = false;

            for (let i = 0; i < ALL_CHEST_CODES.length; i++) {
                const cand = ALL_CHEST_CODES[i];
                buckets.fill(0);
                let worst = 0;
                for (let j = 0; j < n; j++) {
                    const count = ++buckets[scoreChestFeedback(this.possibilities[j], cand)];
                    if (count > worst) worst = count;
                }
                let sq = 0;
                for (let k = 0; k < 27; k++) {
                    if (buckets[k]) sq += buckets[k] * buckets[k];
                }
                const inPoss = possSet.has(cand[0] * 100 + cand[1] * 10 + cand[2]);
                if (
                    sq < bestSq
                    || (sq === bestSq && inPoss && !bestInPoss)
                    || (sq === bestSq && inPoss === bestInPoss && worst < bestWorst)
                ) {
                    bestSq = sq;
                    bestWorst = worst;
                    bestGuess = cand;
                    bestInPoss = inPoss;
                    if (bestWorst === 1 && bestInPoss) break;
                }
            }

            const label = bestInPoss ? 'TRY' : 'SCAN';
            return { type: 'try', digits: bestGuess, text: `${label}: ${bestGuess.join(' ')}` };
        }
    }

    const chestSolver = new ChestSolver();

    // =========================================================================
    // 6. ITEM PARSING, HIGHLIGHTING, LOOT WAVE, DAILY CHECKLIST, KEY MATCHER & COMBO READER
    // =========================================================================
    // --- A. Loot Wave & Dry-Spell Timer (localStorage: cths_loot_wave) ---
    function formatWaveDuration(ms) {
        const totalSec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
        const m = Math.floor(totalSec / 60);
        const s = totalSec % 60;
        return `${m}m ${String(s).padStart(2, '0')}s`;
    }

    function loadLootWaveState() {
        try {
            const parsed = JSON.parse(localStorage.getItem('cths_loot_wave') || 'null');
            if (parsed && typeof parsed === 'object') {
                return {
                    lastSpawnTs: Number(parsed.lastSpawnTs) || Date.now(),
                    sessionDrops: Math.max(0, Number(parsed.sessionDrops) || 0),
                    seenSpawnKeys: Array.isArray(parsed.seenSpawnKeys) ? parsed.seenSpawnKeys.slice(-250) : []
                };
            }
        } catch (_) {}
        return { lastSpawnTs: Date.now(), sessionDrops: 0, seenSpawnKeys: [] };
    }

    function saveLootWaveState(lw) {
        try {
            localStorage.setItem('cths_loot_wave', JSON.stringify({
                lastSpawnTs: lw.lastSpawnTs,
                sessionDrops: lw.sessionDrops,
                seenSpawnKeys: lw.seenSpawnKeys.slice(-250)
            }));
        } catch (_) {}
    }

    function registerLootWaveSpawn(lw, spawnItems, nowTs = Date.now()) {
        if (!lw || !Array.isArray(spawnItems) || !spawnItems.length) return false;
        const seen = new Set(lw.seenSpawnKeys || []);
        let added = 0;
        for (const it of spawnItems) {
            const k = `${it.name || 'item'}|${it.x}|${it.y}`;
            if (!seen.has(k)) {
                seen.add(k);
                lw.seenSpawnKeys.push(k);
                added++;
            }
        }
        if (added > 0) {
            if (lw.seenSpawnKeys.length > 250) lw.seenSpawnKeys = lw.seenSpawnKeys.slice(-250);
            lw.lastSpawnTs = nowTs;
            lw.sessionDrops += added;
            return true;
        }
        return false;
    }

    function recordWaveEvent(spawnItems) {
        if (!state.lootWave) state.lootWave = loadLootWaveState();
        if (registerLootWaveSpawn(state.lootWave, spawnItems, Date.now())) {
            saveLootWaveState(state.lootWave);
            updateLootWavePill();
        }
    }

    function recordWaveDropNow() {
        if (!state.lootWave) state.lootWave = loadLootWaveState();
        state.lootWave.lastSpawnTs = Date.now();
        state.lootWave.sessionDrops += 1;
        saveLootWaveState(state.lootWave);
        updateLootWavePill();
    }

    function resetLootWave() {
        state.lootWave = { lastSpawnTs: Date.now(), sessionDrops: 0, seenSpawnKeys: [] };
        saveLootWaveState(state.lootWave);
        updateLootWavePill(true);
    }

    function updateLootWavePill(flashReset = false) {
        const pill = document.getElementById('cths-loot-wave-pill');
        if (!pill) return;
        const enabled = state.prefs.checkbox.loot_wave_timer === 'yes';
        const nextDisp = enabled ? 'inline-flex' : 'none';
        if (pill.style.display !== nextDisp) pill.style.display = nextDisp;
        if (!enabled) return;
        if (!state.lootWave) state.lootWave = loadLootWaveState();
        if (flashReset) {
            if (pill.dataset.state !== 'active') pill.dataset.state = 'active';
            if (pill.textContent !== '⏱️ Lap reset!') pill.textContent = '⏱️ Lap reset!';
            setTimeout(() => updateLootWavePill(false), 1200);
            return;
        }
        const elapsed = Date.now() - (state.lootWave.lastSpawnTs || Date.now());
        const mins = elapsed / 60000;
        const drops = state.lootWave.sessionDrops || 0;
        const isMob = typeof window !== 'undefined' && window.innerWidth <= 784;
        let nextState = 'active';
        let nextText = isMob
            ? `⏱️ ${formatWaveDuration(elapsed)} · ${drops}`
            : `⏱️ ${formatWaveDuration(elapsed)} · ${drops} drop${drops === 1 ? '' : 's'}`;
        if (mins >= 10) {
            nextState = 'dry';
            const hrs = Math.floor(mins / 60);
            const span = hrs >= 24
                ? `${Math.floor(hrs / 24)}d+`
                : (hrs >= 1 ? `${hrs}h+` : `${Math.floor(mins)}m+`);
            nextText = isMob
                ? `⏱️ Dry ${span} · ${drops}`
                : `⏱️ Dry ${span} — pause lap · ${drops}`;
        } else if (mins >= 5) {
            nextState = 'slow';
        }
        if (pill.dataset.state !== nextState) pill.dataset.state = nextState;
        if (pill.textContent !== nextText) pill.textContent = nextText;
    }

    function startLootWaveTimer() {
        if (state.lootWaveInterval) clearInterval(state.lootWaveInterval);
        updateLootWavePill(false);
        updateDailyToggleLabel();
        if (!state.lootWaveVisBound && typeof document.addEventListener === 'function') {
            state.lootWaveVisBound = true;
            document.addEventListener('visibilitychange', () => {
                if (document.visibilityState !== 'hidden') {
                    updateLootWavePill(false);
                    updateDailyToggleLabel();
                }
            });
        }
        state.lootWaveInterval = setInterval(() => {
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
            updateLootWavePill(false);
            updateDailyToggleLabel();
        }, 1000);
    }

    // --- B. Daily CT Checklist (localStorage: cths_daily_checklist, 00:00 TCT / UTC reset) ---
    function getTctDateKey(now = new Date()) {
        return now.toISOString().slice(0, 10);
    }

    function getTctCountdownText(now = new Date()) {
        const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0);
        const remMin = Math.max(0, Math.floor((next - now.getTime()) / 60000));
        const hh = String(Math.floor(remMin / 60)).padStart(2, '0');
        const mm = String(remMin % 60).padStart(2, '0');
        return `${hh}:${mm} TCT`;
    }

    function loadDailyChecklist(raw = null, now = new Date()) {
        const today = getTctDateKey(now);
        let parsed = null;
        if (raw && typeof raw === 'object') parsed = raw;
        else if (typeof raw === 'string') { try { parsed = JSON.parse(raw); } catch (_) {} }
        else { try { parsed = JSON.parse(localStorage.getItem('cths_daily_checklist') || 'null'); } catch (_) {} }
        if (parsed && parsed.date === today) {
            return {
                date: today,
                santa: Boolean(parsed.santa),
                rudolph: Boolean(parsed.rudolph),
                wheel: Boolean(parsed.wheel),
                present: Boolean(parsed.present),
                minigames: Math.max(0, Math.min(5, Number(parsed.minigames) || 0))
            };
        }
        return { date: today, santa: false, rudolph: false, wheel: false, present: false, minigames: 0 };
    }

    function saveDailyChecklist() {
        try {
            if (state.dailyChecklist) localStorage.setItem('cths_daily_checklist', JSON.stringify(state.dailyChecklist));
        } catch (_) {}
    }

    function ensureDailyFresh() {
        const today = getTctDateKey();
        if (!state.dailyChecklist || state.dailyChecklist.date !== today) {
            state.dailyChecklist = loadDailyChecklist(null);
            saveDailyChecklist();
        }
        return state.dailyChecklist;
    }

    function incrementDailyMinigame(cl) {
        if (!cl) return cl;
        cl.minigames = Math.min(5, (Number(cl.minigames) || 0) + 1);
        return cl;
    }

    function markDailyDone(field) {
        const cl = ensureDailyFresh();
        let changed = false;
        if (field === 'minigames') {
            if (cl.minigames < 5) { incrementDailyMinigame(cl); changed = true; }
        } else if (field in cl && !cl[field]) {
            cl[field] = true;
            changed = true;
        }
        if (changed) {
            saveDailyChecklist();
            renderDailyChecklistUI();
        }
    }

    function countDailyComplete(cl) {
        return (cl.santa ? 1 : 0) + (cl.rudolph ? 1 : 0) + (cl.wheel ? 1 : 0) + (cl.present ? 1 : 0) + (cl.minigames >= 5 ? 1 : 0);
    }

    function updateDailyToggleLabel() {
        const btn = document.getElementById('cths-daily-toggle');
        if (!btn) return;
        const enabled = state.prefs.checkbox.daily_checklist === 'yes';
        const nextDisp = enabled ? 'inline-flex' : 'none';
        if (btn.style.display !== nextDisp) btn.style.display = nextDisp;
        if (!enabled) {
            const bar = document.getElementById('cths-daily-bar');
            if (bar && bar.style.display !== 'none') bar.style.display = 'none';
            return;
        }
        const cl = ensureDailyFresh();
        const done = countDailyComplete(cl);
        const isMob = typeof window !== 'undefined' && window.innerWidth <= 784;
        const nextText = isMob
            ? `Daily (${done}/5) ${state.dailyOpen ? '▴' : '▾'}`
            : `Daily (${done}/5) · ${getTctCountdownText()} ${state.dailyOpen ? '▴' : '▾'}`;
        if (btn.textContent !== nextText) btn.textContent = nextText;
    }

    function renderDailyChecklistUI() {
        updateDailyToggleLabel();
        const bar = document.getElementById('cths-daily-bar');
        if (!bar) return;
        if (state.prefs.checkbox.daily_checklist !== 'yes' || !state.dailyOpen) {
            bar.style.display = 'none';
            return;
        }
        const cl = ensureDailyFresh();
        bar.style.display = 'flex';
        const isMob = typeof window !== 'undefined' && window.innerWidth <= 784;
        const tctSpan = isMob ? `<span class="cths-daily-tct">Resets in ${getTctCountdownText()}</span>` : '';
        bar.innerHTML = [
            tctSpan,
            `<button type="button" class="cths-daily-chip ${cl.santa ? 'done' : ''}" data-daily="santa">${cl.santa ? '✓' : '○'} Santa</button>`,
            `<button type="button" class="cths-daily-chip ${cl.rudolph ? 'done' : ''}" data-daily="rudolph">${cl.rudolph ? '✓' : '○'} Rudolph</button>`,
            `<button type="button" class="cths-daily-chip ${cl.wheel ? 'done' : ''}" data-daily="wheel">${cl.wheel ? '✓' : '○'} Wheel</button>`,
            `<button type="button" class="cths-daily-chip ${cl.present ? 'done' : ''}" data-daily="present">${cl.present ? '✓' : '○'} Present</button>`,
            `<button type="button" class="cths-daily-chip ${cl.minigames >= 5 ? 'done' : ''}" data-daily="minigames">🎮 ${cl.minigames}/5</button>`
        ].filter(Boolean).join('');
    }

    // --- C. Key-to-Chest Smart Matcher ---
    function isChestUnlockable(name, keys) {
        const n = String(name || '').toLowerCase();
        if (n.includes('combination') || n.includes('combo')) return true;
        const k = keys || { gold: 0, silver: 0, bronze: 0 };
        if (n.includes('gold')) return (Number(k.gold) || 0) > 0;
        if (n.includes('silver')) return (Number(k.silver) || 0) > 0;
        if (n.includes('bronze')) return (Number(k.bronze) || 0) > 0;
        return true;
    }

    function sortChestsByUnlockable(entries, keys) {
        return entries.slice().sort((a, b) => {
            const ua = isChestUnlockable(a[0], keys) ? 0 : 1;
            const ub = isChestUnlockable(b[0], keys) ? 0 : 1;
            if (ua !== ub) return ua - ub;
            return (a[3] ?? 99) - (b[3] ?? 99);
        });
    }

    function syncKeysFromInventory(inventory) {
        const next = { gold: 0, silver: 0, bronze: 0 };
        let sawInventory = false;
        if (Array.isArray(inventory)) {
            sawInventory = true;
            for (const inv of inventory) {
                const cat = String(inv?.category || '').toLowerCase();
                const label = `${inv?.name || ''} ${inv?.image?.url || ''} ${inv?.title || ''}`.toLowerCase();
                if (!cat.includes('key') && !label.includes('/keys/') && !/\b(gold|golden|silver|bronze)\s+key\b/.test(label)) continue;
                const qty = Math.max(0, Number(inv?.quantity ?? inv?.amount ?? inv?.qty ?? inv?.count ?? 1) || 0);
                if (label.includes('gold')) next.gold += qty;
                else if (label.includes('silver')) next.silver += qty;
                else if (label.includes('bronze')) next.bronze += qty;
            }
        }
        if (sawInventory) {
            state.keys = next;
            return true;
        }
        return false;
    }

    function syncKeysFromDom() {
        const pouch = document.querySelector('#christmastownroot .items-container, #christmastownroot [class*="itemsContainer"]');
        if (!pouch) return false;
        const next = { gold: 0, silver: 0, bronze: 0 };
        let foundAny = false;
        pouch.querySelectorAll('img').forEach((img) => {
            const src = `${img.getAttribute('src') || ''} ${img.getAttribute('alt') || ''}`.toLowerCase();
            if (!src.includes('/keys/')) return;
            foundAny = true;
            const host = img.closest('li, button, div') || img.parentElement;
            const badgeText = host ? (host.textContent || '').replace(/\D+/g, '') : '';
            const qty = badgeText ? Math.max(1, Number(badgeText) || 1) : 1;
            if (src.includes('gold')) next.gold += qty;
            else if (src.includes('silver')) next.silver += qty;
            else if (src.includes('bronze')) next.bronze += qty;
        });
        if (foundAny) {
            state.keys = next;
            return true;
        }
        return false;
    }

    // --- D. Combination Chest Auto-Reader (100% visual-only, zero automation) ---
    function parseComboFeedbackToken(tok) {
        const s = String(tok ?? '').trim().toLowerCase();
        if (s === '2' || s === 'green' || s === 'correct' || s === 'exact' || s === 'match' || s === 'right') return 'green';
        if (s === '1' || s === 'orange' || s === 'yellow' || s === 'amber' || s === 'misplaced' || s === 'partial' || s === 'close' || s === 'present') return 'orange';
        if (s === '0' || s === 'red' || s === 'wrong' || s === 'miss' || s === 'incorrect' || s === 'absent') return 'red';
        return null;
    }

    function parseComboColorToFb(str) {
        const s = String(str || '').toLowerCase();
        const rgbaMatches = s.matchAll(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/g);
        for (const m of rgbaMatches) {
            const r = Number(m[1]), g = Number(m[2]), b = Number(m[3]);
            const a = m[4] !== undefined ? Number(m[4]) : 1;
            if (a < 0.15) continue;
            if (g > 125 && g > r + 20 && g > b + 20) return 'green';
            if (r > 155 && g > 95 && b < 120) return 'orange';
            if (r > 140 && g < 110 && r > b + 35) return 'red';
        }
        if (/\b(green|correct|exact)\b/.test(s)) return 'green';
        if (/\b(orange|yellow|amber|misplaced|partial)\b/.test(s)) return 'orange';
        if (/\b(red|wrong|incorrect|absent)\b/.test(s)) return 'red';
        return null;
    }

    function canonicalComboTurnKey(digits, fb) {
        return `${digits.join('')}|${fb.join(',')}`;
    }

    function processComboTurn(solver, digits, fb, seenTurns) {
        if (!solver || !Array.isArray(digits) || digits.length !== 3 || !Array.isArray(fb) || fb.length !== 3) return null;
        if (digits.some((d) => !(d >= 1 && d <= 9) || !Number.isInteger(d))) return null;
        if (new Set(digits).size !== 3) return null;
        if (fb.some((f) => f !== 'red' && f !== 'orange' && f !== 'green')) return null;
        const sig = canonicalComboTurnKey(digits, fb);
        if (seenTurns && seenTurns.has(sig)) return null;
        if (seenTurns) seenTurns.add(sig);
        const remaining = solver.applyFeedback(digits, fb);
        const next = solver.getBestGuess();
        return { digits, fb, remaining, next, turnNum: solver.turnCount, key: sig };
    }

    function parseComboRequestObj(reqBody) {
        if (!reqBody) return null;
        if (typeof FormData !== 'undefined' && reqBody instanceof FormData) {
            const obj = {};
            for (const [k, v] of reqBody.entries()) {
                if (k in obj) {
                    if (!Array.isArray(obj[k])) obj[k] = [obj[k]];
                    obj[k].push(v);
                } else {
                    obj[k] = v;
                }
            }
            return obj;
        }
        if (typeof reqBody === 'object') return reqBody;
        if (typeof reqBody === 'string') {
            try { return JSON.parse(reqBody); } catch (_) {
                const params = new URLSearchParams(reqBody);
                const obj = {};
                for (const [k, v] of params.entries()) {
                    const cleanK = k.replace(/\[\]$/, '');
                    if (k.endsWith('[]') || cleanK in obj) {
                        if (!Array.isArray(obj[cleanK])) obj[cleanK] = cleanK in obj ? [obj[cleanK]] : [];
                        obj[cleanK].push(v);
                    } else {
                        obj[cleanK] = v;
                    }
                }
                return obj;
            }
        }
        return null;
    }

    function handleOpenChestPayload(url, data, reqBody) {
        if (state.prefs.checkbox.combo_chest_autoreader !== 'yes') return;
        const reqObj = parseComboRequestObj(reqBody);
        const bodyStr = reqObj ? JSON.stringify(reqObj) : (typeof reqBody === 'string' ? reqBody : '');
        const rawCodeCandidate = (reqObj?.digit1 && reqObj?.digit2 && reqObj?.digit3)
            ? `${reqObj.digit1}${reqObj.digit2}${reqObj.digit3}`
            : (reqObj?.code ?? reqObj?.combination ?? reqObj?.guess ?? reqObj?.digits ?? data?.guess ?? data?.code ?? '');
        const rawCode = (Array.isArray(rawCodeCandidate) ? rawCodeCandidate.join('') : String(rawCodeCandidate)).replace(/[^1-9]/g, '');
        const rawFb = data?.feedback || data?.result?.feedback || data?.colors || data?.statusCodes || (Array.isArray(data?.result) && data.result.length === 3 ? data.result : null);
        const parsedFb = (Array.isArray(rawFb) && rawFb.length === 3)
            ? rawFb.map((x) => parseComboFeedbackToken(typeof x === 'object' ? (x.color ?? x.status ?? x.state) : x))
            : null;
        const hasValidFb = Boolean(parsedFb && parsedFb.every(Boolean));
        const hasComboHint = /combo|combination/i.test(`${url} ${bodyStr} ${data?.message || ''} ${data?.type || ''}`) || Boolean(data?.combination);
        if (!hasComboHint && !(rawCode.length === 3 && hasValidFb)) return;

        // Open panel automatically if closed
        if (!isToggleOn('wb_ct_chest')) {
            localStorage.setItem('wb_ct_chest', 'true');
            applyUIState();
        }
        if (!state.comboChestActive && state.chestPanelApi) {
            state.comboChestActive = true;
            if (chestSolver.turnCount === 0 || state.comboSolved) {
                state.comboSeenTurns.clear();
                state.chestPanelApi.reset();
            }
        }

        if (rawCode.length === 3 && hasValidFb && state.chestPanelApi) {
            const digits = rawCode.split('').map(Number);
            state.chestPanelApi.applyAutoTurn(digits, parsedFb);
        }

        if (data?.solved === true || (data?.status === 'success' && Array.isArray(data?.prizes) && data.prizes.length > 0)) {
            state.comboChestActive = false;
            if (state.chestPanelApi) state.chestPanelApi.markSolved();
        }
    }

    function startComboChestDomObserver(statusArea) {
        if (state.comboObserver) {
            state.comboObserver.disconnect();
            state.comboObserver = null;
        }
        if (state.comboRaf) {
            cancelAnimationFrame(state.comboRaf);
            state.comboRaf = 0;
        }
        state.comboObservedEl = statusArea || null;
        if (!statusArea) return;
        const scan = () => {
            state.comboRaf = 0;
            if (state.prefs.checkbox.combo_chest_autoreader !== 'yes') return;
            const lockRoot = statusArea.querySelector('[class*="combination"], [class*="comboLock"], [class*="comboChest"]') || null;
            if (!lockRoot) {
                if (state.comboChestActive && !statusArea.querySelector('input[maxlength="1"], [class*="combination"]')) {
                    state.comboChestActive = false;
                }
                return;
            }
            if (!state.comboChestActive) {
                state.comboChestActive = true;
                if (!isToggleOn('wb_ct_chest')) {
                    localStorage.setItem('wb_ct_chest', 'true');
                    applyUIState();
                }
                // Preserve turns if the user already started entering Turn 1 manually; auto-reset after a solved chest
                if ((chestSolver.turnCount === 0 || state.comboSolved) && state.chestPanelApi) {
                    state.comboSeenTurns.clear();
                    state.chestPanelApi.reset();
                }
            }
            // Scan attempt history rows (strictly non-interactive groups of 3 distinct single-digit 1-9 elements)
            const rows = lockRoot.querySelectorAll('div, li, tr');
            rows.forEach((row) => {
                if (row.closest && row.closest('button, input, select, form, [class*="keypad"], [class*="keyboard"], [class*="controls"]')) return;
                const kids = Array.from(row.children).filter((k) => {
                    if (!k || k.nodeType !== 1) return false;
                    if (k.tagName === 'BUTTON' || k.tagName === 'INPUT' || k.tagName === 'SELECT') return false;
                    if (k.querySelector && k.querySelector('input, button, select')) return false;
                    return /^[1-9]$/.test((k.textContent || '').trim());
                });
                if (kids.length !== 3) return;
                const digits = kids.map((k) => Number(k.textContent.trim()));
                if (new Set(digits).size !== 3) return;
                const fb = kids.map((k) => {
                    const cs = getComputedStyle(k);
                    return parseComboColorToFb(`${k.className || ''} ${cs.backgroundColor} ${cs.borderColor}`);
                });
                if (fb.every(Boolean) && state.chestPanelApi) {
                    state.chestPanelApi.applyAutoTurn(digits, fb);
                }
            });
        };
        const scheduleComboScan = () => {
            if (state.prefs.checkbox.combo_chest_autoreader !== 'yes') return;
            if (state.comboRaf) return;
            state.comboRaf = requestAnimationFrame(scan);
        };
        state.comboObserver = new MutationObserver(scheduleComboScan);
        state.comboObserver.observe(statusArea, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
        scan();
    }

    const ITEM_CLASS_MAP = {
        'Mystery Gift': 'items',
        'Gold Chest': 'gold_chest',
        'Silver Chest': 'silver_chest',
        'Bronze Chest': 'bronze_chest',
        'Combination Chest': 'combo_chest',
        'Golden Key': 'chest_keys',
        'Silver Key': 'chest_keys',
        'Bronze Key': 'chest_keys'
    };

    function parseItemInfo(url = '') {
        if (url.includes('/combinationChest/')) return { type: 'combo_chest', name: 'Combination Chest', index: 2 };
        if (url.includes('/keys/')) {
            if (url.includes('gold')) return { type: 'chest_keys', name: 'Golden Key', index: 10 };
            if (url.includes('silver')) return { type: 'chest_keys', name: 'Silver Key', index: 11 };
            return { type: 'chest_keys', name: 'Bronze Key', index: 12 };
        }
        if (url.includes('/chests/')) {
            if (url.includes('1.gif')) return { type: 'chests', name: 'Gold Chest', index: 0 };
            if (url.includes('2.gif')) return { type: 'chests', name: 'Silver Chest', index: 1 };
            return { type: 'chests', name: 'Bronze Chest', index: 3 };
        }
        return { type: 'items', name: 'Mystery Gift', index: 20 };
    }

    function scheduleHighlight() {
        if (state.highlightRaf) return;
        state.highlightRaf = requestAnimationFrame(() => {
            state.highlightRaf = 0;
            highlightItems();
            highlightNPCs();
        });
    }

    function highlightItems() {
        const items = document.querySelectorAll('.items-layer .ct-item');
        const matchKeys = state.prefs.checkbox.key_chest_matcher === 'yes';
        const keysSig = `${matchKeys ? 1 : 0}|${state.keys.gold},${state.keys.silver},${state.keys.bronze}`;
        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            const img = item.querySelector('img');
            if (!img) {
                item.removeAttribute('data-cths-hl');
                item.removeAttribute('data-cths-locked');
                item.removeAttribute('data-cths-unlockable');
                delete item.dataset.cthsSrc;
                continue;
            }
            const src = img.getAttribute('src') || img.src || '';
            const fullSig = `${src}|${keysSig}`;
            if (item.dataset.cthsSrc === fullSig) continue;
            item.dataset.cthsSrc = fullSig;

            const info = parseItemInfo(src);
            const key = ITEM_CLASS_MAP[info.name];
            if (key && state.prefs.checkbox[key] === 'yes') {
                item.setAttribute('data-cths-hl', key);
            } else {
                item.removeAttribute('data-cths-hl');
            }

            if (matchKeys && (info.type === 'chests' || info.type === 'combo_chest')) {
                if (isChestUnlockable(info.name, state.keys)) {
                    item.setAttribute('data-cths-unlockable', 'yes');
                    item.removeAttribute('data-cths-locked');
                } else {
                    item.setAttribute('data-cths-locked', 'yes');
                    item.removeAttribute('data-cths-unlockable');
                }
            } else {
                item.removeAttribute('data-cths-locked');
                item.removeAttribute('data-cths-unlockable');
            }
        }
    }

    const HOSTILE_NPC_RX = /\b(grinch|guard|police|patrol|hostile|monster|bad|evil|robber|thief|enemy|krampus|security|cop|navidad|mugger|trap)\b/i;

    function centerNpcHighlightRing(npc) {
        if (!npc || typeof npc.getBoundingClientRect !== 'function') return false;
        const spriteEl = npc.querySelector('svg, img');
        if (!spriteEl) return false;
        const nRect = npc.getBoundingClientRect();
        const sRect = spriteEl.getBoundingClientRect();
        if (nRect.width <= 0 || sRect.width <= 0) return false;
        const cx = (sRect.left + sRect.width / 2) - nRect.left;
        const cy = (sRect.top + sRect.height / 2) - nRect.top;
        npc.style.setProperty('--cths-npc-cx', `${cx.toFixed(1)}px`);
        npc.style.setProperty('--cths-npc-cy', `${cy.toFixed(1)}px`);
        return true;
    }

    function highlightNPCs() {
        const npcs = document.querySelectorAll('.ct-user.npc, #world [class*="npc"], .items-layer [class*="npc"], .objects-layer [class*="npc"]');
        for (let i = 0; i < npcs.length; i++) {
            const npc = npcs[i];
            const svg = npc.querySelector('svg');
            const img = npc.querySelector('img');
            const fill = svg ? (svg.getAttribute('fill') || '').toUpperCase() : '';
            const hint = `${img?.getAttribute('src') || ''} ${img?.getAttribute('alt') || ''} ${npc.getAttribute('title') || ''} ${npc.getAttribute('aria-label') || ''} ${npc.dataset?.name || ''}`;
            const sig = `${fill}|${hint}`;
            if (npc.dataset.cthsNpcSig !== sig) {
                npc.dataset.cthsNpcSig = sig;
                delete npc.dataset.cthsNpcCentered;
                const isSanta = fill === '#FA5B27' || /\bsanta\b/i.test(hint);
                const isHostile = !isSanta && (HOSTILE_NPC_RX.test(hint) || fill === '#E53935' || fill === '#DC2626' || fill === '#EF4444' || fill === '#CC0000' || fill === '#FF0000');

                if (isHostile) {
                    if (state.prefs.checkbox.highlight_hostile === 'yes') npc.setAttribute('data-cths-npc', 'hostile');
                    else npc.removeAttribute('data-cths-npc');
                } else if (isSanta) {
                    if (state.prefs.checkbox.highlight_santa === 'yes') npc.setAttribute('data-cths-npc', 'santa');
                    else npc.removeAttribute('data-cths-npc');
                } else {
                    if (state.prefs.checkbox.highlight_npc === 'yes') npc.setAttribute('data-cths-npc', 'other');
                    else npc.removeAttribute('data-cths-npc');
                }
            }
            if (npc.hasAttribute('data-cths-npc') && npc.dataset.cthsNpcCentered !== sig) {
                if (centerNpcHighlightRing(npc)) {
                    npc.dataset.cthsNpcCentered = sig;
                }
            }
        }
    }

    function refreshAllHighlights() {
        document.querySelectorAll('.items-layer .ct-item').forEach((el) => {
            delete el.dataset.cthsSrc;
            el.removeAttribute('data-cths-hl');
        });
        document.querySelectorAll('.ct-user.npc, #world [class*="npc"], .items-layer [class*="npc"], .objects-layer [class*="npc"]').forEach((el) => {
            delete el.dataset.cthsNpcSig;
            delete el.dataset.cthsNpcCentered;
            el.removeAttribute('data-cths-npc');
        });
        highlightItems();
        highlightNPCs();
    }

    function startItemObserver() {
        if (state.itemObserver) {
            state.itemObserver.disconnect();
            state.itemObserver = null;
        }
        const layer = document.querySelector('.items-layer');
        if (!layer) return;
        state.itemObserver = new MutationObserver(scheduleHighlight);
        state.itemObserver.observe(layer, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['src']
        });
    }

    function getRecordedPrizes() {
        try {
            return JSON.parse(localStorage.getItem('ctHelperFound') || '{"items":{}}');
        } catch (_) {
            return { items: {} };
        }
    }

    function getItemMetaLookup(id) {
        try {
            const raw = localStorage.getItem('ctHelperItemInfo');
            if (!raw) return null;
            const items = JSON.parse(raw).items || {};
            return items[String(id)] || null;
        } catch (_) {
            return null;
        }
    }

    function recordPrizeIds(ids) {
        if (!ids || !ids.length) return;
        const savedData = getRecordedPrizes();
        if (!savedData.items) savedData.items = {};
        for (const id of ids) {
            const k = String(id);
            savedData.items[k] = (savedData.items[k] || 0) + 1;
        }
        localStorage.setItem('ctHelperFound', JSON.stringify(savedData));
    }

    function recordLootDrop(sourceLabel, rawItems, dedupKey = '') {
        if (!Array.isArray(rawItems) || !rawItems.length) return;
        const now = Date.now();
        const sig = dedupKey || `${sourceLabel}|${rawItems.map((i) => `${i.id || i.name}x${i.qty || 1}`).join(',')}`;
        if (sig === state.lastLootSig && (now - state.lastLootTs) < 4000) return;
        state.lastLootSig = sig;
        state.lastLootTs = now;

        const idsToPersist = [];
        const items = [];
        let totalValue = 0;
        let totalQty = 0;

        for (const r of rawItems) {
            const id = r.id ? String(r.id) : '';
            const qty = Math.max(1, Number(r.qty) || 1);
            const meta = id ? getItemMetaLookup(id) : null;
            const name = r.name || meta?.name || (id ? `Item #${id}` : 'Mystery Item');
            const unitValue = Number(meta?.value || r.unitValue || 0);
            const imgUrl = r.imgUrl || (id ? `/images/items/${id}/medium.png` : '');
            if (id) {
                for (let q = 0; q < qty; q++) idsToPersist.push(id);
            }
            totalValue += unitValue * qty;
            totalQty += qty;
            items.push({ id, name, qty, unitValue, imgUrl });
        }

        if (idsToPersist.length) recordPrizeIds(idsToPersist);
        state.sessionLootCount += totalQty;
        state.sessionLootValue += totalValue;
        state.recentLoot.unshift({ sourceLabel, items, totalValue, ts: now });
        if (state.recentLoot.length > 5) state.recentLoot.length = 5;
        if (state.playerPos) {
            const srcLow = String(sourceLabel || '').toLowerCase();
            if (srcLow.includes('combo') || srcLow.includes('chest') || srcLow.includes('gift')) {
                let kind = 'gift';
                let label = 'Mystery Gift';
                if (srcLow.includes('combo')) { kind = 'combo_chest'; label = 'Combination Chest'; }
                else if (srcLow.includes('chest')) {
                    kind = 'gold_chest';
                    label = 'Chest';
                    const nearChest = (state.lastNearbyEntries || []).find((e) => Math.hypot(e.x - state.playerPos.x, e.y - state.playerPos.y) <= 2 && /chest/i.test(e.name));
                    if (nearChest) {
                        const nl = nearChest.name.toLowerCase();
                        kind = nl.includes('combo') ? 'combo_chest' : (nl.includes('silver') ? 'silver_chest' : (nl.includes('bronze') ? 'bronze_chest' : 'gold_chest'));
                        label = nearChest.name;
                    }
                }
                recordAtlasLootSpot(getCurrentMapName(), kind, label, state.playerPos.x, state.playerPos.y, true);
            }
        }
        recordWaveDropNow();
        renderLootBar(true);
    }

    function renderLootBar(flash = false) {
        const bar = document.getElementById('cths-loot-bar');
        if (!bar) return;
        if (!state.recentLoot.length) {
            bar.classList.remove('cths-open');
            bar.innerHTML = '';
            return;
        }
        const latest = state.recentLoot[0];
        const itemsHtml = latest.items.map((it) => {
            const thumb = it.imgUrl ? `<img class="cths-loot-thumb" src="${escapeHtml(it.imgUrl)}" alt="" />` : '';
            const qtyStr = it.qty > 1 ? ` ×${formatNumber(it.qty)}` : '';
            const valStr = it.unitValue > 0 ? ` <span class="cths-loot-val">$${formatNumber(it.unitValue * it.qty)}</span>` : '';
            return `<span class="cths-loot-chip">${thumb}<strong>${escapeHtml(it.name)}${qtyStr}</strong>${valStr}</span>`;
        }).join('');
        const chestTot = (latest.items.length > 1 && latest.totalValue > 0)
            ? `<span class="cths-loot-total">Total: $${formatNumber(latest.totalValue)}</span>`
            : '';
        const historyHtml = state.recentLoot.slice(1).map((d) => {
            const names = d.items.map((it) => `${it.name}${it.qty > 1 ? ` ×${it.qty}` : ''}`).join(', ');
            const val = d.totalValue > 0 ? ` ($${formatNumber(d.totalValue)})` : '';
            return `<span class="cths-loot-prev">${escapeHtml(d.sourceLabel)}: ${escapeHtml(names)}${val}</span>`;
        }).join('');

        bar.innerHTML = `
            <div class="cths-loot-main">
                <div class="cths-loot-left">
                    <span class="cths-loot-src">${escapeHtml(latest.sourceLabel)}</span>
                    ${itemsHtml}
                    ${chestTot}
                </div>
                <div class="cths-loot-right">
                    <span class="cths-loot-session">Session: ${formatNumber(state.sessionLootCount)} item${state.sessionLootCount === 1 ? '' : 's'} · $${formatNumber(state.sessionLootValue)}</span>
                    <button type="button" class="cths-loot-clear" id="cths-loot-clear" title="Clear session loot bar">✕</button>
                </div>
            </div>
            ${historyHtml ? `<div class="cths-loot-hist">${historyHtml}</div>` : ''}
        `;
        bar.classList.add('cths-open');
        if (flash) {
            bar.classList.remove('cths-loot-flash');
            void bar.offsetWidth;
            bar.classList.add('cths-loot-flash');
        }
    }

    function mapPrizesToLoot(prizes) {
        if (!Array.isArray(prizes)) return [];
        const out = [];
        for (const p of prizes) {
            if (p && p.category === 'tornItems') {
                out.push({
                    id: p.type,
                    name: p.name || '',
                    qty: Number(p.amount || p.qty || p.quantity || 1),
                    imgUrl: p.image?.url || (p.type ? `/images/items/${p.type}/medium.png` : '')
                });
            }
        }
        return out;
    }

    function fetchItemMetadataIfStale() {
        const apiUrl = 'https://script.google.com/macros/s/AKfycbyRfg1Cx2Jm3IuCWASUu8czKeP3wm5jKsie4T4bxwZHzXTmPbaw4ybPRA/exec?key=getItems';
        const lastUpdate = Number(gmGet('last_update_item_metadata', 0)) || 0;
        const now = Date.now() / 1000;
        if (now - lastUpdate <= 14400 && localStorage.getItem('ctHelperItemInfo')) return;

        httpGet(apiUrl, 20000)
            .then((text) => {
                const data = JSON.parse(text);
                if (data && Array.isArray(data.items)) {
                    const itemsMap = {};
                    for (const [id, name, value] of data.items) {
                        itemsMap[id] = { name, value };
                    }
                    localStorage.setItem('ctHelperItemInfo', JSON.stringify({ items: itemsMap }));
                    gmSet('last_update_item_metadata', Date.now() / 1000);
                    // Backfill missing names / values in recentLoot and refresh loot bar
                    if (Array.isArray(state.recentLoot) && state.recentLoot.length > 0) {
                        let updated = false;
                        for (const drop of state.recentLoot) {
                            let newTotal = 0;
                            for (const it of (drop.items || [])) {
                                const meta = it.id ? itemsMap[it.id] : null;
                                if (meta) {
                                    if (!it.unitValue && Number(meta.value) > 0) {
                                        it.unitValue = Number(meta.value);
                                        updated = true;
                                    }
                                    if ((!it.name || /^Item #\d+$/.test(it.name) || it.name === 'Mystery Item') && meta.name) {
                                        it.name = meta.name;
                                        updated = true;
                                    }
                                }
                                newTotal += (Number(it.unitValue) || 0) * Math.max(1, Number(it.qty) || 1);
                            }
                            if (newTotal !== drop.totalValue) {
                                state.sessionLootValue += (newTotal - (Number(drop.totalValue) || 0));
                                drop.totalValue = newTotal;
                                updated = true;
                            }
                        }
                        if (updated) renderLootBar(false);
                    }
                }
            })
            .catch(() => {});
    }

    // =========================================================================
    // 7. MINIGAME HELPERS (Word Fixer, Hangman, Typocalypse, Garland)
    // =========================================================================
    // Pure duplicate-safe next-move solver (100% read-only; zero automation)
    function computeWordFixerMove(curLetters, targetWord) {
        const cur = (curLetters || []).map((ch) => String(ch || '').toUpperCase().trim());
        const target = String(targetWord || '').toUpperCase().split('');
        const n = target.length;
        if (!n || cur.length !== n) {
            return { valid: false, solved: false, statuses: [], srcIdx: -1, destIdx: -1, letter: '', targetSlots: [] };
        }

        const statuses = new Array(n);
        const misplacedPool = [];
        for (let i = 0; i < n; i++) {
            if (cur[i] === target[i]) {
                statuses[i] = 'ok';
            } else {
                statuses[i] = 'wrong';
                misplacedPool.push({ idx: i, ch: cur[i] });
            }
        }

        let destIdx = -1;
        for (let i = 0; i < n; i++) {
            if (statuses[i] !== 'ok') {
                destIdx = i;
                break;
            }
        }
        if (destIdx === -1) {
            return { valid: true, solved: true, statuses, srcIdx: -1, destIdx: -1, letter: '', targetSlots: target.map((_, i) => i) };
        }

        const needed = target[destIdx];
        let srcIdx = -1;
        let bestDist = Infinity;
        for (let i = 0; i < misplacedPool.length; i++) {
            const p = misplacedPool[i];
            if (p.ch === needed && p.idx !== destIdx) {
                const dist = Math.abs(p.idx - destIdx);
                if (dist < bestDist) {
                    bestDist = dist;
                    srcIdx = p.idx;
                }
            }
        }
        if (srcIdx !== -1) {
            statuses[srcIdx] = 'src';
            statuses[destIdx] = 'dest';
        }

        // Duplicate-safe target slot hints (0-based indices) for misplaced tiles
        const unmatchedByChar = new Map();
        for (let i = 0; i < n; i++) {
            if (statuses[i] !== 'ok') {
                const ch = target[i];
                if (!unmatchedByChar.has(ch)) unmatchedByChar.set(ch, []);
                unmatchedByChar.get(ch).push(i);
            }
        }
        const targetSlots = cur.map((ch, i) => {
            if (statuses[i] === 'ok') return i;
            const list = unmatchedByChar.get(ch);
            if (list && list.length) return list.shift();
            return -1;
        });

        return { valid: true, solved: false, statuses, srcIdx, destIdx, letter: needed, targetSlots };
    }

    function readTileSingleLetter(el) {
        if (!el) return '';
        let txt = '';
        for (let i = 0; i < el.childNodes.length; i++) {
            const n = el.childNodes[i];
            if (n.nodeType === 3) {
                txt += n.nodeValue || '';
            } else if (n.nodeType === 1 && !n.hasAttribute('data-cths-wf-ui')) {
                txt += readTileSingleLetter(n);
            }
        }
        return txt.replace(/\s+/g, '').trim().toUpperCase();
    }

    function findWordFixerTiles(solution) {
        const root = document.getElementById('christmastownroot');
        if (!root || !solution) return null;
        const targetSorted = sortLetters(solution);
        const targetLen = solution.length;
        const scopeSelectors = [
            '[class*="wordFixer"]',
            '[class*="word-fixer"]',
            '[class*="wordfixer"]',
            '[class*="miniGame"]',
            '[class*="minigame"]',
            '.status-area-container',
            '.status-area',
            '[class*="statusArea"]'
        ];
        const scopes = [];
        for (const sel of scopeSelectors) {
            root.querySelectorAll(sel).forEach((el) => {
                if (!scopes.includes(el)) scopes.push(el);
            });
        }
        scopes.push(root);

        for (const scope of scopes) {
            const candidates = [scope].concat(Array.from(scope.querySelectorAll('div, ul, section')));
            for (let c = 0; c < candidates.length; c++) {
                const parent = candidates[c];
                if (parent.id && parent.id.startsWith('cths-')) continue;
                const rects = [];
                const children = parent.children;
                for (let kIdx = 0; kIdx < children.length; kIdx++) {
                    const k = children[kIdx];
                    if (!k || k.nodeType !== 1 || k.hasAttribute('data-cths-wf-ui')) continue;
                    if (k.id && k.id.startsWith('cths-')) continue;
                    const r = k.getBoundingClientRect();
                    if (r.width > 14 && r.height > 14) {
                        rects.push({ el: k, rect: r, ch: readTileSingleLetter(k) });
                    }
                }
                if (rects.length !== targetLen) continue;
                if (rects.some((x) => !/^[A-Z]$/.test(x.ch))) continue;
                const minTop = Math.min(...rects.map((x) => x.rect.top));
                const maxTop = Math.max(...rects.map((x) => x.rect.top));
                if (maxTop - minTop > 36) continue;
                const lettersJoined = rects.map((x) => x.ch).join('');
                if (sortLetters(lettersJoined) !== targetSorted) continue;
                rects.sort((a, b) => a.rect.left - b.rect.left);
                return { container: parent, tiles: rects };
            }
        }
        return null;
    }

    function clearWordFixerVisuals() {
        const svg = document.getElementById('cths-wf-arrow-svg');
        if (svg) svg.remove();
        document.querySelectorAll('[data-cths-wf]').forEach((el) => el.removeAttribute('data-cths-wf'));
        document.querySelectorAll('[data-cths-wf-ui]').forEach((el) => el.remove());
    }

    function startWordFixerGuide(solution) {
        if (state.wordFixerCleanup) {
            state.wordFixerCleanup();
            state.wordFixerCleanup = null;
        }
        const upperSol = String(solution || '').toUpperCase();
        if (!upperSol) return;

        let rafId = 0;
        let isApplying = false;
        let isDragging = false;
        let stopped = false;
        let dropTimer = 0;
        let lastRenderSig = '';
        let boundContainer = null;

        const setArrowVisible = (vis) => {
            const svg = document.getElementById('cths-wf-arrow-svg');
            if (svg) svg.style.opacity = vis ? '1' : '0';
        };

        const renderGuide = () => {
            rafId = 0;
            if (stopped || isDragging || gameHelper.activeGame !== 'Word Fixer') return;
            const found = findWordFixerTiles(upperSol);
            if (!found) {
                lastRenderSig = '';
                const existingSvg = document.getElementById('cths-wf-arrow-svg');
                if (existingSvg) existingSvg.remove();
                gameHelper.setContent(`<span class="cths-success">${escapeHtml(upperSol)}</span>`);
                return;
            }

            // Re-bind drag listeners cleanly if Torn remounted the tile row
            if (boundContainer !== found.container) {
                if (boundContainer) {
                    boundContainer.removeEventListener('pointerdown', onDragStart, true);
                    boundContainer.removeEventListener('dragstart', onDragStart, true);
                    boundContainer.removeEventListener('touchstart', onDragStart, true);
                }
                boundContainer = found.container;
                boundContainer.addEventListener('pointerdown', onDragStart, { passive: true, capture: true });
                boundContainer.addEventListener('dragstart', onDragStart, { passive: true, capture: true });
                boundContainer.addEventListener('touchstart', onDragStart, { passive: true, capture: true });
            }

            const curLetters = found.tiles.map((t) => t.ch);
            const move = computeWordFixerMove(curLetters, upperSol);
            if (!move.valid) return;

            const rectSig = found.tiles.map((t) => `${Math.round(t.rect.left)}:${Math.round(t.rect.top)}`).join(',');
            const renderSig = `${curLetters.join('')}|${move.srcIdx},${move.destIdx}|${rectSig}`;
            if (renderSig === lastRenderSig) return;
            lastRenderSig = renderSig;

            isApplying = true;
            try {
                // Clear previous markings before applying fresh state
                document.querySelectorAll('[data-cths-wf]').forEach((el) => el.removeAttribute('data-cths-wf'));
                document.querySelectorAll('[data-cths-wf-ui]').forEach((el) => el.remove());

                for (let i = 0; i < found.tiles.length; i++) {
                    const { el } = found.tiles[i];
                    const st = move.statuses[i] || 'wrong';
                    el.setAttribute('data-cths-wf', st);
                    if (getComputedStyle(el).position === 'static') {
                        el.style.position = 'relative';
                    }

                    // Slot index badge below tile (1..N)
                    const slotBadge = document.createElement('span');
                    slotBadge.setAttribute('data-cths-wf-ui', '1');
                    slotBadge.className = 'cths-wf-slot-badge';
                    slotBadge.textContent = String(i + 1);
                    el.appendChild(slotBadge);

                    if (st === 'ok') {
                        const okBadge = document.createElement('span');
                        okBadge.setAttribute('data-cths-wf-ui', '1');
                        okBadge.className = 'cths-wf-ok-badge';
                        okBadge.textContent = '✓';
                        el.appendChild(okBadge);
                    } else if (move.targetSlots[i] >= 0 && move.targetSlots[i] !== i) {
                        const destBadge = document.createElement('span');
                        destBadge.setAttribute('data-cths-wf-ui', '1');
                        destBadge.className = 'cths-wf-dest-badge';
                        destBadge.textContent = `→${move.targetSlots[i] + 1}`;
                        el.appendChild(destBadge);
                    }
                }

                // Update helper bar step hint
                if (move.solved) {
                    gameHelper.setContent(`<span class="cths-success">${escapeHtml(upperSol)}</span> <span class="cths-wf-sep">·</span> <span class="cths-wf-step-ok">✓ Solved!</span>`);
                    const oldSvg = document.getElementById('cths-wf-arrow-svg');
                    if (oldSvg) oldSvg.remove();
                    return;
                }

                if (move.srcIdx >= 0 && move.destIdx >= 0) {
                    gameHelper.setContent(
                        `<span class="cths-success">${escapeHtml(upperSol)}</span> <span class="cths-wf-sep">·</span> <span class="cths-wf-step">Drag <strong>${escapeHtml(move.letter)}</strong> (slot ${move.srcIdx + 1}) → <strong>Slot ${move.destIdx + 1}</strong></span>`
                    );

                    // Draw curved SVG arc arrow in a fixed pointer-events: none overlay (never clipped by overflow: hidden)
                    const srcRect = found.tiles[move.srcIdx].el.getBoundingClientRect();
                    const destRect = found.tiles[move.destIdx].el.getBoundingClientRect();
                    const sx = srcRect.left + srcRect.width / 2;
                    const dx = destRect.left + destRect.width / 2;
                    const sy = srcRect.top - 4;
                    const dy = destRect.top - 6;
                    const dist = Math.abs(dx - sx);
                    const lift = Math.max(26, Math.min(68, 22 + dist * 0.24));
                    const cx = (sx + dx) / 2;
                    const cy = Math.max(10, Math.min(sy, dy) - lift);

                    let svg = document.getElementById('cths-wf-arrow-svg');
                    if (!svg) {
                        svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
                        svg.id = 'cths-wf-arrow-svg';
                        svg.setAttribute('data-cths-wf-ui', '1');
                        svg.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:99990;overflow:visible;';
                        document.body.appendChild(svg);
                    }
                    svg.style.opacity = '1';
                    const dPath = `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${dx.toFixed(1)} ${dy.toFixed(1)}`;
                    svg.innerHTML = `
                        <defs>
                            <marker id="cths-wf-head" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
                                <path d="M 0 1 L 9 5 L 0 9 z" fill="#4ade80" />
                            </marker>
                        </defs>
                        <path d="${dPath}" fill="none" stroke="rgba(56,189,248,0.35)" stroke-width="6.5" stroke-linecap="round" />
                        <path d="${dPath}" fill="none" stroke="#38bdf8" stroke-width="2.8" stroke-linecap="round" marker-end="url(#cths-wf-head)" />
                        <circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="4" fill="#fbbf24" stroke="#0f172a" stroke-width="1.5" />
                    `;
                } else {
                    gameHelper.setContent(`<span class="cths-success">${escapeHtml(upperSol)}</span>`);
                }
            } finally {
                isApplying = false;
            }
        };

        const schedule = () => {
            if (stopped || isDragging || rafId) return;
            rafId = requestAnimationFrame(renderGuide);
        };

        const onDragStart = () => {
            isDragging = true;
            if (dropTimer) { clearTimeout(dropTimer); dropTimer = 0; }
            if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
            setArrowVisible(false);
        };

        const onDragEnd = () => {
            if (!isDragging) return;
            isDragging = false;
            lastRenderSig = '';
            if (dropTimer) clearTimeout(dropTimer);
            dropTimer = setTimeout(() => {
                dropTimer = 0;
                schedule();
            }, 90);
        };

        const observer = new MutationObserver((mutations) => {
            if (isApplying || isDragging || stopped) return;
            // Ignore mutations caused solely by our own visual UI badge/arrow nodes
            const relevant = mutations.some((m) => {
                const t = m.target;
                if (t && t.nodeType === 1 && (t.hasAttribute('data-cths-wf-ui') || t.id === 'cths-wf-arrow-svg')) return false;
                if (t && t.closest && t.closest('#cths-game-box, #cths-wf-arrow-svg, [data-cths-wf-ui]')) return false;
                return true;
            });
            if (relevant) schedule();
        });

        const observeTarget = document.getElementById('christmastownroot') || document.body;
        if (observeTarget) {
            // Observe childList only (never style/transform) so dragging never causes mid-drag DOM churn!
            observer.observe(observeTarget, {
                childList: true,
                subtree: true
            });
        }
        window.addEventListener('pointerup', onDragEnd, { passive: true, capture: true });
        window.addEventListener('pointercancel', onDragEnd, { passive: true, capture: true });
        window.addEventListener('mouseup', onDragEnd, { passive: true, capture: true });
        window.addEventListener('touchend', onDragEnd, { passive: true, capture: true });
        window.addEventListener('dragend', onDragEnd, { passive: true, capture: true });
        const onResize = () => { lastRenderSig = ''; schedule(); };
        const onScroll = () => { lastRenderSig = ''; schedule(); };
        window.addEventListener('resize', onResize, { passive: true });
        window.addEventListener('scroll', onScroll, { passive: true, capture: true });

        schedule();
        // Retry once shortly after mount in case React finishes animating the tiles in
        const retryTimer = setTimeout(schedule, 220);

        state.wordFixerCleanup = () => {
            stopped = true;
            isDragging = false;
            clearTimeout(retryTimer);
            if (dropTimer) { clearTimeout(dropTimer); dropTimer = 0; }
            if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
            observer.disconnect();
            if (boundContainer) {
                boundContainer.removeEventListener('pointerdown', onDragStart, true);
                boundContainer.removeEventListener('dragstart', onDragStart, true);
                boundContainer.removeEventListener('touchstart', onDragStart, true);
                boundContainer = null;
            }
            window.removeEventListener('pointerup', onDragEnd, { capture: true });
            window.removeEventListener('pointercancel', onDragEnd, { capture: true });
            window.removeEventListener('mouseup', onDragEnd, { capture: true });
            window.removeEventListener('touchend', onDragEnd, { capture: true });
            window.removeEventListener('dragend', onDragEnd, { capture: true });
            window.removeEventListener('resize', onResize);
            window.removeEventListener('scroll', onScroll, { capture: true });
            clearWordFixerVisuals();
        };
    }

    const gameHelper = {
        activeGame: 'Inactive',

        ensureBox(title) {
            let box = document.getElementById('cths-game-box');
            if (!box) {
                const ref = document.querySelector('.ct-wrap') || document.querySelector('#christmastownroot');
                if (!ref || !ref.parentNode) return null;
                box = document.createElement('div');
                box.id = 'cths-game-box';
                box.className = 'cths-game-box';
                ref.parentNode.insertBefore(box, ref);
            }
            box.innerHTML = `<div class="cths-game-header">${escapeHtml(title)} Helper</div><div class="cths-game-content"></div>`;
            requestAnimationFrame(() => box.classList.add('cths-visible'));
            return box.querySelector('.cths-game-content');
        },

        setContent(html) {
            const content = document.querySelector('#cths-game-box .cths-game-content');
            if (content) content.innerHTML = html;
        },

        start(gameName) {
            this.stop();
            this.activeGame = gameName;
            this.ensureBox(gameName);
        },

        stop() {
            if (state.typoObserver) {
                state.typoObserver.disconnect();
                state.typoObserver = null;
            }
            if (state.wordFixerCleanup) {
                state.wordFixerCleanup();
                state.wordFixerCleanup = null;
            }
            if (state.garlandCleanup) {
                state.garlandCleanup();
                state.garlandCleanup = null;
            }
            const box = document.getElementById('cths-game-box');
            if (box) box.remove();

            state.hangman.list = [];
            state.hangman.chars.clear();
            state.hangman.len = null;
            this.activeGame = 'Inactive';
        },

        solveWordFixer(jumbled) {
            if (!jumbled) return;
            const solution = WORD_FIXER_MAP.get(sortLetters(jumbled));
            if (solution) {
                this.setContent(`<span class="cths-success">${escapeHtml(solution)}</span>`);
                startWordFixerGuide(solution);
            } else {
                if (state.wordFixerCleanup) {
                    state.wordFixerCleanup();
                    state.wordFixerCleanup = null;
                }
                copyText(`CT Helper Smooth v${SCRIPT_VERSION} - Unmatched WordFixer: ${jumbled}`);
                this.setContent(`<span class="cths-error">No match for "${escapeHtml(jumbled)}" (copied to clipboard).</span>`);
            }
        },

        initHangman(lengthList) {
            state.hangman.len = lengthList;
            state.hangman.chars.clear();
            const numWords = lengthList.length;
            const totalLen = lengthList.reduce((a, b) => a + b, 0) + (numWords - 1);

            state.hangman.list = WORD_LIST.filter((w) => {
                if (w.length !== totalLen) return false;
                const parts = w.split(' ');
                if (parts.length !== numWords) return false;
                return parts.every((p, idx) => p.length === lengthList[idx]);
            }).map((w) => w.toUpperCase());

            this.renderHangman();
        },

        updateHangman(letter, positions) {
            const upper = letter.toUpperCase();
            state.hangman.chars.add(upper);
            if (!positions || positions.length === 0) {
                state.hangman.list = state.hangman.list.filter((w) => !w.includes(upper));
            } else {
                const posLen = positions.length;
                state.hangman.list = state.hangman.list.filter((w) => {
                    let countInWord = 0;
                    for (let i = 0; i < w.length; i++) {
                        if (w[i] === upper) countInWord++;
                    }
                    if (countInWord !== posLen) return false;
                    return positions.every((pos) => w[pos] === upper);
                });
            }
            this.renderHangman();
        },

        renderHangman() {
            const list = state.hangman.list;
            const freq = Object.create(null);
            for (const word of list) {
                const seen = new Set();
                for (let i = 0; i < word.length; i++) {
                    const ch = word[i];
                    if (ch === ' ' || state.hangman.chars.has(ch) || seen.has(ch)) continue;
                    seen.add(ch);
                    freq[ch] = (freq[ch] || 0) + 1;
                }
            }
            const topLetters = Object.entries(freq)
                .sort((a, b) => b[1] - a[1])
                .slice(0, 5)
                .map(([ch, cnt]) => {
                    const pct = ((cnt / (list.length || 1)) * 100).toFixed(1);
                    return `<span class="cths-chip">${ch} <small>(${pct}%)</small></span>`;
                });

            const solutionsHtml = list.length
                ? list.map((w) => `<span class="cths-word">${escapeHtml(w)}</span>`).join(', ')
                : '<span class="cths-error">No matching words left</span>';

            this.setContent(`
                <div class="cths-hm-row"><strong>Possible:</strong> ${solutionsHtml}</div>
                <div class="cths-hm-row"><strong>Best Letters:</strong> ${topLetters.join(' ') || '—'}</div>
            `);
        },

        startTypocalypse() {
            const content = document.querySelector('#cths-game-box .cths-game-content');
            if (!content) return;

            content.addEventListener('click', (e) => {
                const btn = e.target.closest('.cths-typo-btn');
                if (!btn) return;
                const phrase = btn.dataset.phrase;
                const input = document.querySelector("div[class^='game'] div[class^='board'] input");
                if (!input) return;
                const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
                if (nativeSetter) nativeSetter.call(input, phrase);
                else input.value = phrase;
                if (input._valueTracker) input._valueTracker.setValue('');
                input.dispatchEvent(new Event('input', { bubbles: true }));
                input.focus();
            });

            let lastKey = '';
            const syncBoard = () => {
                const gifts = document.querySelectorAll("div[class^='game'] div[class^='board'] div[class^='gift']");
                const phrases = [];
                for (let i = gifts.length - 1; i >= 0; i--) {
                    const txt = (gifts[i].textContent || '').replace(/\s+/g, ' ').trim();
                    if (txt) phrases.push(txt);
                }
                const key = phrases.join('|');
                if (key === lastKey) return;
                lastKey = key;
                content.innerHTML = phrases
                    .map((p) => `<button type="button" class="cths-typo-btn" data-phrase="${escapeHtml(p)}">${escapeHtml(p)}</button>`)
                    .join('');
            };

            const attachBoard = () => {
                const board = document.querySelector("div[class^='game'] div[class^='board']");
                if (!board) {
                    setTimeout(() => { if (this.activeGame === 'Typocalypse') attachBoard(); }, 200);
                    return;
                }
                syncBoard();
                state.typoObserver = new MutationObserver(syncBoard);
                state.typoObserver.observe(board, { childList: true, subtree: true });
            };
            attachBoard();
        },

        solveGarland(gridData) {
            this.setContent('<span>Solving Garland...</span>');
            try {
                const clicks = solveGarlandFast(gridData);
                if (!clicks) {
                    copyText(`CT Helper Smooth v${SCRIPT_VERSION} - Unsolvable Garland: ${JSON.stringify(gridData)}`);
                    this.setContent('<span class="cths-error">No solution found (grid copied to clipboard).</span>');
                    return;
                }
                this.applyGarlandOverlay(clicks);
                this.setContent('<span class="cths-success">Click highlighted yellow tiles until each counter clears.</span>');
            } catch (err) {
                this.setContent(`<span class="cths-error">Garland solver error: ${escapeHtml(err.message)}</span>`);
            }
        },

        applyGarlandOverlay(clicks) {
            const clickMap = new Map();
            for (const [r, c, count] of clicks) {
                clickMap.set(`${r}_${c}`, count);
            }

            const mountOnBoard = (board) => {
                const syncAttributes = () => {
                    const rows = board.querySelectorAll('div[class^="tileRow"]');
                    if (rows.length !== 5) return;
                    rows.forEach((row, r) => {
                        const cols = row.querySelectorAll('div[class^="tile"]');
                        cols.forEach((col, c) => {
                            const key = `${r}_${c}`;
                            col.dataset.cthsCell = key;
                            const rem = clickMap.get(key) || 0;
                            if (rem > 0) col.setAttribute('data-cths-garland', String(rem));
                            else col.removeAttribute('data-cths-garland');
                        });
                    });
                };

                syncAttributes();

                const onBoardClick = (e) => {
                    const tile = e.target.closest('div[data-cths-cell]');
                    if (!tile) return;
                    const key = tile.dataset.cthsCell;
                    const rem = (clickMap.get(key) || 0) - 1;
                    if (rem > 0) {
                        clickMap.set(key, rem);
                        tile.setAttribute('data-cths-garland', String(rem));
                    } else {
                        clickMap.delete(key);
                        tile.removeAttribute('data-cths-garland');
                    }
                };

                const obs = new MutationObserver(syncAttributes);
                obs.observe(board, { childList: true, subtree: true });
                board.addEventListener('click', onBoardClick);

                state.garlandCleanup = () => {
                    obs.disconnect();
                    board.removeEventListener('click', onBoardClick);
                };
            };

            const existing = document.querySelector('div[class^="ctMiniGameWrapper"] div[class^="fixedSizeBoard"]');
            if (existing && existing.querySelectorAll('div[class^="tileRow"]').length === 5) {
                mountOnBoard(existing);
            } else {
                waitForElement('div[class^="ctMiniGameWrapper"] div[class^="fixedSizeBoard"] div[class^="tileRow"]', 5000)
                    .then(() => {
                        if (this.activeGame !== 'Garland Assemble') return;
                        const board = document.querySelector('div[class^="ctMiniGameWrapper"] div[class^="fixedSizeBoard"]');
                        if (board) mountOnBoard(board);
                    })
                    .catch(() => {});
            }
        }
    };

    // =========================================================================
    // 8. LIVE COMPASS, AUTO-TRACK NEAREST & PROMPT GUIDANCE RENDERER
    // =========================================================================
    function getAutoNearestWaypoint() {
        if (state.prefs.checkbox.auto_track_nearest !== 'yes') return null;
        if (!state.lastNearbyEntries.length) return null;
        const matchKeys = state.prefs.checkbox.key_chest_matcher === 'yes';
        const eligible = matchKeys
            ? state.lastNearbyEntries.filter((e) => !/chest/i.test(e.name) || isChestUnlockable(e.name, state.keys))
            : state.lastNearbyEntries;
        if (!eligible.length) return null;
        const sorted = eligible.slice().sort((a, b) => {
            if (a.priority !== b.priority) return a.priority - b.priority;
            if (state.playerPos) {
                const da = Math.abs(a.x - state.playerPos.x) + Math.abs(a.y - state.playerPos.y);
                const db = Math.abs(b.x - state.playerPos.x) + Math.abs(b.y - state.playerPos.y);
                return da - db;
            }
            return 0;
        });
        const best = sorted[0];
        return {
            kind: 'coord',
            x: best.x,
            y: best.y,
            label: `Nearest: ${best.name} (${best.x}, ${best.y})`,
            detail: 'Auto-tracking highest priority spawned loot',
            source: 'auto'
        };
    }

    function setWaypoint(wp) {
        if (wp && wp.kind === 'coord' && wp.source !== 'prompt') {
            state.dismissedCoords.delete(`${wp.x},${wp.y}`);
        }
        state.activeWaypoint = wp;
        if (wp && wp.source === 'prompt') pushPromptLog(wp);
        renderGuidanceUI();
    }

    function clearWaypoint(recordDismiss = false) {
        const prev = state.activeWaypoint;
        if (recordDismiss && prev) {
            if (prev.detail) state.dismissedPromptTexts.add(String(prev.detail).replace(/\s+/g, ' ').trim());
            if (prev.kind === 'coord' && prev.source === 'prompt' && prev.x !== undefined && prev.y !== undefined) {
                state.dismissedCoords.add(`${prev.x},${prev.y}`);
            }
        }
        state.activeWaypoint = null;
        renderGuidanceUI();
    }

    function evaluatePromptText(text) {
        if (state.prefs.checkbox.prompt_navigator !== 'yes') return;
        const clean = String(text || '').replace(/\s+/g, ' ').trim();
        if (!clean || clean === state.lastPromptText) return;
        state.lastPromptText = clean;
        if (state.dismissedPromptTexts.has(clean)) return;

        const parsed = parsePromptGuidance(clean, state.lastMoveVec);
        if (parsed) {
            if (parsed.kind === 'coord' && state.dismissedCoords.has(`${parsed.x},${parsed.y}`)) return;
            // Keep an active coordinate waypoint locked until arrived or replaced by another coordinate
            if (state.activeWaypoint && state.activeWaypoint.kind === 'coord' && parsed.kind !== 'coord') {
                pushPromptLog(parsed);
                return;
            }
            setWaypoint(parsed);
        }
    }

    function renderGuidanceUI() {
        const banner = document.getElementById('cths-guidance-banner');
        const compass = document.getElementById('cths-map-compass');
        const enabled = state.prefs.checkbox.prompt_navigator === 'yes';
        const wp = state.activeWaypoint || getAutoNearestWaypoint();

        const autoPills = enabled ? scanAutoNavPills() : [];
        if (!enabled || (!wp && !autoPills.length)) {
            if (banner) banner.classList.remove('cths-open');
            if (compass) compass.classList.remove('cths-open');
            scheduleOverlays(null, null);
            return;
        }

        let angle = (wp && typeof wp.angle === 'number') ? wp.angle : null;
        let titleText = wp ? wp.label : '';
        let compassLabel = (wp && wp.compass) || '';
        let routeSummary = '';
        let activePath = null;
        let activePathMeta = null;

        if (wp && wp.kind === 'coord' && state.playerPos) {
            const b = calcBearing(state.playerPos.x, state.playerPos.y, wp.x, wp.y);
            if (b.manhattan <= 1) {
                titleText = `Arrived at (${wp.x}, ${wp.y})!`;
                compassLabel = 'HERE';
                angle = null;
                if (state.activeWaypoint === wp && wp.source !== 'auto') {
                    setTimeout(() => {
                        if (state.activeWaypoint === wp) clearWaypoint();
                    }, 3500);
                }
            } else {
                const route = findWalkableStepBFS(state.playerPos.x, state.playerPos.y, wp.x, wp.y);
                if (route) {
                    angle = route.angle;
                    activePath = route.path;
                    activePathMeta = { isPartial: route.isPartial, targetX: wp.x, targetY: wp.y };
                    if (route.isPartial) {
                        const last = route.path[route.path.length - 1];
                        const rem = calcBearing(last.x, last.y, wp.x, wp.y);
                        const remLegs = [];
                        if (rem.dy !== 0) remLegs.push(`${rem.dy > 0 ? 'N' : 'S'} ${Math.abs(rem.dy)}`);
                        if (rem.dx !== 0) remLegs.push(`${rem.dx > 0 ? 'E' : 'W'} ${Math.abs(rem.dx)}`);
                        routeSummary = `${route.summary} → then ${remLegs.join(' ')} (${rem.manhattan}t left)`;
                        compassLabel = `${route.compass} · ${b.manhattan}t`;
                        titleText = `${wp.label} · ${routeSummary}`;
                    } else {
                        routeSummary = route.summary;
                        compassLabel = `${route.compass} · ${route.path.length - 1}t`;
                        titleText = `${wp.label} · ${route.summary}`;
                    }
                } else {
                    angle = b.angle;
                    activePathMeta = { isPartial: true, targetX: wp.x, targetY: wp.y };
                    compassLabel = `${b.compass} · ${b.manhattan}t`;
                    const legsFallback = [];
                    if (b.dy !== 0) legsFallback.push(`${b.dy > 0 ? 'N' : 'S'} ${Math.abs(b.dy)}`);
                    if (b.dx !== 0) legsFallback.push(`${b.dx > 0 ? 'E' : 'W'} ${Math.abs(b.dx)}`);
                    titleText = `${wp.label} · ${legsFallback.join(' → ')}`;
                }
            }
        } else if (wp && wp.angle !== null && state.playerPos) {
            const dirGoal = findDirectionalGoal(state.playerPos.x, state.playerPos.y, wp.angle);
            const route = dirGoal ? findWalkableStepBFS(state.playerPos.x, state.playerPos.y, dirGoal.x, dirGoal.y) : null;
            if (route) {
                angle = route.angle;
                activePath = route.path;
                activePathMeta = dirGoal.isRealTarget
                    ? { isPartial: route.isPartial, targetX: dirGoal.x, targetY: dirGoal.y }
                    : { isDirectionRay: true };
                routeSummary = route.summary;
                compassLabel = `${route.compass} ${route.detoured ? '↻' : ''}`.trim();
                titleText = dirGoal.isRealTarget ? route.summary : `Head ${route.compass}`;
            }
        }

        scheduleOverlays(activePath, activePathMeta);

        if (banner) {
            const kind = wp ? wp.kind : 'hint';
            const icon = kind === 'warn' ? '⚠️' : kind === 'hint' ? '💡' : '🧭';
            banner.dataset.kind = kind;
            const hasPois = wp && Array.isArray(wp.pois) && wp.pois.length > 0;
            const autoChipsHtml = autoPills.map((ap) => `<button type="button" class="cths-poi-chip cths-auto-chip" data-ax="${ap.x}" data-ay="${ap.y}" data-alabel="${escapeHtml(ap.label)}" data-poi-kind="${ap.kind}">${escapeHtml(ap.icon)} ${escapeHtml(ap.label)} · ${escapeHtml(ap.dirText)}</button>`).join('');
            const contentHtml = `<div class="cths-poi-chips" id="cths-poi-chips">${
                routeSummary ? `<span class="cths-poi-chip cths-detour-chip">🧭 ${escapeHtml(routeSummary)}</span>` : ''
            }${
                hasPois
                    ? wp.pois.map((p, idx) => `<button type="button" class="cths-poi-chip ${idx === (wp.selectedPoiIdx ?? 0) ? 'active' : ''}" data-poi-kind="${p.guarded ? 'guarded' : p.kind}" data-poi-idx="${idx}">${escapeHtml(p.icon)} ${escapeHtml(p.label)} · ${escapeHtml(p.dirText)}</button>`).join('')
                    : (titleText ? `<span class="cths-guide-title">${escapeHtml(titleText)}</span>` : '')
            }${autoChipsHtml}</div>`;
            banner.innerHTML = `
                <div class="cths-guide-left">
                    ${angle !== null
                        ? `<span class="cths-guide-arrow" style="transform: rotate(${angle.toFixed(1)}deg)">▲</span>`
                        : `<span class="cths-guide-icon">${icon}</span>`
                    }
                    <div class="cths-guide-text">${contentHtml}</div>
                </div>
                ${wp && wp.source !== 'auto' ? '<button type="button" class="cths-guide-close" title="Dismiss guidance">✕</button>' : ''}
            `;
            banner.classList.add('cths-open');
        }

        if (compass) {
            if (angle !== null) {
                const arrowEl = compass.querySelector('.cths-compass-arrow');
                const txtEl = compass.querySelector('.cths-compass-text');
                if (arrowEl) arrowEl.style.transform = `rotate(${angle.toFixed(1)}deg)`;
                if (txtEl) txtEl.textContent = compassLabel || 'GO';
                compass.dataset.kind = wp.kind;
                compass.classList.add('cths-open');
            } else {
                compass.classList.remove('cths-open');
            }
        }
    }

    function ensureMapCompass() {
        if (document.getElementById('cths-map-compass')) return;
        const mapHost = document.querySelector('#christmastownroot .user-map-container')
            || document.getElementById('map');
        if (!mapHost) return;
        const el = document.createElement('div');
        el.id = 'cths-map-compass';
        el.className = 'cths-map-compass';
        el.innerHTML = `<div class="cths-compass-arrow">▲</div><div class="cths-compass-text"></div>`;
        mapHost.appendChild(el);
    }

    // =========================================================================
    // 9. TARGETED FETCH + XHR INTERCEPTOR (Installed at document-start!)
    // =========================================================================
    function processCTPayload(url, data, reqBody) {
        if (!data || typeof data !== 'object') return;
        const isMoveOrInit = url.includes('q=move') || url.includes('q=initMap');
        const isMiniGame = url.includes('q=miniGameAction');
        const isOpenChest = url.includes('q=openChest');

        if (isMoveOrInit) {
            if (gameHelper.activeGame !== 'Inactive') gameHelper.stop();
            if (!state.hudReady) {
                state.bufferedMapData = data.mapData || data;
            } else {
                handleMapData(data.mapData || data);
            }
        } else if (isMiniGame) {
            handleMiniGameData(data, reqBody);
        } else if (isOpenChest) {
            handleOpenChestPayload(url, data, reqBody);
            if (data.status === 'success' && Array.isArray(data.prizes)) {
                const bodyStr = typeof reqBody === 'string' ? reqBody : '';
                const isCombo = /combo|combination/i.test(url + bodyStr + (data.message || ''));
                const items = mapPrizesToLoot(data.prizes);
                if (items.length) {
                    recordLootDrop(isCombo ? '🔐 Combo Chest' : '🧰 Chest', items);
                }
            }
            if (Array.isArray(data.inventory)) {
                syncKeysFromInventory(data.inventory);
                highlightItems();
            } else if (syncKeysFromDom()) {
                highlightItems();
            }
        }
    }

    if (typeof rootWin.fetch === 'function' && !rootWin.__cthsFetchHooked) {
        rootWin.__cthsFetchHooked = true;
        const originalFetch = rootWin.fetch.bind(rootWin);
        rootWin.fetch = async (input, init) => {
            const res = await originalFetch(input, init);
            const url = typeof input === 'string' ? input : (input && input.url) || '';
            if (!url.includes('christmas_town.php')) return res;
            if (!url.includes('q=move') && !url.includes('q=initMap') && !url.includes('q=miniGameAction') && !url.includes('q=openChest')) {
                return res;
            }
            res.clone().json().then((data) => {
                processCTPayload(url, data, init?.body);
            }).catch(() => {});
            return res;
        };
    }

    // XHR fallback interceptor (covers TornPDA WebView or non-fetch endpoints)
    if (typeof rootWin.XMLHttpRequest === 'function' && !rootWin.__cthsXhrHooked) {
        rootWin.__cthsXhrHooked = true;
        const origOpen = rootWin.XMLHttpRequest.prototype.open;
        const origSend = rootWin.XMLHttpRequest.prototype.send;
        rootWin.XMLHttpRequest.prototype.open = function (method, url) {
            this.__cthsUrl = typeof url === 'string' ? url : String(url || '');
            return origOpen.apply(this, arguments);
        };
        rootWin.XMLHttpRequest.prototype.send = function (body) {
            const u = this.__cthsUrl || '';
            if (u.includes('christmas_town.php') && (u.includes('q=move') || u.includes('q=initMap') || u.includes('q=miniGameAction') || u.includes('q=openChest'))) {
                this.addEventListener('load', () => {
                    try {
                        if (this.status >= 200 && this.status < 300 && this.responseText) {
                            processCTPayload(u, JSON.parse(this.responseText), body);
                        }
                    } catch (_) {}
                }, { once: true });
            }
            return origSend.apply(this, arguments);
        };
    }

    function handleMapData(mapData) {
        if (!mapData || typeof mapData !== 'object') return;

        // 0. Live player position tracking, bump-learning & teleport snap detection
        const pos = mapData.position || mapData.user?.position;
        if (pos && pos.x !== undefined && pos.y !== undefined) {
            const nx = Number(pos.x);
            const ny = Number(pos.y);
            if (!Number.isNaN(nx) && !Number.isNaN(ny)) {
                if (state.playerPos) {
                    const dx = nx - state.playerPos.x;
                    const dy = ny - state.playerPos.y;
                    const jump = Math.hypot(dx, dy);
                    if (jump === 0 && state.lastMoveAttempt && (Date.now() - state.lastMoveAttempt.ts < 1800)) {
                        const bx = state.lastMoveAttempt.fromX + state.lastMoveAttempt.dx;
                        const by = state.lastMoveAttempt.fromY + state.lastMoveAttempt.dy;
                        const bk = `${bx},${by}`;
                        state.blockedTiles.add(bk);
                        state.bumpBlockedTiles.add(bk);
                    } else if (jump > 0 && jump <= 3) {
                        state.lastMoveVec = { dx, dy };
                    } else if (jump > 3) {
                        state.guardSightTiles.clear();
                        state.guardPositions = [];
                        state.mapPois = [];
                        if (jump > 20) {
                            state.hasExplicitTileGrid = false;
                            state.blockedTiles.clear();
                            state.bumpBlockedTiles.clear();
                            state.walkableTiles.clear();
                            state.confirmedWalkableTiles.clear();
                            state.roadTiles.clear();
                            state.hazardTiles.clear();
                            state.doorTiles.clear();
                            state.visitedTiles.clear();
                            state.activeWaypoint = null;
                            state.activePath = null;
                            state.activePathMeta = null;
                            state.lastPromptText = '';
                            state.lastNearbyEntries = [];
                            state.dismissedPromptTexts.clear();
                            state.dismissedCoords.clear();
                            clearTileMemoryDOM();
                        }
                        scheduleOverlays(null);
                        document.documentElement.classList.add('cths-snap-frame');
                        requestAnimationFrame(() => {
                            requestAnimationFrame(() => document.documentElement.classList.remove('cths-snap-frame'));
                        });
                    }
                }
                state.playerPos = { x: nx, y: ny };
                const pk = `${nx},${ny}`;
                state.visitedTiles.add(pk);
                state.confirmedWalkableTiles.add(pk);
                state.blockedTiles.delete(pk);
                state.bumpBlockedTiles.delete(pk);
                recordAtlasVisited(getCurrentMapName(), nx, ny);
                startObjectsObserver();
                ingestMapGridData(mapData);
                renderLootRangeOverlay();
                renderGuidanceUI();
            }
        }

        // 1. Parse prompt messages from trigger / cellEvent
        const promptCandidates = [
            mapData.trigger?.message,
            mapData.cellEvent?.message,
            mapData.cellEvent?.text,
            mapData.message
        ].filter(Boolean);
        if (promptCandidates.length) {
            evaluatePromptText(promptCandidates.join(' '));
        }

        // 2. Nearby items & chests (clickable + supports Auto-Track Nearest)
        if (Array.isArray(mapData.items)) {
            if (mapData.items.length > 0) {
                state.hadNearbyItems = true;
                const nearbyItems = [];
                const nearbyChests = [];
                const tracked = [];
                for (const item of mapData.items) {
                    const info = parseItemInfo(item.image?.url || '');
                    const ix = Number(item.position?.x);
                    const iy = Number(item.position?.y);
                    const entry = [info.name, item.position?.x, item.position?.y, info.index];
                    if (info.type === 'chests' || info.type === 'combo_chest') nearbyChests.push(entry);
                    else nearbyItems.push(entry);
                    if (!Number.isNaN(ix) && !Number.isNaN(iy)) {
                        tracked.push({ name: info.name, x: ix, y: iy, priority: info.index });
                        recordAtlasLootSpot(getCurrentMapName(), atlasKindFromItemInfo(info), info.name, ix, iy, false);
                    }
                }
                state.lastNearbyEntries = tracked;
                recordWaveEvent(tracked);
                const sortedChests = state.prefs.checkbox.key_chest_matcher === 'yes'
                    ? sortChestsByUnlockable(nearbyChests, state.keys)
                    : nearbyChests.slice().sort((a, b) => a[3] - b[3]);
                renderNearbyList('.cths-nearby-items .cths-list', nearbyItems);
                renderNearbyList('.cths-nearby-chests .cths-list', sortedChests, true);
                playItemAlert();
                renderGuidanceUI();
            } else if (state.hadNearbyItems) {
                state.hadNearbyItems = false;
                state.lastNearbyEntries = [];
                renderNearbyList('.cths-nearby-items .cths-list', []);
                renderNearbyList('.cths-nearby-chests .cths-list', []);
                renderGuidanceUI();
            }
        }

        // 3. Ornament spawn/speed bonuses & Key inventory detection
        if (Array.isArray(mapData.inventory) && mapData.inventory.length > 0) {
            let spawn = 0;
            let speed = 0;
            for (const inv of mapData.inventory) {
                if (inv.category === 'ornaments') {
                    if (inv.modifierType === 'itemSpawn') spawn += inv.modifier;
                    else if (inv.modifierType === 'speed') speed += inv.modifier;
                }
            }
            state.spawnRate = spawn;
            state.speedRate = speed;
            syncKeysFromInventory(mapData.inventory);
            updateRateBonusesUI();
        } else {
            syncKeysFromDom();
        }

        // 3b. Daily checklist auto-detection from cellEvent / trigger
        const evtText = `${mapData.cellEvent?.name || ''} ${mapData.cellEvent?.message || ''} ${mapData.cellEvent?.text || ''} ${mapData.trigger?.message || ''}`.toLowerCase();
        if (/\bsanta\b/.test(evtText) && mapData.cellEvent) markDailyDone('santa');
        if (/\brudolph\b/.test(evtText)) markDailyDone('rudolph');
        if (/spin the wheel/.test(evtText)) markDailyDone('wheel');
        if (/pick your present|present pick/.test(evtText)) markDailyDone('present');

        // 4. Loot recording (Gifts, Cell Events, NPCs)
        if (mapData.trigger?.item) {
            const trigMsg = String(mapData.trigger.message || '');
            const imgUrl = mapData.trigger.item.image?.url || '';
            const hasItemData = Boolean(imgUrl || mapData.trigger.item.name);
            if (/\b(?:find|found|picked up|received|got|given)\b/i.test(trigMsg) || hasItemData) {
                const match = imgUrl.match(/\/images\/items\/(\d+)\//);
                const nameMatch = trigMsg.match(/\b(?:you find|found|picked up|received|got|given)\s+(?:an?|the|\d+x?)\s+([^.!?\n]+)/i);
                const name = nameMatch ? nameMatch[1].trim() : (mapData.trigger.item.name || '');
                recordLootDrop('🎁 Gift', [{ id: match ? match[1] : '', name, qty: 1, imgUrl }], `gift|${trigMsg || imgUrl || name}`);
            }
        }
        if (Array.isArray(mapData.cellEvent?.prizes)) {
            const npcItems = mapPrizesToLoot(mapData.cellEvent.prizes);
            if (npcItems.length) recordLootDrop('🎅 NPC', npcItems);
        }

        // 5. Refresh highlights on next animation frame
        if (!state.itemObserver) startItemObserver();
        scheduleHighlight();
    }

    function handleMiniGameData(data, rawBody) {
        if (Array.isArray(data.prizes)) {
            const mgItems = mapPrizesToLoot(data.prizes);
            if (mgItems.length) recordLootDrop('🎮 Minigame', mgItems);
        }
        // Daily checklist auto-tracking for wheel, present pick, and completed minigames
        const finished = Boolean(data.finished || (Array.isArray(data.prizes) && data.prizes.length > 0) || (data.message && /congratulations/i.test(data.message)));
        if (finished) {
            const sig = `${getTctDateKey()}|${gameHelper.activeGame}|${data.message || ''}|${(data.prizes || []).map((p) => p.id || p.name).join(',')}`;
            if (!state.dailyFinishedSigs.has(sig)) {
                state.dailyFinishedSigs.add(sig);
                const gameNameLow = `${gameHelper.activeGame || ''} ${typeof rawBody === 'string' ? rawBody : JSON.stringify(rawBody || '')}`.toLowerCase();
                if (/wheel/.test(gameNameLow)) markDailyDone('wheel');
                else if (/present/.test(gameNameLow)) markDailyDone('present');
                else markDailyDone('minigames');
            }
        }

        let body = null;
        if (rawBody) {
            try { body = typeof rawBody === 'string' ? JSON.parse(rawBody) : rawBody; } catch (_) {}
        }

        if (body && body.action === 'start' && body.gameType) {
            const gt = body.gameType;
            if (gt === 'gameWordFixer' && state.prefs.checkbox.word_fixer === 'yes') {
                gameHelper.start('Word Fixer');
                gameHelper.solveWordFixer(data.progress?.word);
            } else if (gt === 'gameHangman' && state.prefs.checkbox.hangman === 'yes') {
                gameHelper.start('Hangman');
                if (Array.isArray(data.progress?.words)) gameHelper.initHangman(data.progress.words);
            } else if (gt === 'gameTypocalypse' && state.prefs.checkbox.typoGame === 'yes') {
                gameHelper.start('Typocalypse');
                gameHelper.startTypocalypse();
            } else if (gt === 'gameGarlandAssemble' && state.prefs.checkbox.garland === 'yes') {
                gameHelper.start('Garland Assemble');
                gameHelper.solveGarland(data);
            }
            return;
        }

        if (gameHelper.activeGame === 'Word Fixer') {
            if (data.finished) gameHelper.stop();
            else if (data.progress?.word) gameHelper.solveWordFixer(data.progress.word);
        } else if (gameHelper.activeGame === 'Hangman') {
            if (data.mistakes === 6 || (data.message && data.message.startsWith('Congratulations'))) {
                gameHelper.stop();
            } else if (body?.result?.character) {
                gameHelper.updateHangman(body.result.character, data.positions || []);
            }
        }
    }

    function renderNearbyList(selector, entries, isChestList = false) {
        const el = document.querySelector(selector);
        if (!el) return;
        const col = el.closest('.cths-nearby-col');
        const matchKeys = isChestList && state.prefs.checkbox.key_chest_matcher === 'yes';
        if (!entries.length) {
            el.innerHTML = '';
            if (col) col.classList.remove('cths-has-items');
        } else {
            el.innerHTML = entries
                .map(([name, x, y]) => {
                    let distBadge = '';
                    if (state.playerPos && x !== undefined && y !== undefined) {
                        const b = calcBearing(state.playerPos.x, state.playerPos.y, Number(x), Number(y));
                        distBadge = ` <em>${b.compass} ${b.manhattan}t</em>`;
                    }
                    let keyBadge = '';
                    let lockedCls = '';
                    if (matchKeys) {
                        if (isChestUnlockable(name, state.keys)) {
                            keyBadge = ' <span class="cths-key-ready">🔑 Ready</span>';
                        } else {
                            keyBadge = ' <span class="cths-key-locked">🔒 No Key</span>';
                            lockedCls = ' cths-row-locked';
                        }
                    }
                    return `<button type="button" class="cths-nearby-row${lockedCls}" data-wx="${escapeHtml(x)}" data-wy="${escapeHtml(y)}" data-wname="${escapeHtml(name)}" title="Click to point compass here">${escapeHtml(name)} <span>(${x}, ${y})</span>${distBadge}${keyBadge}</button>`;
                })
                .join('');
            if (col) col.classList.add('cths-has-items');
        }
        const hudBody = el.closest('.cths-hud-body');
        if (hudBody) {
            const hasAny = Boolean(hudBody.querySelector('.cths-nearby-row'));
            hudBody.classList.toggle('cths-has-nearby', hasAny);
        }
    }

    function updateRateBonusesUI() {
        document.querySelectorAll('.cths-rate-bonus').forEach((el) => {
            el.textContent = `Spawn +${state.spawnRate}% · Speed +${state.speedRate}%`;
        });
    }

    // =========================================================================
    // 10. TOGGLE STATE, EXTENDED VIEW & SCOPED STATUS / PROMPT WATCHER
    // =========================================================================
    const TOGGLE_KEYS = {
        toggleEx: 'wb_ct_ex_on',
        toggleFog: 'wb_ct_ex_fog',
        toggleJoystick: 'wb_ct_joystick',
        toggleChest: 'wb_ct_chest'
    };

    const isToggleOn = (key) => localStorage.getItem(key) === 'true';

    function ensureMapFogAndCompass() {
        const mapHost = document.querySelector('#christmastownroot .map-overview')
            || document.querySelector('#christmastownroot .user-map-container')
            || document.getElementById('map');
        if (!mapHost) return;
        if (getComputedStyle(mapHost).position === 'static') {
            mapHost.style.position = 'relative';
        }
        if (!mapHost.querySelector('.wb_fog')) {
            mapHost.insertAdjacentHTML(
                'afterbegin',
                '<div class="wb_fog left"></div><div class="wb_fog right"></div><div class="wb_fog top"></div><div class="wb_fog bottom"></div>'
            );
        }
        ensureGraphicsOverlays(mapHost);
        ensureMapCompass();
    }

    function ensureGraphicsOverlays(mapHost) {
        if (!mapHost) return;
        const isItemsRoute = window.location.href.includes('page=ctitemsFound');
        const nightOn = state.prefs.checkbox.gfx_night_mode === 'yes' && !isItemsRoute;
        const snowOn = state.prefs.checkbox.gfx_snowfall === 'yes' && !isItemsRoute;

        let nightEl = document.getElementById('cths-night-overlay');
        if (nightOn) {
            if (!nightEl || nightEl.parentElement !== mapHost) {
                if (nightEl) nightEl.remove();
                nightEl = document.createElement('div');
                nightEl.id = 'cths-night-overlay';
                nightEl.className = 'cths-night-overlay';
                nightEl.setAttribute('aria-hidden', 'true');
                mapHost.appendChild(nightEl);
            }
        } else if (nightEl) {
            nightEl.remove();
        }

        let snowEl = document.getElementById('cths-snow-overlay');
        if (snowOn) {
            if (!snowEl || snowEl.parentElement !== mapHost) {
                if (snowEl) snowEl.remove();
                snowEl = document.createElement('div');
                snowEl.id = 'cths-snow-overlay';
                snowEl.className = 'cths-snow-overlay';
                snowEl.setAttribute('aria-hidden', 'true');
                const flakes = [];
                for (let i = 0; i < 20; i++) {
                    const left = ((i * 5.2 + (i % 3) * 1.4) % 98).toFixed(1);
                    const size = (2.2 + (i % 4) * 1.05).toFixed(1);
                    const dur = (6.5 + (i % 5) * 1.7 + (i % 2) * 0.6).toFixed(1);
                    const delay = (-(i * 0.63)).toFixed(2);
                    const drift = (i % 2 === 0 ? 1 : -1) * (8 + (i % 4) * 5);
                    const op = (0.45 + (i % 4) * 0.12).toFixed(2);
                    flakes.push(
                        `<span class="cths-flake" style="left:${left}%;width:${size}px;height:${size}px;opacity:${op};--cths-drift:${drift}px;animation-duration:${dur}s;animation-delay:${delay}s;"></span>`
                    );
                }
                snowEl.innerHTML = flakes.join('');
                mapHost.appendChild(snowEl);
            }
        } else if (snowEl) {
            snowEl.remove();
        }
    }

    function tagLayoutColumns() {
        const root = document.getElementById('christmastownroot');
        if (!root) return;
        const mapEl = root.querySelector('.user-map-container') || document.getElementById('map');
        const promptEl = root.querySelector('.status-area-container')
            || root.querySelector('.status-area')
            || root.querySelector('[class*="statusArea"]');
        if (!mapEl || !promptEl) return;

        // Walk up to find the direct shared parent container holding map column & prompt column
        const ancestors = new Set();
        let cur = mapEl.parentElement;
        while (cur && cur !== document.body) {
            ancestors.add(cur);
            cur = cur.parentElement;
        }
        let shared = promptEl.parentElement;
        while (shared && shared !== document.body && !ancestors.has(shared)) {
            shared = shared.parentElement;
        }
        if (!shared || shared === document.body) return;

        let mapCol = mapEl;
        while (mapCol.parentElement && mapCol.parentElement !== shared) mapCol = mapCol.parentElement;
        let promptCol = promptEl;
        while (promptCol.parentElement && promptCol.parentElement !== shared) promptCol = promptCol.parentElement;

        if (mapCol === promptCol) return;
        shared.classList.add('cths-layout-parent');
        mapCol.classList.add('cths-map-col');
        promptCol.classList.add('cths-prompt-col');
    }

    function ensureCompactPill() {
        tagLayoutColumns();
        const statusEl = document.querySelector('#christmastownroot .status-area-container')
            || document.querySelector('#christmastownroot .status-area')
            || document.querySelector('#christmastownroot [class*="statusArea"]');
        if (!statusEl) return;
        if (getComputedStyle(statusEl).position === 'static') {
            statusEl.style.position = 'relative';
        }
        let pill = document.getElementById('cths-compact-pill');
        if (!pill) {
            pill = document.createElement('button');
            pill.id = 'cths-compact-pill';
            pill.type = 'button';
            pill.className = 'cths-compact-pill';
            pill.addEventListener('click', (e) => {
                e.stopPropagation();
                state.promptExpandedOverride = !state.promptExpandedOverride;
                applyUIState();
            });
            statusEl.appendChild(pill);
        } else if (pill.parentNode !== statusEl) {
            statusEl.appendChild(pill);
        }
        const showPill = state.prefs.checkbox.compact_prompt === 'yes' && !state.inInteractiveStatus;
        pill.style.display = showPill ? 'inline-flex' : 'none';
        pill.textContent = state.promptExpandedOverride ? 'Compact ▴' : 'Expand ▾';
    }

    function applyUIState() {
        const wrap = document.querySelector('.content-wrapper');
        const exOn = isToggleOn('wb_ct_ex_on');
        const fogOn = isToggleOn('wb_ct_ex_fog');
        const joyOn = isToggleOn('wb_ct_joystick');
        const chestOn = isToggleOn('wb_ct_chest');
        const smoothOn = state.prefs.checkbox.smooth_transitions === 'yes';
        const navOn = state.prefs.checkbox.prompt_navigator === 'yes';
        const autoTrackOn = state.prefs.checkbox.auto_track_nearest === 'yes';
        const compactOn = state.prefs.checkbox.compact_prompt === 'yes';
        const isItemsRoute = window.location.href.includes('page=ctitemsFound');
        const shouldCompact = compactOn && !state.promptExpandedOverride && !state.inInteractiveStatus && !isItemsRoute;

        const rootEl = document.documentElement;
        rootEl.classList.toggle('cths-smooth-on', smoothOn);
        rootEl.classList.toggle('cths-compact-prompt', shouldCompact);
        rootEl.classList.toggle('cths-fog-on', fogOn && !isItemsRoute);
        rootEl.classList.toggle('cths-gfx-color-boost', state.prefs.checkbox.gfx_color_boost === 'yes' && !isItemsRoute);
        rootEl.classList.toggle('cths-gfx-night-mode', state.prefs.checkbox.gfx_night_mode === 'yes' && !isItemsRoute);
        rootEl.classList.toggle('cths-gfx-snowfall', state.prefs.checkbox.gfx_snowfall === 'yes' && !isItemsRoute);
        rootEl.classList.toggle('cths-gfx-modern-ui', state.prefs.checkbox.gfx_modern_ui === 'yes' && !isItemsRoute);
        rootEl.classList.toggle('cths-gfx-player-halo', state.prefs.checkbox.gfx_player_halo === 'yes' && !isItemsRoute);
        rootEl.style.setProperty('--cths-item-scale', String(state.prefs.itemScale || '2'));

        if (wrap) {
            wrap.classList.toggle('wb-extended', exOn);
            wrap.classList.toggle('wb-extended-fog', fogOn);
        }

        const joyEl = document.getElementById('cths-joystick');
        if (joyEl) {
            const unlocked = state.prefs.checkbox.joystick_unlocked === 'yes';
            if (unlocked && !joyOn) {
                localStorage.setItem('wb_ct_joystick', 'true');
            }
            const showJoy = (joyOn || unlocked) && !isItemsRoute;
            joyEl.style.display = '';
            joyEl.classList.toggle('cths-open', showJoy);
            joyEl.classList.toggle('cths-joy-unlocked', unlocked);
            if (typeof applyJoystickPosition === 'function') applyJoystickPosition(joyEl);
        }

        const chestEl = document.getElementById('cths-chest-panel');
        if (chestEl) {
            chestEl.style.display = '';
            if (chestOn && !isItemsRoute) {
                const rect = chestEl.getBoundingClientRect();
                if (rect.right < 40 || rect.left > window.innerWidth - 40 || rect.top > window.innerHeight - 40 || rect.bottom < 20) {
                    chestEl.style.setProperty('--drag-x', '0px');
                    chestEl.style.setProperty('--drag-y', '0px');
                    if (state.chestPanelApi && state.chestPanelApi.resetDrag) state.chestPanelApi.resetDrag();
                }
            }
            chestEl.classList.toggle('cths-open', chestOn && !isItemsRoute);
        }

        ensureMapFogAndCompass();
        ensureCompactPill();
        updateLootWavePill(false);
        renderDailyChecklistUI();
        scheduleOverlays(state.activePath);

        const setBtnActive = (id, active) => {
            const b = document.getElementById(id);
            if (b) b.classList.toggle('cths-btn-active', active);
        };
        setBtnActive('toggleSmooth', smoothOn);
        setBtnActive('toggleNav', navOn);
        setBtnActive('toggleCompactPrompt', compactOn);
        setBtnActive('toggleAutoTrack', autoTrackOn);
        setBtnActive('toggleEx', exOn);
        setBtnActive('toggleFog', fogOn);
        setBtnActive('toggleJoystick', joyOn);
        setBtnActive('toggleChest', chestOn);

        renderGuidanceUI();
    }

    function setMiniGameAutoMinimize(minimize) {
        const snapshotKey = 'wb_ct_helper_snapshot';
        if (minimize) {
            if (localStorage.getItem(snapshotKey)) return;
            const snap = {};
            for (const key of Object.values(TOGGLE_KEYS)) {
                snap[key] = localStorage.getItem(key);
                localStorage.setItem(key, 'false');
            }
            localStorage.setItem(snapshotKey, JSON.stringify(snap));
        } else {
            const raw = localStorage.getItem(snapshotKey);
            if (!raw) return;
            try {
                const snap = JSON.parse(raw);
                for (const [k, v] of Object.entries(snap)) {
                    if (v !== null) localStorage.setItem(k, v);
                }
            } catch (_) {}
            localStorage.removeItem(snapshotKey);
        }
        applyUIState();
    }

    function extractBelowMapPrompt(ctRoot) {
        const selectors = [
            '.status-area-container .text-wrapper p',
            '.status-area-container p',
            '.status-area-container [class*="message"]',
            '.status-area p',
            '.status-area [class*="message"]',
            '.status-area [class*="text"]',
            '.status-area [class*="content"]',
            '[class*="statusArea"] p',
            '[class*="status-area"] p',
            '[class*="messageWrapper"] p',
            '[class*="npcMessage"] p',
            '[class*="eventMessage"] p',
            '[class*="santaMessageWrapper"] p',
            '[class*="cellEvent"] p',
            '[class*="dialog"] p'
        ];
        const parts = [];
        const seen = new Set();
        for (const sel of selectors) {
            const nodes = ctRoot.querySelectorAll(sel);
            for (let i = 0; i < nodes.length; i++) {
                const t = (nodes[i].textContent || '').replace(/\s+/g, ' ').trim();
                if (t && t.length >= 4 && !seen.has(t)) {
                    seen.add(t);
                    parts.push(t);
                }
            }
        }
        return parts.join(' ');
    }

    function startStatusObserver(ctRoot) {
        if (state.statusObserver) state.statusObserver.disconnect();
        let lastTitle = '';

        const checkStatus = () => {
            state.statusRaf = 0;

            const statusTitle = ctRoot.querySelector('.status-title');
            let inMiniGame = false;
            if (statusTitle) {
                const clean = (statusTitle.textContent || '').trim().toLowerCase().replace(/\s+/g, ' ');
                if (clean) {
                    inMiniGame = MINI_GAMES.some((g) => g !== 'status area' && clean.includes(g));
                    if (clean !== lastTitle) {
                        lastTitle = clean;
                        if (inMiniGame) {
                            if (isToggleOn('wb_ct_ex_on') || isToggleOn('wb_ct_joystick')) {
                                setMiniGameAutoMinimize(true);
                            }
                        } else if (localStorage.getItem('wb_ct_helper_snapshot')) {
                            setMiniGameAutoMinimize(false);
                        }
                    }
                }
            }

            // Detect interactive controls inside the status area (auto-expand Compact Prompt Mode)
            const statusArea = ctRoot.querySelector('.status-area-container')
                || ctRoot.querySelector('.status-area')
                || ctRoot.querySelector('[class*="statusArea"]');
            const hasInteractiveCtrl = statusArea
                ? Boolean(statusArea.querySelector('input, select, textarea, form, button:not(#cths-compact-pill)'))
                : false;
            const hasSantaDialog = Boolean(ctRoot.querySelector('[class*="santaMessageWrapper"]'));
            const nextInteractive = inMiniGame || hasInteractiveCtrl || hasSantaDialog;
            if (nextInteractive !== state.inInteractiveStatus) {
                state.inInteractiveStatus = nextInteractive;
                applyUIState();
            } else {
                ensureMapFogAndCompass();
                ensureCompactPill();
            }

            const promptText = extractBelowMapPrompt(ctRoot);
            if (promptText) {
                evaluatePromptText(promptText);
                if (/\brudolph\b/i.test(promptText) && statusArea && statusArea.querySelector('p')) {
                    markDailyDone('rudolph');
                }
            }
            if (hasSantaDialog) markDailyDone('santa');
            if (statusArea && statusArea !== state.comboObservedEl) startComboChestDomObserver(statusArea);

            const santaMsg = ctRoot.querySelector('[class*="santaMessageWrapper"] p.paragraph');
            if (santaMsg && isToggleOn('wb_ct_ex_on') && (santaMsg.textContent || '').includes('There are no more presents for you today')) {
                const today = new Date().toLocaleDateString('en-GB', { timeZone: 'Europe/London' });
                if (localStorage.getItem('santaLastFixedDate') !== today) {
                    localStorage.setItem('santaLastFixedDate', today);
                    localStorage.setItem('wb_ct_ex_on', 'false');
                    applyUIState();
                    setTimeout(() => {
                        localStorage.setItem('wb_ct_ex_on', 'true');
                        applyUIState();
                    }, 1800);
                }
            }
        };

        state.statusObserver = new MutationObserver((mutations) => {
            if (state.statusRaf) return;
            // Skip high-frequency map/tile/HUD mutations (player steps, tile memory, item pops, WF badges)
            let relevant = false;
            for (let i = 0; i < mutations.length; i++) {
                const t = mutations[i].target;
                const el = t && t.nodeType === 1 ? t : t?.parentElement;
                if (!el || !el.closest || !el.closest('#world, .items-layer, #cths-hud, #cths-tile-memory-base, #cths-tile-memory-overlays, #cths-wf-arrow-svg, [data-cths-wf-ui]')) {
                    relevant = true;
                    break;
                }
            }
            if (!relevant) return;
            state.statusRaf = requestAnimationFrame(checkStatus);
        });
        state.statusObserver.observe(ctRoot, { childList: true, subtree: true, characterData: true });
        checkStatus();
    }

    // =========================================================================
    // 11. UI COMPONENTS: HUD, GUIDANCE BANNER, WAYPOINT BAR, PROMPT LOG, ETC.
    // =========================================================================
    function buildHUD(container) {
        document.querySelectorAll('#cths-hud, #cths-joystick, #cths-chest-panel, #cths-map-compass').forEach((el) => el.remove());

        const hud = document.createElement('div');
        hud.id = 'cths-hud';
        hud.className = 'cths-hud';
        const startMobCollapsed = window.innerWidth <= 784;
        if (startMobCollapsed) hud.classList.add('cths-mob-collapsed');
        hud.innerHTML = `
            <div class="cths-hud-header">
                <button type="button" id="cths-mob-toggle" class="cths-mob-toggle" aria-label="Expand or collapse controls">${startMobCollapsed ? '▾' : '▴'}</button>
                <div class="cths-hud-title">CT Helper <span class="cths-badge">Smooth v${SCRIPT_VERSION}</span></div>
                <div class="cths-mob-quick">
                    <button type="button" id="cths-mob-atlas" class="cths-mob-qbtn" aria-label="Open Explorer Map">🗺️</button>
                    <button type="button" id="cths-mob-settings" class="cths-mob-qbtn" aria-label="Open Settings">⚙️</button>
                </div>
                <div class="cths-hud-controls">
                    <button type="button" id="toggleNav" class="cths-btn" title="Smart Prompt Navigator &amp; Compass">🧭</button>
                    <button type="button" id="toggleCompactPrompt" class="cths-btn" title="Compact Prompt / Status Panel">🗜️</button>
                    <button type="button" id="togglePin" class="cths-btn" title="Pin Mode: Click any map tile to route A* (or Shift+Click)">📌</button>
                    <button type="button" id="toggleAutoTrack" class="cths-btn" title="Auto-Track Nearest Chest / Item">🎯</button>
                    <button type="button" id="toggleSmooth" class="cths-btn" title="Smooth Map &amp; UI Transitions">⚡</button>
                    <button type="button" id="toggleJoystick" class="cths-btn" title="Virtual Joystick">🎮</button>
                    <button type="button" id="toggleChest" class="cths-btn" title="Combination Chest Decoder">🗃️</button>
                    <button type="button" id="toggleEx" class="cths-btn" title="Extended Map View">🏞️</button>
                    <button type="button" id="toggleFog" class="cths-btn" title="Snow Fog Border">📦</button>
                    <button type="button" id="openAtlas" class="cths-btn" title="Interactive Explorer Map (Visited, Unexplored &amp; Past Loot)">🗺️</button>
                    <button type="button" id="openSettings" class="cths-btn" title="CT Helper Settings">⚙️</button>
                </div>
            </div>
            <div id="cths-guidance-banner" class="cths-guidance-banner"></div>
            <div id="cths-loot-bar" class="cths-loot-bar"></div>
            <div class="cths-nav-toolbar">
                <form id="cths-manual-wp-form" class="cths-wp-form" autocomplete="off">
                    <span class="cths-wp-lbl">Waypoint:</span>
                    <input type="text" id="cths-wp-input" class="cths-wp-input" placeholder="x, y (e.g. 49, 72)" inputmode="text" />
                    <button type="submit" class="cths-wp-go">Go</button>
                    <button type="button" id="cths-wp-clear" class="cths-wp-clear" title="Clear waypoint">✕</button>
                </form>
                <div class="cths-status-pills">
                    <button type="button" id="cths-loot-wave-pill" class="cths-loot-wave-pill" data-state="active" title="Click to reset Loot Wave lap timer">⏱️ 0m 00s · 0 drops</button>
                    <button type="button" id="cths-daily-toggle" class="cths-log-toggle">Daily (0/5) · --:-- TCT ▾</button>
                    <button type="button" id="cths-log-toggle" class="cths-log-toggle">Log (0) ▾</button>
                </div>
            </div>
            <div id="cths-daily-bar" class="cths-daily-bar" style="display:none;"></div>
            <div id="cths-prompt-log" class="cths-prompt-log" style="display:none;"></div>
            <div class="cths-hud-body">
                <div class="cths-nearby-col cths-nearby-items">
                    <div class="cths-col-label">Nearby Items</div>
                    <div class="cths-list"></div>
                </div>
                <div class="cths-nearby-col cths-nearby-chests">
                    <div class="cths-col-label">Nearby Chests</div>
                    <div class="cths-list"></div>
                </div>
            </div>
        `;

        container.insertBefore(hud, container.firstChild ? container.firstChild.nextSibling : null);

        const mobToggleBtn = hud.querySelector('#cths-mob-toggle');
        const toggleMobDrawer = () => {
            const collapsed = hud.classList.toggle('cths-mob-collapsed');
            if (mobToggleBtn) mobToggleBtn.textContent = collapsed ? '▾' : '▴';
        };
        if (mobToggleBtn) mobToggleBtn.addEventListener('click', toggleMobDrawer);
        hud.querySelector('.cths-hud-title')?.addEventListener('click', () => {
            if (window.innerWidth <= 784) toggleMobDrawer();
        });
        hud.querySelector('#cths-mob-atlas')?.addEventListener('click', (e) => {
            e.stopPropagation();
            openAtlasModal();
        });
        hud.querySelector('#cths-mob-settings')?.addEventListener('click', (e) => {
            e.stopPropagation();
            openSettingsModal();
        });

        hud.querySelector('.cths-hud-controls').addEventListener('click', (e) => {
            const btn = e.target.closest('button');
            if (!btn) return;
            if (btn.id === 'openAtlas') {
                openAtlasModal();
                return;
            }
            if (btn.id === 'openSettings') {
                openSettingsModal();
                return;
            }
            if (btn.id === 'toggleSmooth') {
                state.prefs.checkbox.smooth_transitions =
                    state.prefs.checkbox.smooth_transitions === 'yes' ? 'no' : 'yes';
                savePrefs();
                applyUIState();
                return;
            }
            if (btn.id === 'toggleNav') {
                state.prefs.checkbox.prompt_navigator =
                    state.prefs.checkbox.prompt_navigator === 'yes' ? 'no' : 'yes';
                savePrefs();
                applyUIState();
                return;
            }
            if (btn.id === 'toggleCompactPrompt') {
                state.prefs.checkbox.compact_prompt =
                    state.prefs.checkbox.compact_prompt === 'yes' ? 'no' : 'yes';
                state.promptExpandedOverride = false;
                savePrefs();
                applyUIState();
                return;
            }
            if (btn.id === 'togglePin') {
                state.pinMode = !state.pinMode;
                btn.classList.toggle('cths-btn-active', state.pinMode);
                return;
            }
            if (btn.id === 'toggleAutoTrack') {
                state.prefs.checkbox.auto_track_nearest =
                    state.prefs.checkbox.auto_track_nearest === 'yes' ? 'no' : 'yes';
                savePrefs();
                applyUIState();
                return;
            }
            const storageKey = TOGGLE_KEYS[btn.id];
            if (storageKey) {
                localStorage.setItem(storageKey, String(!isToggleOn(storageKey)));
                applyUIState();
            }
        });

        // Manual coordinate waypoint input
        hud.querySelector('#cths-manual-wp-form').addEventListener('submit', (e) => {
            e.preventDefault();
            const inp = hud.querySelector('#cths-wp-input');
            const m = (inp?.value || '').trim().match(/(-?\d+)\s*[,;\s]\s*(-?\d+)/);
            if (!m) return;
            const wx = Number(m[1]);
            const wy = Number(m[2]);
            if (Number.isNaN(wx) || Number.isNaN(wy)) return;
            setWaypoint({
                kind: 'coord',
                x: wx,
                y: wy,
                label: `Waypoint (${wx}, ${wy})`,
                detail: 'Manual coordinate target',
                source: 'manual'
            });
        });

        hud.querySelector('#cths-wp-clear').addEventListener('click', () => {
            const inp = hud.querySelector('#cths-wp-input');
            if (inp) inp.value = '';
            clearWaypoint();
        });

        hud.querySelector('#cths-log-toggle').addEventListener('click', () => {
            state.promptLogOpen = !state.promptLogOpen;
            renderPromptLog();
        });

        hud.querySelector('#cths-loot-wave-pill')?.addEventListener('click', () => resetLootWave());
        hud.querySelector('#cths-daily-toggle')?.addEventListener('click', () => {
            state.dailyOpen = !state.dailyOpen;
            renderDailyChecklistUI();
        });
        hud.querySelector('#cths-daily-bar')?.addEventListener('click', (e) => {
            const chip = e.target.closest('.cths-daily-chip');
            if (!chip) return;
            const field = chip.dataset.daily;
            const cl = ensureDailyFresh();
            if (field === 'minigames') {
                cl.minigames = cl.minigames >= 5 ? 0 : (cl.minigames + 1);
            } else if (field in cl) {
                cl[field] = !cl[field];
            }
            saveDailyChecklist();
            renderDailyChecklistUI();
        });
        startLootWaveTimer();
        renderDailyChecklistUI();

        // Click any nearby item/chest to track it on the live compass
        hud.querySelector('.cths-hud-body').addEventListener('click', (e) => {
            const row = e.target.closest('.cths-nearby-row');
            if (!row) return;
            const wx = Number(row.dataset.wx);
            const wy = Number(row.dataset.wy);
            const wname = row.dataset.wname || 'Target';
            if (!Number.isNaN(wx) && !Number.isNaN(wy)) {
                setWaypoint({
                    kind: 'coord',
                    x: wx,
                    y: wy,
                    label: `${wname} (${wx}, ${wy})`,
                    detail: 'Tracking selected nearby target',
                    source: 'nearby'
                });
            }
        });

        hud.querySelector('#cths-loot-bar').addEventListener('click', (e) => {
            if (e.target.closest('#cths-loot-clear')) {
                state.recentLoot = [];
                state.sessionLootCount = 0;
                state.sessionLootValue = 0;
                renderLootBar(false);
            }
        });
        hud.querySelector('#cths-guidance-banner').addEventListener('click', (e) => {
            if (e.target.closest('.cths-guide-close')) { clearWaypoint(true); return; }
            const autoChip = e.target.closest('.cths-auto-chip');
            if (autoChip) {
                const ax = Number(autoChip.dataset.ax);
                const ay = Number(autoChip.dataset.ay);
                if (!Number.isNaN(ax) && !Number.isNaN(ay)) {
                    setWaypoint({
                        kind: 'coord', x: ax, y: ay,
                        label: `${autoChip.dataset.alabel || 'Target'} (${ax}, ${ay})`,
                        detail: 'Auto-detected map target', source: 'auto_pill'
                    });
                }
                return;
            }
            const chip = e.target.closest('.cths-poi-chip');
            if (chip && state.activeWaypoint && Array.isArray(state.activeWaypoint.pois)) {
                if (chip.dataset.poiKind === 'guarded') return;
                const idx = Number(chip.dataset.poiIdx);
                const p = state.activeWaypoint.pois[idx];
                if (p && !p.guarded) {
                    state.activeWaypoint.selectedPoiIdx = idx;
                    state.activeWaypoint.angle = p.angle;
                    state.activeWaypoint.compass = p.compass;
                    state.activeWaypoint.label = `${p.icon} ${p.label} → ${p.dirText}`;
                    renderGuidanceUI();
                }
            }
        });

        const href = window.location.href;
        if (href.includes('mapeditor') || href.includes('parametereditor') || href.includes('mymaps')) {
            hud.style.display = 'none';
        }

        waitForElement('#map', 15000).then(() => {
            ensureMapFogAndCompass();
            renderGuidanceUI();
        }).catch(() => {});

        renderPromptLog();
        buildJoystick();
        buildChestPanel();
        applyUIState();
        state.hudReady = true;

        if (state.bufferedMapData) {
            const pending = state.bufferedMapData;
            state.bufferedMapData = null;
            handleMapData(pending);
        }
    }

    function getJoystickPosKey() {
        return window.innerWidth <= 784 ? 'joystickPosMobile' : 'joystickPosDesktop';
    }

    function applyJoystickPosition(container) {
        if (!container) return;
        const pos = state.prefs && state.prefs[getJoystickPosKey()];
        if (!pos || !Number.isFinite(pos.left) || !Number.isFinite(pos.top)) {
            container.style.removeProperty('left');
            container.style.removeProperty('top');
            container.style.removeProperty('bottom');
            container.style.removeProperty('right');
            return;
        }
        const rect = container.getBoundingClientRect();
        const isMob = window.innerWidth <= 784;
        const w = rect.width || (isMob ? 92 : 116);
        const h = rect.height || (isMob ? 92 : 116);
        const maxL = Math.max(8, window.innerWidth - w - 8);
        const minT = isMob ? 48 : 8;
        const bottomSafe = isMob ? 72 : 8;
        const maxT = Math.max(minT, window.innerHeight - h - bottomSafe);
        const cl = Math.max(8, Math.min(maxL, pos.left));
        const ct = Math.max(minT, Math.min(maxT, pos.top));
        container.style.setProperty('left', `${Math.round(cl)}px`, 'important');
        container.style.setProperty('top', `${Math.round(ct)}px`, 'important');
        container.style.setProperty('bottom', 'auto', 'important');
        container.style.setProperty('right', 'auto', 'important');
    }

    function resetJoystickPosition() {
        const key = getJoystickPosKey();
        state.prefs[key] = null;
        savePrefs();
        const joyEl = document.getElementById('cths-joystick');
        if (joyEl) applyJoystickPosition(joyEl);
    }

    function buildJoystick() {
        const container = document.createElement('div');
        container.id = 'cths-joystick';
        container.className = 'cths-joystick';
        container.innerHTML = `
            <button type="button" id="cths-joy-lock-pill" class="cths-joy-lock-pill" aria-label="Lock joystick position">✥ Move · Lock</button>
            <div class="cths-joy-base">
                <div class="cths-joy-ind cths-joy-up" data-dir="ArrowUp"></div>
                <div class="cths-joy-ind cths-joy-down" data-dir="ArrowDown"></div>
                <div class="cths-joy-ind cths-joy-left" data-dir="ArrowLeft"></div>
                <div class="cths-joy-ind cths-joy-right" data-dir="ArrowRight"></div>
                <div class="cths-joy-stick"></div>
            </div>
        `;
        document.body.appendChild(container);
        applyJoystickPosition(container);

        const lockPill = container.querySelector('#cths-joy-lock-pill');
        if (lockPill) {
            lockPill.addEventListener('click', (e) => {
                e.stopPropagation();
                state.prefs.checkbox.joystick_unlocked = 'no';
                savePrefs();
                applyUIState();
            });
        }

        const base = container.querySelector('.cths-joy-base');
        const stick = container.querySelector('.cths-joy-stick');
        const indMap = {};
        container.querySelectorAll('.cths-joy-ind').forEach((el) => { indMap[el.dataset.dir] = el; });

        const KEY_CODES = { ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39 };
        let activeKeys = new Set();
        let activePointerId = null;
        let isMoveDragging = false;
        let moveOffsetX = 0;
        let moveOffsetY = 0;
        let centerX = 0;
        let centerY = 0;

        const dispatchKey = (key, type) => {
            const keyCode = KEY_CODES[key];
            document.dispatchEvent(new KeyboardEvent(type, {
                key, code: key, keyCode, which: keyCode, bubbles: true
            }));
            if (indMap[key]) indMap[key].classList.toggle('cths-joy-active', type === 'keydown');
        };

        const updateFromCoords = (clientX, clientY) => {
            const dx = clientX - centerX;
            const dy = clientY - centerY;
            const dist = Math.min(Math.hypot(dx, dy), 38);
            const angle = Math.atan2(dy, dx);
            stick.style.transform = `translate3d(${dist * Math.cos(angle)}px, ${dist * Math.sin(angle)}px, 0)`;

            const nextKeys = new Set();
            if (dist > 14) {
                const deg = angle * (180 / Math.PI);
                if (deg > -157.5 && deg < -22.5) nextKeys.add('ArrowUp');
                if (deg > 22.5 && deg < 157.5) nextKeys.add('ArrowDown');
                if (Math.abs(deg) > 112.5) nextKeys.add('ArrowLeft');
                if (Math.abs(deg) < 67.5) nextKeys.add('ArrowRight');
            }
            for (const k of activeKeys) {
                if (!nextKeys.has(k)) dispatchKey(k, 'keyup');
            }
            for (const k of nextKeys) {
                if (!activeKeys.has(k)) dispatchKey(k, 'keydown');
            }
            activeKeys = nextKeys;
        };

        const release = () => {
            if (activePointerId === null) return;
            activePointerId = null;
            if (isMoveDragging) {
                isMoveDragging = false;
                container.classList.remove('cths-dragging');
                const rect = container.getBoundingClientRect();
                state.prefs[getJoystickPosKey()] = {
                    left: Math.round(rect.left),
                    top: Math.round(rect.top)
                };
                savePrefs();
                return;
            }
            for (const k of activeKeys) dispatchKey(k, 'keyup');
            activeKeys.clear();
            stick.classList.remove('cths-dragging');
            container.classList.remove('cths-dragging');
            stick.style.transform = 'translate3d(0, 0, 0)';
        };

        base.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            activePointerId = e.pointerId;
            base.setPointerCapture?.(e.pointerId);
            const cRect = container.getBoundingClientRect();
            if (state.prefs.checkbox.joystick_unlocked === 'yes') {
                isMoveDragging = true;
                moveOffsetX = e.clientX - cRect.left;
                moveOffsetY = e.clientY - cRect.top;
                container.classList.add('cths-dragging');
                return;
            }
            isMoveDragging = false;
            const rect = base.getBoundingClientRect();
            centerX = rect.left + rect.width / 2;
            centerY = rect.top + rect.height / 2;
            stick.classList.add('cths-dragging');
            container.classList.add('cths-dragging');
            updateFromCoords(e.clientX, e.clientY);
        });
        base.addEventListener('pointermove', (e) => {
            if (e.pointerId !== activePointerId) return;
            e.preventDefault();
            if (isMoveDragging) {
                const rect = container.getBoundingClientRect();
                const isMob = window.innerWidth <= 784;
                const w = rect.width || (isMob ? 92 : 116);
                const h = rect.height || (isMob ? 92 : 116);
                const maxL = Math.max(8, window.innerWidth - w - 8);
                const minT = isMob ? 48 : 8;
                const bottomSafe = isMob ? 72 : 8;
                const maxT = Math.max(minT, window.innerHeight - h - bottomSafe);
                const left = Math.max(8, Math.min(maxL, e.clientX - moveOffsetX));
                const top = Math.max(minT, Math.min(maxT, e.clientY - moveOffsetY));
                container.style.setProperty('left', `${Math.round(left)}px`, 'important');
                container.style.setProperty('top', `${Math.round(top)}px`, 'important');
                container.style.setProperty('bottom', 'auto', 'important');
                container.style.setProperty('right', 'auto', 'important');
                return;
            }
            updateFromCoords(e.clientX, e.clientY);
        });
        window.addEventListener('resize', () => applyJoystickPosition(container), { passive: true });
        base.addEventListener('pointerup', (e) => { if (e.pointerId === activePointerId) release(); });
        base.addEventListener('pointercancel', (e) => { if (e.pointerId === activePointerId) release(); });
        base.addEventListener('contextmenu', (e) => { e.preventDefault(); });
    }

    function buildChestPanel() {
        const panel = document.createElement('div');
        panel.id = 'cths-chest-panel';
        panel.className = 'cths-chest-panel';
        panel.innerHTML = `
            <div class="cths-chest-header" id="cths-chest-drag">
                <span id="cths-poss-count">CHEST HELPER</span>
                <div class="cths-chest-actions">
                    <button type="button" id="cths-chest-min" title="Minimize">↕</button>
                    <button type="button" id="cths-chest-close" title="Close">✕</button>
                </div>
            </div>
            <div class="cths-chest-body">
                <div id="cths-suggestion" class="cths-suggestion" title="Click to fill input">TRY: 1 5 9</div>
                <div class="cths-lock-wrap" id="cths-lock-wrap">
                    <input type="text" id="cths-chest-input" inputmode="numeric" maxlength="3" autocomplete="off" />
                    <div class="cths-digits">
                        <div class="cths-digit" id="cths-d0">-</div>
                        <div class="cths-digit" id="cths-d1">-</div>
                        <div class="cths-digit" id="cths-d2">-</div>
                    </div>
                </div>
                <div class="cths-keypad" id="cths-keypad">
                    ${[1,2,3,4,5,6,7,8,9].map((n) => `<button type="button" class="cths-key-btn" data-k="${n}">${n}</button>`).join('')}
                    <button type="button" class="cths-key-btn cths-key-bk" data-k="bk">⌫</button>
                </div>
                <div class="cths-fb-row">
                    <button type="button" class="cths-fb-btn" data-idx="0" data-val="red" title="Tap to cycle: R (Wrong) → O (Wrong spot) → G (Exact)">R</button>
                    <button type="button" class="cths-fb-btn" data-idx="1" data-val="red" title="Tap to cycle: R (Wrong) → O (Wrong spot) → G (Exact)">R</button>
                    <button type="button" class="cths-fb-btn" data-idx="2" data-val="red" title="Tap to cycle: R (Wrong) → O (Wrong spot) → G (Exact)">R</button>
                </div>
                <div class="cths-action-row">
                    <button type="button" id="cths-chest-reset">RESET</button>
                    <button type="button" id="cths-chest-check">CHECK</button>
                </div>
                <div id="cths-history" class="cths-history" title="Click to collapse/expand"></div>
            </div>
        `;
        document.body.appendChild(panel);

        const inputEl = panel.querySelector('#cths-chest-input');
        const sugEl = panel.querySelector('#cths-suggestion');
        const possEl = panel.querySelector('#cths-poss-count');
        const historyEl = panel.querySelector('#cths-history');
        const fbBtns = Array.from(panel.querySelectorAll('.cths-fb-btn'));
        const digitEls = [0, 1, 2].map((i) => panel.querySelector(`#cths-d${i}`));
        const NEXT_FB = { red: 'orange', orange: 'green', green: 'red' };

        const keyBtns = Array.from(panel.querySelectorAll('.cths-key-btn[data-k]'));
        const sanitizeDistinctDigits = (raw) => {
            const out = [];
            const seen = new Set();
            const s = String(raw || '').replace(/[^1-9]/g, '');
            for (let i = 0; i < s.length && out.length < 3; i++) {
                if (!seen.has(s[i])) {
                    seen.add(s[i]);
                    out.push(s[i]);
                }
            }
            return out.join('');
        };

        const syncVisualDigits = () => {
            const val = inputEl.value;
            const match = sugEl.textContent.match(/\d \d \d/);
            const sugDigits = match ? match[0].split(' ') : [];
            for (let i = 0; i < 3; i++) {
                if (val[i]) {
                    digitEls[i].textContent = val[i];
                    digitEls[i].style.opacity = '1';
                } else if (sugDigits[i]) {
                    digitEls[i].textContent = sugDigits[i];
                    digitEls[i].style.opacity = '0.35';
                } else {
                    digitEls[i].textContent = '-';
                    digitEls[i].style.opacity = '1';
                }
            }
            keyBtns.forEach((kb) => {
                const k = kb.dataset.k;
                if (k === 'bk') return;
                kb.disabled = val.includes(k) || val.length >= 3;
            });
        };

        const resetFbButtons = () => {
            fbBtns.forEach((btn, idx) => {
                btn.dataset.val = 'red';
                btn.textContent = 'R';
                digitEls[idx].dataset.val = '';
            });
        };

        const resetChestUI = () => {
            chestSolver.reset();
            state.comboSolved = false;
            inputEl.value = '';
            possEl.textContent = 'CHEST HELPER';
            sugEl.textContent = 'TRY: 1 5 9';
            sugEl.classList.remove('cths-glow', 'cths-error');
            historyEl.innerHTML = '';
            resetFbButtons();
            syncVisualDigits();
        };

        const dragHeader = panel.querySelector('#cths-chest-drag');
        let dragX = 0, dragY = 0, startX = 0, startY = 0;

        dragHeader.addEventListener('pointerdown', (e) => {
            if (e.target.closest('button')) return;
            e.preventDefault();
            dragHeader.setPointerCapture?.(e.pointerId);
            startX = e.clientX - dragX;
            startY = e.clientY - dragY;
            panel.classList.add('cths-dragging');

            const onMove = (ev) => {
                const maxLeft = -(window.innerWidth - 80);
                const maxDown = window.innerHeight - 100;
                dragX = Math.max(maxLeft, Math.min(16, ev.clientX - startX));
                dragY = Math.max(-46, Math.min(maxDown, ev.clientY - startY));
                panel.style.setProperty('--drag-x', `${dragX}px`);
                panel.style.setProperty('--drag-y', `${dragY}px`);
            };
            const onUp = () => {
                panel.classList.remove('cths-dragging');
                window.removeEventListener('pointermove', onMove);
                window.removeEventListener('pointerup', onUp);
                window.removeEventListener('pointercancel', onUp);
            };
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp);
            window.addEventListener('pointercancel', onUp);
        });

        panel.querySelector('#cths-lock-wrap').addEventListener('click', () => inputEl.focus());
        panel.querySelector('#cths-keypad').addEventListener('click', (e) => {
            const kBtn = e.target.closest('.cths-key-btn');
            if (!kBtn || kBtn.disabled) return;
            const k = kBtn.dataset.k;
            if (k === 'bk') {
                inputEl.value = inputEl.value.slice(0, -1);
            } else if (inputEl.value.length < 3 && !inputEl.value.includes(k)) {
                inputEl.value += k;
            }
            syncVisualDigits();
        });
        inputEl.addEventListener('input', () => {
            inputEl.value = sanitizeDistinctDigits(inputEl.value);
            syncVisualDigits();
        });

        fbBtns.forEach((btn) => {
            btn.addEventListener('click', () => {
                const next = NEXT_FB[btn.dataset.val] || 'red';
                btn.dataset.val = next;
                btn.textContent = next[0].toUpperCase();
                digitEls[Number(btn.dataset.idx)].dataset.val = next;
            });
        });

        sugEl.addEventListener('click', () => {
            const m = sugEl.textContent.match(/\d \d \d/);
            if (m) {
                inputEl.value = sanitizeDistinctDigits(m[0].replace(/ /g, ''));
                syncVisualDigits();
                if (window.innerWidth > 784) inputEl.focus();
            }
        });

        panel.querySelector('#cths-chest-min').addEventListener('click', () => {
            panel.classList.toggle('cths-minimized');
        });

        panel.querySelector('#cths-chest-close').addEventListener('click', () => {
            localStorage.setItem('wb_ct_chest', 'false');
            applyUIState();
        });

        historyEl.addEventListener('click', () => {
            historyEl.classList.toggle('cths-collapsed');
        });

        const submitManualCheck = () => {
            let val = sanitizeDistinctDigits(inputEl.value);
            if (!val) {
                const m = sugEl.textContent.match(/\d \d \d/);
                if (m) val = sanitizeDistinctDigits(m[0].replace(/ /g, ''));
            }
            if (val.length !== 3) {
                possEl.textContent = 'ENTER 3 DISTINCT DIGITS';
                return;
            }
            const digits = val.split('').map(Number);
            const fb = fbBtns.map((b) => b.dataset.val);
            state.comboChestActive = true;
            const res = processComboTurn(chestSolver, digits, fb, state.comboSeenTurns);
            if (!res) {
                possEl.textContent = 'ALREADY CHECKED';
                return;
            }

            const row = document.createElement('div');
            row.className = 'cths-hist-row';
            row.innerHTML = `<span class="cths-hist-turn">T${res.turnNum}</span><div class="cths-hist-digits">${
                res.digits.map((d, i) => `<span class="cths-hist-d" data-val="${res.fb[i]}">${d}</span>`).join('')
            }</div>`;
            historyEl.prepend(row);

            possEl.textContent = `Possibilities: ${res.remaining}`;
            sugEl.textContent = res.next.text;
            sugEl.classList.toggle('cths-glow', res.next.type === 'solved');
            sugEl.classList.toggle('cths-error', res.next.type === 'error');

            inputEl.value = '';
            resetFbButtons();
            syncVisualDigits();
        };

        inputEl.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                submitManualCheck();
            }
        });

        panel.querySelector('#cths-chest-reset').addEventListener('click', () => {
            state.comboSeenTurns.clear();
            resetChestUI();
        });

        panel.querySelector('#cths-chest-check').addEventListener('click', submitManualCheck);

        state.chestPanelApi = {
            reset: () => {
                state.comboSeenTurns.clear();
                resetChestUI();
            },
            resetDrag: () => {
                dragX = 0;
                dragY = 0;
            },
            applyAutoTurn: (digits, fb) => {
                const res = processComboTurn(chestSolver, digits, fb, state.comboSeenTurns);
                if (!res) return false;
                const row = document.createElement('div');
                row.className = 'cths-hist-row';
                row.innerHTML = `<span class="cths-hist-turn">T${res.turnNum}</span><div class="cths-hist-digits">${
                    res.digits.map((d, i) => `<span class="cths-hist-d" data-val="${res.fb[i]}">${d}</span>`).join('')
                }</div>`;
                historyEl.prepend(row);
                possEl.textContent = `Possibilities: ${res.remaining}`;
                sugEl.textContent = res.next.text;
                sugEl.classList.toggle('cths-glow', res.next.type === 'solved');
                sugEl.classList.toggle('cths-error', res.next.type === 'error');
                syncVisualDigits();
                return true;
            },
            markSolved: () => {
                state.comboSolved = true;
                possEl.textContent = 'SOLVED!';
                sugEl.classList.add('cths-glow');
                sugEl.classList.remove('cths-error');
            }
        };

        resetChestUI();
    }

    function openSettingsModal() {
        const existing = document.getElementById('cths-settings-modal');
        if (existing) { existing.remove(); return; }

        const modal = document.createElement('div');
        modal.id = 'cths-settings-modal';
        modal.className = 'cths-modal-backdrop';

        const renderSwitchRow = (key, subLabel = '', extraRightHtml = '') => {
            const cfg = OPTION_SCHEMA[key];
            if (!cfg) return '';
            const checked = state.prefs.checkbox[key] === 'yes' ? 'checked' : '';
            return `
                <div class="cths-pref-row">
                    <label class="cths-pref-label" for="cths-cb-${key}">
                        <span>${escapeHtml(cfg.name)}</span>
                        ${subLabel ? `<small>${escapeHtml(subLabel)}</small>` : ''}
                    </label>
                    <div class="cths-pref-inputs">
                        ${extraRightHtml}
                        <label class="cths-switch">
                            <input type="checkbox" id="cths-cb-${key}" data-cb="${key}" ${checked} />
                            <span class="cths-switch-track"></span>
                        </label>
                    </div>
                </div>
            `;
        };

        const renderHighlightCard = (key) => {
            const cfg = OPTION_SCHEMA[key];
            if (!cfg) return '';
            const checked = state.prefs.checkbox[key] === 'yes' ? 'checked' : '';
            const colorVal = state.prefs.color[`color_${key}`] || cfg.color || '#ffffff';
            const shortName = cfg.name.replace(/^Highlight\s+/i, '');
            return `
                <div class="cths-hl-card">
                    <div class="cths-hl-head">
                        <input type="color" class="cths-swatch" data-color="color_${key}" value="${escapeHtml(colorVal)}" title="Pick highlight color" />
                        <span class="cths-hl-name">${escapeHtml(shortName)}</span>
                    </div>
                    <label class="cths-switch">
                        <input type="checkbox" id="cths-cb-${key}" data-cb="${key}" ${checked} />
                        <span class="cths-switch-track"></span>
                    </label>
                </div>
            `;
        };

        const curScale = String(state.prefs.itemScale || '2');
        const curMemOp = String(state.prefs.tileMemoryOpacity || '1');
        const curGuardRad = String(state.guardSightRadius === 2 ? 2 : 1);
        const curLootRad = String(state.lootRangeRadius || 7);
        const curLootColor = String(state.prefs.lootRangeColor || '#38bdf8');
        const curLootOp = Math.max(0.1, Math.min(1, Number.isFinite(Number(state.prefs.lootRangeOpacity)) ? Number(state.prefs.lootRangeOpacity) : 0.4));
        const curLootOpPct = Math.round(curLootOp * 100);

        const tabMapNav = `
            <div class="cths-tab-pane active" data-pane="map">
                <div class="cths-pref-group">
                    <h4>Navigation &amp; Routing</h4>
                    ${renderSwitchRow('prompt_navigator')}
                    ${renderSwitchRow('compact_prompt', 'Hides text bar until Expand is clicked')}
                    ${renderSwitchRow('auto_track_nearest')}
                    ${renderSwitchRow('show_route_line')}
                    ${renderSwitchRow('visited_breadcrumbs')}
                    ${renderSwitchRow('smooth_transitions')}
                </div>
                <div class="cths-pref-group">
                    <h4>Overlays &amp; Map Memory</h4>
                    ${renderSwitchRow('guard_sight_zones', '', `
                        <select id="cths-guard-radius-select" class="cths-select-pill" aria-label="Guard sight radius">
                            <option value="1" ${curGuardRad === '1' ? 'selected' : ''}>3×3</option>
                            <option value="2" ${curGuardRad === '2' ? 'selected' : ''}>5×5</option>
                        </select>
                    `)}
                    ${renderSwitchRow('tile_memory', '', `
                        <select id="cths-mem-opacity-select" class="cths-select-pill" aria-label="Tile memory style">
                            <option value="1" ${curMemOp === '1' ? 'selected' : ''}>Seamless</option>
                            <option value="0.78" ${curMemOp === '0.78' ? 'selected' : ''}>Fog</option>
                        </select>
                    `)}
                    <div class="cths-sub-row">
                        <span id="cths-tm-stats" class="cths-sub-meta">Saved Map Cache: loading…</span>
                        <div class="cths-inline-btns">
                            <button type="button" id="cths-tm-clear-cur" class="cths-btn-mini">Clear Map</button>
                            <button type="button" id="cths-tm-clear-all" class="cths-btn-mini">Clear All</button>
                        </div>
                    </div>
                    ${renderSwitchRow('loot_range_box', '', `
                        <select id="cths-loot-radius-select" class="cths-select-pill" aria-label="Loot box radius">
                            <option value="5" ${curLootRad === '5' ? 'selected' : ''}>11×11</option>
                            <option value="6" ${curLootRad === '6' ? 'selected' : ''}>13×13</option>
                            <option value="7" ${curLootRad === '7' ? 'selected' : ''}>15×15</option>
                            <option value="8" ${curLootRad === '8' ? 'selected' : ''}>17×17</option>
                        </select>
                    `)}
                    <div class="cths-sub-row">
                        <span class="cths-sub-meta">Loot Box Color &amp; Opacity (<span id="cths-loot-op-val">${curLootOpPct}%</span>)</span>
                        <div class="cths-inline-btns">
                            <input type="color" id="cths-loot-color-input" class="cths-swatch" value="${escapeHtml(curLootColor)}" aria-label="Loot view color" />
                            <input type="range" id="cths-loot-opacity-input" class="cths-range" min="0.1" max="1" step="0.05" value="${curLootOp.toFixed(2)}" aria-label="Loot view opacity" />
                        </div>
                    </div>
                </div>
                <div class="cths-pref-group">
                    <h4>Controls &amp; Debug</h4>
                    ${renderSwitchRow('joystick_unlocked', 'Drag the joystick anywhere', '<button type="button" id="cths-joy-reset-btn" class="cths-btn-mini">Reset</button>')}
                    ${renderSwitchRow('debug_blocked_tiles')}
                </div>
            </div>
        `;

        const tabGraphics = `
            <div class="cths-tab-pane" data-pane="graphics">
                <div class="cths-pref-group">
                    <h4>GPU-Safe Visual Pack</h4>
                    ${renderSwitchRow('gfx_color_boost', 'Single-pass contrast & saturation boost on #world')}
                    ${renderSwitchRow('gfx_night_mode', 'Soft twilight tint to cut white snow glare')}
                    ${renderSwitchRow('gfx_snowfall', '20 CSS-only flakes (0% JS loop CPU cost)')}
                    ${renderSwitchRow('gfx_modern_ui', 'Dark-glass prompt bar & item pouch cards')}
                    ${renderSwitchRow('gfx_player_halo', 'Pulsing cyan halo + flowing A* route line')}
                </div>
                <div class="cths-pref-group">
                    <h4>Map Icon Size</h4>
                    <div class="cths-seg-group" id="cths-item-scale-seg" role="group" aria-label="Map Icon Size">
                        ${[
                            ['1', '1.0x'],
                            ['1.6', '1.6x'],
                            ['2', '2.0x'],
                            ['2.4', '2.4x']
                        ].map(([val, lbl]) => `
                            <button type="button" class="cths-seg-btn ${curScale === val ? 'active' : ''}" data-scale="${val}">${lbl}</button>
                        `).join('')}
                    </div>
                    <input type="hidden" id="cths-item-scale-select" value="${escapeHtml(curScale)}" />
                </div>
            </div>
        `;

        const tabHighlights = `
            <div class="cths-tab-pane" data-pane="highlights">
                <div class="cths-pref-group">
                    <h4>Items, Chests &amp; NPCs</h4>
                    <div class="cths-hl-grid">
                        ${['items', 'gold_chest', 'silver_chest', 'bronze_chest', 'combo_chest', 'chest_keys', 'highlight_santa', 'highlight_npc', 'highlight_hostile'].map(renderHighlightCard).join('')}
                    </div>
                </div>
                <div class="cths-pref-group">
                    <h4>Smart Matching &amp; Decoder</h4>
                    ${renderSwitchRow('key_chest_matcher', 'Marks chests ready/locked based on your keys')}
                    ${renderSwitchRow('combo_chest_autoreader', 'Auto-reads combo guesses & feedback')}
                </div>
            </div>
        `;

        const tabGames = `
            <div class="cths-tab-pane" data-pane="games">
                <div class="cths-pref-group">
                    <h4>Minigame Helpers</h4>
                    ${['wreath', 'snowball_shooter', 'santa_clawz', 'word_fixer', 'hangman', 'typoGame', 'garland'].map((k) => renderSwitchRow(k)).join('')}
                </div>
                <div class="cths-pref-group">
                    <h4>Trackers &amp; Alerts</h4>
                    ${renderSwitchRow('loot_wave_timer', 'Live dry-spell & drop pace pill')}
                    ${renderSwitchRow('daily_checklist', 'Resets automatically at 00:00 TCT')}
                    ${renderSwitchRow('chirp_alert_ct')}
                    ${renderSwitchRow('vibrate_alert_ct')}
                </div>
            </div>
        `;

        modal.innerHTML = `
            <div class="cths-modal-card">
                <div class="cths-modal-header">
                    <div class="cths-modal-title-wrap">
                        <span class="cths-modal-title">CT Helper Settings</span>
                        <span class="cths-badge">v${SCRIPT_VERSION}</span>
                        <span class="cths-rate-bonus cths-bonus-pill">Spawn +${state.spawnRate}% · Speed +${state.speedRate}%</span>
                    </div>
                    <button type="button" id="cths-modal-close" class="cths-modal-x" aria-label="Close settings">✕</button>
                </div>
                <div class="cths-tab-bar" role="tablist">
                    <button type="button" class="cths-tab-btn active" data-tab="map" role="tab">🗺️ Map &amp; Nav</button>
                    <button type="button" class="cths-tab-btn" data-tab="graphics" role="tab">✨ Graphics</button>
                    <button type="button" class="cths-tab-btn" data-tab="highlights" role="tab">🎯 Highlights</button>
                    <button type="button" class="cths-tab-btn" data-tab="games" role="tab">🎮 Games &amp; Alerts</button>
                </div>
                <div class="cths-modal-body">${tabMapNav}${tabGraphics}${tabHighlights}${tabGames}</div>
                <div class="cths-modal-footer">
                    <span id="cths-modal-msg"></span>
                    <div class="cths-footer-actions">
                        <button type="button" id="cths-open-items" class="cths-btn-secondary">Items Table</button>
                        <button type="button" id="cths-copy-debug" class="cths-btn-secondary">Debug JSON</button>
                        <button type="button" id="cths-modal-done" class="cths-btn-primary">Done</button>
                    </div>
                </div>
            </div>
        `;

        document.body.appendChild(modal);
        requestAnimationFrame(() => modal.classList.add('cths-open'));

        const close = () => modal.remove();
        modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
        modal.querySelector('#cths-modal-close').addEventListener('click', close);
        modal.querySelector('#cths-modal-done').addEventListener('click', close);

        let savedTimer = 0;
        const flashSaved = (text = '✓ Saved') => {
            const msg = modal.querySelector('#cths-modal-msg');
            if (!msg) return;
            msg.textContent = text;
            msg.classList.add('cths-msg-show');
            if (savedTimer) clearTimeout(savedTimer);
            savedTimer = setTimeout(() => {
                if (msg) {
                    msg.classList.remove('cths-msg-show');
                    msg.textContent = '';
                }
            }, 1800);
        };

        const applyAllLive = () => {
            savePrefs();
            injectDynamicStyles();
            refreshAllHighlights();
            applyUIState();
            updateTileMemoryLayer();
            scheduleOverlays(state.activePath, state.activePathMeta);
            flashSaved('✓ Saved');
        };

        // Tab switching
        const tabBtns = Array.from(modal.querySelectorAll('.cths-tab-btn'));
        const tabPanes = Array.from(modal.querySelectorAll('.cths-tab-pane'));
        tabBtns.forEach((btn) => {
            btn.addEventListener('click', () => {
                const target = btn.dataset.tab;
                tabBtns.forEach((b) => b.classList.toggle('active', b === btn));
                tabPanes.forEach((p) => p.classList.toggle('active', p.dataset.pane === target));
            });
        });

        // Instant auto-save & live preview for all checkboxes & color swatches
        modal.querySelectorAll('input[data-cb]').forEach((cb) => {
            cb.addEventListener('change', () => {
                state.prefs.checkbox[cb.dataset.cb] = cb.checked ? 'yes' : 'no';
                applyAllLive();
            });
        });
        modal.querySelectorAll('input[data-color]').forEach((col) => {
            col.addEventListener('input', () => {
                state.prefs.color[col.dataset.color] = col.value;
                savePrefs();
                injectDynamicStyles();
                refreshAllHighlights();
                flashSaved('✓ Saved');
            });
        });

        // Segmented Map Icon Size pills
        const scaleHidden = modal.querySelector('#cths-item-scale-select');
        const segBtns = Array.from(modal.querySelectorAll('#cths-item-scale-seg .cths-seg-btn'));
        segBtns.forEach((btn) => {
            btn.addEventListener('click', () => {
                const val = btn.dataset.scale;
                segBtns.forEach((b) => b.classList.toggle('active', b === btn));
                if (scaleHidden) scaleHidden.value = val;
                state.prefs.itemScale = val;
                document.documentElement.style.setProperty('--cths-item-scale', val);
                savePrefs();
                flashSaved('✓ Saved');
            });
        });

        const liveMemSel = modal.querySelector('#cths-mem-opacity-select');
        if (liveMemSel) {
            liveMemSel.addEventListener('change', () => {
                state.prefs.tileMemoryOpacity = liveMemSel.value;
                savePrefs();
                updateTileMemoryLayer();
                flashSaved('✓ Saved');
            });
        }
        const liveGuardSel = modal.querySelector('#cths-guard-radius-select');
        if (liveGuardSel) {
            liveGuardSel.addEventListener('change', () => {
                const rad = Number(liveGuardSel.value) === 2 ? 2 : 1;
                state.prefs.guardSightRadius = rad;
                state.guardSightRadius = rad;
                computeGuardSightZones(rad);
                savePrefs();
                scheduleOverlays(state.activePath, state.activePathMeta);
                flashSaved('✓ Saved');
            });
        }
        const liveLootSel = modal.querySelector('#cths-loot-radius-select');
        if (liveLootSel) {
            liveLootSel.addEventListener('change', () => {
                const r = Math.max(4, Math.min(10, Number(liveLootSel.value) || 7));
                state.prefs.lootRangeRadius = r;
                state.lootRangeRadius = r;
                savePrefs();
                renderLootRangeOverlay();
                flashSaved('✓ Saved');
            });
        }
        const liveLootColor = modal.querySelector('#cths-loot-color-input');
        if (liveLootColor) {
            liveLootColor.addEventListener('input', () => {
                state.prefs.lootRangeColor = liveLootColor.value;
                savePrefs();
                renderLootRangeOverlay();
                flashSaved('✓ Saved');
            });
        }
        const liveLootOp = modal.querySelector('#cths-loot-opacity-input');
        const liveLootOpVal = modal.querySelector('#cths-loot-op-val');
        if (liveLootOp) {
            liveLootOp.addEventListener('input', () => {
                const op = Math.max(0.1, Math.min(1, Number(liveLootOp.value) || 0.4));
                state.prefs.lootRangeOpacity = op;
                if (liveLootOpVal) liveLootOpVal.textContent = `${Math.round(op * 100)}%`;
                savePrefs();
                renderLootRangeOverlay();
                flashSaved('✓ Saved');
            });
        }
        modal.querySelector('#cths-joy-reset-btn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            resetJoystickPosition();
            flashSaved('✓ Joystick reset');
        });
        const tmStatsEl = modal.querySelector('#cths-tm-stats');
        const refreshTmStats = () => {
            if (!tmStatsEl) return;
            getSavedMapSummary().then(({ mapCount, totalTiles }) => {
                const cur = state.activeMapName ? (state.tileMemoryMaps.get(state.activeMapName)?.size || 0) : 0;
                tmStatsEl.textContent = `Saved: ${formatNumber(totalTiles)} tiles (${mapCount} map${mapCount === 1 ? '' : 's'}, here: ${formatNumber(cur)})`;
            });
        };
        refreshTmStats();
        modal.querySelector('#cths-tm-clear-cur')?.addEventListener('click', () => {
            if (!state.activeMapName) return;
            clearSavedMapCache(state.activeMapName).then(() => { refreshTmStats(); updateTileMemoryLayer(); flashSaved('✓ Map cleared'); });
        });
        modal.querySelector('#cths-tm-clear-all')?.addEventListener('click', () => {
            clearSavedMapCache(null).then(() => { refreshTmStats(); updateTileMemoryLayer(); flashSaved('✓ All cleared'); });
        });

        modal.querySelector('#cths-copy-debug').addEventListener('click', () => {
            const world = document.querySelector('#christmastownroot #world');
            const neg = getNegLayer();
            const ts = state.tileSize || 30;
            const sampleSprites = world
                ? Array.from(world.querySelectorAll('img')).slice(0, 25).map((img) => ({
                    src: img.getAttribute('src') || '',
                    alt: img.getAttribute('alt') || ''
                }))
                : [];
            const sampleBlockedObjects = [];
            const sampleRoadObjects = [];
            if (neg) {
                const objs = neg.querySelectorAll('.objects-layer > .ct-object');
                for (let i = 0; i < objs.length; i++) {
                    const el = objs[i];
                    const img = el.querySelector && el.querySelector('img');
                    const src = img ? (img.getAttribute('src') || '') : '';
                    if (!src) continue;
                    const pos = parseElNegCoords(el);
                    if (!pos) continue;
                    const w = parseFloat(el.style.width) || ts;
                    const h = parseFloat(el.style.height) || ts;
                    const entry = {
                        src,
                        x: Math.round(pos.x / ts),
                        y: Math.round(-pos.y / ts),
                        cols: Math.max(1, Math.round(w / ts)),
                        rows: Math.max(1, Math.round(h / ts)),
                        isTopLevel: Boolean(el.classList && el.classList.contains('top-level')),
                        classification: classifyTerrainObject(src).classification
                    };
                    if (entry.classification === 'solid' && sampleBlockedObjects.length < 15) sampleBlockedObjects.push(entry);
                    else if ((entry.classification === 'road' || entry.classification === 'walkable') && sampleRoadObjects.length < 15) sampleRoadObjects.push(entry);
                    if (sampleBlockedObjects.length >= 15 && sampleRoadObjects.length >= 15) break;
                }
            }
            const payload = {
                version: SCRIPT_VERSION,
                playerPos: state.playerPos,
                tileSize: state.tileSize,
                guardPositions: state.guardPositions,
                guardSightCount: state.guardSightTiles.size,
                doorTiles: Array.from(state.doorTiles),
                mapDataKeys: state.lastMapDataKeys,
                sampleBlockedObjects,
                sampleRoadObjects,
                sampleWorldSprites: sampleSprites
            };
            copyText(JSON.stringify(payload, null, 2));
            flashSaved('✓ Debug JSON copied');
        });
        modal.querySelector('#cths-open-items').addEventListener('click', () => {
            close();
            window.location.href = 'https://www.torn.com/christmas_town.php#/page=ctitemsFound';
        });
    }

    // =========================================================================
    // 11B. INTERACTIVE ZOOMABLE EXPLORER MAP (Visited, Unexplored & Past Loot)
    // =========================================================================
    function openAtlasModal() {
        const existing = document.getElementById('cths-atlas-modal');
        if (existing) { existing.remove(); return; }

        const curMapName = getCurrentMapName();
        const atlas = loadAtlasData();
        const mapNamesSet = new Set(Object.keys(atlas.maps));
        if (curMapName) mapNamesSet.add(curMapName);
        for (const mn of state.tileMemoryMaps.keys()) mapNamesSet.add(mn);
        const mapNames = Array.from(mapNamesSet).sort((a, b) => a.localeCompare(b));
        let selectedMap = curMapName || mapNames[0] || 'default';

        // Snapshot current session visited tiles into atlas immediately so nothing is missing
        if (curMapName && state.visitedTiles.size) {
            for (const vk of state.visitedTiles) {
                const [vx, vy] = vk.split(',').map(Number);
                recordAtlasVisited(curMapName, vx, vy);
            }
        }

        const filters = { sprites: true, visited: true, dimUnwalked: true, frontier: true, gift: true, chest: true, key: true };
        const view = { cx: 0, cy: 0, tilePx: 10 };
        let selectedTile = null;
        let hoverTile = null;
        let rafId = 0;
        let closed = false;
        let bakeTimer = 0;
        const imgCache = new Map(); // url -> { img, ok, err }
        let pendingImgLoads = 0;
        let layerCache = { key: '', data: null };
        let baked = {
            key: '',
            bounds: { minX: -15, maxX: 15, minY: -15, maxY: 15 },
            scale: 10,
            spriteCanvas: null,
            schematicCanvas: null,
            dimMaskCanvas: null,
            visitedMaskCanvas: null,
            maskKey: ''
        };

        const createOffscreen = (w, h) => {
            const c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(w));
            c.height = Math.max(1, Math.round(h));
            return c;
        };

        const scheduleRebake = () => {
            if (closed || bakeTimer) return;
            bakeTimer = setTimeout(() => {
                bakeTimer = 0;
                if (closed) return;
                baked.key = ''; // force rebake with newly loaded sprites
                scheduleDraw();
            }, 140);
        };

        const getOrLoadImg = (src) => {
            let entry = imgCache.get(src);
            if (entry) return entry;
            if (typeof Image === 'undefined') return null;
            const img = new Image();
            img.decoding = 'async';
            entry = { img, ok: false, err: false };
            imgCache.set(src, entry);
            pendingImgLoads++;
            img.onload = () => {
                entry.ok = true;
                pendingImgLoads = Math.max(0, pendingImgLoads - 1);
                scheduleRebake();
            };
            img.onerror = () => {
                entry.err = true;
                pendingImgLoads = Math.max(0, pendingImgLoads - 1);
            };
            img.src = src;
            return entry;
        };

        const modal = document.createElement('div');
        modal.id = 'cths-atlas-modal';
        modal.className = 'cths-modal-backdrop';
        modal.innerHTML = `
            <div class="cths-atlas-card">
                <div class="cths-atlas-header">
                    <div class="cths-atlas-title-wrap">
                        <span class="cths-modal-title">🗺️ Explorer Map</span>
                        <select id="cths-atlas-map-sel" class="cths-select-pill" aria-label="Select map">
                            ${mapNames.map((n) => `<option value="${escapeHtml(n)}" ${n === selectedMap ? 'selected' : ''}>${escapeHtml(n)}</option>`).join('')}
                        </select>
                    </div>
                    <div class="cths-atlas-top-btns">
                        <button type="button" id="cths-atlas-zoom-in" class="cths-btn-mini" title="Zoom in">＋</button>
                        <button type="button" id="cths-atlas-zoom-out" class="cths-btn-mini" title="Zoom out">－</button>
                        <button type="button" id="cths-atlas-fit" class="cths-btn-mini" title="Fit whole explored map">Fit</button>
                        <button type="button" id="cths-atlas-me" class="cths-btn-mini" title="Center on player">Me</button>
                        <button type="button" id="cths-atlas-next" class="cths-btn-mini" title="Jump to nearest unexplored edge">Next?</button>
                        <button type="button" id="cths-atlas-close" class="cths-modal-x" aria-label="Close map">✕</button>
                    </div>
                </div>
                <div class="cths-atlas-filters">
                    <button type="button" class="cths-atlas-chip active" data-f="sprites"><span class="cths-dot cths-dot-seen"></span>Real Map</button>
                    <button type="button" class="cths-atlas-chip active" data-f="visited"><span class="cths-dot cths-dot-visited"></span>Walked</button>
                    <button type="button" class="cths-atlas-chip active" data-f="dimUnwalked"><span class="cths-dot cths-dot-dim"></span>Not Walked</button>
                    <button type="button" class="cths-atlas-chip active" data-f="frontier"><span class="cths-dot cths-dot-edge"></span>Edges</button>
                    <button type="button" class="cths-atlas-chip active" data-f="gift"><span class="cths-dot cths-dot-gift"></span>Loot</button>
                    <button type="button" class="cths-atlas-chip active" data-f="chest"><span class="cths-dot cths-dot-chest"></span>Chests</button>
                    <button type="button" class="cths-atlas-chip active" data-f="key"><span class="cths-dot cths-dot-key"></span>Keys</button>
                    <span class="cths-atlas-hint-inline">Bright = Walked · Dim = Not Walked · Amber = Open Edge</span>
                </div>
                <div class="cths-atlas-canvas-wrap" id="cths-atlas-wrap">
                    <canvas id="cths-atlas-canvas" class="cths-atlas-canvas"></canvas>
                    <div id="cths-atlas-tooltip" class="cths-atlas-tooltip" style="display:none;"></div>
                </div>
                <div class="cths-atlas-footer">
                    <div id="cths-atlas-stats" class="cths-atlas-stats">Loading…</div>
                    <div id="cths-atlas-info" class="cths-atlas-info">Tap/click any tile to inspect or route</div>
                    <div class="cths-atlas-foot-btns">
                        <button type="button" id="cths-atlas-route" class="cths-btn-primary" style="display:none;">Route Here</button>
                        <button type="button" id="cths-atlas-clear" class="cths-btn-mini">Clear Map</button>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        requestAnimationFrame(() => modal.classList.add('cths-open'));

        const canvas = modal.querySelector('#cths-atlas-canvas');
        const wrap = modal.querySelector('#cths-atlas-wrap');
        const ctx = canvas.getContext('2d');
        const statsEl = modal.querySelector('#cths-atlas-stats');
        const infoEl = modal.querySelector('#cths-atlas-info');
        const routeBtn = modal.querySelector('#cths-atlas-route');
        const tooltipEl = modal.querySelector('#cths-atlas-tooltip');
        const clearBtn = modal.querySelector('#cths-atlas-clear');
        const mapSel = modal.querySelector('#cths-atlas-map-sel');
        let clearArmed = false;
        let clearTimer = 0;

        const getMapLayers = (mName) => {
            const atlasEntry = ensureAtlasMap(mName).entry;
            const visited = atlasEntry.visited;
            const loot = atlasEntry.loot;
            const tmCache = state.tileMemoryMaps.get(mName);
            const liveKey = mName === curMapName ? `${state.roadTiles.size}:${state.blockedTiles.size}:${state.doorTiles.size}:${state.walkableTiles.size}` : '';
            const cKey = `${mName}|${tmCache ? tmCache.size : 0}|${visited.size}|${loot.size}|${liveKey}`;
            if (layerCache.key === cKey && layerCache.data) return layerCache.data;

            const seen = new Map(); // "x,y" -> 'road' | 'solid' | 'door' | 'ground'
            const ts = state.tileSize || 30;
            const sprites = [];
            if (tmCache) {
                for (const rec of tmCache.values()) {
                    if (rec && rec.imgSrc) sprites.push(rec);
                    const cls = classifyTerrainObject(rec.imgSrc).classification;
                    const gx = Math.round(rec.left / ts);
                    const gy = Math.round(-rec.top / ts);
                    const cols = Math.max(1, Math.min(12, Math.round((rec.width || ts) / ts)));
                    const rows = Math.max(1, Math.min(12, Math.round((rec.height || ts) / ts)));
                    for (let cx = 0; cx < cols; cx++) {
                        for (let ry = 0; ry < rows; ry++) {
                            const k = `${gx + cx},${gy - ry}`;
                            const prev = seen.get(k);
                            if (cls === 'door') seen.set(k, 'door');
                            else if (cls === 'solid' && prev !== 'door') seen.set(k, 'solid');
                            else if (cls === 'road' && !prev) seen.set(k, 'road');
                            else if (!prev) seen.set(k, 'ground');
                        }
                    }
                }
                sprites.sort((a, b) => ((Number(a.zBucket) || 0) - (Number(b.zBucket) || 0)) || ((Number(a.order) || 0) - (Number(b.order) || 0)));
            }
            if (mName === curMapName) {
                for (const k of state.roadTiles) if (!seen.has(k)) seen.set(k, 'road');
                for (const k of state.blockedTiles) seen.set(k, 'solid');
                for (const k of state.doorTiles) seen.set(k, 'door');
                for (const k of state.walkableTiles) if (!seen.has(k)) seen.set(k, 'ground');
            }

            let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
            const touch = (x, y) => {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            };
            const visitedPts = [];
            for (const k of visited) {
                const [x, y] = k.split(',').map(Number);
                visitedPts.push([x, y]);
                touch(x, y);
            }
            const seenPts = [];
            const frontier = []; // walkable mapped tiles adjacent to dark unexplored space!
            for (const [k, kind] of seen.entries()) {
                const [x, y] = k.split(',').map(Number);
                seenPts.push([x, y, kind]);
                touch(x, y);
                if (kind !== 'solid') {
                    if (!seen.has(`${x + 1},${y}`) || !seen.has(`${x - 1},${y}`) || !seen.has(`${x},${y + 1}`) || !seen.has(`${x},${y - 1}`)) {
                        frontier.push([x, y]);
                    }
                }
            }
            for (const it of loot.values()) touch(it.x, it.y);
            if (mName === curMapName && state.playerPos) touch(state.playerPos.x, state.playerPos.y);
            const bounds = Number.isFinite(minX) ? { minX, maxX, minY, maxY } : { minX: -15, maxX: 15, minY: -15, maxY: 15 };

            const data = { visited, visitedPts, seen, seenPts, loot, sprites, frontier, bounds };
            layerCache = { key: cKey, data };
            return data;
        };

        const ensureBakedCanvases = (layers) => {
            const b = layers.bounds;
            const cols = Math.max(1, (b.maxX - b.minX) + 1);
            const rows = Math.max(1, (b.maxY - b.minY) + 1);
            const ts = state.tileSize || 30;
            const scale = Math.max(4, Math.min(12, Math.floor(2400 / Math.max(cols, rows))));
            const baseKey = `${selectedMap}|${layers.sprites.length}|${layers.seenPts.length}|${scale}|${b.minX},${b.maxY}`;
            const maskKey = `${baseKey}|${layers.visitedPts.length}`;

            if (baked.key !== baseKey) {
                baked.key = baseKey;
                baked.bounds = b;
                baked.scale = scale;

                // 1. Pre-bake real sprites ONCE onto offscreen canvas
                const sc = createOffscreen(cols * scale, rows * scale);
                const sctx = sc.getContext('2d');
                if (sctx) {
                    sctx.fillStyle = '#dde5ee';
                    for (let i = 0; i < layers.seenPts.length; i++) {
                        const [x, y] = layers.seenPts[i];
                        sctx.fillRect((x - b.minX) * scale, (b.maxY - y) * scale, scale + 0.35, scale + 0.35);
                    }
                    for (let i = 0; i < layers.visitedPts.length; i++) {
                        const [x, y] = layers.visitedPts[i];
                        sctx.fillRect((x - b.minX) * scale, (b.maxY - y) * scale, scale + 0.35, scale + 0.35);
                    }
                    for (let i = 0; i < layers.sprites.length; i++) {
                        const rec = layers.sprites[i];
                        const dx = (rec.left / ts - b.minX) * scale;
                        const dy = (b.maxY - (-rec.top / ts)) * scale;
                        const dw = ((rec.width || ts) / ts) * scale;
                        const dh = ((rec.height || ts) / ts) * scale;
                        const entry = getOrLoadImg(rec.imgSrc);
                        if (entry && entry.ok) {
                            try { sctx.drawImage(entry.img, dx, dy, dw, dh); } catch (_) {}
                        } else if (!entry || !entry.err) {
                            const cls = classifyTerrainObject(rec.imgSrc).classification;
                            sctx.fillStyle = cls === 'door' ? '#14b8a6' : (cls === 'solid' ? '#64748b' : (cls === 'road' ? '#94a3b8' : '#cbd5e1'));
                            sctx.fillRect(dx, dy, Math.max(1, dw), Math.max(1, dh));
                        }
                    }
                }
                baked.spriteCanvas = sc;

                // 2. Pre-bake tiny 1px-per-tile schematic canvas (instant fallback!)
                const sh = createOffscreen(cols, rows);
                const shCtx = sh.getContext('2d');
                if (shCtx) {
                    for (let i = 0; i < layers.seenPts.length; i++) {
                        const [x, y, kind] = layers.seenPts[i];
                        shCtx.fillStyle = kind === 'door' ? '#14b8a6' : (kind === 'solid' ? '#1e293b' : (kind === 'road' ? '#94a3b8' : '#475569'));
                        shCtx.fillRect(x - b.minX, b.maxY - y, 1, 1);
                    }
                }
                baked.schematicCanvas = sh;
                baked.maskKey = '';
            }

            if (baked.maskKey !== maskKey) {
                baked.maskKey = maskKey;
                // 3. Pre-bake tiny 1px-per-tile unwalked dim mask (clears every walked tile so walked stays 100% BRIGHT!)
                const dm = createOffscreen(cols, rows);
                const dctx = dm.getContext('2d');
                if (dctx) {
                    dctx.fillStyle = 'rgba(8, 15, 32, 0.46)';
                    for (let i = 0; i < layers.seenPts.length; i++) {
                        const [x, y] = layers.seenPts[i];
                        dctx.fillRect(x - b.minX, b.maxY - y, 1, 1);
                    }
                    for (let i = 0; i < layers.visitedPts.length; i++) {
                        const [x, y] = layers.visitedPts[i];
                        dctx.clearRect(x - b.minX, b.maxY - y, 1, 1);
                    }
                }
                baked.dimMaskCanvas = dm;

                // 4. Pre-bake tiny 1px-per-tile walked emerald mask
                const vm = createOffscreen(cols, rows);
                const vctx = vm.getContext('2d');
                if (vctx) {
                    vctx.fillStyle = 'rgba(16, 185, 129, 0.34)';
                    for (let i = 0; i < layers.visitedPts.length; i++) {
                        const [x, y] = layers.visitedPts[i];
                        vctx.fillRect(x - b.minX, b.maxY - y, 1, 1);
                    }
                }
                baked.visitedMaskCanvas = vm;
            }
        };

        const fitView = () => {
            const layers = getMapLayers(selectedMap);
            const b = layers.bounds;
            const cw = wrap.clientWidth || 640;
            const ch = wrap.clientHeight || 420;
            const spanX = Math.max(8, (b.maxX - b.minX) + 6);
            const spanY = Math.max(8, (b.maxY - b.minY) + 6);
            view.cx = (b.minX + b.maxX) / 2;
            view.cy = (b.minY + b.maxY) / 2;
            view.tilePx = Math.max(2, Math.min(28, Math.min(cw / spanX, ch / spanY)));
            scheduleDraw();
        };

        const jumpToNearestUnexplored = () => {
            const layers = getMapLayers(selectedMap);
            const candidates = layers.frontier.length ? layers.frontier : layers.seenPts.filter(([x, y, k]) => k !== 'solid' && !layers.visited.has(`${x},${y}`));
            if (!candidates.length) {
                infoEl.textContent = 'No open unexplored edges found on this map!';
                return;
            }
            const refX = (selectedMap === curMapName && state.playerPos) ? state.playerPos.x : view.cx;
            const refY = (selectedMap === curMapName && state.playerPos) ? state.playerPos.y : view.cy;
            let best = null;
            let bestD = Infinity;
            for (let i = 0; i < candidates.length; i++) {
                const [cx, cy] = candidates[i];
                if (layers.visited.has(`${cx},${cy}`)) continue;
                const d = Math.hypot(cx - refX, cy - refY);
                if (d < bestD) { bestD = d; best = [cx, cy]; }
            }
            if (!best) best = candidates[0];
            view.cx = best[0];
            view.cy = best[1];
            view.tilePx = Math.max(view.tilePx, 10);
            selectedTile = { x: best[0], y: best[1] };
            updateSelectedInfo();
            scheduleDraw();
        };

        const centerOnPlayer = () => {
            if (selectedMap === curMapName && state.playerPos) {
                view.cx = state.playerPos.x;
                view.cy = state.playerPos.y;
                view.tilePx = Math.max(view.tilePx, 12);
                scheduleDraw();
            } else {
                fitView();
            }
        };

        const worldToScreen = (wx, wy, cw, ch) => ({
            sx: cw / 2 + (wx - view.cx) * view.tilePx,
            sy: ch / 2 - (wy - view.cy) * view.tilePx
        });

        const screenToWorld = (sx, sy, cw, ch) => ({
            wx: Math.round(view.cx + (sx - cw / 2) / view.tilePx),
            wy: Math.round(view.cy - (sy - ch / 2) / view.tilePx)
        });

        const describeTile = (tx, ty, layers) => {
            const k = `${tx},${ty}`;
            const status = layers.visited.has(k)
                ? 'Walked'
                : (layers.seen.has(k) ? `Seen (${layers.seen.get(k)}) — not walked` : 'Unexplored');
            const finds = [];
            for (const it of layers.loot.values()) {
                if (it.x === tx && it.y === ty) finds.push(`${it.name}${it.count > 1 ? ` ×${it.count}` : ''}`);
            }
            return { status, finds };
        };

        const draw = () => {
            rafId = 0;
            const cw = wrap.clientWidth || 640;
            const ch = wrap.clientHeight || 420;
            const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
            if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
                canvas.width = Math.round(cw * dpr);
                canvas.height = Math.round(ch * dpr);
                canvas.style.width = `${cw}px`;
                canvas.style.height = `${ch}px`;
            }
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

            // Unexplored background
            ctx.fillStyle = '#090f1d';
            ctx.fillRect(0, 0, cw, ch);

            const tp = view.tilePx;
            const layers = getMapLayers(selectedMap);

            // Subtle background grid
            const step = tp >= 10 ? 1 : (tp >= 4 ? 5 : 10);
            const leftW = Math.floor(view.cx - cw / (2 * tp)) - 1;
            const rightW = Math.ceil(view.cx + cw / (2 * tp)) + 1;
            const botW = Math.floor(view.cy - ch / (2 * tp)) - 1;
            const topW = Math.ceil(view.cy + ch / (2 * tp)) + 1;

            ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            for (let gx = Math.floor(leftW / step) * step; gx <= rightW; gx += step) {
                const { sx } = worldToScreen(gx - 0.5, 0, cw, ch);
                ctx.moveTo(sx, 0); ctx.lineTo(sx, ch);
            }
            for (let gy = Math.floor(botW / step) * step; gy <= topW; gy += step) {
                const { sy } = worldToScreen(0, gy + 0.5, cw, ch);
                ctx.moveTo(0, sy); ctx.lineTo(cw, sy);
            }
            ctx.stroke();

            // 1. ULTRA-FAST GPU BLIT of pre-baked map layer (1 drawImage call instead of 8,803!)
            ensureBakedCanvases(layers);
            const b = baked.bounds;
            const blitX = cw / 2 + (b.minX - view.cx - 0.5) * tp;
            const blitY = ch / 2 - (b.maxY - view.cy + 0.5) * tp;
            const blitW = ((b.maxX - b.minX) + 1) * tp;
            const blitH = ((b.maxY - b.minY) + 1) * tp;

            if (filters.sprites && baked.spriteCanvas) {
                ctx.imageSmoothingEnabled = tp < 14;
                try { ctx.drawImage(baked.spriteCanvas, blitX, blitY, blitW, blitH); } catch (_) {}
            } else if (baked.schematicCanvas) {
                ctx.imageSmoothingEnabled = false;
                try { ctx.drawImage(baked.schematicCanvas, blitX, blitY, blitW, blitH); } catch (_) {}
            }

            // 2. Crisp "Not Walked" dim mask (dims mapped-but-unwalked tiles; walked path stays 100% BRIGHT!)
            if (filters.dimUnwalked && baked.dimMaskCanvas) {
                ctx.imageSmoothingEnabled = false;
                try { ctx.drawImage(baked.dimMaskCanvas, blitX, blitY, blitW, blitH); } catch (_) {}
            }

            // 3. Crisp "Walked" emerald highlight mask (1 drawImage call!)
            if (filters.visited && baked.visitedMaskCanvas) {
                ctx.imageSmoothingEnabled = false;
                try { ctx.drawImage(baked.visitedMaskCanvas, blitX, blitY, blitW, blitH); } catch (_) {}
            }

            // 4. Open Frontier Edges (amber dots/squares along walkable borders touching unexplored dark space!)
            if (filters.frontier && layers.frontier.length) {
                ctx.fillStyle = 'rgba(251, 146, 60, 0.78)';
                ctx.beginPath();
                const frSz = Math.max(2, Math.min(tp * 0.62, 6));
                for (let i = 0; i < layers.frontier.length; i++) {
                    const [fx, fy] = layers.frontier[i];
                    if (fx < leftW || fx > rightW || fy < botW || fy > topW) continue;
                    const { sx, sy } = worldToScreen(fx, fy, cw, ch);
                    ctx.rect(sx - frSz / 2, sy - frSz / 2, frSz, frSz);
                }
                ctx.fill();
            }
            ctx.imageSmoothingEnabled = true;

            // 3. Past Mystery Loot, Chests & Keys
            let giftCount = 0, chestCount = 0, keyCount = 0;
            for (const it of layers.loot.values()) {
                if (it.kind === 'gift') giftCount++;
                else if (it.kind === 'key') keyCount++;
                else chestCount++;
                if (it.kind === 'gift' && !filters.gift) continue;
                if (it.kind === 'key' && !filters.key) continue;
                if (it.kind.includes('chest') && !filters.chest) continue;
                if (it.x < leftW || it.x > rightW || it.y < botW || it.y > topW) continue;
                const { sx, sy } = worldToScreen(it.x, it.y, cw, ch);
                const r = Math.max(3.5, Math.min(8, tp * 0.42));
                if (it.kind === 'gift') {
                    ctx.fillStyle = '#fde047';
                    ctx.beginPath();
                    ctx.arc(sx, sy, r, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
                    ctx.lineWidth = 1;
                    ctx.stroke();
                } else if (it.kind === 'key') {
                    ctx.fillStyle = '#4ade80';
                    ctx.beginPath();
                    ctx.moveTo(sx, sy - r - 1);
                    ctx.lineTo(sx + r + 1, sy + r);
                    ctx.lineTo(sx - r - 1, sy + r);
                    ctx.closePath();
                    ctx.fill();
                } else {
                    const col = it.kind === 'combo_chest' ? '#38bdf8'
                        : (it.kind === 'silver_chest' ? '#e2e8f0'
                            : (it.kind === 'bronze_chest' ? '#f59e0b' : '#facc15'));
                    ctx.fillStyle = col;
                    ctx.beginPath();
                    ctx.moveTo(sx, sy - r - 1.5);
                    ctx.lineTo(sx + r + 1.5, sy);
                    ctx.lineTo(sx, sy + r + 1.5);
                    ctx.lineTo(sx - r - 1.5, sy);
                    ctx.closePath();
                    ctx.fill();
                    ctx.strokeStyle = 'rgba(15, 23, 42, 0.9)';
                    ctx.lineWidth = 1.2;
                    ctx.stroke();
                }
            }

            // 4. Active waypoint marker
            if (selectedMap === curMapName && state.activeWaypoint && typeof state.activeWaypoint.x === 'number') {
                const { sx, sy } = worldToScreen(state.activeWaypoint.x, state.activeWaypoint.y, cw, ch);
                ctx.strokeStyle = '#22c55e';
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(sx, sy, Math.max(6, tp * 0.55), 0, Math.PI * 2);
                ctx.stroke();
            }

            // 5. Selected tile highlight
            if (selectedTile) {
                const { sx, sy } = worldToScreen(selectedTile.x, selectedTile.y, cw, ch);
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 2;
                ctx.strokeRect(sx - tp / 2, sy - tp / 2, Math.max(4, tp), Math.max(4, tp));
            }

            // 6. Current Player position
            if (selectedMap === curMapName && state.playerPos) {
                const { sx, sy } = worldToScreen(state.playerPos.x, state.playerPos.y, cw, ch);
                ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
                ctx.beginPath();
                ctx.arc(sx, sy, Math.max(7, tp * 0.65), 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = '#38bdf8';
                ctx.beginPath();
                ctx.arc(sx, sy, Math.max(3.5, tp * 0.32), 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 1.5;
                ctx.stroke();
            }

            const loadingNote = pendingImgLoads > 0 ? ` · Loading ${pendingImgLoads} sprites…` : '';
            statsEl.textContent = `Mapped: ${formatNumber(layers.seen.size)} · Walked: ${formatNumber(layers.visited.size)} · Gifts: ${giftCount} · Chests: ${chestCount} · Keys: ${keyCount}${loadingNote}`;
        };

        const scheduleDraw = () => {
            if (!rafId) rafId = requestAnimationFrame(draw);
        };

        const updateSelectedInfo = () => {
            if (!selectedTile) {
                infoEl.textContent = 'Tap/click any tile to inspect or route';
                routeBtn.style.display = 'none';
                return;
            }
            const layers = getMapLayers(selectedMap);
            const { status, finds } = describeTile(selectedTile.x, selectedTile.y, layers);
            const findText = finds.length ? ` · Past: ${finds.join(', ')}` : '';
            infoEl.textContent = `(${selectedTile.x}, ${selectedTile.y}) — ${status}${findText}`;
            routeBtn.style.display = selectedMap === curMapName ? 'inline-flex' : 'none';
        };

        const close = () => {
            closed = true;
            if (rafId) cancelAnimationFrame(rafId);
            if (bakeTimer) clearTimeout(bakeTimer);
            window.removeEventListener('keydown', onKey);
            window.removeEventListener('resize', scheduleDraw);
            modal.remove();
        };
        const onKey = (e) => { if (e.key === 'Escape') close(); };
        window.addEventListener('keydown', onKey);
        window.addEventListener('resize', scheduleDraw);

        modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
        modal.querySelector('#cths-atlas-close').addEventListener('click', close);
        modal.querySelector('#cths-atlas-zoom-in').addEventListener('click', () => {
            view.tilePx = Math.min(36, view.tilePx * 1.35);
            scheduleDraw();
        });
        modal.querySelector('#cths-atlas-zoom-out').addEventListener('click', () => {
            view.tilePx = Math.max(2, view.tilePx / 1.35);
            scheduleDraw();
        });
        modal.querySelector('#cths-atlas-fit').addEventListener('click', fitView);
        modal.querySelector('#cths-atlas-me').addEventListener('click', centerOnPlayer);
        modal.querySelector('#cths-atlas-next')?.addEventListener('click', jumpToNearestUnexplored);

        mapSel.addEventListener('change', () => {
            selectedMap = mapSel.value;
            selectedTile = null;
            updateSelectedInfo();
            loadSavedMapCache(selectedMap, () => {
                if (!closed) fitView();
            });
            fitView();
        });

        modal.querySelectorAll('.cths-atlas-chip').forEach((chip) => {
            chip.addEventListener('click', () => {
                const key = chip.dataset.f;
                filters[key] = !filters[key];
                chip.classList.toggle('active', filters[key]);
                scheduleDraw();
            });
        });

        routeBtn.addEventListener('click', () => {
            if (!selectedTile || selectedMap !== curMapName) return;
            state.dismissedCoords.delete(`${selectedTile.x},${selectedTile.y}`);
            state.activeWaypoint = {
                kind: 'coord',
                x: selectedTile.x,
                y: selectedTile.y,
                label: `Map Pin → (${selectedTile.x}, ${selectedTile.y})`,
                detail: 'Explorer Map pin',
                source: 'manual'
            };
            close();
            renderGuidanceUI();
        });

        clearBtn.addEventListener('click', () => {
            if (!clearArmed) {
                clearArmed = true;
                clearBtn.textContent = 'Confirm Clear?';
                if (clearTimer) clearTimeout(clearTimer);
                clearTimer = setTimeout(() => { clearArmed = false; clearBtn.textContent = 'Clear Map'; }, 3000);
                return;
            }
            clearArmed = false;
            clearBtn.textContent = 'Clear Map';
            clearAtlasMap(selectedMap);
            layerCache.key = '';
            baked.key = '';
            baked.maskKey = '';
            selectedTile = null;
            updateSelectedInfo();
            scheduleDraw();
        });

        // Mouse wheel zoom toward cursor
        canvas.addEventListener('wheel', (e) => {
            e.preventDefault();
            const rect = canvas.getBoundingClientRect();
            const mx = e.clientX - rect.left;
            const my = e.clientY - rect.top;
            const cw = rect.width;
            const ch = rect.height;
            const beforeX = view.cx + (mx - cw / 2) / view.tilePx;
            const beforeY = view.cy - (my - ch / 2) / view.tilePx;
            const factor = e.deltaY < 0 ? 1.22 : 1 / 1.22;
            view.tilePx = Math.max(2, Math.min(36, view.tilePx * factor));
            view.cx = beforeX - (mx - cw / 2) / view.tilePx;
            view.cy = beforeY + (my - ch / 2) / view.tilePx;
            scheduleDraw();
        }, { passive: false });

        // Drag pan + pinch zoom + click/tap inspect
        const pointers = new Map();
        let dragStart = null;
        let movedDist = 0;
        let pinchDist = 0;

        canvas.addEventListener('pointerdown', (e) => {
            canvas.setPointerCapture?.(e.pointerId);
            pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (pointers.size === 1) {
                dragStart = { x: e.clientX, y: e.clientY, cx: view.cx, cy: view.cy };
                movedDist = 0;
            } else if (pointers.size === 2) {
                const pts = Array.from(pointers.values());
                pinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
                dragStart = null;
            }
        });

        canvas.addEventListener('pointermove', (e) => {
            if (pointers.has(e.pointerId)) {
                pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
                if (pointers.size === 2) {
                    const pts = Array.from(pointers.values());
                    const d = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
                    if (pinchDist > 8 && d > 8) {
                        view.tilePx = Math.max(2, Math.min(36, view.tilePx * (d / pinchDist)));
                        pinchDist = d;
                        scheduleDraw();
                    }
                    return;
                }
                if (dragStart) {
                    const dx = e.clientX - dragStart.x;
                    const dy = e.clientY - dragStart.y;
                    movedDist = Math.max(movedDist, Math.hypot(dx, dy));
                    view.cx = dragStart.cx - dx / view.tilePx;
                    view.cy = dragStart.cy + dy / view.tilePx;
                    tooltipEl.style.display = 'none';
                    scheduleDraw();
                    return;
                }
            }
            // Hover tooltip (mouse only)
            if (e.pointerType === 'mouse') {
                const rect = canvas.getBoundingClientRect();
                const mx = e.clientX - rect.left;
                const my = e.clientY - rect.top;
                const { wx, wy } = screenToWorld(mx, my, rect.width, rect.height);
                if (!hoverTile || hoverTile.x !== wx || hoverTile.y !== wy) {
                    hoverTile = { x: wx, y: wy };
                    const layers = getMapLayers(selectedMap);
                    const { status, finds } = describeTile(wx, wy, layers);
                    tooltipEl.textContent = `(${wx}, ${wy}) · ${status}${finds.length ? ` · ${finds.join(', ')}` : ''}`;
                }
                tooltipEl.style.left = `${Math.min(rect.width - 140, mx + 12)}px`;
                tooltipEl.style.top = `${Math.max(8, my - 26)}px`;
                tooltipEl.style.display = 'block';
            }
        });

        const endPointer = (e) => {
            const wasSingle = pointers.size === 1 && dragStart;
            pointers.delete(e.pointerId);
            if (wasSingle && movedDist < 6) {
                const rect = canvas.getBoundingClientRect();
                const { wx, wy } = screenToWorld(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height);
                selectedTile = { x: wx, y: wy };
                updateSelectedInfo();
                scheduleDraw();
            }
            if (pointers.size === 0) { dragStart = null; pinchDist = 0; }
        };
        canvas.addEventListener('pointerup', endPointer);
        canvas.addEventListener('pointercancel', endPointer);
        canvas.addEventListener('pointerleave', () => { tooltipEl.style.display = 'none'; });

        // Hydrate ALL saved map names & selected map's real sprites from IndexedDB
        openTileMemoryDb().then((db) => {
            if (!db || closed) return;
            try {
                const tx = db.transaction(TM_STORE, 'readonly');
                const store = tx.objectStore(TM_STORE);
                const req = typeof store.getAllKeys === 'function' ? store.getAllKeys() : store.getAll();
                req.onsuccess = () => {
                    if (closed) return;
                    const rows = Array.isArray(req.result) ? req.result : [];
                    const names = rows.map((r) => (typeof r === 'string' ? r : r?.mapName)).filter(Boolean);
                    let addedAny = false;
                    for (const n of names) {
                        if (!mapNamesSet.has(n)) { mapNamesSet.add(n); addedAny = true; }
                    }
                    if (addedAny) {
                        const sorted = Array.from(mapNamesSet).sort((a, b) => a.localeCompare(b));
                        mapSel.innerHTML = sorted.map((n) => `<option value="${escapeHtml(n)}" ${n === selectedMap ? 'selected' : ''}>${escapeHtml(n)}</option>`).join('');
                    }
                };
            } catch (_) {}
        });
        loadSavedMapCache(selectedMap, () => {
            if (!closed) { layerCache.key = ''; baked.key = ''; baked.maskKey = ''; fitView(); }
        });

        fitView();
        if (selectedMap === curMapName && state.playerPos) {
            view.cx = state.playerPos.x;
            view.cy = state.playerPos.y;
            view.tilePx = Math.max(view.tilePx, 8);
            scheduleDraw();
        }
    }

    // =========================================================================
    // 12. ITEMS FOUND TABLE PAGE (SPA-Aware)
    // =========================================================================
    function renderItemsTablePage() {
        waitForElement('.content-wrapper', 15000).then((wrapper) => {
            if (document.getElementById('cths-items-page')) return;
            const box = document.createElement('div');
            box.id = 'cths-items-page';
            box.className = 'cths-items-page';
            box.innerHTML = `
                <div class="cths-items-header">
                    <h3>Christmas Town Loot Tracker</h3>
                    <div class="cths-items-btns">
                        <button type="button" id="cths-delete-finds" class="cths-btn-danger">Delete Finds</button>
                        <button type="button" id="cths-back-ct" class="cths-btn-primary">Back to Christmas Town</button>
                    </div>
                </div>
                <div id="cths-items-status"></div>
                <div id="cths-items-table-wrap"></div>
            `;
            wrapper.appendChild(box);

            let rowsData = [];
            let sortCol = 'total';
            let sortDir = -1;

            const loadRows = () => {
                const rawInfo = localStorage.getItem('ctHelperItemInfo');
                const marketItems = rawInfo ? (JSON.parse(rawInfo).items || {}) : {};
                const savedItems = getRecordedPrizes().items || {};
                const entries = Object.entries(savedItems);

                if (!entries.length) {
                    box.querySelector('#cths-items-status').innerHTML =
                        '<p class="cths-muted">You haven\'t found any items yet.</p>';
                    box.querySelector('#cths-items-table-wrap').innerHTML = '';
                    return;
                }

                rowsData = entries.map(([id, count]) => {
                    const meta = marketItems[id] || { name: `Item #${id}`, value: 0 };
                    const qty = Number(count) || 0;
                    const unit = Number(meta.value) || 0;
                    return { id, name: meta.name, count: qty, unit, total: qty * unit };
                });
                drawTable();
            };

            const drawTable = () => {
                rowsData.sort((a, b) => {
                    const av = a[sortCol], bv = b[sortCol];
                    if (typeof av === 'string') return av.localeCompare(bv) * sortDir;
                    return (av - bv) * sortDir;
                });

                let totalVal = 0;
                let totalCount = 0;
                const bodyHtml = rowsData.map((r) => {
                    totalVal += r.total;
                    totalCount += r.count;
                    return `
                        <tr>
                            <td><img src="/images/items/${escapeHtml(r.id)}/medium.png" alt="${escapeHtml(r.name)}" loading="lazy"></td>
                            <td>${escapeHtml(r.name)}</td>
                            <td>${formatNumber(r.count)}</td>
                            <td>$${formatNumber(r.unit)}</td>
                            <td>$${formatNumber(r.total)}</td>
                        </tr>
                    `;
                }).join('');

                const arrow = (col) => sortCol === col ? (sortDir === 1 ? ' ▲' : ' ▼') : '';
                box.querySelector('#cths-items-table-wrap').innerHTML = `
                    <table class="cths-loot-table">
                        <thead>
                            <tr>
                                <th>Item</th>
                                <th data-sort="name">Name${arrow('name')}</th>
                                <th data-sort="count">Amount${arrow('count')}</th>
                                <th data-sort="unit">Price${arrow('unit')}</th>
                                <th data-sort="total">Total${arrow('total')}</th>
                            </tr>
                        </thead>
                        <tbody>${bodyHtml}</tbody>
                    </table>
                    <div class="cths-loot-summary">
                        <span><strong>Total Value:</strong> $${formatNumber(totalVal)}</span>
                        <span><strong>Total Items:</strong> ${formatNumber(totalCount)}</span>
                        <span><strong>Avg Value:</strong> $${formatNumber(totalCount ? Math.round(totalVal / totalCount) : 0)}</span>
                    </div>
                `;
            };

            box.addEventListener('click', (e) => {
                const th = e.target.closest('th[data-sort]');
                if (th) {
                    const col = th.dataset.sort;
                    if (sortCol === col) sortDir *= -1;
                    else { sortCol = col; sortDir = col === 'name' ? 1 : -1; }
                    drawTable();
                    return;
                }
                if (e.target.id === 'cths-back-ct') {
                    window.location.href = 'https://www.torn.com/christmas_town.php';
                } else if (e.target.id === 'cths-delete-finds') {
                    box.querySelector('#cths-items-status').innerHTML = `
                        <div class="cths-confirm-bar">
                            <span>Delete all recorded finds?</span>
                            <button type="button" id="cths-confirm-yes" class="cths-btn-danger">Yes, Delete</button>
                            <button type="button" id="cths-confirm-no" class="cths-btn-secondary">Cancel</button>
                        </div>
                    `;
                } else if (e.target.id === 'cths-confirm-yes') {
                    localStorage.setItem('ctHelperFound', JSON.stringify({ items: {} }));
                    box.querySelector('#cths-items-status').innerHTML = '<p class="cths-success">Finds cleared!</p>';
                    box.querySelector('#cths-items-table-wrap').innerHTML = '';
                } else if (e.target.id === 'cths-confirm-no') {
                    box.querySelector('#cths-items-status').innerHTML = '';
                }
            });

            loadRows();
        }).catch(() => {});
    }

    // =========================================================================
    // 13. GPU-ACCELERATED CSS & SMOOTH TRANSITION ENGINE
    // =========================================================================
    function injectBaseStyles() {
        injectStyle('cths-base-css', `
            :root {
                --cths-ease: cubic-bezier(0.22, 1, 0.36, 1);
                --cths-bg: rgba(24, 28, 36, 0.94);
                --cths-border: rgba(255, 255, 255, 0.12);
                --cths-text: #e8edf2;
                --cths-accent: #38bdf8;
                --cths-green: #22c55e;
                --cths-red: #ef4444;
                --cths-orange: #f59e0b;
            }

            /* === TORN SMOOTH MAP, TILE, CHARACTER & UI TRANSITION ENGINE === */
            html.cths-smooth-on #christmastownroot .user-map-container,
            html.cths-smooth-on #christmastownroot .map-overview {
                transition: width 240ms var(--cths-ease), height 240ms var(--cths-ease);
            }
            html.cths-smooth-on #christmastownroot #world {
                will-change: transform, left, top;
                backface-visibility: hidden;
                transition: transform 90ms cubic-bezier(0.25, 0.46, 0.45, 0.94),
                            left 90ms cubic-bezier(0.25, 0.46, 0.45, 0.94),
                            top 90ms cubic-bezier(0.25, 0.46, 0.45, 0.94);
            }
            html.cths-smooth-on #christmastownroot .ct-user {
                will-change: left, top;
                backface-visibility: hidden;
                transition: left 90ms cubic-bezier(0.25, 0.46, 0.45, 0.94),
                            top 90ms cubic-bezier(0.25, 0.46, 0.45, 0.94),
                            opacity 140ms ease;
            }
            html.cths-smooth-on #cths-loot-range-svg {
                transition: transform 90ms cubic-bezier(0.25, 0.46, 0.45, 0.94);
            }
            /* Never interfere with fast-moving minigame targets */
            html.cths-smooth-on #christmastownroot [class*="moving-block"],
            html.cths-smooth-on #christmastownroot [class*="ctMiniGameWrapper"] img,
            html.cths-snap-frame #christmastownroot #world,
            html.cths-snap-frame #christmastownroot .ct-user,
            html.cths-snap-frame #cths-loot-range-svg {
                transition: none !important;
            }
            html.cths-smooth-on #christmastownroot .status-area button,
            html.cths-smooth-on #christmastownroot .status-area a {
                transition: transform 120ms var(--cths-ease), opacity 120ms ease, background-color 140ms ease;
            }
            html.cths-smooth-on #christmastownroot .status-area button:active {
                transform: scale(0.96);
            }

            /* === CSS LAYOUT CONTAINMENT (never on #world or .ct-user so overflow:visible stays intact) === */
            #cths-tile-memory-base,
            #cths-tile-memory-overlays,
            #cths-hud,
            .cths-game-box,
            .cths-loot-bar {
                contain: layout style;
            }

            /* === UPGRADED GPU-SMOOTH ANIMATIONS (gated under html.cths-smooth-on) === */
            @keyframes cths-dash-flow {
                to { stroke-dashoffset: -22; }
            }
            @keyframes cths-goal-pulse {
                0%, 100% { opacity: 1; }
                50% { opacity: 0.42; }
            }
            @keyframes cths-item-spawn-in {
                from { opacity: 0; }
                to { opacity: 1; }
            }
            @keyframes cths-loot-corner-breathe {
                0%, 100% { opacity: 1; }
                50% { opacity: 0.55; }
            }
            @keyframes cths-panel-reveal {
                /* Opacity-only reveal: NEVER put transform on minigame wrappers (creates a position:fixed containing block that breaks Word Fixer dragging!) */
                from { opacity: 0; }
                to { opacity: 1; }
            }
            @keyframes cths-banner-slide {
                from { opacity: 0; transform: translate3d(0, -4px, 0); }
                to { opacity: 1; transform: translate3d(0, 0, 0); }
            }
            @keyframes cths-joy-unlock-pulse {
                0%, 100% { opacity: 1; transform: scale(1); }
                50% { opacity: 0.72; transform: scale(1.04); }
            }
            @keyframes cths-player-halo {
                0%, 100% { transform: translate3d(-50%, -50%, 0) scale(0.95); opacity: 0.8; }
                50% { transform: translate3d(-50%, -50%, 0) scale(1.38); opacity: 0.25; }
            }
            @keyframes cths-snow-fall {
                0% { transform: translate3d(0, -16px, 0); opacity: 0; }
                10% { opacity: 1; }
                90% { opacity: 1; }
                100% { transform: translate3d(var(--cths-drift, 14px), 620px, 0); opacity: 0; }
            }

            /* === ZERO-LAG GPU-COMPOSITED GRAPHICS PACK (zero per-tile .ct-object filters/shadows!) === */
            html.cths-gfx-color-boost #christmastownroot #world {
                filter: contrast(1.06) saturate(1.14);
            }
            .cths-night-overlay {
                position: absolute;
                inset: 0;
                z-index: 95;
                pointer-events: none;
                background: radial-gradient(circle at 50% 50%, rgba(15, 28, 56, 0.16) 0%, rgba(10, 18, 40, 0.44) 100%);
                mix-blend-mode: multiply;
            }
            .cths-snow-overlay {
                position: absolute;
                inset: 0;
                z-index: 96;
                pointer-events: none;
                overflow: hidden;
            }
            .cths-flake {
                position: absolute;
                top: 0;
                border-radius: 50%;
                background: rgba(255, 255, 255, 0.92);
                will-change: transform, opacity;
                animation: cths-snow-fall 8s linear infinite;
            }
            html.cths-gfx-modern-ui:not(.cths-compact-prompt) #christmastownroot .status-area-container {
                background: rgba(24, 29, 40, 0.92) !important;
                border: 1px solid rgba(255, 255, 255, 0.1) !important;
                border-radius: 10px !important;
                color: #e2e8f0 !important;
                overflow: hidden;
            }
            html.cths-gfx-modern-ui #christmastownroot .items-container,
            html.cths-gfx-modern-ui #christmastownroot [class*="itemsContainer"] {
                background: rgba(24, 29, 40, 0.92) !important;
                border: 1px solid rgba(255, 255, 255, 0.1) !important;
                border-radius: 10px !important;
                color: #e2e8f0 !important;
            }
            body:not(.dark-mode) html.cths-gfx-modern-ui:not(.cths-compact-prompt) #christmastownroot .status-area-container,
            html.cths-gfx-modern-ui:not(.cths-compact-prompt) body:not(.dark-mode) #christmastownroot .status-area-container,
            html.cths-gfx-modern-ui body:not(.dark-mode) #christmastownroot .items-container,
            html.cths-gfx-modern-ui body:not(.dark-mode) #christmastownroot [class*="itemsContainer"] {
                background: rgba(248, 250, 252, 0.94) !important;
                border: 1px solid rgba(15, 23, 42, 0.12) !important;
                color: #0f172a !important;
            }
            html.cths-gfx-player-halo #christmastownroot .ct-user:has(.you) {
                overflow: visible !important;
            }
            html.cths-gfx-player-halo #christmastownroot .ct-user:has(.you)::before {
                content: "";
                position: absolute;
                top: var(--cths-player-cy, 50%);
                left: var(--cths-player-cx, 50%);
                width: 28px;
                height: 28px;
                border-radius: 50%;
                border: 2px solid rgba(56, 189, 248, 0.9);
                background: radial-gradient(circle, rgba(56, 189, 248, 0.34) 0%, rgba(56, 189, 248, 0) 70%);
                pointer-events: none;
                z-index: -1;
                will-change: transform, opacity;
                animation: cths-player-halo 2.1s ease-in-out infinite;
            }
            html.cths-gfx-player-halo #cths-path-svg polyline.cths-route-line {
                animation: cths-dash-flow 1.1s linear infinite;
            }
            html.cths-smooth-on .cths-path-svg circle.cths-goal-ring {
                will-change: opacity;
                animation: cths-goal-pulse 1.5s ease-in-out infinite;
            }
            html.cths-smooth-on #christmastownroot .items-layer .ct-item {
                animation: cths-item-spawn-in 240ms var(--cths-ease) both;
            }
            html.cths-smooth-on #cths-loot-range-svg path {
                will-change: opacity;
                animation: cths-loot-corner-breathe 2.8s ease-in-out infinite;
            }
            html.cths-smooth-on #christmastownroot [class*="santaMessageWrapper"],
            html.cths-smooth-on #christmastownroot [class*="ctMiniGameWrapper"] {
                animation: cths-panel-reveal 220ms var(--cths-ease);
            }
            html.cths-smooth-on #cths-guidance-banner.cths-open,
            html.cths-smooth-on #cths-daily-bar,
            html.cths-smooth-on #cths-prompt-log {
                animation: cths-banner-slide 180ms var(--cths-ease) both;
            }
            html.cths-smooth-on .cths-modal-card {
                transform: translate3d(0, 8px, 0) scale(0.97);
                transition: transform 200ms var(--cths-ease);
            }
            html.cths-smooth-on .cths-modal-backdrop.cths-open .cths-modal-card {
                transform: translate3d(0, 0, 0) scale(1);
            }
            .cths-poi-chip,
            .cths-daily-chip,
            .cths-loot-wave-pill,
            .cths-wp-go,
            .cths-wp-clear,
            .cths-log-toggle {
                transition: transform 120ms var(--cths-ease), opacity 120ms ease, background-color 140ms ease, border-color 140ms ease;
            }
            .cths-poi-chip:active,
            .cths-daily-chip:active,
            .cths-loot-wave-pill:active,
            .cths-wp-go:active,
            .cths-wp-clear:active,
            .cths-log-toggle:active {
                transform: scale(0.95);
            }

            .ct-user-wrap .user-map:before { display: none; }

            /* === HUD BAR === */
            .cths-hud {
                background: #f3f5f8;
                border: 1px solid #d0d7de;
                border-radius: 10px;
                margin-bottom: 8px;
                overflow: hidden;
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            }
            body.dark-mode .cths-hud {
                background: #1f242d;
                border-color: #343d4c;
                color: var(--cths-text);
            }
            .cths-hud-header {
                display: flex;
                justify-content: space-between;
                align-items: center;
                padding: 6px 10px;
                background: var(--ct-title-bg, linear-gradient(180deg, #2b3240, #1f2530));
                border-bottom: 1px solid var(--ct-hud-title-border-color, rgba(255,255,255,0.08));
                color: var(--ct-title-font-color, #fff);
                gap: 6px;
                flex-wrap: wrap;
            }
            .cths-hud-title {
                font-weight: 700;
                font-size: 14px;
                display: flex;
                align-items: center;
                gap: 6px;
                white-space: nowrap;
            }
            .cths-badge {
                font-size: 10px;
                padding: 2px 6px;
                border-radius: 999px;
                background: rgba(56, 189, 248, 0.2);
                color: #38bdf8;
                font-weight: 600;
            }
            .cths-hud-controls { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
            .cths-btn {
                width: 28px;
                height: 26px;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                border: 1px solid transparent;
                border-radius: 6px;
                background: rgba(255, 255, 255, 0.08);
                cursor: pointer;
                font-size: 14px;
                line-height: 1;
                transition: transform 120ms var(--cths-ease), background-color 140ms ease, border-color 140ms ease;
            }
            .cths-btn:hover { transform: translateY(-1px); background: rgba(255, 255, 255, 0.16); }
            .cths-btn:active { transform: scale(0.92); }
            .cths-btn.cths-btn-active {
                background: rgba(56, 189, 248, 0.25);
                border-color: rgba(56, 189, 248, 0.75);
            }

            /* === MANUAL WAYPOINT & PROMPT LOG TOOLBAR === */
            .cths-nav-toolbar {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                flex-wrap: wrap;
                padding: 5px 10px;
                border-bottom: 1px solid rgba(255, 255, 255, 0.06);
                background: rgba(0, 0, 0, 0.14);
                font-size: 12px;
            }
            .cths-wp-form { display: flex; align-items: center; gap: 6px; }
            .cths-wp-lbl { font-weight: 700; opacity: 0.75; }
            .cths-wp-input {
                width: 118px;
                padding: 3px 7px;
                border-radius: 5px;
                border: 1px solid rgba(255, 255, 255, 0.18);
                background: rgba(15, 23, 42, 0.65);
                color: #f8fafc;
                font-size: 11.5px;
                outline: none;
            }
            body:not(.dark-mode) .cths-wp-input {
                background: #ffffff;
                color: #0f172a;
                border-color: #cbd5e1;
            }
            .cths-wp-go, .cths-wp-clear, .cths-log-toggle {
                padding: 3px 8px;
                border-radius: 5px;
                border: 1px solid rgba(56, 189, 248, 0.45);
                background: rgba(56, 189, 248, 0.16);
                color: #38bdf8;
                font-size: 11px;
                font-weight: 700;
                cursor: pointer;
            }
            body:not(.dark-mode) .cths-wp-go,
            body:not(.dark-mode) .cths-wp-clear,
            body:not(.dark-mode) .cths-log-toggle {
                color: #0369a1;
            }
            .cths-wp-clear { border-color: rgba(148, 163, 184, 0.35); background: transparent; color: inherit; }
            .cths-prompt-log {
                display: flex;
                flex-direction: column;
                gap: 4px;
                padding: 6px 10px;
                max-height: 120px;
                overflow-y: auto;
                border-bottom: 1px solid rgba(255, 255, 255, 0.08);
                background: rgba(0, 0, 0, 0.24);
            }
            .cths-log-empty { font-size: 11px; opacity: 0.65; font-style: italic; }
            .cths-log-entry {
                font-size: 11px;
                padding: 4px 8px;
                border-radius: 5px;
                background: rgba(56, 189, 248, 0.1);
                border-left: 3px solid #38bdf8;
            }
            .cths-log-entry[data-kind="warn"] { border-left-color: #ef4444; background: rgba(239, 68, 68, 0.12); }
            .cths-log-entry[data-kind="hint"] { border-left-color: #22c55e; background: rgba(34, 197, 94, 0.12); }
            .cths-log-head { display: flex; justify-content: space-between; gap: 6px; margin-bottom: 1px; }
            .cths-log-head span { opacity: 0.65; font-size: 10px; white-space: nowrap; }
            .cths-log-body { opacity: 0.85; line-height: 1.3; }

            /* === SMART PROMPT GUIDANCE BANNER === */
            .cths-guidance-banner {
                display: none;
                align-items: center;
                justify-content: space-between;
                gap: 10px;
                padding: 8px 12px;
                border-bottom: 1px solid rgba(255, 255, 255, 0.08);
                background: rgba(56, 189, 248, 0.14);
                color: #e0f2fe;
                font-size: 12.5px;
            }
            .cths-guidance-banner.cths-open { display: flex; }
            .cths-guidance-banner[data-kind="warn"] {
                background: rgba(239, 68, 68, 0.18);
                color: #fee2e2;
            }
            .cths-guidance-banner[data-kind="hint"] {
                background: rgba(34, 197, 94, 0.16);
                color: #dcfce7;
            }
            body:not(.dark-mode) .cths-guidance-banner { color: #0c4a6e; }
            body:not(.dark-mode) .cths-guidance-banner[data-kind="warn"] { color: #991b1b; }
            body:not(.dark-mode) .cths-guidance-banner[data-kind="hint"] { color: #166534; }
            .cths-guide-left { display: flex; align-items: center; gap: 10px; min-width: 0; }
            .cths-guide-arrow {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                width: 26px;
                height: 26px;
                flex-shrink: 0;
                border-radius: 50%;
                background: rgba(56, 189, 248, 0.25);
                color: #38bdf8;
                font-size: 14px;
                will-change: transform;
                transition: transform 220ms var(--cths-ease);
            }
            .cths-guide-icon { font-size: 18px; flex-shrink: 0; }
            .cths-guide-text { min-width: 0; }
            .cths-guide-title { font-weight: 700; line-height: 1.3; }
            .cths-guide-sub {
                font-size: 11px;
                opacity: 0.88;
                line-height: 1.35;
                white-space: normal;
                margin-top: 3px;
            }
            .cths-poi-chips {
                display: flex;
                flex-wrap: wrap;
                gap: 5px;
                margin: 4px 0 2px;
            }
            .cths-poi-chip {
                padding: 2px 8px;
                border-radius: 999px;
                border: 1px solid rgba(56, 189, 248, 0.45);
                background: rgba(15, 23, 42, 0.55);
                color: #e0f2fe;
                font-size: 10.5px;
                font-weight: 700;
                cursor: pointer;
            }
            .cths-poi-chip.active {
                background: rgba(56, 189, 248, 0.35);
                border-color: #38bdf8;
                color: #ffffff;
            }
            .cths-poi-chip[data-poi-kind="obj"] { border-color: rgba(250, 204, 21, 0.65); }
            .cths-poi-chip[data-poi-kind="flavor"] { opacity: 0.72; }
            .cths-guide-close {
                background: rgba(0, 0, 0, 0.2);
                color: inherit;
                border: none;
                border-radius: 50%;
                width: 22px;
                height: 22px;
                flex-shrink: 0;
                cursor: pointer;
                font-size: 11px;
            }

            /* === ON-MAP FLOATING LIVE COMPASS (Always above Extended Fog z-index: 99) === */
            .cths-map-compass {
                position: absolute;
                top: 10px;
                right: 10px;
                z-index: 150;
                pointer-events: none;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                min-width: 54px;
                padding: 6px 8px;
                border-radius: 10px;
                background: rgba(15, 23, 42, 0.86);
                border: 1px solid rgba(56, 189, 248, 0.65);
                box-shadow: 0 4px 16px rgba(0, 0, 0, 0.45);
                backdrop-filter: blur(4px);
                opacity: 0;
                transform: scale(0.85);
                transition: opacity 180ms var(--cths-ease), transform 180ms var(--cths-ease);
            }
            .cths-map-compass.cths-open { opacity: 1; transform: scale(1); }
            .cths-map-compass[data-kind="warn"] { border-color: rgba(239, 68, 68, 0.75); }
            .cths-compass-arrow {
                font-size: 20px;
                line-height: 1;
                color: #38bdf8;
                will-change: transform;
                transition: transform 220ms var(--cths-ease);
            }
            .cths-map-compass[data-kind="warn"] .cths-compass-arrow { color: #f87171; }
            .cths-compass-text {
                margin-top: 3px;
                font-size: 10px;
                font-weight: 800;
                color: #f8fafc;
                white-space: nowrap;
            }

            /* === NEARBY ITEMS / CHESTS === */
            .cths-hud-body { display: flex; gap: 8px; padding: 8px; }
            .cths-nearby-col {
                flex: 1;
                background: rgba(0, 0, 0, 0.04);
                border: 1px solid rgba(0, 0, 0, 0.08);
                border-radius: 8px;
                padding: 6px 8px;
                min-height: 36px;
            }
            body.dark-mode .cths-nearby-col {
                background: rgba(0, 0, 0, 0.22);
                border-color: rgba(255, 255, 255, 0.08);
            }
            .cths-col-label {
                font-size: 11px;
                font-weight: 700;
                text-transform: uppercase;
                letter-spacing: 0.5px;
                opacity: 0.65;
                margin-bottom: 4px;
            }
            .cths-list {
                max-height: 78px;
                overflow-y: auto;
                display: flex;
                flex-direction: column;
                gap: 2px;
            }
            .cths-nearby-row {
                background: transparent;
                border: none;
                padding: 2px 4px;
                border-radius: 4px;
                text-align: left;
                font-size: 12px;
                font-weight: 600;
                color: #dc2626;
                cursor: pointer;
                will-change: opacity;
                animation: cths-soft-pulse 1.8s ease-in-out infinite;
                transition: background-color 120ms ease;
            }
            .cths-nearby-row:hover { background: rgba(56, 189, 248, 0.14); }
            body.dark-mode .cths-nearby-row { color: #fde047; }
            .cths-nearby-row span { opacity: 0.8; font-weight: 500; }
            .cths-nearby-row em {
                font-style: normal;
                font-size: 10.5px;
                padding: 1px 5px;
                border-radius: 4px;
                background: rgba(56, 189, 248, 0.2);
                color: #38bdf8;
                margin-left: 4px;
            }
            @keyframes cths-soft-pulse {
                0%, 100% { opacity: 1; }
                50% { opacity: 0.68; }
            }

            /* === MINIGAME HELPER BOX === */
            .cths-game-box {
                margin-bottom: 8px;
                border-radius: 10px;
                overflow: hidden;
                border: 1px solid #343d4c;
                background: #1f242d;
                color: #f1f5f9;
                opacity: 0;
                transform: translate3d(0, -6px, 0);
                transition: opacity 180ms var(--cths-ease), transform 180ms var(--cths-ease);
            }
            .cths-game-box.cths-visible { opacity: 1; transform: translate3d(0, 0, 0); }
            .cths-game-header {
                padding: 6px 12px;
                font-weight: 700;
                font-size: 13px;
                background: rgba(56, 189, 248, 0.16);
                border-bottom: 1px solid rgba(255, 255, 255, 0.08);
            }
            .cths-game-content { padding: 10px 12px; font-size: 14px; max-height: 160px; overflow-y: auto; }
            .cths-success { color: #4ade80; font-weight: 700; }
            .cths-error { color: #f87171; font-weight: 700; }
            /* === LOOT BOX HOST, LOOT WAVE PILL, DAILY CHECKLIST & KEY MATCHER === */
            .cths-player-host { overflow: visible !important; }
            .cths-loot-wave-pill {
                display: inline-flex;
                align-items: center;
                gap: 4px;
                padding: 3px 8px;
                border-radius: 999px;
                border: 1px solid rgba(34, 197, 94, 0.55);
                background: rgba(20, 83, 45, 0.55);
                color: #86efac;
                font-size: 11px;
                font-weight: 700;
                cursor: pointer;
                white-space: nowrap;
                touch-action: manipulation;
            }
            .cths-loot-wave-pill[data-state="slow"] {
                border-color: rgba(245, 158, 11, 0.65);
                background: rgba(120, 53, 15, 0.55);
                color: #fde68a;
            }
            .cths-loot-wave-pill[data-state="dry"] {
                border-color: rgba(239, 68, 68, 0.72);
                background: rgba(127, 29, 29, 0.62);
                color: #fca5a5;
            }
            .cths-daily-bar {
                display: flex;
                flex-wrap: wrap;
                gap: 5px;
                padding: 6px 10px;
                border-bottom: 1px solid rgba(255, 255, 255, 0.08);
                background: rgba(15, 23, 42, 0.45);
            }
            .cths-daily-chip {
                padding: 3px 9px;
                border-radius: 999px;
                border: 1px solid rgba(148, 163, 184, 0.4);
                background: rgba(30, 41, 59, 0.75);
                color: #cbd5e1;
                font-size: 11px;
                font-weight: 600;
                cursor: pointer;
                touch-action: manipulation;
            }
            .cths-daily-chip.done {
                border-color: rgba(34, 197, 94, 0.65);
                background: rgba(20, 83, 45, 0.65);
                color: #86efac;
            }
            .cths-key-ready {
                font-size: 10px;
                font-weight: 700;
                padding: 1px 5px;
                border-radius: 4px;
                background: rgba(34, 197, 94, 0.22);
                color: #4ade80;
                margin-left: 3px;
            }
            .cths-key-locked {
                font-size: 10px;
                font-weight: 600;
                padding: 1px 5px;
                border-radius: 4px;
                background: rgba(100, 116, 139, 0.24);
                color: #94a3b8;
                margin-left: 3px;
            }
            .cths-nearby-row.cths-row-locked { opacity: 0.55; }
            .items-layer .ct-item[data-cths-locked="yes"] {
                opacity: 0.42 !important;
                filter: grayscale(0.55) !important;
            }
            .items-layer .ct-item[data-cths-locked="yes"]::after { display: none !important; }
            .items-layer .ct-item[data-cths-locked="yes"]::before {
                content: "🔒";
                position: absolute;
                top: -6px;
                right: -6px;
                font-size: 10px;
                line-height: 1;
                z-index: 30;
                pointer-events: none;
            }
            .items-layer .ct-item[data-cths-unlockable="yes"] img {
                filter: drop-shadow(0 0 8px rgba(74, 222, 128, 0.7)) !important;
            }
            /* === WORD FIXER VISUAL MOVE GUIDE (100% visual-only, zero automation) === */
            .cths-wf-sep { opacity: 0.55; margin: 0 4px; }
            .cths-wf-step { color: #e0f2fe; font-weight: 600; font-size: 13px; }
            .cths-wf-step strong { color: #fde047; }
            .cths-wf-step-ok { color: #4ade80; font-weight: 700; }
            [data-cths-wf="ok"] {
                outline: 2px solid rgba(34, 197, 94, 0.72) !important;
                outline-offset: -1px !important;
                box-shadow: inset 0 0 0 999px rgba(34, 197, 94, 0.12) !important;
            }
            [data-cths-wf="src"] {
                outline: 2.5px solid #38bdf8 !important;
                outline-offset: 0 !important;
                box-shadow: 0 0 12px rgba(251, 191, 36, 0.65) !important;
                /* NEVER animate transform on draggable Word Fixer tiles — breaks Torn drag positioning! */
                animation: cths-wf-pulse-src 1.1s ease-in-out infinite !important;
            }
            [data-cths-wf="dest"] {
                outline: 2.5px dashed #4ade80 !important;
                outline-offset: 1px !important;
                box-shadow: 0 0 12px rgba(74, 222, 128, 0.55) !important;
                animation: cths-wf-pulse-dest 1.1s ease-in-out infinite !important;
            }
            @keyframes cths-wf-pulse-src {
                0%, 100% { opacity: 1; }
                50% { opacity: 0.78; }
            }
            @keyframes cths-wf-pulse-dest {
                0%, 100% { opacity: 1; }
                50% { opacity: 0.66; }
            }
            .cths-wf-slot-badge,
            .cths-wf-ok-badge,
            .cths-wf-dest-badge {
                position: absolute !important;
                pointer-events: none !important;
                font-family: system-ui, -apple-system, sans-serif !important;
                font-weight: 800 !important;
                line-height: 1 !important;
                z-index: 20 !important;
            }
            .cths-wf-slot-badge {
                bottom: -12px !important;
                left: 50% !important;
                transform: translateX(-50%) !important;
                font-size: 9px !important;
                color: rgba(226, 232, 240, 0.85) !important;
                background: rgba(15, 23, 42, 0.82) !important;
                padding: 1px 4px !important;
                border-radius: 4px !important;
            }
            .cths-wf-ok-badge {
                top: -6px !important;
                right: -6px !important;
                font-size: 9px !important;
                color: #052e16 !important;
                background: #4ade80 !important;
                width: 13px !important;
                height: 13px !important;
                border-radius: 50% !important;
                display: flex !important;
                align-items: center !important;
                justify-content: center !important;
            }
            .cths-wf-dest-badge {
                top: -7px !important;
                right: -7px !important;
                font-size: 8.5px !important;
                color: #0f172a !important;
                background: #fbbf24 !important;
                padding: 1px 3px !important;
                border-radius: 4px !important;
            }
            .cths-hm-row { margin: 4px 0; line-height: 1.5; }
            .cths-chip {
                display: inline-block;
                padding: 2px 7px;
                margin: 2px;
                border-radius: 6px;
                background: rgba(74, 222, 128, 0.18);
                color: #4ade80;
                font-weight: 700;
            }
            .cths-typo-btn {
                padding: 6px 10px;
                margin: 4px;
                border: none;
                border-radius: 6px;
                background: #22c55e;
                color: #052e16;
                font-weight: 700;
                cursor: pointer;
                transition: transform 100ms var(--cths-ease), background-color 120ms ease;
            }
            .cths-typo-btn:hover { background: #4ade80; transform: translateY(-1px); }
            .cths-typo-btn:active { transform: scale(0.95); }

            div[data-cths-garland] {
                background-color: rgba(250, 204, 21, 0.72) !important;
                position: relative;
                box-shadow: inset 0 0 0 2px #eab308;
            }
            div[data-cths-garland]::after {
                content: attr(data-cths-garland);
                position: absolute;
                top: 2px;
                right: 3px;
                background: #111827;
                color: #fde047;
                font-size: 11px;
                font-weight: 800;
                line-height: 1;
                padding: 2px 4px;
                border-radius: 4px;
                pointer-events: none;
            }

            /* === COMPACT PROMPT / STATUS PANEL MODE (Runtime-Tagged Columns) === */
            html.cths-compact-prompt .cths-layout-parent {
                display: flex !important;
                flex-direction: column !important;
                gap: 8px !important;
                width: 100% !important;
            }
            html.cths-compact-prompt .cths-map-col {
                order: 1 !important;
                width: 100% !important;
                max-width: 100% !important;
            }
            html.cths-compact-prompt .cths-prompt-col {
                order: 2 !important;
                width: 100% !important;
                max-width: 100% !important;
                height: 30px !important;
                max-height: 30px !important;
                min-height: 30px !important;
                overflow: hidden !important;
                background: transparent !important;
                background-image: none !important;
                border: none !important;
                box-shadow: none !important;
                padding: 0 !important;
            }
            /* === LIVE TOP LOOT DROP BAR === */
            .cths-loot-bar {
                display: none;
                flex-direction: column;
                gap: 4px;
                padding: 7px 10px;
                border-bottom: 1px solid rgba(255, 255, 255, 0.08);
                background: rgba(16, 185, 129, 0.14);
                color: #ecfdf5;
                font-size: 12px;
            }
            .cths-loot-bar.cths-open { display: flex; }
            .cths-loot-bar.cths-loot-flash {
                will-change: transform, opacity;
                animation: cths-loot-flash 0.42s var(--cths-ease);
            }
            @keyframes cths-loot-flash {
                0% { opacity: 0.35; transform: translate3d(0, -4px, 0) scale(0.99); }
                55% { opacity: 1; transform: translate3d(0, 0, 0) scale(1.008); }
                100% { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
            }
            body:not(.dark-mode) .cths-loot-bar { color: #064e3b; }
            .cths-loot-main {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                flex-wrap: wrap;
            }
            .cths-loot-left { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; }
            .cths-loot-right { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
            .cths-loot-src { font-weight: 800; font-size: 11px; white-space: nowrap; }
            .cths-loot-chip {
                display: inline-flex;
                align-items: center;
                gap: 4px;
                padding: 2px 7px;
                border-radius: 999px;
                background: rgba(0, 0, 0, 0.22);
                border: 1px solid rgba(74, 222, 128, 0.35);
                font-size: 11.5px;
                white-space: nowrap;
            }
            .cths-loot-thumb { width: 18px; height: 18px; object-fit: contain; display: block; }
            .cths-loot-val { color: #4ade80; font-weight: 700; }
            body:not(.dark-mode) .cths-loot-val { color: #15803d; }
            .cths-loot-total { font-size: 11px; font-weight: 800; color: #fde047; }
            body:not(.dark-mode) .cths-loot-total { color: #b45309; }
            .cths-loot-session {
                font-size: 10.5px;
                font-weight: 700;
                padding: 2px 7px;
                border-radius: 999px;
                background: rgba(15, 23, 42, 0.45);
                color: #d1fae5;
                white-space: nowrap;
            }
            .cths-loot-clear {
                background: transparent;
                border: none;
                color: inherit;
                opacity: 0.7;
                cursor: pointer;
                font-size: 11px;
                padding: 2px 4px;
            }
            .cths-loot-hist {
                display: flex;
                gap: 8px;
                overflow-x: auto;
                font-size: 10.5px;
                opacity: 0.78;
                white-space: nowrap;
                padding-top: 2px;
            }
            .cths-loot-prev { flex-shrink: 0; }

            html.cths-compact-prompt .cths-prompt-col > div {
                height: auto !important;
                min-height: 0 !important;
                overflow: hidden !important;
                background-image: none !important;
            }
            .cths-poi-chip[data-poi-kind="guarded"] {
                opacity: 0.55;
                border-color: rgba(239, 68, 68, 0.55);
                text-decoration: line-through;
            }
            html.cths-compact-prompt .cths-prompt-col img {
                display: none !important;
            }
            @media screen and (min-width: 785px) {
                html.cths-compact-prompt .content-wrapper.wb-extended .cths-map-col .user-map-container,
                html.cths-compact-prompt .content-wrapper.wb-extended .cths-map-col .map-overview {
                    width: 784px !important;
                    height: 600px !important;
                    margin: 0 auto !important;
                    overflow: hidden !important;
                }
            }
            html.cths-compact-prompt #christmastownroot .status-area-container,
            html.cths-compact-prompt #christmastownroot .status-area,
            html.cths-compact-prompt #christmastownroot [class*="statusArea"] {
                height: 30px !important;
                max-height: 30px !important;
                min-height: 30px !important;
                overflow: hidden !important;
                padding: 0 !important;
                background: transparent !important;
                background-image: none !important;
                border: none !important;
                box-shadow: none !important;
                font-size: 0 !important;
                line-height: 0 !important;
                position: relative !important;
            }
            html.cths-compact-prompt #christmastownroot .status-area-container::before,
            html.cths-compact-prompt #christmastownroot .status-area-container::after,
            html.cths-compact-prompt #christmastownroot .status-area::before,
            html.cths-compact-prompt #christmastownroot .status-area::after,
            html.cths-compact-prompt #christmastownroot [class*="statusArea"]::before,
            html.cths-compact-prompt #christmastownroot [class*="statusArea"]::after {
                display: none !important;
            }
            /* Hide prompt text/elements while collapsed so only the Expand button shows; textContent stays readable for Smart Prompt Navigator */
            html.cths-compact-prompt #christmastownroot .status-area-container > :not(#cths-compact-pill),
            html.cths-compact-prompt #christmastownroot .status-area > :not(#cths-compact-pill),
            html.cths-compact-prompt #christmastownroot [class*="statusArea"] > :not(#cths-compact-pill) {
                display: none !important;
            }
            html.cths-compact-prompt #christmastownroot .ct-wrap {
                flex-direction: column !important;
            }
            .cths-compact-pill {
                position: absolute;
                top: 6px;
                right: 6px;
                z-index: 25;
                display: inline-flex;
                align-items: center;
                padding: 2px 8px;
                border-radius: 999px;
                border: 1px solid rgba(56, 189, 248, 0.55);
                background: rgba(15, 23, 42, 0.85);
                color: #38bdf8;
                font-size: 10.5px;
                font-weight: 700;
                line-height: normal;
                cursor: pointer;
                white-space: nowrap;
            }
            html.cths-compact-prompt #cths-compact-pill {
                top: 50% !important;
                right: 6px !important;
                transform: translateY(-50%) !important;
                font-size: 10.5px !important;
                line-height: normal !important;
            }
            body:not(.dark-mode) .cths-compact-pill {
                background: #f1f5f9;
                color: #0369a1;
            }

            /* === EXTENDED MAP VIEW & FOG (Works with Extended View ON or OFF!) === */
            .wb-extended #ct-wrap { display: flex !important; flex-direction: column !important; }
            .wb_fog { display: none; pointer-events: none; }
            .wb-extended-fog .wb_fog,
            html.cths-fog-on .wb_fog {
                display: block !important;
                z-index: 99;
                position: absolute;
                background: url(/images/v2/christmas_town/snow.jpg) 0 0 repeat;
                pointer-events: none;
                border: 1px solid rgba(167, 190, 201, 0.35);
                box-shadow: inset 0 0 12px rgba(255, 255, 255, 0.28);
            }
            /* Standard Map (Extended View OFF) responsive snow-fog frame */
            html.cths-fog-on .content-wrapper:not(.wb-extended) .wb_fog.left { left: 0; top: 0; width: 22px; height: 100%; }
            html.cths-fog-on .content-wrapper:not(.wb-extended) .wb_fog.right { right: 0; top: 0; width: 22px; height: 100%; }
            html.cths-fog-on .content-wrapper:not(.wb-extended) .wb_fog.top { left: 0; top: 0; width: 100%; height: 22px; }
            html.cths-fog-on .content-wrapper:not(.wb-extended) .wb_fog.bottom { left: 0; bottom: 0; width: 100%; height: 22px; }
            @media screen and (min-width: 785px) {
                .wb-extended #ct-wrap .user-map-container,
                .wb-extended #ct-wrap .map-overview { width: 784px !important; height: 600px !important; }
                .wb-extended #ct-wrap .map-overview #world { top: 135px !important; left: 225px !important; }
                .wb-extended.wb-extended-fog .wb_fog.left { width: 165px; height: 600px; left: 0; top: 0; }
                .wb-extended.wb-extended-fog .wb_fog.right { left: 619px; top: 0; width: 165px; height: 600px; }
                .wb-extended.wb-extended-fog .wb_fog.top { width: 784px; height: 75px; left: 0; top: 0; }
                .wb-extended.wb-extended-fog .wb_fog.bottom { top: 525px; left: 0; width: 784px; height: 75px; }
            }
            @media screen and (max-width: 784px) {
                .wb-extended #ct-wrap .user-map-container { width: 100% !important; }
                .wb-extended #ct-wrap .map-overview { width: 384px !important; height: 385px !important; top: -27px; }
                .wb-extended #ct-wrap .map-overview #world { top: 122px; left: 122px; zoom: 67%; }
                .wb-extended.wb-extended-fog .wb_fog.left { width: 21px; top: -27px; left: -1px; height: 384px; }
                .wb-extended.wb-extended-fog .wb_fog.right { width: 21px; top: -6.5px; left: 364px; height: 344px; }
                .wb-extended.wb-extended-fog .wb_fog.top { width: 385px; height: 21px; top: -27px; left: 0; }
                .wb-extended.wb-extended-fog .wb_fog.bottom { top: 337px; left: 0; width: 385px; height: 21px; }
            }

            /* === VIRTUAL JOYSTICK === */
            .cths-joystick {
                position: fixed;
                bottom: 36px;
                left: 28px;
                width: 116px;
                height: 116px;
                z-index: 99999;
                display: flex;
                align-items: center;
                justify-content: center;
                touch-action: none;
                user-select: none;
                -webkit-user-select: none;
                opacity: 0;
                pointer-events: none;
                transform: scale(0.85);
                transition: opacity 180ms var(--cths-ease), transform 180ms var(--cths-ease);
            }
            .cths-joystick.cths-open { opacity: 1; pointer-events: auto; transform: scale(1); }
            .cths-joy-lock-pill {
                display: none;
                position: absolute;
                top: -26px;
                left: 50%;
                transform: translateX(-50%);
                white-space: nowrap;
                padding: 3px 8px;
                border-radius: 999px;
                border: 1px solid rgba(56, 189, 248, 0.85);
                background: rgba(15, 23, 42, 0.92);
                color: #7dd3fc;
                font-size: 10.5px;
                font-weight: 700;
                cursor: pointer;
                pointer-events: auto;
                box-shadow: 0 2px 8px rgba(0, 0, 0, 0.5);
                touch-action: manipulation;
            }
            .cths-joystick.cths-joy-unlocked .cths-joy-lock-pill {
                display: inline-flex;
                align-items: center;
            }
            .cths-joystick.cths-joy-unlocked .cths-joy-base {
                cursor: move;
                border: 2px dashed #38bdf8;
                box-shadow: 0 0 14px rgba(56, 189, 248, 0.65);
                will-change: transform, opacity;
                animation: cths-joy-unlock-pulse 1.2s ease-in-out infinite;
            }
            .cths-joy-base {
                width: 108px;
                height: 108px;
                border-radius: 50%;
                background: rgba(15, 23, 42, 0.55);
                border: 2px solid rgba(255, 255, 255, 0.28);
                backdrop-filter: blur(6px);
                position: relative;
                touch-action: none;
            }
            .cths-joy-ind {
                position: absolute;
                width: 12px;
                height: 12px;
                border-radius: 50%;
                background: rgba(255, 255, 255, 0.25);
                transition: background-color 120ms ease, transform 120ms ease;
            }
            .cths-joy-up { top: 9px; left: 46px; }
            .cths-joy-down { bottom: 9px; left: 46px; }
            .cths-joy-left { left: 9px; top: 46px; }
            .cths-joy-right { right: 9px; top: 46px; }
            .cths-joy-ind.cths-joy-active {
                background: #22c55e;
                box-shadow: 0 0 10px #22c55e;
                transform: scale(1.25);
            }
            .cths-joy-stick {
                width: 44px;
                height: 44px;
                border-radius: 50%;
                background: radial-gradient(circle at 35% 35%, #ffffff, #cbd5e1);
                position: absolute;
                top: 30px;
                left: 30px;
                box-shadow: 0 4px 12px rgba(0, 0, 0, 0.5);
                pointer-events: none;
                will-change: transform;
                transition: transform 160ms var(--cths-ease);
            }
            .cths-joy-stick.cths-dragging { transition: none; }

            /* === COMBINATION CHEST DECODER PANEL === */
            .cths-chest-panel {
                --drag-x: 0px;
                --drag-y: 0px;
                position: fixed;
                top: 56px;
                right: 20px;
                width: 248px;
                background: var(--cths-bg);
                color: var(--cths-text);
                border: 1px solid var(--cths-border);
                border-radius: 10px;
                padding: 10px;
                z-index: 999999 !important;
                box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55);
                backdrop-filter: blur(8px);
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
                user-select: none;
                opacity: 0;
                visibility: hidden;
                pointer-events: none;
                transform: translate3d(var(--drag-x), calc(var(--drag-y) - 10px), 0) scale(0.96);
                transition: opacity 180ms var(--cths-ease), transform 180ms var(--cths-ease), visibility 180ms ease;
            }
            .cths-chest-panel.cths-open {
                display: block !important;
                opacity: 1 !important;
                visibility: visible !important;
                pointer-events: auto !important;
                transform: translate3d(var(--drag-x), var(--drag-y), 0) scale(1);
            }
            .cths-keypad {
                display: grid;
                grid-template-columns: repeat(5, 1fr);
                gap: 4px;
                margin-bottom: 8px;
            }
            .cths-key-btn {
                height: 26px;
                border: 1px solid rgba(255, 255, 255, 0.14);
                border-radius: 5px;
                background: rgba(255, 255, 255, 0.08);
                color: #f8fafc;
                font-size: 12px;
                font-weight: 700;
                cursor: pointer;
            }
            .cths-key-btn:active { transform: scale(0.93); background: rgba(56, 189, 248, 0.28); }
            .cths-key-btn:disabled { opacity: 0.3; cursor: not-allowed; }
            .cths-key-bk { color: #fca5a5; }
            .cths-chest-panel.cths-dragging { transition: none; }
            .cths-chest-panel.cths-minimized .cths-chest-body { display: none; }
            .cths-chest-header {
                display: flex;
                justify-content: space-between;
                align-items: center;
                cursor: grab;
                padding-bottom: 8px;
                font-weight: 700;
                font-size: 12px;
                color: var(--cths-accent);
                touch-action: none;
            }
            .cths-chest-header:active { cursor: grabbing; }
            .cths-chest-actions { display: flex; gap: 6px; }
            .cths-chest-actions button {
                width: 22px;
                height: 22px;
                border: none;
                border-radius: 50%;
                background: rgba(255, 255, 255, 0.12);
                color: #fff;
                cursor: pointer;
                font-size: 11px;
            }
            .cths-chest-actions button:hover { background: rgba(255, 255, 255, 0.24); }
            .cths-suggestion {
                background: rgba(34, 197, 94, 0.14);
                border: 1px solid rgba(34, 197, 94, 0.4);
                color: #4ade80;
                text-align: center;
                font-weight: 800;
                font-size: 14px;
                padding: 7px;
                border-radius: 6px;
                margin-bottom: 10px;
                cursor: pointer;
            }
            .cths-suggestion.cths-glow {
                box-shadow: 0 0 14px rgba(74, 222, 128, 0.55);
                border-color: #4ade80;
            }
            .cths-suggestion.cths-error {
                background: rgba(239, 68, 68, 0.16);
                border-color: rgba(239, 68, 68, 0.55);
                color: #fca5a5;
            }
            .cths-suggestion,
            #cths-chest-reset,
            #cths-chest-check {
                touch-action: manipulation;
            }
            .cths-lock-wrap {
                position: relative;
                background: rgba(0, 0, 0, 0.35);
                border: 1px solid rgba(255, 255, 255, 0.1);
                border-radius: 8px;
                padding: 12px 6px;
                margin-bottom: 8px;
                cursor: text;
            }
            #cths-chest-input { position: absolute; inset: 0; opacity: 0; width: 100%; height: 100%; }
            .cths-digits { display: flex; justify-content: center; gap: 8px; }
            .cths-digit {
                width: 42px;
                height: 44px;
                border-radius: 6px;
                background: rgba(255, 255, 255, 0.08);
                border: 1px solid rgba(255, 255, 255, 0.15);
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: 22px;
                font-weight: 800;
                color: #fff;
                transition: background-color 140ms ease;
            }
            .cths-digit[data-val="red"], .cths-fb-btn[data-val="red"], .cths-hist-d[data-val="red"] { background: rgba(239, 68, 68, 0.72); }
            .cths-digit[data-val="orange"], .cths-fb-btn[data-val="orange"], .cths-hist-d[data-val="orange"] { background: rgba(245, 158, 11, 0.78); }
            .cths-digit[data-val="green"], .cths-fb-btn[data-val="green"], .cths-hist-d[data-val="green"] { background: rgba(34, 197, 94, 0.78); }
            .cths-fb-row, .cths-action-row { display: flex; gap: 6px; margin-bottom: 8px; }
            .cths-fb-btn {
                flex: 1;
                height: 32px;
                border: none;
                border-radius: 6px;
                color: #fff;
                font-weight: 800;
                cursor: pointer;
            }
            #cths-chest-reset {
                width: 34%;
                height: 34px;
                background: transparent;
                border: 1px solid var(--cths-red);
                color: var(--cths-red);
                border-radius: 6px;
                font-weight: 700;
                font-size: 11px;
                cursor: pointer;
            }
            #cths-chest-check {
                width: 66%;
                height: 34px;
                background: #0284c7;
                border: none;
                color: #fff;
                border-radius: 6px;
                font-weight: 800;
                font-size: 12px;
                cursor: pointer;
            }
            .cths-history {
                max-height: 120px;
                overflow-y: auto;
                border-top: 1px solid rgba(255, 255, 255, 0.1);
                padding-top: 6px;
                cursor: pointer;
            }
            .cths-history.cths-collapsed { max-height: 22px; overflow: hidden; opacity: 0.7; }
            .cths-hist-row { display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px; }
            .cths-hist-turn { font-size: 11px; font-weight: 700; opacity: 0.7; }
            .cths-hist-digits { display: flex; gap: 4px; }
            .cths-hist-d {
                width: 24px;
                height: 24px;
                line-height: 24px;
                text-align: center;
                border-radius: 4px;
                font-weight: 700;
                font-size: 13px;
                color: #fff;
            }

            /* === SETTINGS MODAL (Modern 4-Tab Instant-Apply) === */
            .cths-modal-backdrop {
                position: fixed;
                inset: 0;
                z-index: 100000;
                background: rgba(2, 6, 23, 0.62);
                backdrop-filter: blur(4px);
                display: flex;
                align-items: center;
                justify-content: center;
                padding: 12px;
                box-sizing: border-box;
                opacity: 0;
                transition: opacity 180ms ease;
            }
            .cths-modal-backdrop.cths-open { opacity: 1; }
            .cths-modal-card {
                width: min(480px, 94vw);
                max-height: 82vh;
                background: #141923;
                color: #f1f5f9;
                border: 1px solid rgba(148, 163, 184, 0.2);
                border-radius: 14px;
                display: flex;
                flex-direction: column;
                overflow: hidden;
                box-shadow: 0 24px 60px rgba(0, 0, 0, 0.72);
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            }
            .cths-modal-header {
                display: flex;
                justify-content: space-between;
                align-items: center;
                gap: 8px;
                padding: 12px 14px;
                background: #0e131b;
                border-bottom: 1px solid rgba(255, 255, 255, 0.07);
            }
            .cths-modal-title-wrap {
                display: flex;
                align-items: center;
                gap: 7px;
                flex-wrap: wrap;
                min-width: 0;
            }
            .cths-modal-title { font-weight: 800; font-size: 14px; color: #f8fafc; white-space: nowrap; }
            .cths-bonus-pill {
                display: inline-flex;
                align-items: center;
                padding: 2px 7px;
                border-radius: 999px;
                font-size: 10px;
                font-weight: 700;
                color: #4ade80;
                background: rgba(34, 197, 94, 0.12);
                border: 1px solid rgba(34, 197, 94, 0.35);
                white-space: nowrap;
            }
            .cths-modal-x {
                background: rgba(239, 68, 68, 0.16);
                color: #f87171;
                border: 1px solid rgba(239, 68, 68, 0.3);
                border-radius: 7px;
                width: 28px;
                height: 28px;
                flex-shrink: 0;
                cursor: pointer;
                font-weight: 700;
                touch-action: manipulation;
            }
            .cths-modal-x:hover { background: rgba(239, 68, 68, 0.28); }
            .cths-tab-bar {
                display: flex;
                gap: 4px;
                padding: 8px 12px;
                background: #10151e;
                border-bottom: 1px solid rgba(255, 255, 255, 0.07);
                overflow-x: auto;
                scrollbar-width: none;
                -webkit-overflow-scrolling: touch;
            }
            .cths-tab-bar::-webkit-scrollbar { display: none; }
            .cths-tab-btn {
                flex: 1 0 auto;
                padding: 7px 10px;
                border: 1px solid transparent;
                border-radius: 8px;
                background: transparent;
                color: #94a3b8;
                font-size: 11.5px;
                font-weight: 700;
                white-space: nowrap;
                cursor: pointer;
                touch-action: manipulation;
                transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
            }
            .cths-tab-btn:hover { color: #e2e8f0; background: rgba(255, 255, 255, 0.05); }
            .cths-tab-btn.active {
                background: rgba(56, 189, 248, 0.16);
                border-color: rgba(56, 189, 248, 0.45);
                color: #38bdf8;
            }
            .cths-modal-body {
                padding: 10px 14px 14px;
                overflow-y: auto;
                overflow-x: hidden;
                flex: 1;
                -webkit-overflow-scrolling: touch;
            }
            .cths-tab-pane { display: none; }
            .cths-tab-pane.active { display: block; }
            .cths-pref-group { margin-bottom: 10px; }
            .cths-pref-group:last-child { margin-bottom: 0; }
            .cths-pref-group h4 {
                margin: 8px 0 5px;
                font-size: 10.5px;
                font-weight: 800;
                text-transform: uppercase;
                letter-spacing: 0.7px;
                color: var(--cths-accent);
                opacity: 0.9;
            }
            .cths-pref-row {
                display: flex;
                justify-content: space-between;
                align-items: center;
                gap: 10px;
                min-height: 38px;
                padding: 6px 8px;
                margin-bottom: 4px;
                border-radius: 8px;
                background: rgba(255, 255, 255, 0.03);
                border: 1px solid rgba(255, 255, 255, 0.05);
                font-size: 12.5px;
                box-sizing: border-box;
            }
            .cths-pref-label {
                display: flex;
                flex-direction: column;
                gap: 1px;
                min-width: 0;
                flex: 1;
                cursor: pointer;
            }
            .cths-pref-label small { font-size: 10.5px; color: #94a3b8; font-weight: 500; }
            .cths-pref-inputs { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
            .cths-sub-row {
                display: flex;
                justify-content: space-between;
                align-items: center;
                gap: 8px;
                padding: 5px 8px 8px;
                margin: -2px 0 6px;
                font-size: 11px;
                color: #94a3b8;
                flex-wrap: wrap;
            }
            .cths-sub-meta { font-size: 11px; color: #94a3b8; }
            .cths-inline-btns { display: flex; align-items: center; gap: 6px; }
            .cths-btn-mini {
                padding: 4px 9px;
                border-radius: 6px;
                border: 1px solid rgba(148, 163, 184, 0.25);
                background: rgba(30, 41, 59, 0.9);
                color: #e2e8f0;
                font-size: 11px;
                font-weight: 700;
                cursor: pointer;
                touch-action: manipulation;
            }
            .cths-btn-mini:hover { background: rgba(51, 65, 85, 0.95); }
            .cths-select-pill {
                background: #0f172a;
                color: #e2e8f0;
                border: 1px solid rgba(148, 163, 184, 0.28);
                border-radius: 999px;
                padding: 4px 9px;
                font-size: 11.5px;
                font-weight: 600;
                cursor: pointer;
                outline: none;
            }
            .cths-range { width: 96px; accent-color: #38bdf8; cursor: pointer; }
            /* iOS-style pill toggle switch */
            .cths-switch {
                position: relative;
                display: inline-flex;
                width: 38px;
                height: 22px;
                flex-shrink: 0;
                cursor: pointer;
                touch-action: manipulation;
            }
            .cths-switch input {
                opacity: 0;
                width: 0;
                height: 0;
                position: absolute;
            }
            .cths-switch-track {
                position: absolute;
                inset: 0;
                border-radius: 999px;
                background: rgba(100, 116, 139, 0.45);
                border: 1px solid rgba(255, 255, 255, 0.12);
                transition: background-color 160ms var(--cths-ease), border-color 160ms var(--cths-ease);
            }
            .cths-switch-track::after {
                content: "";
                position: absolute;
                top: 2px;
                left: 2px;
                width: 16px;
                height: 16px;
                border-radius: 50%;
                background: #f8fafc;
                box-shadow: 0 1px 3px rgba(0, 0, 0, 0.4);
                transition: transform 160ms var(--cths-ease);
            }
            .cths-switch input:checked + .cths-switch-track {
                background: #0ea5e9;
                border-color: #38bdf8;
            }
            .cths-switch input:checked + .cths-switch-track::after {
                transform: translate3d(16px, 0, 0);
            }
            /* Circular color swatch */
            .cths-swatch {
                -webkit-appearance: none;
                appearance: none;
                width: 24px;
                height: 24px;
                padding: 0;
                border: 2px solid rgba(255, 255, 255, 0.25);
                border-radius: 50%;
                background: none;
                cursor: pointer;
                overflow: hidden;
                flex-shrink: 0;
            }
            .cths-swatch::-webkit-color-swatch-wrapper { padding: 0; }
            .cths-swatch::-webkit-color-swatch { border: none; border-radius: 50%; }
            .cths-swatch::-moz-color-swatch { border: none; border-radius: 50%; }
            /* Highlights 2-col card grid */
            .cths-hl-grid {
                display: grid;
                grid-template-columns: repeat(2, minmax(0, 1fr));
                gap: 6px;
            }
            .cths-hl-card {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                min-height: 40px;
                padding: 6px 9px;
                border-radius: 9px;
                background: rgba(255, 255, 255, 0.035);
                border: 1px solid rgba(255, 255, 255, 0.07);
                box-sizing: border-box;
            }
            .cths-hl-head { display: flex; align-items: center; gap: 7px; min-width: 0; }
            .cths-hl-name {
                font-size: 12px;
                font-weight: 600;
                color: #e2e8f0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }
            /* Segmented Map Icon Size pills */
            .cths-seg-group {
                display: grid;
                grid-template-columns: repeat(4, 1fr);
                gap: 5px;
                padding: 4px;
                border-radius: 9px;
                background: #0f172a;
                border: 1px solid rgba(255, 255, 255, 0.08);
            }
            .cths-seg-btn {
                padding: 7px 6px;
                border: none;
                border-radius: 6px;
                background: transparent;
                color: #94a3b8;
                font-size: 12px;
                font-weight: 700;
                cursor: pointer;
                touch-action: manipulation;
                transition: background-color 140ms ease, color 140ms ease;
            }
            .cths-seg-btn.active { background: #0ea5e9; color: #f8fafc; }
            .cths-modal-footer {
                display: flex;
                justify-content: space-between;
                align-items: center;
                gap: 8px;
                padding: 10px 14px;
                background: #0e131b;
                border-top: 1px solid rgba(255, 255, 255, 0.08);
            }
            .cths-footer-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
            .cths-footer-actions button { margin-left: 0 !important; padding: 7px 11px; }
            #cths-modal-msg {
                font-size: 11.5px;
                color: #4ade80;
                font-weight: 700;
                opacity: 0;
                transition: opacity 160ms ease;
                white-space: nowrap;
            }
            #cths-modal-msg.cths-msg-show { opacity: 1; }
            @media screen and (max-width: 520px) {
                .cths-hl-grid { grid-template-columns: 1fr; }
            }
            .cths-btn-primary, .cths-btn-secondary, .cths-btn-danger {
                padding: 7px 14px;
                border: none;
                border-radius: 6px;
                font-weight: 700;
                font-size: 12px;
                cursor: pointer;
                margin-left: 6px;
            }
            .cths-btn-primary { background: #22c55e; color: #052e16; }
            .cths-btn-secondary { background: #334155; color: #f8fafc; }
            .cths-btn-danger { background: #ef4444; color: #fff; }

            /* === LOOT TRACKER TABLE PAGE === */
            .cths-items-page {
                padding: 18px;
                margin-top: 16px;
                border-radius: 10px;
                background: #1b2029;
                color: #f1f5f9;
                border: 1px solid #334155;
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            }
            .cths-items-header {
                display: flex;
                justify-content: space-between;
                align-items: center;
                flex-wrap: wrap;
                gap: 10px;
                margin-bottom: 14px;
            }
            .cths-loot-table { width: 100%; border-collapse: collapse; font-size: 13px; }
            .cths-loot-table th, .cths-loot-table td {
                padding: 10px 12px;
                border-bottom: 1px solid rgba(255, 255, 255, 0.08);
                text-align: left;
            }
            .cths-loot-table th { background: #0f172a; color: #38bdf8; user-select: none; }
            .cths-loot-table th[data-sort] { cursor: pointer; }
            .cths-loot-table td img { height: 34px; width: auto; display: block; }
            .cths-loot-summary {
                display: flex;
                gap: 20px;
                flex-wrap: wrap;
                margin-top: 14px;
                padding-top: 12px;
                border-top: 1px solid rgba(255, 255, 255, 0.12);
                font-size: 14px;
            }
            .cths-confirm-bar {
                display: flex;
                align-items: center;
                gap: 10px;
                padding: 10px;
                margin-bottom: 12px;
                border-radius: 8px;
                background: rgba(239, 68, 68, 0.14);
                border: 1px solid rgba(239, 68, 68, 0.4);
            }

            /* === MOBILE & TORNPDA TOUCH OPTIMIZATIONS (Strictly <= 784px; Desktop untouched) === */
            .cths-mob-toggle,
            .cths-mob-quick { display: none; }
            .cths-status-pills { display: contents; }
            .cths-daily-tct { font-size: 10.5px; font-weight: 600; color: #94a3b8; width: 100%; padding: 0 2px 2px; }
            .cths-btn,
            .cths-poi-chip,
            .cths-nearby-row,
            .cths-compact-pill,
            .cths-key-btn,
            .cths-fb-btn {
                touch-action: manipulation;
                -webkit-tap-highlight-color: transparent;
            }
            @media screen and (max-width: 784px) {
                /* 1. Kill horizontal screen wobble without touching Torn's internal map wrappers */
                html,
                body,
                .content-wrapper,
                #christmastownroot {
                    max-width: 100% !important;
                    overflow-x: clip !important;
                }
                .cths-prompt-col,
                .status-area-container,
                .cths-hud {
                    max-width: 100% !important;
                    box-sizing: border-box !important;
                }
                .cths-prompt-col,
                .status-area-container {
                    position: relative !important;
                }
                .cths-compact-pill {
                    right: 8px !important;
                    max-width: calc(100% - 16px) !important;
                    padding: 4px 10px;
                    font-size: 11px;
                }

                /* 2. Reorder Torn's item/ornament pouch BELOW the map & prompt */
                #ct-wrap {
                    display: flex !important;
                    flex-direction: column !important;
                    gap: 6px !important;
                }
                #ct-wrap > .title-wrap,
                #ct-wrap > [class*="titleWrap"] {
                    order: 1 !important;
                }
                #ct-wrap > .user-map-container,
                #ct-wrap > .cths-map-col,
                .cths-layout-parent > .cths-map-col {
                    order: 2 !important;
                }
                #ct-wrap > .status-area-container,
                #ct-wrap > .cths-prompt-col,
                .cths-layout-parent > .cths-prompt-col {
                    order: 3 !important;
                }
                #ct-wrap > .items-container,
                #ct-wrap > [class*="itemsContainer"],
                #christmastownroot .items-container,
                #christmastownroot [class*="itemsContainer"] {
                    order: 4 !important;
                    max-width: 100% !important;
                    box-sizing: border-box !important;
                    padding: 8px 6px !important;
                    margin-top: 2px !important;
                }

                /* 3. Sticky compact mobile HUD above the map */
                #cths-hud,
                .cths-hud {
                    position: sticky !important;
                    top: 0 !important;
                    z-index: 250 !important;
                    border-radius: 0 0 10px 10px !important;
                    margin-bottom: 6px;
                    max-width: 100% !important;
                    box-sizing: border-box !important;
                    background: #141923 !important;
                    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.55) !important;
                }
                .cths-hud-header {
                    padding: 5px 8px;
                    gap: 6px;
                    flex-wrap: wrap;
                    justify-content: flex-start;
                }
                .cths-mob-toggle {
                    order: -1;
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    width: 28px;
                    height: 28px;
                    border: 1px solid rgba(56, 189, 248, 0.35);
                    border-radius: 6px;
                    background: rgba(56, 189, 248, 0.14);
                    color: #38bdf8;
                    font-size: 13px;
                    cursor: pointer;
                    flex: 0 0 auto;
                    touch-action: manipulation;
                }
                .cths-hud-title {
                    font-size: 13px;
                    flex: 0 1 auto;
                    min-width: 0;
                    cursor: pointer;
                    touch-action: manipulation;
                }
                .cths-mob-quick {
                    display: inline-flex;
                    align-items: center;
                    gap: 5px;
                    flex: 0 0 auto;
                }
                .cths-mob-qbtn {
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    width: 28px;
                    height: 28px;
                    border: 1px solid rgba(255, 255, 255, 0.18);
                    border-radius: 6px;
                    background: rgba(255, 255, 255, 0.08);
                    color: #f8fafc;
                    font-size: 14px;
                    line-height: 1;
                    padding: 0;
                    cursor: pointer;
                    touch-action: manipulation;
                }
                .cths-hud-controls {
                    display: grid !important;
                    grid-template-columns: repeat(6, 1fr);
                    width: 100%;
                    gap: 5px;
                    padding: 4px 0 2px;
                }
                .cths-btn {
                    width: 100% !important;
                    min-width: 0 !important;
                    height: 32px !important;
                    font-size: 15px !important;
                    padding: 0;
                    border-radius: 7px !important;
                }
                #cths-hud.cths-mob-collapsed .cths-hud-controls,
                #cths-hud.cths-mob-collapsed .cths-nav-toolbar,
                #cths-hud.cths-mob-collapsed #cths-daily-bar,
                #cths-hud.cths-mob-collapsed #cths-prompt-log {
                    display: none !important;
                }
                #cths-guidance-banner {
                    padding: 5px 8px;
                    font-size: 11.5px;
                }
                .cths-nav-toolbar {
                    padding: 6px 8px;
                    gap: 6px;
                    flex-direction: column;
                    align-items: stretch;
                }
                .cths-wp-form {
                    width: 100%;
                    flex: 1 1 auto;
                    min-width: 0;
                    gap: 5px;
                }
                .cths-status-pills {
                    display: flex !important;
                    align-items: center;
                    gap: 5px;
                    width: 100%;
                    overflow-x: auto;
                    flex-wrap: nowrap;
                    scrollbar-width: none;
                    -webkit-overflow-scrolling: touch;
                }
                .cths-status-pills::-webkit-scrollbar { display: none; }
                .cths-status-pills > * {
                    flex: 0 0 auto;
                    white-space: nowrap;
                }
                .cths-wp-lbl { display: none; }
                .cths-wp-input {
                    flex: 1 1 auto;
                    width: 100%;
                    min-width: 0;
                    font-size: 16px !important; /* prevents iOS/WebView auto-zoom on focus */
                    padding: 5px 8px;
                }
                .cths-wp-form button,
                #cths-log-toggle,
                #cths-daily-toggle,
                #cths-loot-wave-pill {
                    min-height: 30px;
                    padding: 4px 9px;
                    font-size: 11.5px;
                }
                .cths-poi-chips {
                    flex-wrap: nowrap !important;
                    overflow-x: auto;
                    -webkit-overflow-scrolling: touch;
                    max-width: 100%;
                    scrollbar-width: none;
                    padding-bottom: 2px;
                }
                .cths-poi-chips::-webkit-scrollbar { display: none; }
                .cths-poi-chip {
                    flex: 0 0 auto;
                    padding: 4px 8px;
                    font-size: 11px;
                }
                #cths-loot-bar,
                .cths-loot-bar {
                    padding: 5px 8px;
                    font-size: 11px;
                    overflow-x: auto;
                    -webkit-overflow-scrolling: touch;
                }
                /* Slim single-row nearby pills strip when items/chests exist; collapsed to 0px when empty */
                .cths-hud-body {
                    display: none;
                    padding: 4px 6px;
                    gap: 5px;
                    overflow-x: auto;
                    -webkit-overflow-scrolling: touch;
                    flex-wrap: nowrap;
                    align-items: center;
                }
                .cths-hud-body.cths-has-nearby {
                    display: flex !important;
                }
                .cths-nearby-col {
                    display: none;
                    flex: 0 0 auto;
                    padding: 0;
                    min-height: 0;
                    border: none;
                    background: transparent;
                }
                .cths-nearby-col.cths-has-items {
                    display: flex !important;
                    align-items: center;
                    gap: 4px;
                }
                .cths-col-label {
                    display: none !important;
                }
                .cths-list {
                    flex-direction: row;
                    flex-wrap: nowrap;
                    max-height: none;
                    overflow: visible;
                    gap: 4px;
                }
                .cths-nearby-row {
                    flex: 0 0 auto;
                    min-height: 24px;
                    padding: 3px 7px;
                    font-size: 11px;
                    white-space: nowrap;
                    border-radius: 999px;
                    border: 1px solid rgba(253, 224, 71, 0.35);
                    background: rgba(15, 23, 42, 0.55);
                    display: inline-flex;
                    align-items: center;
                    gap: 3px;
                }
                .cths-map-compass {
                    top: 6px;
                    right: 6px;
                    transform: scale(0.88);
                    transform-origin: top right;
                }
                html.cths-compact-prompt .cths-prompt-col {
                    margin-top: 2px !important;
                    height: 28px !important;
                    min-height: 28px !important;
                    max-height: 28px !important;
                    display: flex !important;
                    align-items: center !important;
                    justify-content: flex-end !important;
                }
                html.cths-compact-prompt #christmastownroot .status-area-container,
                html.cths-compact-prompt #christmastownroot .status-area,
                html.cths-compact-prompt #christmastownroot [class*="statusArea"] {
                    height: 28px !important;
                    min-height: 28px !important;
                    max-height: 28px !important;
                    width: 100% !important;
                }

                /* 4. Compact Virtual Joystick floating cleanly above bottom nav bar & safe area */
                .cths-joystick {
                    bottom: 92px !important;
                    left: 16px !important;
                    width: 92px !important;
                    height: 92px !important;
                    transform-origin: bottom left !important;
                }
                .cths-joystick.cths-open {
                    opacity: 0.78;
                }
                .cths-joystick.cths-open.cths-dragging {
                    opacity: 1;
                }
                .cths-joy-base {
                    width: 88px;
                    height: 88px;
                }
                .cths-joy-stick {
                    width: 38px;
                    height: 38px;
                    top: 23px;
                    left: 23px;
                }
                .cths-joy-ind {
                    width: 9px;
                    height: 9px;
                }
                .cths-joy-up { top: 6px; left: 37.5px; }
                .cths-joy-down { bottom: 6px; left: 37.5px; }
                .cths-joy-left { left: 6px; top: 37.5px; }
                .cths-joy-right { right: 6px; top: 37.5px; }
                .cths-chest-panel {
                    top: auto;
                    right: auto;
                    left: 50%;
                    bottom: max(12px, env(safe-area-inset-bottom, 0px));
                    width: min(296px, 94vw);
                    transform: translate3d(calc(-50% + var(--drag-x)), calc(var(--drag-y) + 12px), 0) scale(0.96);
                }
                .cths-chest-panel.cths-open {
                    transform: translate3d(calc(-50% + var(--drag-x)), var(--drag-y), 0) scale(1);
                }
                .cths-chest-panel input {
                    font-size: 16px !important;
                }
                .cths-key-btn {
                    height: 38px;
                    font-size: 15px;
                    border-radius: 7px;
                }
                .cths-fb-btn {
                    min-height: 34px;
                    font-size: 13px;
                }
                .cths-chest-actions button {
                    width: 28px;
                    height: 28px;
                }
                .cths-modal-card {
                    width: min(480px, 94vw);
                    max-height: 82vh;
                    border-radius: 12px;
                }
                .cths-modal-body {
                    -webkit-overflow-scrolling: touch;
                    padding: 10px 12px;
                }
                .cths-pref-row {
                    min-height: 40px;
                    gap: 8px;
                }
                .cths-pref-row select {
                    font-size: 14px !important;
                    min-height: 32px;
                    max-width: 140px;
                }
                .cths-modal-footer {
                    flex-wrap: wrap;
                    gap: 8px;
                    padding: 10px 12px max(12px, env(safe-area-inset-bottom, 0px));
                }
                .cths-modal-footer > div {
                    display: flex;
                    flex-wrap: wrap;
                    gap: 6px;
                    width: 100%;
                    justify-content: flex-end;
                }
                .cths-modal-footer button {
                    margin-left: 0;
                    min-height: 36px;
                    padding: 6px 12px;
                    font-size: 12.5px;
                }
                .cths-items-page {
                    padding: 10px;
                    overflow-x: auto;
                    -webkit-overflow-scrolling: touch;
                }
                .cths-loot-table th, .cths-loot-table td {
                    padding: 7px 8px;
                    font-size: 12px;
                    white-space: nowrap;
                }
                /* Disable expensive backdrop-filter blurs on mobile/TornPDA WebView for higher FPS */
                .cths-map-compass,
                .cths-joy-base,
                .cths-chest-panel,
                .cths-modal-backdrop {
                    backdrop-filter: none !important;
                    -webkit-backdrop-filter: none !important;
                }
                .cths-map-compass { background: rgba(15, 23, 42, 0.94); }
                .cths-joy-base { background: rgba(15, 23, 42, 0.72); }
                .cths-chest-panel { background: rgba(24, 28, 36, 0.97); }
                .cths-modal-backdrop { background: rgba(0, 0, 0, 0.72); }
            }

            /* === INTERACTIVE EXPLORER MAP (ATLAS) === */
            .cths-atlas-card {
                width: min(840px, 94vw);
                height: min(650px, 86vh);
                background: #0f172a;
                color: #f1f5f9;
                border: 1px solid rgba(148, 163, 184, 0.25);
                border-radius: 14px;
                display: flex;
                flex-direction: column;
                overflow: hidden;
                box-shadow: 0 24px 64px rgba(0, 0, 0, 0.78);
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            }
            .cths-atlas-header {
                display: flex;
                justify-content: space-between;
                align-items: center;
                gap: 8px;
                padding: 10px 12px;
                background: #0b1120;
                border-bottom: 1px solid rgba(255, 255, 255, 0.08);
                flex-wrap: wrap;
            }
            .cths-atlas-title-wrap, .cths-atlas-top-btns {
                display: flex;
                align-items: center;
                gap: 6px;
                flex-wrap: wrap;
            }
            .cths-atlas-filters {
                display: flex;
                align-items: center;
                gap: 5px;
                padding: 7px 12px;
                background: #0d1424;
                border-bottom: 1px solid rgba(255, 255, 255, 0.07);
                overflow-x: auto;
                scrollbar-width: none;
            }
            .cths-atlas-filters::-webkit-scrollbar { display: none; }
            .cths-atlas-chip {
                display: inline-flex;
                align-items: center;
                gap: 5px;
                padding: 4px 9px;
                border-radius: 999px;
                border: 1px solid rgba(148, 163, 184, 0.25);
                background: rgba(30, 41, 59, 0.55);
                color: #94a3b8;
                font-size: 11px;
                font-weight: 700;
                white-space: nowrap;
                cursor: pointer;
                touch-action: manipulation;
            }
            .cths-atlas-chip.active {
                background: rgba(56, 189, 248, 0.16);
                border-color: rgba(56, 189, 248, 0.48);
                color: #e2e8f0;
            }
            .cths-dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
            .cths-dot-visited { background: rgba(16, 185, 129, 0.9); }
            .cths-dot-seen { background: rgba(100, 116, 139, 0.85); }
            .cths-dot-dim { background: rgba(30, 41, 59, 0.95); border: 1px solid rgba(148, 163, 184, 0.5); box-sizing: border-box; }
            .cths-dot-edge { background: #fb923c; }
            .cths-dot-gift { background: #fde047; }
            .cths-dot-chest { background: #38bdf8; }
            .cths-dot-key { background: #4ade80; }
            .cths-atlas-hint-inline {
                margin-left: auto;
                font-size: 10.5px;
                color: #64748b;
                white-space: nowrap;
                padding-left: 6px;
            }
            .cths-atlas-canvas-wrap {
                position: relative;
                flex: 1;
                min-height: 240px;
                background: #090f1d;
                overflow: hidden;
            }
            .cths-atlas-canvas {
                display: block;
                width: 100%;
                height: 100%;
                cursor: grab;
                touch-action: none;
            }
            .cths-atlas-canvas:active { cursor: grabbing; }
            .cths-atlas-tooltip {
                position: absolute;
                pointer-events: none;
                background: rgba(15, 23, 42, 0.94);
                border: 1px solid rgba(56, 189, 248, 0.45);
                color: #f8fafc;
                font-size: 11px;
                font-weight: 600;
                padding: 3px 8px;
                border-radius: 6px;
                white-space: nowrap;
                z-index: 5;
            }
            .cths-atlas-footer {
                display: flex;
                justify-content: space-between;
                align-items: center;
                gap: 8px;
                padding: 8px 12px;
                background: #0b1120;
                border-top: 1px solid rgba(255, 255, 255, 0.08);
                flex-wrap: wrap;
                font-size: 11.5px;
            }
            .cths-atlas-stats { color: #94a3b8; font-weight: 600; }
            .cths-atlas-info { color: #e2e8f0; font-weight: 600; flex: 1; text-align: center; min-width: 160px; }
            .cths-atlas-foot-btns { display: flex; align-items: center; gap: 6px; }
            @media screen and (max-width: 784px) {
                .cths-atlas-card { width: 96vw; height: 84dvh; }
                .cths-atlas-info { text-align: left; min-width: 0; width: 100%; order: 3; }
                .cths-atlas-hint-inline { display: none; }
            }

            /* === REDUCED MOTION ACCESSIBILITY === */
            @media (prefers-reduced-motion: reduce) {
                html.cths-smooth-on #christmastownroot #world,
                html.cths-smooth-on #christmastownroot .ct-user,
                html.cths-smooth-on #cths-loot-range-svg,
                html.cths-smooth-on .cths-modal-card,
                .cths-guide-arrow,
                .cths-compass-arrow,
                .cths-poi-chip,
                .cths-daily-chip,
                .cths-loot-wave-pill,
                .cths-wp-go,
                .cths-wp-clear,
                .cths-log-toggle {
                    transition: none !important;
                }
                html.cths-gfx-player-halo #cths-path-svg polyline.cths-route-line,
                html.cths-gfx-player-halo #christmastownroot .ct-user:has(.you)::before,
                .cths-flake,
                html.cths-smooth-on .cths-path-svg circle.cths-goal-ring,
                html.cths-smooth-on #christmastownroot .items-layer .ct-item,
                html.cths-smooth-on #cths-loot-range-svg path,
                html.cths-smooth-on #christmastownroot [class*="santaMessageWrapper"],
                html.cths-smooth-on #christmastownroot [class*="ctMiniGameWrapper"],
                html.cths-smooth-on #cths-guidance-banner.cths-open,
                html.cths-smooth-on #cths-daily-bar,
                html.cths-smooth-on #cths-prompt-log,
                .cths-nearby-row,
                .cths-loot-bar.cths-loot-flash,
                [data-cths-wf="src"],
                [data-cths-wf="dest"],
                .cths-joystick.cths-joy-unlocked .cths-joy-base,
                .items-layer .ct-item[data-cths-hl]::after,
                [data-cths-npc]::before {
                    animation: none !important;
                }
            }
        `);
    }

    function injectDynamicStyles() {
        const cb = state.prefs.checkbox;
        const col = state.prefs.color;
        const rules = [];

        const hlKeys = ['items', 'gold_chest', 'silver_chest', 'bronze_chest', 'combo_chest', 'chest_keys']
            .filter((k) => cb[k] === 'yes');

        if (hlKeys.length) {
            rules.push(`
                .items-layer .ct-item[data-cths-hl] {
                    display: flex !important;
                    align-items: center !important;
                    justify-content: center !important;
                    overflow: visible !important;
                    z-index: 25 !important;
                }
                .items-layer .ct-item[data-cths-hl] img {
                    transform: scale(var(--cths-item-scale, 2)) !important;
                    transform-origin: center center !important;
                    filter: drop-shadow(0 2px 6px rgba(0, 0, 0, 0.85)) !important;
                    pointer-events: none !important;
                }
                .items-layer .ct-item[data-cths-hl]::after {
                    content: "";
                    position: absolute;
                    top: 50%;
                    left: 50%;
                    width: calc(22px * var(--cths-item-scale, 2));
                    height: calc(22px * var(--cths-item-scale, 2));
                    border-radius: 50%;
                    border: 4px solid var(--cths-hl-color, #e4e461);
                    pointer-events: none;
                    will-change: transform, opacity;
                    animation: cths-ring-pulse 1.8s ease-in-out infinite;
                }
                @keyframes cths-ring-pulse {
                    0%, 100% { transform: translate3d(-50%, -50%, 0) scale(1); opacity: 0.85; }
                    50% { transform: translate3d(-50%, -50%, 0) scale(1.45); opacity: 0.25; }
                }
            `);
            for (const k of hlKeys) {
                rules.push(`.items-layer .ct-item[data-cths-hl="${k}"] { --cths-hl-color: ${col[`color_${k}`]}; }`);
            }
        }

        if (cb.highlight_santa === 'yes' || cb.highlight_hostile === 'yes' || cb.highlight_npc === 'yes') {
            rules.push(`
                .ct-user[data-cths-npc], #world [data-cths-npc], .items-layer [data-cths-npc], .objects-layer [data-cths-npc] { z-index: 10; }
                [data-cths-npc]::before {
                    content: "";
                    position: absolute;
                    top: var(--cths-npc-cy, 50%);
                    left: var(--cths-npc-cx, 50%);
                    width: 30px;
                    height: 30px;
                    box-sizing: border-box;
                    border-radius: 50%;
                    pointer-events: none;
                    will-change: transform, opacity;
                    animation: cths-npc-pulse 1.5s ease-in-out infinite;
                }
                [data-cths-npc="hostile"]::after {
                    content: "!";
                    position: absolute;
                    top: -6px;
                    right: -4px;
                    width: 15px;
                    height: 15px;
                    border-radius: 50%;
                    background: #ef4444;
                    color: #ffffff;
                    font-size: 10px;
                    font-weight: 900;
                    line-height: 15px;
                    text-align: center;
                    pointer-events: none;
                }
                @keyframes cths-npc-pulse {
                    0%, 100% { transform: translate3d(-50%, -50%, 0) scale(1); opacity: 0.85; }
                    50% { transform: translate3d(-50%, -50%, 0) scale(1.65); opacity: 0.35; }
                }
            `);
            if (cb.highlight_hostile === 'yes') {
                rules.push(`[data-cths-npc="hostile"]::before { border: 4px solid ${col.color_highlight_hostile || '#ef4444'}; }`);
            }
            if (cb.highlight_santa === 'yes') {
                rules.push(`[data-cths-npc="santa"]::before { border: 4px solid ${col.color_highlight_santa}; }`);
            }
            if (cb.highlight_npc === 'yes') {
                rules.push(`[data-cths-npc="other"]::before { border: 4px solid ${col.color_highlight_npc || '#22c55e'}; }`);
            }
        }

        if (cb.wreath === 'yes') {
            rules.push(`img[alt='christmas wreath'] { display: none !important; }`);
        }
        if (cb.snowball_shooter === 'yes') {
            rules.push(`div[class^='moving-block'] img[alt^='santa'] { display: none !important; }`);
        }
        if (cb.santa_clawz === 'yes') {
            const sels = SANTA_CLAWZ_BAD_SUFFIXES
                .map((suf) => `[class^='cell'] img[src^='${SANTA_CLAWZ_PREFIX}${suf}']`)
                .join(',\n');
            rules.push(`${sels} { display: none !important; }`);
        }

        injectStyle('cths-dynamic-css', rules.join('\n'));
    }

    // =========================================================================
    // 14. SPA-AWARE BOOTSTRAP (Runs fetch/XHR hooks at document-start)
    // =========================================================================
    function mountForCurrentRoute() {
        injectBaseStyles();
        injectDynamicStyles();

        if (window.location.href.includes('page=ctitemsFound')) {
            document.querySelectorAll('#cths-hud, #cths-joystick, #cths-chest-panel, #cths-map-compass').forEach((el) => {
                el.style.display = 'none';
            });
            renderItemsTablePage();
            return;
        }

        const itemsPage = document.getElementById('cths-items-page');
        if (itemsPage) itemsPage.remove();

        const existingHud = document.getElementById('cths-hud');
        if (existingHud) {
            existingHud.style.display = '';
            applyUIState();
            return;
        }

        localStorage.setItem('wb_ct_chest', 'false');
        fetchItemMetadataIfStale();

        waitForElement("#christmastownroot div[class^='appCTContainer']", 20000)
            .then((container) => {
                buildHUD(container);
                startItemObserver();
                startObjectsObserver();
                const ctRoot = document.getElementById('christmastownroot') || container;
                startStatusObserver(ctRoot);
                scheduleHighlight();
            })
            .catch(() => {});
    }

    function init() {
        loadPrefs();
        window.addEventListener('hashchange', mountForCurrentRoute);
        window.addEventListener('pagehide', flushDirtyTileMemory);
        window.addEventListener('beforeunload', flushDirtyTileMemory);
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') flushDirtyTileMemory();
        });
        document.addEventListener('keydown', (e) => {
            if (!state.playerPos) return;
            const tag = (e.target && e.target.tagName) || '';
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
            const map = {
                ArrowUp: [0, 1], w: [0, 1], W: [0, 1],
                ArrowDown: [0, -1], s: [0, -1], S: [0, -1],
                ArrowLeft: [-1, 0], a: [-1, 0], A: [-1, 0],
                ArrowRight: [1, 0], d: [1, 0], D: [1, 0]
            };
            const d = map[e.key];
            if (d) {
                state.lastMoveAttempt = {
                    dx: d[0], dy: d[1],
                    fromX: state.playerPos.x, fromY: state.playerPos.y,
                    ts: Date.now()
                };
            }
        }, { passive: true });
        document.addEventListener('click', (e) => {
            if (!state.playerPos) return;
            if (!state.pinMode && !e.shiftKey) return;
            const world = document.querySelector('#christmastownroot #world');
            if (!world || !world.contains(e.target)) return;
            const playerEl = getLocalPlayerEl(world);
            if (!playerEl) return;
            const pRect = playerEl.getBoundingClientRect();
            const zoomFactor = (window.innerWidth <= 784 && isToggleOn('wb_ct_ex_on')) ? 0.67 : 1;
            const effectiveTs = (state.tileSize || 30) * zoomFactor;
            const dx = Math.round((e.clientX - (pRect.left + pRect.width / 2)) / effectiveTs);
            const dy = Math.round(((pRect.top + pRect.height / 2) - e.clientY) / effectiveTs);
            if (dx === 0 && dy === 0) return;
            e.preventDefault();
            e.stopPropagation();
            const tx = state.playerPos.x + dx;
            const ty = state.playerPos.y + dy;
            setWaypoint({
                kind: 'coord',
                x: tx,
                y: ty,
                label: `Pin (${tx}, ${ty})`,
                detail: 'Pinned map tile',
                source: 'pin'
            });
            if (state.pinMode) {
                state.pinMode = false;
                document.getElementById('togglePin')?.classList.remove('cths-btn-active');
            }
        }, true);
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', mountForCurrentRoute, { once: true });
        } else {
            mountForCurrentRoute();
        }
    }

    init();
})();
