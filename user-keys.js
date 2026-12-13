/**
 * F.R.I.D.A.Y. - User API Key Security Vault & Live Stats Engine
 * 
 * Provides:
 * - Military-grade AES-256-GCM authenticated encryption for user Torn Limited API keys.
 * - Secure persistence across local disk (`data/user_api_keys.json`) and MongoDB Atlas (`AppConfig`).
 * - Real-time Torn API live stats fetcher (energy, nerve, happy, life, cooldowns, travel, status).
 * - High-speed in-memory caching to respect Torn API rate limits (100 req/min).
 * - Multi-tenant account resolution & session-scoped API vault.
 * - Natural conversation intent detection for account-specific questions.
 */

'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const TORN_BASE = 'https://api.torn.com';
const KEYS_FILE = path.join(__dirname, 'data', 'user_api_keys.json');

// Candidates for AES-256-GCM encryption/decryption keys
function getCandidateSecrets() {
    return [
        process.env.APP_SECRET,
        process.env.ENCRYPTION_KEY,
        process.env.MONGODB_URI,
        process.env.MONGO_URI,
        process.env.GLOBAL_BOT_TOKEN,
        'friday-spider-verse-super-secret-key-2026'
    ].filter(Boolean);
}

// Cache derived 32-byte AES keys per secret so scryptSync runs once per process lifetime
const scryptKeyCache = new Map();
function getDerivedScryptKey(secret) {
    let derived = scryptKeyCache.get(secret);
    if (!derived) {
        derived = crypto.scryptSync(secret, 'salt-spider-verse-friday', 32);
        scryptKeyCache.set(secret, derived);
    }
    return derived;
}

function getMasterEncryptionKey() {
    const rawSecret = process.env.APP_SECRET ||
                      process.env.ENCRYPTION_KEY ||
                      process.env.MONGODB_URI ||
                      process.env.MONGO_URI ||
                      process.env.GLOBAL_BOT_TOKEN ||
                      'friday-spider-verse-super-secret-key-2026';
    return getDerivedScryptKey(rawSecret);
}

// In-memory store: discordUserId => { tornId, playerName, ciphertext, iv, tag, linkedAt, isOwner }
const userKeysStore = new Map();

// In-memory cache for live user stats: apiKey => { data, timestamp }
const userStatsCache = new Map();
const STATS_CACHE_TTL_MS = 10000; // 10 seconds cache

// Optional reference to verifiedDiscordToTorn mapping
let verifiedDiscordMap = null;
function setVerifiedDiscordMap(map) {
    verifiedDiscordMap = map;
}

// Administrator metadata (set dynamically only if explicitly configured)
let adminMeta = {
    tornId: null,
    playerName: null,
    discordId: process.env.ADMIN_DISCORD_ID || process.env.OWNER_DISCORD_ID || ''
};

// Callback to trigger mongo save when available
let onSaveCallback = null;

function setMongoSaveCallback(cb) {
    onSaveCallback = cb;
}

/**
 * Encrypt an API key using AES-256-GCM.
 */
function encryptKey(rawKey) {
    const key = getMasterEncryptionKey();
    const iv = crypto.randomBytes(12); // 96-bit IV recommended for GCM
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    let ciphertext = cipher.update(rawKey, 'utf8', 'hex');
    ciphertext += cipher.final('hex');
    const tag = cipher.getAuthTag().toString('hex');
    return {
        ciphertext,
        iv: iv.toString('hex'),
        tag
    };
}

/**
 * Decrypt an encrypted API key record using AES-256-GCM.
 * Seamlessly supports keys encrypted under earlier production configurations (e.g. MONGODB_URI).
 */
const decryptWarnedSet = new Set();
// Cache decrypted API keys (and confirmed failures) by ciphertext:iv:tag for O(1) lookups
const decryptedRecordCache = new Map();

function decryptKey(record) {
    if (!record || !record.ciphertext || !record.iv || !record.tag) return null;
    const secrets = getCandidateSecrets();
    const cacheKey = `${record.ciphertext}:${record.iv}:${record.tag}`;
    const cached = decryptedRecordCache.get(cacheKey);
    if (cached && cached.secretCount === secrets.length) {
        return cached.value;
    }

    for (const secret of secrets) {
        try {
            const key = getDerivedScryptKey(secret);
            const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(record.iv, 'hex'));
            decipher.setAuthTag(Buffer.from(record.tag, 'hex'));
            let decrypted = decipher.update(record.ciphertext, 'hex', 'utf8');
            decrypted += decipher.final('utf8');
            if (decrypted && decrypted.length === 16) {
                decryptedRecordCache.set(cacheKey, { value: decrypted, secretCount: secrets.length });
                return decrypted;
            }
        } catch (err) {}
    }
    decryptedRecordCache.set(cacheKey, { value: null, secretCount: secrets.length });
    const sig = `${record.tornId || 'unknown'}_${String(record.iv).slice(0, 8)}`;
    if (!decryptWarnedSet.has(sig)) {
        decryptWarnedSet.add(sig);
        console.warn(`[UserKeys] Decryption skipped for record ${sig}: could not decrypt with configured secret.`);
    }
    return null;
}

/**
 * Save in-memory encrypted keys to local disk.
 */
function saveKeysToDisk() {
    try {
        const dir = path.dirname(KEYS_FILE);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

        const dataObj = {};
        for (const [discordId, record] of userKeysStore.entries()) {
            dataObj[discordId] = {
                tornId: record.tornId,
                playerName: record.playerName,
                discordUserId: record.discordUserId || (!discordId.startsWith('torn:') ? discordId : null),
                ciphertext: record.ciphertext,
                iv: record.iv,
                tag: record.tag,
                linkedAt: record.linkedAt || Date.now()
            };
        }
        fs.writeFileSync(KEYS_FILE, JSON.stringify(dataObj, null, 2), 'utf8');
        if (typeof onSaveCallback === 'function') {
            onSaveCallback();
        }
    } catch (err) {
        console.error('[UserKeys] Error saving keys to disk:', err.message);
    }
}

/**
 * Load encrypted keys from local disk.
 */
function loadKeysFromDisk() {
    try {
        if (fs.existsSync(KEYS_FILE)) {
            const raw = fs.readFileSync(KEYS_FILE, 'utf8');
            const dataObj = JSON.parse(raw);
            let count = 0;
            for (const [key, record] of Object.entries(dataObj)) {
                if (record && record.ciphertext && record.iv && record.tag) {
                    userKeysStore.set(key, record);
                    if (record.tornId && !userKeysStore.has(`torn:${record.tornId}`)) {
                        userKeysStore.set(`torn:${record.tornId}`, record);
                    }
                    if (record.discordUserId && !userKeysStore.has(record.discordUserId)) {
                        userKeysStore.set(record.discordUserId, record);
                    }
                    count++;
                }
            }
            console.log(`[UserKeys] Loaded ${count} secure encrypted user keys from disk.`);
        }
    } catch (err) {
        console.error('[UserKeys] Error loading keys from disk:', err.message);
    }
}

/**
 * Export encrypted keys object for MongoDB Atlas persistence.
 */
function exportEncryptedForMongo() {
    const dataObj = {};
    for (const [key, record] of userKeysStore.entries()) {
        dataObj[key] = {
            tornId: record.tornId,
            playerName: record.playerName,
            discordUserId: record.discordUserId || (!key.startsWith('torn:') ? key : null),
            ciphertext: record.ciphertext,
            iv: record.iv,
            tag: record.tag,
            linkedAt: record.linkedAt || Date.now()
        };
    }
    return dataObj;
}

/**
 * Restore encrypted keys from MongoDB Atlas.
 */
function importEncryptedFromMongo(saved) {
    if (!saved || typeof saved !== 'object') return;
    let count = 0;
    for (const [key, record] of Object.entries(saved)) {
        if (record && record.ciphertext && record.iv && record.tag) {
            userKeysStore.set(key, record);
            if (record.tornId && !userKeysStore.has(`torn:${record.tornId}`)) {
                userKeysStore.set(`torn:${record.tornId}`, record);
            }
            if (record.discordUserId && !userKeysStore.has(record.discordUserId)) {
                userKeysStore.set(record.discordUserId, record);
            }
            count++;
        }
    }
    if (count > 0) {
        console.log(`[UserKeys] Restored ${count} secure encrypted user keys from MongoDB Atlas.`);
        saveKeysToDisk();
    }
}

/**
 * Configure and cache admin details (from primary API key if configured).
 */
async function syncOwnerDetails(primaryKey, personalDiscordId = '') {
    if (!primaryKey) return;
    try {
        const res = await fetch(`${TORN_BASE}/user/?selections=profile,discord&key=${primaryKey}`, { signal: AbortSignal.timeout(6000) });
        const data = await res.json();
        if (data && !data.error && data.player_id) {
            adminMeta.tornId = data.player_id;
            adminMeta.playerName = data.name || 'Admin';
            adminMeta.discordId = data.discord?.discordID || personalDiscordId || adminMeta.discordId;
            console.log(`[UserKeys] Admin synced: ${adminMeta.playerName} [${adminMeta.tornId}], Discord ID: ${adminMeta.discordId || 'none'}`);
        }
    } catch (err) {
        console.warn(`[UserKeys] Error syncing admin details:`, err.message);
    }
}

/**
 * Validate a candidate API key with Torn API and store it securely.
 * 
 * @param {string} discordUserId 
 * @param {string} rawKey 
 * @returns {Promise<{success: boolean, error?: string, playerName?: string, playerId?: number, bars?: object}>}
 */
async function linkUserApiKey(discordUserId, rawKey) {
    if (!discordUserId) return { success: false, error: 'Missing Discord User ID.' };
    const cleanKey = String(rawKey || '').trim().replace(/['"\s]/g, '');
    if (!cleanKey || cleanKey.length < 16) {
        return { success: false, error: 'Invalid API key format. Torn API keys are 16 alphanumeric characters.' };
    }

    try {
        // Query profile and bars to verify permissions
        const res = await fetch(`${TORN_BASE}/user/?selections=profile,bars&key=${cleanKey}`, { signal: AbortSignal.timeout(8000) });
        const data = await res.json();

        if (data.error) {
            const errCode = data.error.code;
            const errMsg = data.error.error || 'Unknown Torn API error';
            if (errCode === 2) return { success: false, error: 'Incorrect or invalid API key.' };
            if (errCode === 7) return { success: false, error: 'Access level too low. Key must have at least Limited Access.' };
            return { success: false, error: `Torn API error [${errCode}]: ${errMsg}` };
        }

        if (!data.player_id || !data.energy) {
            return { success: false, error: 'Key permissions insufficient. Please ensure the key has Limited Access.' };
        }

        const encrypted = encryptKey(cleanKey);
        const record = {
            tornId: data.player_id,
            playerName: data.name,
            discordUserId: String(discordUserId),
            ciphertext: encrypted.ciphertext,
            iv: encrypted.iv,
            tag: encrypted.tag,
            linkedAt: Date.now()
        };

        userKeysStore.set(String(discordUserId), record);
        userKeysStore.set(`torn:${data.player_id}`, record);
        saveKeysToDisk();

        console.log(`[UserKeys] Successfully encrypted and linked key for ${data.name} [${data.player_id}] (Discord ${discordUserId})`);

        const bars = {
            energy: data.energy,
            nerve: data.nerve,
            happy: data.happy,
            life: data.life
        };

        return {
            success: true,
            playerName: data.name,
            playerId: data.player_id,
            faction: data.faction || null,
            status: data.status || null,
            level: data.level || 1,
            bars
        };
    } catch (err) {
        return { success: false, error: `Connection error verifying key: ${err.message}` };
    }
}

/**
 * Link an API key directly by Torn Player ID (e.g. from Web / Userscript).
 * 
 * @param {string|number} tornId
 * @param {string} rawKey
 * @param {string|null} discordUserId
 * @returns {Promise<{success: boolean, error?: string, playerName?: string, playerId?: number}>}
 */
async function linkUserApiKeyByTornId(tornId, rawKey, discordUserId = null) {
    const cleanKey = String(rawKey || '').trim().replace(/['"\s]/g, '');
    if (!cleanKey || cleanKey.length < 16) {
        return { success: false, error: 'Invalid API key format. Torn API keys are 16 alphanumeric characters.' };
    }

    try {
        const res = await fetch(`${TORN_BASE}/user/?selections=profile,bars&key=${cleanKey}`, { signal: AbortSignal.timeout(8000) });
        const data = await res.json();

        if (data.error) {
            const errCode = data.error.code;
            const errMsg = data.error.error || 'Unknown Torn API error';
            if (errCode === 2) return { success: false, error: 'Incorrect or invalid API key.' };
            if (errCode === 7) return { success: false, error: 'Access level too low. Key must have at least Limited Access.' };
            return { success: false, error: `Torn API error [${errCode}]: ${errMsg}` };
        }

        if (!data.player_id) {
            return { success: false, error: 'Key permissions insufficient. Please ensure the key has Limited Access.' };
        }

        if (tornId && Number(tornId) !== Number(data.player_id)) {
            return { success: false, error: `Key belongs to ${data.name} [${data.player_id}], not player [${tornId}].` };
        }

        const encrypted = encryptKey(cleanKey);
        const record = {
            tornId: data.player_id,
            playerName: data.name,
            discordUserId: discordUserId ? String(discordUserId) : null,
            ciphertext: encrypted.ciphertext,
            iv: encrypted.iv,
            tag: encrypted.tag,
            linkedAt: Date.now()
        };

        if (discordUserId) {
            userKeysStore.set(String(discordUserId), record);
        }
        userKeysStore.set(`torn:${data.player_id}`, record);
        saveKeysToDisk();

        return {
            success: true,
            playerName: data.name,
            playerId: data.player_id
        };
    } catch (err) {
        return { success: false, error: `Connection error verifying key: ${err.message}` };
    }
}

/**
 * Unlink and permanently delete a user's API key by Discord ID.
 */
function unlinkUserApiKey(discordUserId) {
    if (!discordUserId) return false;
    const deleted = userKeysStore.delete(String(discordUserId));
    if (deleted) {
        saveKeysToDisk();
        console.log(`[UserKeys] Unlinked and deleted key for Discord ID: ${discordUserId}`);
    }
    return deleted;
}

/**
 * Unlink and permanently delete a user's API key by Torn ID.
 */
function unlinkUserApiKeyByTornId(tornId) {
    if (!tornId) return false;
    const num = Number(tornId);
    let deleted = false;
    if (userKeysStore.delete(`torn:${num}`)) deleted = true;
    for (const [k, rec] of userKeysStore.entries()) {
        if (rec && Number(rec.tornId) === num) {
            userKeysStore.delete(k);
            deleted = true;
        }
    }
    if (deleted) saveKeysToDisk();
    return deleted;
}

/**
 * Check if a user is the bot administrator.
 */
function isOwnerUser(discordUserId, authorName = '', authorUsername = '', verifiedPlayerId = null) {
    const dId = String(discordUserId || '');
    if (adminMeta.discordId && dId && dId === String(adminMeta.discordId)) return true;
    if (adminMeta.tornId && verifiedPlayerId && Number(verifiedPlayerId) === Number(adminMeta.tornId)) return true;
    return false;
}

/**
 * Resolve an active API key for a user (specifically from their own secure vault).
 * NEVER falls back to another user's or administrator's account for target finding or stats.
 * 
 * @param {string} discordUserId 
 * @param {string} authorName 
 * @param {string} authorUsername 
 * @param {string} primaryOwnerKey 
 * @param {number|null} verifiedPlayerId 
 * @returns {{ key: string, playerName: string, playerId: number, isOwner: boolean } | null}
 */
function resolveUserApiKey(discordUserId, authorName = '', authorUsername = '', primaryOwnerKey = '', verifiedPlayerId = null) {
    const dId = String(discordUserId || '').trim();

    // 1. Check user's encrypted vault by Discord ID
    if (dId && userKeysStore.has(dId)) {
        const record = userKeysStore.get(dId);
        const decrypted = decryptKey(record);
        if (decrypted) {
            return {
                key: decrypted,
                playerName: record.playerName,
                playerId: record.tornId,
                isOwner: false
            };
        }
    }

    // 2. Check by verifiedPlayerId or verifiedDiscordMap or if dId is a numeric Torn ID or 'torn:ID'
    let tId = verifiedPlayerId;
    if (!tId && verifiedDiscordMap && dId && verifiedDiscordMap[dId]) {
        tId = verifiedDiscordMap[dId].tornId;
    }
    if (!tId && dId) {
        if (dId.startsWith('torn:')) {
            tId = dId.replace('torn:', '');
        } else if (/^\d{5,10}$/.test(dId) && userKeysStore.has(`torn:${dId}`)) {
            tId = dId;
        }
    }
    // Also check if authorName contains a Torn ID like "[3490493]"
    if (!tId && authorName) {
        const idMatch = String(authorName).match(/\[(\d{5,10})\]/);
        if (idMatch && userKeysStore.has(`torn:${idMatch[1]}`)) {
            tId = idMatch[1];
        }
    }

    if (tId) {
        const byTorn = resolveUserApiKeyByTornId(tId);
        if (byTorn) {
            // Permanently bind this Discord ID to this key record so they never have to enter it again!
            if (dId && !userKeysStore.has(dId)) {
                const rec = userKeysStore.get(`torn:${tId}`);
                if (rec) {
                    rec.discordUserId = dId;
                    userKeysStore.set(dId, rec);
                    saveKeysToDisk();
                }
            }
            return byTorn;
        }
    }

    // 3. Fallback search across all stored records for matching discordUserId
    if (dId) {
        for (const [k, rec] of userKeysStore.entries()) {
            if (rec && (rec.discordUserId === dId || k === dId)) {
                const dec = decryptKey(rec);
                if (dec) {
                    if (!userKeysStore.has(dId)) {
                        userKeysStore.set(dId, rec);
                        saveKeysToDisk();
                    }
                    return { key: dec, playerName: rec.playerName, playerId: rec.tornId, isOwner: false };
                }
            }
        }
    }

    // 4. Fallback search by playerName matching authorName or authorUsername
    const cleanAuthor = String(authorName || '').replace(/\[.*?\]|\(.*?\)/g, '').trim().toLowerCase();
    const cleanUsername = String(authorUsername || '').trim().toLowerCase();
    if (cleanAuthor || cleanUsername) {
        for (const [k, rec] of userKeysStore.entries()) {
            if (rec && rec.playerName) {
                const rName = rec.playerName.trim().toLowerCase();
                if ((cleanAuthor && rName === cleanAuthor) || (cleanUsername && rName === cleanUsername)) {
                    const dec = decryptKey(rec);
                    if (dec) {
                        // Permanently bind this Discord ID so they never have to enter it again!
                        if (dId && !userKeysStore.has(dId)) {
                            rec.discordUserId = dId;
                            userKeysStore.set(dId, rec);
                            saveKeysToDisk();
                        }
                        return { key: dec, playerName: rec.playerName, playerId: rec.tornId, isOwner: false };
                    }
                }
            }
        }
    }

    // 5. Check if user is the explicit bot administrator with an admin key
    if (primaryOwnerKey && isOwnerUser(dId, authorName, authorUsername, verifiedPlayerId || tId)) {
        return {
            key: primaryOwnerKey,
            playerName: adminMeta.playerName || 'Admin',
            playerId: adminMeta.tornId || 0,
            isOwner: true
        };
    }

    return null;
}

/**
 * Resolve an active API key for a user by their Torn Player ID (e.g. from Web / Userscript).
 * 
 * @param {string|number} tornId
 * @returns {{ key: string, playerName: string, playerId: number, isOwner: boolean } | null}
 */
function resolveUserApiKeyByTornId(tornId) {
    if (!tornId) return null;
    const targetId = Number(tornId);
    if (isNaN(targetId) || targetId <= 0) return null;

    // Check direct key torn:<id>
    const directKey = `torn:${targetId}`;
    if (userKeysStore.has(directKey)) {
        const rec = userKeysStore.get(directKey);
        const dec = decryptKey(rec);
        if (dec) return { key: dec, playerName: rec.playerName, playerId: rec.tornId, isOwner: false };
    }

    // Check all records for matching tornId
    for (const [key, rec] of userKeysStore.entries()) {
        if (rec && Number(rec.tornId) === targetId) {
            const dec = decryptKey(rec);
            if (dec) return { key: dec, playerName: rec.playerName, playerId: rec.tornId, isOwner: false };
        }
    }

    return null;
}

/**
 * Get public account linking status for a user without exposing any secrets.
 * 
 * @param {string|number} identifier (Discord ID or Torn ID)
 * @returns {{ connected: boolean, playerName?: string, playerId?: number, linkedAt?: number }}
 */
function getUserAccountStatus(identifier) {
    if (!identifier) return { connected: false };
    const str = String(identifier).trim();

    if (userKeysStore.has(str)) {
        const rec = userKeysStore.get(str);
        return { connected: true, playerName: rec.playerName, playerId: rec.tornId, linkedAt: rec.linkedAt };
    }

    const num = Number(str);
    if (!isNaN(num) && num > 0) {
        const direct = userKeysStore.get(`torn:${num}`);
        if (direct) return { connected: true, playerName: direct.playerName, playerId: direct.tornId, linkedAt: direct.linkedAt };
        for (const [k, rec] of userKeysStore.entries()) {
            if (rec && Number(rec.tornId) === num) {
                return { connected: true, playerName: rec.playerName, playerId: rec.tornId, linkedAt: rec.linkedAt };
            }
        }
    }

    return { connected: false };
}

/**
 * Sanitize error messages and logs to prevent credential leakage.
 */
function sanitizeErrorMessage(msg) {
    if (!msg || typeof msg !== 'string') return '';
    return msg
        .replace(/(key[=:\s]+)[a-zA-Z0-9]{16}/gi, '$1[REDACTED_KEY]')
        .replace(/(sk-or-v1-)[a-zA-Z0-9]{64}/gi, '$1[REDACTED_KEY]')
        .replace(/\b[a-zA-Z0-9]{16}\b/g, '[REDACTED_KEY]');
}

/**
 * Torn City Energy -> Xanax inference helper.
 * Natural regen stops at >= maximum (100 / 150 / 250). Each Xanax adds +250e up to 1,000e cap.
 * Minimum Xanax needed to sit at `current` energy (starting from <= maximum) is Math.ceil((current - maximum) / 250).
 */
function computeEnergyXanaxInference(energyObj, boosterCooldownSec = null, refillUsed = null) {
    if (!energyObj || typeof energyObj.current !== 'number' || typeof energyObj.maximum !== 'number') {
        return {
            tracked: false,
            current: null,
            maximum: null,
            pct: null,
            excessEnergy: null,
            minXanaxFromEnergy: null,
            exactBaseE: null,
            isStacked: false,
            atHardCap: false,
            boosterActive: false,
            boosterCdSec: null,
            refillUsed: null,
            fulltimeSeconds: null,
            isFull: false,
            status: energyObj?.status || 'untracked',
            keyAccessLevel: energyObj?.keyAccessLevel || null,
            reasoning: energyObj?.errorReason || 'Link a Torn API key via Discord to read exact live energy',
            lastCheckedAt: energyObj?.lastCheckedAt || null
        };
    }

    const current = Math.max(0, Number(energyObj.current));
    const maximum = Math.max(50, Number(energyObj.maximum) || 150);
    const excessEnergy = Math.max(0, current - maximum);
    const pct = Math.round((current / maximum) * 100);
    const isStacked = current > maximum;
    const atHardCap = current >= 1000;
    const minXanaxFromEnergy = isStacked ? Math.ceil(excessEnergy / 250) : 0;
    const exactBaseE = isStacked ? Math.max(0, current - (minXanaxFromEnergy * 250)) : current;

    const effBoost = typeof boosterCooldownSec === 'number'
        ? boosterCooldownSec
        : (typeof energyObj.boosterCooldownSec === 'number' ? energyObj.boosterCooldownSec : null);
    const boosterActive = typeof effBoost === 'number' && effBoost > 0;
    const effRefill = typeof refillUsed === 'boolean'
        ? refillUsed
        : (typeof energyObj.refillUsed === 'boolean' ? energyObj.refillUsed : null);

    let reasoning = '';
    if (!isStacked) {
        reasoning = `At ${current.toLocaleString()}/${maximum}e (within natural bar cap — 0 Xanax needed for current E)`;
    } else if (atHardCap) {
        reasoning = `${current.toLocaleString()}/${maximum}e hard cap (+${excessEnergy}e over ${maximum}e cap). 3 Xanax maxes at ${maximum + 750}e, so reaching ${current.toLocaleString()}e requires ${minXanaxFromEnergy} Xanax${boosterActive ? ' (booster CD also active)' : ''}.`;
    } else {
        const maxWithOneLess = maximum + ((minXanaxFromEnergy - 1) * 250);
        reasoning = `${current.toLocaleString()}/${maximum}e (+${excessEnergy}e over ${maximum}e cap). ${minXanaxFromEnergy - 1} Xanax maxes at ${maxWithOneLess}e → requires at least ${minXanaxFromEnergy} Xanax (≈ ${exactBaseE}e + ${minXanaxFromEnergy}×250e)${boosterActive ? ' • Booster CD active' : ''}.`;
    }

    return {
        tracked: true,
        current,
        maximum,
        pct,
        excessEnergy,
        minXanaxFromEnergy,
        exactBaseE,
        isStacked,
        atHardCap,
        boosterActive,
        boosterCdSec: effBoost,
        refillUsed: effRefill,
        fulltimeSeconds: typeof energyObj.fulltimeSeconds === 'number'
            ? energyObj.fulltimeSeconds
            : (typeof energyObj.fulltime === 'number' ? energyObj.fulltime : null),
        isFull: Boolean(energyObj.isFull ?? (current >= maximum)),
        status: energyObj.status || 'ok',
        keyAccessLevel: energyObj.keyAccessLevel || null,
        reasoning,
        lastCheckedAt: energyObj.lastCheckedAt || null
    };
}

function formatEnergyTelemetryState(energy) {
    if (!energy || typeof energy.current !== 'number' || typeof energy.maximum !== 'number') {
        return { state: 'UNKNOWN', label: 'Unknown' };
    }
    const cur = Number(energy.current);
    const max = Math.max(1, Number(energy.maximum));
    const fullMins = energy.fulltimeMinutes ?? Math.ceil(Number(energy.fulltimeSeconds || 0) / 60);
    if (cur > max) {
        return {
            state: 'STACKED',
            label: `STACKED (${cur}/${max} — intentionally stacked +${cur - max}e over cap; natural regen is already paused)`
        };
    }
    if (cur === max) {
        return {
            state: 'FULL',
            label: `FULL (${cur}/${max} — natural regen capped)`
        };
    }
    return {
        state: 'REGENERATING',
        label: `REGENERATING (${cur}/${max} — ${max - cur}e below cap, full in ~${fullMins}m)`
    };
}

function buildEnergyStateObj(energyCur, energyMax, energyFullSec) {
    const energyFullMin = Math.ceil((energyFullSec || 0) / 60);
    const isStacked = energyCur > energyMax;
    const isFull = (energyFullSec === 0 && energyCur >= energyMax) || isStacked;
    const obj = {
        current: energyCur,
        maximum: energyMax,
        isFull,
        isStacked,
        fulltimeSeconds: energyFullSec,
        fulltimeMinutes: energyFullMin
    };
    const formatted = formatEnergyTelemetryState(obj);
    obj.state = formatted.state;
    obj.telemetryLabel = formatted.label;
    return obj;
}

/**
 * Fetch lightweight bars + cooldowns + profile for Minimal / Restricted Torn API keys.
 */
async function fetchUserMinimalBars(apiKey) {
    if (!apiKey) return { ok: false, data: null, errorCode: 2, errorText: 'Missing key' };
    const cacheKey = crypto.createHash('sha256').update(`${apiKey}_minimal_bars`).digest('hex');
    const now = Date.now();
    if (userStatsCache.has(cacheKey)) {
        const cached = userStatsCache.get(cacheKey);
        if (now - cached.timestamp < STATS_CACHE_TTL_MS) {
            return cached.payload;
        }
    }
    try {
        const url = `${TORN_BASE}/user/?selections=profile,bars,cooldowns&key=${apiKey}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
        const raw = await res.json();
        if (raw.error || !raw.player_id) {
            const payload = { ok: false, data: null, errorCode: raw.error?.code || 0, errorText: raw.error?.error || 'Unknown error' };
            return payload;
        }
        const e = raw.energy || {};
        const n = raw.nerve || {};
        const h = raw.happy || {};
        const lf = raw.life || {};
        const c = raw.cooldowns || {};
        const p = raw.status || {};
        const energyCur = e.current ?? 0;
        const energyMax = e.maximum ?? 100;
        const energyFullSec = e.fulltime ?? 0;
        const data = {
            playerId: raw.player_id,
            playerName: raw.name,
            level: raw.level ?? 1,
            keyAccessLevel: 'minimal',
            energy: buildEnergyStateObj(energyCur, energyMax, energyFullSec),
            nerve: {
                current: n.current ?? 0,
                maximum: n.maximum ?? 15,
                isFull: (n.current ?? 0) >= (n.maximum ?? 15),
                fulltimeSeconds: n.fulltime ?? 0,
                fulltimeMinutes: Math.ceil((n.fulltime ?? 0) / 60)
            },
            happy: { current: h.current ?? 0, maximum: h.maximum ?? 100 },
            life: { current: lf.current ?? 0, maximum: lf.maximum ?? 100 },
            cooldowns: {
                drug: c.drug ?? 0,
                drugMinutes: Math.ceil((c.drug ?? 0) / 60),
                booster: c.booster ?? 0,
                boosterMinutes: Math.ceil((c.booster ?? 0) / 60),
                medical: c.medical ?? 0,
                medicalMinutes: Math.ceil((c.medical ?? 0) / 60)
            },
            status: { state: p.state || 'Okay', description: p.description || 'Okay' },
            battlestats: null,
            personalstats: null,
            refills: null
        };
        const payload = { ok: true, data, errorCode: null, errorText: null, keyAccessLevel: 'minimal' };
        userStatsCache.set(cacheKey, { payload, timestamp: now });
        return payload;
    } catch (err) {
        return { ok: false, data: null, errorCode: -1, errorText: err.message };
    }
}

/**
 * Fetch live stats and preserve Torn API error code if access is minimal/paused/inactive.
 */
async function fetchUserBarsOrFull(apiKey, selections = 'basic,profile,bars,cooldowns,perks,battlestats,personalstats,refills,gym') {
    if (!apiKey) return { ok: false, data: null, errorCode: 2, errorText: 'Missing key' };
    const cacheKey = crypto.createHash('sha256').update(`${apiKey}_barsorfull_${selections}`).digest('hex');
    const now = Date.now();
    if (userStatsCache.has(cacheKey)) {
        const cached = userStatsCache.get(cacheKey);
        if (now - cached.timestamp < STATS_CACHE_TTL_MS) {
            return cached.payload;
        }
    }
    try {
        const url = `${TORN_BASE}/user/?selections=${selections}&key=${apiKey}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
        const raw = await res.json();
        if (raw.error || !raw.player_id) {
            const code = raw.error?.code || 0;
            if (code === 16 || code === 7) {
                const minRes = await fetchUserMinimalBars(apiKey);
                if (minRes.ok) {
                    userStatsCache.set(cacheKey, { payload: minRes, timestamp: now });
                }
                return minRes;
            }
            return { ok: false, data: null, errorCode: code, errorText: raw.error?.error || 'Torn API error' };
        }
        const e = raw.energy || {};
        const n = raw.nerve || {};
        const h = raw.happy || {};
        const lf = raw.life || {};
        const c = raw.cooldowns || {};
        const p = raw.status || {};
        const energyCur = e.current ?? 0;
        const energyMax = e.maximum ?? 100;
        const energyFullSec = e.fulltime ?? 0;
        const hasPerks = Array.isArray(raw.faction_perks) || Array.isArray(raw.property_perks) || Array.isArray(raw.education_perks);
        const data = {
            playerId: raw.player_id,
            playerName: raw.name,
            level: raw.level ?? 1,
            revivable: raw.revivable ?? null,
            activeGym: raw.active_gym ?? null,
            keyAccessLevel: 'limited_or_full',
            energy: buildEnergyStateObj(energyCur, energyMax, energyFullSec),
            nerve: {
                current: n.current ?? 0,
                maximum: n.maximum ?? 15,
                isFull: (n.current ?? 0) >= (n.maximum ?? 15),
                fulltimeSeconds: n.fulltime ?? 0,
                fulltimeMinutes: Math.ceil((n.fulltime ?? 0) / 60)
            },
            happy: { current: h.current ?? 0, maximum: h.maximum ?? 100 },
            life: { current: lf.current ?? 0, maximum: lf.maximum ?? 100 },
            cooldowns: {
                drug: c.drug ?? 0,
                drugMinutes: Math.ceil((c.drug ?? 0) / 60),
                booster: c.booster ?? 0,
                boosterMinutes: Math.ceil((c.booster ?? 0) / 60),
                medical: c.medical ?? 0,
                medicalMinutes: Math.ceil((c.medical ?? 0) / 60)
            },
            status: { state: p.state || 'Okay', description: p.description || 'Okay', until: Number(p.until || 0) },
            battlestats: (raw.total !== undefined || raw.strength !== undefined) ? {
                strength: raw.strength ?? 0,
                defense: raw.defense ?? 0,
                speed: raw.speed ?? 0,
                dexterity: raw.dexterity ?? 0,
                total: raw.total ?? 0,
                modifiers: {
                    strength: raw.strength_modifier ?? 0,
                    defense: raw.defense_modifier ?? 0,
                    speed: raw.speed_modifier ?? 0,
                    dexterity: raw.dexterity_modifier ?? 0
                }
            } : null,
            perks: hasPerks ? {
                faction_perks: raw.faction_perks || [],
                property_perks: raw.property_perks || [],
                education_perks: raw.education_perks || [],
                job_perks: raw.job_perks || [],
                book_perks: raw.book_perks || [],
                merit_perks: raw.merit_perks || [],
                enhancer_perks: raw.enhancer_perks || [],
                stock_perks: raw.stock_perks || []
            } : null,
            refills: raw.refills ? {
                energy_refill_used: !!raw.refills.energy_refill_used,
                nerve_refill_used: !!raw.refills.nerve_refill_used,
                token_refill_used: !!raw.refills.token_refill_used,
                special_refills_available: raw.refills.special_refills_available ?? 0
            } : null,
            personalstats: raw.personalstats || null
        };
        const payload = { ok: true, data, errorCode: null, errorText: null, keyAccessLevel: 'limited_or_full' };
        userStatsCache.set(cacheKey, { payload, timestamp: now });
        return payload;
    } catch (err) {
        return { ok: false, data: null, errorCode: -1, errorText: err.message };
    }
}

/**
 * Fetch live real-time user stats from Torn API with caching.
 * Supports all user selections: profile, bars, cooldowns, travel, merits, perks,
 * battlestats, workstats, money, refills, education, personalstats, crimes, inventory.
 * 
 * @param {string} apiKey 
 * @param {string} userQuery
 * @returns {Promise<object|null>}
 */
async function fetchUserLiveStats(apiKey, userQuery = "") {
    if (!apiKey) return null;

    const queryLower = (userQuery || "").toLowerCase();
    const needsTravelDetails = /\b(?:yata|stocks?|restocks?|fly|flying|flights?|travel(?:ing|ling)?|abroad|overseas|shelf|capacity|suitcase|bag|full\s+load|plushies?|flowers?|xanax|peony|opium|profit|mexico|cayman|canada|hawaii|united\s+kingdom|\buk\b|argentina|switzerland|japan|china|\buae\b|dubai|south\s+africa)\b/i.test(queryLower);
    const needsPersonalStats = /\b(?:personal\s*stats?|xanax|drugs?|overdose|od\b|attack|defend|revive|bount|jail|dump|travel\s*count)\b/i.test(queryLower);
    const needsCrimes = /\b(?:crimes?|criminal\s*record|offences?)\b/i.test(queryLower);
    const needsInventory = /\b(?:inventory|weapons?|armou?r|items?|gear|suitcase)\b/i.test(queryLower);
    const needsProperties = needsTravelDetails || /\b(?:properties|property|private\s*island|pi\b|airstrip|pilot)\b/i.test(queryLower);
    const needsAttacks = /\b(?:who\s*attacked|recent\s*attacks?|last\s*fight)\b/i.test(queryLower);

    let selections = 'profile,bars,cooldowns,travel,merits,perks,battlestats,workstats,money,refills,education';
    if (needsPersonalStats) selections += ',personalstats';
    if (needsCrimes) selections += ',crimes';
    if (needsInventory) selections += ',inventory';
    if (needsProperties) selections += ',properties';
    if (needsAttacks) selections += ',attacks';

    const cacheKey = crypto.createHash('sha256').update(`${apiKey}_${selections}_${needsTravelDetails ? 'v2ti' : 'std'}`).digest('hex');
    const now = Date.now();
    if (userStatsCache.has(cacheKey)) {
        const cached = userStatsCache.get(cacheKey);
        if (now - cached.timestamp < STATS_CACHE_TTL_MS) {
            return cached.data;
        }
    }

    try {
        const url = `${TORN_BASE}/user/?selections=${selections}&key=${apiKey}`;
        const v2TravelInvUrl = `${TORN_BASE}/v2/user/travelinventory?key=${apiKey}`;
        const [res, travelInvRes] = await Promise.all([
            fetch(url, { signal: AbortSignal.timeout(8000) }),
            needsTravelDetails
                ? fetch(v2TravelInvUrl, { signal: AbortSignal.timeout(5000) }).then(r => r.json()).catch(() => null)
                : Promise.resolve(null)
        ]);
        const raw = await res.json();
        const travelInventory = (travelInvRes && !travelInvRes.error && travelInvRes.travelinventory)
            ? travelInvRes.travelinventory
            : null;

        if (raw.error || !raw.player_id) {
            if (raw.error?.code === 16 || raw.error?.code === 7) {
                const fallback = await fetchUserMinimalBars(apiKey);
                if (fallback.ok && fallback.data) {
                    return fallback.data;
                }
            }
            console.warn(`[UserKeys] Error fetching live stats:`, sanitizeErrorMessage(JSON.stringify(raw.error)));
            return null;
        }

        // Parse energy, nerve, happy, life, cooldowns, travel, status
        const e = raw.energy || {};
        const n = raw.nerve || {};
        const h = raw.happy || {};
        const lf = raw.life || {};
        const c = raw.cooldowns || {};
        const t = raw.travel || {};
        const p = raw.status || {};

        const energyCur = e.current ?? 0;
        const energyMax = e.maximum ?? 100;
        const energyFullSec = e.fulltime ?? 0;
        const energyFullMin = Math.ceil(energyFullSec / 60);
        const isEnergyFull = energyFullSec === 0 && energyCur >= energyMax;

        const nerveCur = n.current ?? 0;
        const nerveMax = n.maximum ?? 15;
        const nerveFullSec = n.fulltime ?? 0;
        const nerveFullMin = Math.ceil(nerveFullSec / 60);

        const happyCur = h.current ?? 0;
        const happyMax = h.maximum ?? 100;
        const lifeCur = lf.current ?? 0;
        const lifeMax = lf.maximum ?? 100;

        const drugSec = c.drug ?? 0;
        const boosterSec = c.booster ?? 0;
        const medSec = c.medical ?? 0;

        const destination = t.destination || 'Torn';
        const travelLeftSec = t.time_left ?? 0;
        const travelLeftMin = Math.ceil(travelLeftSec / 60);
        const isTraveling = travelLeftSec > 0;

        const data = {
            playerId: raw.player_id,
            playerName: raw.name,
            level: raw.level ?? 1,
            rank: raw.rank || '',
            age: raw.age ?? 0,
            gender: raw.gender || '',
            energy: buildEnergyStateObj(energyCur, energyMax, energyFullSec),
            nerve: {
                current: nerveCur,
                maximum: nerveMax,
                isFull: nerveCur >= nerveMax,
                fulltimeSeconds: nerveFullSec,
                fulltimeMinutes: nerveFullMin
            },
            happy: {
                current: happyCur,
                maximum: happyMax
            },
            life: {
                current: lifeCur,
                maximum: lifeMax
            },
            cooldowns: {
                drug: drugSec,
                drugMinutes: Math.ceil(drugSec / 60),
                booster: boosterSec,
                boosterMinutes: Math.ceil(boosterSec / 60),
                medical: medSec,
                medicalMinutes: Math.ceil(medSec / 60)
            },
            travel: {
                destination,
                isTraveling,
                timeLeftSeconds: travelLeftSec,
                timeLeftMinutes: travelLeftMin
            },
            status: {
                state: p.state || 'Okay',
                description: p.description || 'Okay'
            },
            merits: raw.merits || {},
            battlestats: {
                strength: raw.strength ?? 0,
                defense: raw.defense ?? 0,
                speed: raw.speed ?? 0,
                dexterity: raw.dexterity ?? 0,
                total: raw.total ?? 0,
                modifiers: {
                    strength: raw.strength_modifier ?? 0,
                    defense: raw.defense_modifier ?? 0,
                    speed: raw.speed_modifier ?? 0,
                    dexterity: raw.dexterity_modifier ?? 0
                }
            },
            workstats: {
                manual_labor: raw.manual_labor ?? 0,
                intelligence: raw.intelligence ?? 0,
                endurance: raw.endurance ?? 0
            },
            money: {
                money_onhand: raw.money_onhand ?? 0,
                vault_amount: raw.vault_amount ?? 0,
                points: raw.points ?? 0,
                cayman_bank: raw.cayman_bank ?? 0,
                city_bank: raw.city_bank?.amount ?? 0,
                daily_networth: raw.daily_networth ?? 0
            },
            refills: {
                energy_refill_used: !!raw.refills?.energy_refill_used,
                nerve_refill_used: !!raw.refills?.nerve_refill_used,
                token_refill_used: !!raw.refills?.token_refill_used,
                special_refills_available: raw.refills?.special_refills_available ?? 0
            },
            education: {
                current_course: raw.education_current || 0,
                time_left_seconds: raw.education_timeleft || 0,
                time_left_formatted: raw.education_timeleft > 0 ? `${Math.ceil(raw.education_timeleft / 86400)} days (${Math.ceil(raw.education_timeleft / 3600)}h)` : 'None / Completed',
                completed_courses: Array.isArray(raw.education_completed) ? raw.education_completed.length : 0
            },
            job: {
                title: raw.job?.job || 'None',
                position: raw.job?.position || 'None',
                company_name: raw.job?.company_name || 'None',
                company_id: raw.job?.company_id || 0,
                company_type: raw.job?.company_type || 0
            },
            faction: {
                name: raw.faction?.faction_name || 'None',
                id: raw.faction?.faction_id || 0,
                position: raw.faction?.position || 'Member',
                days_in_faction: raw.faction?.days_in_faction || 0
            },
            perks: {
                faction_perks: raw.faction_perks || [],
                job_perks: raw.job_perks || [],
                property_perks: raw.property_perks || [],
                education_perks: raw.education_perks || [],
                merit_perks: raw.merit_perks || [],
                book_perks: raw.book_perks || [],
                enhancer_perks: raw.enhancer_perks || [],
                stock_perks: raw.stock_perks || []
            },
            personalstats: raw.personalstats || null,
            crimes: raw.criminalrecord || null,
            inventory: raw.inventory || null,
            travelInventory: travelInventory || null,
            properties: raw.properties || null,
            attacks: raw.attacks || null
        };

        userStatsCache.set(cacheKey, { data, timestamp: now });
        return data;
    } catch (err) {
        console.warn(`[UserKeys] Error fetching live stats:`, err.message);
        return null;
    }
}

/**
 * Detect if a user message is asking for personal account stats.
 * 
 * @param {string} text 
 * @returns {'merits'|'battlestats'|'workstats'|'money'|'refills'|'education'|'job'|'personalstats'|'crimes'|'energy'|'nerve'|'happy'|'life'|'bars'|'cooldowns'|'travel'|'hospital'|'jump'|'general_account'|null}
 */
function detectUserAccountIntent(text) {
    if (!text || typeof text !== 'string') return null;
    const clean = text.toLowerCase().trim();

    // 1. Merits (e.g. "how many merits do i have into hospitalization", "my merits")
    if (/\b(?:merits?|merit\s+points?|hospitali[zs]ing|hospitali[zs]ation|life\s+points|crit(?:ical\s+hit)?|education\s+length|awareness|bank\s+interest|looting|stealth|addiction\s+mitigation|employee\s+effectiveness|brawn|protection|sharpness|evasion|heavy\s+artillery|machine\s+gun|rifle|smg|shotgun|pistol|club|piercing|slashing|mechanical|temporary)\b/i.test(clean)) {
        return 'merits';
    }

    // 2. Work Stats (e.g. "my work stats", "manual labor", "intelligence", "endurance")
    if (/\b(?:work\s*stats?|working\s*stats?|manual\s*labor|intelligence|endurance)\b/i.test(clean)) {
        return 'workstats';
    }

    // 3. Personal stats / Lifetime records (xanax, overdoses, hits)
    if (/\b(?:personal\s*stats?|(?:xanax|drugs?)\s*(?:taken|count|total|stat)|(?:how\s+many|how\s+much)\s+(?:xanax|drugs|overdoses?|ods?|revives?|attacks?|defends?|dump\s*finds?)|xanax\b.*taken|overdosed?|ods?\b|attacks?\s*won|defends?\s*won|defends?\s*lost|revives?|bounties|jail\s*count|hosp\s*visits?|dump\s*finds?)\b/i.test(clean)) {
        return 'personalstats';
    }

    // 4. Battle Stats (e.g. "my strength", "battle stats", "what is my speed", "my dex", "my def")
    if (/\b(?:battle\s*stats?|stats?|strength|speed|dexterity|dex\b|defense|def\b|bsd|combat\s*stats?|total\s*stats?)\b/i.test(clean)) {
        return 'battlestats';
    }

    // 5. Money & Vault
    if (/\b(?:money|cash|wallet|vault|cayman|points|networth|wealth|funds|on\s*hand)\b/i.test(clean)) {
        return 'money';
    }

    // 6. Refills
    if (/\b(?:refills?|energy\s*refill|nerve\s*refill|token\s*refill|did\s*i\s*refill|can\s*i\s*refill)\b/i.test(clean)) {
        return 'refills';
    }

    // 7. Education
    if (/\b(?:education|course|class|studying|degree|uni|college)\b/i.test(clean)) {
        return 'education';
    }

    // 8. Job & Company
    if (/\b(?:job|position|company|salary|employee|director)\b/i.test(clean)) {
        return 'job';
    }

    // 9. Crimes
    if (/\b(?:crimes?|criminal\s*record|natural\s*nerve|cpr|crimes\s*2\.0)\b/i.test(clean)) {
        return 'crimes';
    }

    // 10. Energy / "e"
    const isEnergy = /\b(?:how\s+much|what(?:'s|\s+is)|check|show)\s+(?:my\s+)?(?:e|energy)\b/i.test(clean) ||
                     /\bmy\s+(?:e|energy)\b/i.test(clean) ||
                     /\b(?:e|energy)\s*(?:count|level|status|check)\b/i.test(clean) ||
                     /\bdo\s+i\s+have\s+(?:any|enough|full)\s+(?:e|energy)\b/i.test(clean) ||
                     /\bhow\s+(?:much|long)\s+(?:until|till)\s+(?:my\s+)?(?:e|energy)\s+(?:is\s+)?full\b/i.test(clean);
    if (isEnergy) return 'energy';

    // 11. Nerve
    const isNerve = /\b(?:how\s+much|what(?:'s|\s+is)|check|show)\s+(?:my\s+)?nerve\b/i.test(clean) ||
                    /\bmy\s+nerve\b/i.test(clean) ||
                    /\bnerve\s*(?:count|level|status|check)\b/i.test(clean);
    if (isNerve) return 'nerve';

    // 12. Happy
    const isHappy = /\b(?:how\s+much|what(?:'s|\s+is)|check|show)\s+(?:my\s+)?happy\b/i.test(clean) ||
                    /\bmy\s+happy\b/i.test(clean);
    if (isHappy) return 'happy';

    // 13. Life / Health / HP
    const isLife = /\b(?:how\s+much|what(?:'s|\s+is)|check|show)\s+(?:my\s+)?(?:life|hp|health)\b/i.test(clean) ||
                   /\bmy\s+(?:life|hp|health)\b/i.test(clean);
    if (isLife) return 'life';

    // 14. General Bars
    const isBars = /\b(?:my\s+bars|check\s+bars|show\s+(?:my\s+)?bars)\b/i.test(clean) ||
                   /\bwhat\s+are\s+my\s+bars\b/i.test(clean);
    if (isBars) return 'bars';

    // 15. Cooldowns & Xanax readiness
    const isCooldowns = /\b(?:my\s+)?cooldowns?\b/i.test(clean) ||
                        /\b(?:drug|booster|medical)\s+cooldown\b/i.test(clean) ||
                        /\bcan\s+i\s+(?:take|use|pop)\s+(?:a\s+)?(?:xan|xanax|booster|candy|edvd|feathery)\b/i.test(clean) ||
                        /\bwhen\s+can\s+i\s+(?:take|use|pop)\s+(?:a\s+)?(?:xan|xanax|booster)\b/i.test(clean);
    if (isCooldowns) return 'cooldowns';

    // 16. Travel status & capacity
    const isTravel = /\b(?:where\s+am\s+i|am\s+i\s+(?:flying|traveling|abroad|in\s+torn)|my\s+travel(?:\s+capacity)?|live\s+travel\s+capacity|full\s+load|flight\s+time|when\s+do\s+i\s+land)\b/i.test(clean);
    if (isTravel) return 'travel';

    // 17. Hospital status
    const isHospital = /\b(?:am\s+i\s+in\s+hosp(?:ital)?|how\s+long\s+am\s+i\s+in\s+hosp(?:ital)?|my\s+status)\b/i.test(clean);
    if (isHospital) return 'hospital';

    // 18. Happy Jumps & Candies
    const isJump = /\b(?:happy\s+jump|candy\s+jump|choco\s+jump|edvd\s+jump|jumping|jump)\b/i.test(clean) ||
                   (/\b(?:how\s+many|can\s+i|should\s+i)\b/i.test(clean) && /\b(?:candies|candy|truffles?|tootsies?|edvds?|jawbreakers?)\b/i.test(clean));
    if (isJump) return 'jump';

    // 19. Broad personal inquiry (e.g. "what do i have", "check my account", "tell me about my character")
    if (/\b(?:my|i|me|mine)\b/i.test(clean) && /\b(?:have|got|check|show|tell|what|how\s*many|how\s*much|status|info|am\s*i)\b/i.test(clean)) {
        return 'general_account';
    }

    return null;
}

/**
 * Format a deterministic witty response if Gemini is offline or slow.
 */
function formatDeterministicStatsReply(stats, invokerName, intent, rawQuery = "") {
    if (!stats) return `⚠️ I couldn't reach the Torn satellite for your stats right now, ${invokerName}. Try again in a second.`;

    const queryLower = (rawQuery || "").toLowerCase();

    // 1. Merits
    if (intent === 'merits' || /\bmerits?\b/i.test(queryLower)) {
        const meritsObj = stats.merits || {};
        const entries = Object.entries(meritsObj);

        // Check if query targets a specific merit
        let matchedMerit = null;
        if (/\bhosp/i.test(queryLower)) matchedMerit = entries.find(([k]) => /hosp/i.test(k));
        else if (/\bcrit/i.test(queryLower)) matchedMerit = entries.find(([k]) => /crit/i.test(k));
        else if (/\blife/i.test(queryLower)) matchedMerit = entries.find(([k]) => /life/i.test(k));
        else if (/\bnerve/i.test(queryLower)) matchedMerit = entries.find(([k]) => /nerve/i.test(k));
        else if (/\beducation/i.test(queryLower)) matchedMerit = entries.find(([k]) => /education/i.test(k));
        else if (/\bbank/i.test(queryLower)) matchedMerit = entries.find(([k]) => /bank/i.test(k));
        else if (/\bloot/i.test(queryLower)) matchedMerit = entries.find(([k]) => /loot/i.test(k));
        else if (/\bstealth/i.test(queryLower)) matchedMerit = entries.find(([k]) => /stealth/i.test(k));
        else if (/\baddict/i.test(queryLower)) matchedMerit = entries.find(([k]) => /addict/i.test(k));
        else if (/\bemploy/i.test(queryLower)) matchedMerit = entries.find(([k]) => /employ/i.test(k));
        else if (/\bbrawn/i.test(queryLower)) matchedMerit = entries.find(([k]) => /brawn/i.test(k));
        else if (/\bprotect/i.test(queryLower)) matchedMerit = entries.find(([k]) => /protect/i.test(k));
        else if (/\bsharp/i.test(queryLower)) matchedMerit = entries.find(([k]) => /sharp/i.test(k));
        else if (/\bevas/i.test(queryLower)) matchedMerit = entries.find(([k]) => /evas/i.test(k));

        if (matchedMerit) {
            const [name, level] = matchedMerit;
            return `🏅 You currently have **${level}** merit${level === 1 ? '' : 's'} invested in **${name}**, ${invokerName}.`;
        }

        // List non-zero merits
        const activeMerits = entries.filter(([, v]) => v > 0).map(([k, v]) => `${k}: **${v}**`);
        if (activeMerits.length > 0) {
            return `🏅 **Merits for ${invokerName}:** ${activeMerits.slice(0, 10).join(' | ')}${activeMerits.length > 10 ? ` *(+${activeMerits.length - 10} more)*` : ''}`;
        }
        return `🏅 You don't have any merit upgrades allocated yet, ${invokerName}.`;
    }

    // 2. Battle Stats
    if (intent === 'battlestats') {
        const bs = stats.battlestats || {};
        return `⚔️ **Battle Stats for ${invokerName}:** Strength: **${(bs.strength || 0).toLocaleString()}** | Defense: **${(bs.defense || 0).toLocaleString()}** | Speed: **${(bs.speed || 0).toLocaleString()}** | Dexterity: **${(bs.dexterity || 0).toLocaleString()}** | Total: **${(bs.total || 0).toLocaleString()}**`;
    }

    // 3. Work Stats
    if (intent === 'workstats') {
        const ws = stats.workstats || {};
        const job = stats.job || {};
        return `💼 **Work Stats for ${invokerName}:** Manual Labor: **${(ws.manual_labor || 0).toLocaleString()}** | Intelligence: **${(ws.intelligence || 0).toLocaleString()}** | Endurance: **${(ws.endurance || 0).toLocaleString()}** (${job.position || 'Working'} at ${job.company_name || 'Torn Company'})`;
    }

    // 4. Money & Vault
    if (intent === 'money') {
        const m = stats.money || {};
        return `💰 **Finances for ${invokerName}:** Cash on Hand: **$${(m.money_onhand || 0).toLocaleString()}** | Vault: **$${(m.vault_amount || 0).toLocaleString()}** | Points: **${(m.points || 0).toLocaleString()}**`;
    }

    // 5. Refills
    if (intent === 'refills') {
        const r = stats.refills || {};
        const eRefill = r.energy_refill_used ? 'Already Used' : 'Available / Ready';
        const nRefill = r.nerve_refill_used ? 'Already Used' : 'Available / Ready';
        return `🔄 **Refills for ${invokerName}:** Energy Refill: **${eRefill}** | Nerve Refill: **${nRefill}**`;
    }

    // 6. Education
    if (intent === 'education') {
        const ed = stats.education || {};
        if (ed.current_course > 0) {
            return `🎓 **Education for ${invokerName}:** Course #${ed.current_course} in progress (${ed.time_left_formatted} remaining). Completed ${ed.completed_courses} courses.`;
        }
        return `🎓 **Education for ${invokerName}:** No course actively in progress. You've completed ${ed.completed_courses} courses.`;
    }

    // 7. Job
    if (intent === 'job') {
        const job = stats.job || {};
        return `🏢 **Employment for ${invokerName}:** ${job.position || 'Employee'} at **${job.company_name || 'Torn Company'}** (${job.title || 'Staff'}).`;
    }

    // 8. Personal Stats (Xanax, Overdoses, Attacks)
    if (intent === 'personalstats') {
        const ps = stats.personalstats || {};
        return `📊 **Lifetime Stats for ${invokerName}:** Xanax Taken: **${ps.xantaken || 0}** | Overdoses: **${ps.overdosed || 0}** | Attacks Won: **${(ps.attackswon || 0).toLocaleString()}** | Defends Won: **${(ps.defendswon || 0).toLocaleString()}**`;
    }

    if (intent === 'jump') {
        try {
            const tornKnowledge = require('./torn-knowledge');
            return tornKnowledge.formatDeterministicTornAnswer(rawQuery || 'happy jump', stats, invokerName);
        } catch(e) {}
    }

    if (intent === 'energy') {
        if (stats.energy.current > stats.energy.maximum) {
            return `⚡ Your energy is **STACKED at ${stats.energy.current}/${stats.energy.maximum}** (+${stats.energy.current - stats.energy.maximum}e over cap), ${invokerName}. Natural energy regeneration is already paused while stacked—keep holding your stack if you're prepping for a war, chain, or jump!`;
        }
        if (stats.energy.isFull) {
            return `⚡ You're sitting on a full **${stats.energy.current}/${stats.energy.maximum}** energy, ${invokerName}. Natural regen is capped—spend it before boarding a flight or idling.`;
        }
        return `⚡ You're at **${stats.energy.current}/${stats.energy.maximum}** energy, ${invokerName}. It'll be completely full in about ${stats.energy.fulltimeMinutes} minutes.`;
    }

    if (intent === 'nerve') {
        if (stats.nerve.isFull) {
            return `💉 You have full **${stats.nerve.current}/${stats.nerve.maximum}** nerve, ${invokerName}. Faction OC or crimes await.`;
        }
        return `💉 You currently have **${stats.nerve.current}/${stats.nerve.maximum}** nerve, ${invokerName} (full in ~${stats.nerve.fulltimeMinutes}m).`;
    }

    if (intent === 'cooldowns') {
        const drug = stats.cooldowns.drug > 0 ? `💊 Drug: **${stats.cooldowns.drugMinutes}m**` : `💊 Drug: **Ready**`;
        const booster = stats.cooldowns.booster > 0 ? `🍬 Booster: **${stats.cooldowns.boosterMinutes}m**` : `🍬 Booster: **Ready**`;
        const med = stats.cooldowns.medical > 0 ? `💉 Med: **${stats.cooldowns.medicalMinutes}m**` : `💉 Med: **Ready**`;
        return `⏱️ **Cooldowns for ${invokerName}:** ${drug} | ${booster} | ${med}`;
    }

    if (intent === 'travel') {
        if (stats.travel.isTraveling) {
            return `✈️ You're in flight to **${stats.travel.destination}**, ${invokerName}. Landing in about **${stats.travel.timeLeftMinutes}** minutes. Watch out for muggers.`;
        }
        return `📍 You're currently grounded in **${stats.travel.destination}**, ${invokerName}.`;
    }

    // Default / All Bars
    return `📊 **Status for ${invokerName}:** ⚡ Energy: **${stats.energy.current}/${stats.energy.maximum}** | 💉 Nerve: **${stats.nerve.current}/${stats.nerve.maximum}** | 😊 Happy: **${stats.happy.current}** | ❤️ Life: **${stats.life.current}/${stats.life.maximum}**`;
}

function hasLinkedKey(discordUserId) {
    if (!discordUserId) return false;
    const str = String(discordUserId).trim();
    if (userKeysStore.has(str)) return true;
    if (userKeysStore.has(`torn:${str}`)) return true;
    for (const [k, rec] of userKeysStore.entries()) {
        if (rec && (rec.discordUserId === str || String(rec.tornId) === str)) return true;
    }
    return false;
}

function getDecryptedKey(identifier) {
    if (!identifier) return null;
    const str = String(identifier).trim();
    if (userKeysStore.has(str)) {
        return decryptKey(userKeysStore.get(str));
    }
    if (userKeysStore.has(`torn:${str}`)) {
        return decryptKey(userKeysStore.get(`torn:${str}`));
    }
    for (const [k, rec] of userKeysStore.entries()) {
        if (rec && (rec.discordUserId === str || String(rec.tornId) === str)) {
            return decryptKey(rec);
        }
    }
    return null;
}

function getAllLinkedDiscordIds() {
    const ids = [];
    for (const k of userKeysStore.keys()) {
        if (!k.startsWith('torn:')) ids.push(k);
    }
    return ids;
}

function getAllConnectedMembers() {
    const map = new Map();
    for (const [k, rec] of userKeysStore.entries()) {
        if (!rec || !rec.tornId) continue;
        const tid = Number(rec.tornId);
        if (map.has(tid)) continue;
        const key = decryptKey(rec);
        if (key) {
            map.set(tid, {
                tornId: tid,
                playerName: rec.playerName,
                key,
                discordUserId: rec.discordUserId || (k.startsWith('torn:') ? null : k),
                linkedAt: rec.linkedAt
            });
        }
    }
    return Array.from(map.values());
}

/**
 * Compute exact numeric Torn Travel 2.0 carrying capacity from live user perks
 * (property_perks, stock_perks, enhancer_perks, faction_perks, job_perks, book_perks)
 * or explicit assumed setup when personal perks are not linked.
 *
 * @param {object|null} userAccountData
 * @param {object} factionPerks
 * @returns {object}
 */
function computeTravelCapacityTelemetry(userAccountData = null, factionPerks = {}) {
    const fallbackFactionBonus = Math.max(0, Number(factionPerks?.travelCapacityBonus || 0) || 0);
    const perks = userAccountData && userAccountData.perks ? userAccountData.perks : null;
    const v2Cap = userAccountData?.travelInventory?.capacity || null;
    const hasPersonalPerks = Boolean(
        perks &&
        (
            Array.isArray(perks.property_perks) ||
            Array.isArray(perks.faction_perks) ||
            Array.isArray(perks.enhancer_perks) ||
            Array.isArray(perks.stock_perks)
        )
    );

    if (!userAccountData || (!hasPersonalPerks && typeof v2Cap?.base !== 'number')) {
        const assumedBase = 15;
        const assumedSuitcase = 3;
        const totalAssumed = assumedBase + assumedSuitcase + fallbackFactionBonus;
        const standardTicketTotal = 10 + assumedSuitcase + fallbackFactionBonus;
        const facName = factionPerks?.factionName || 'Faction';
        return {
            verifiedPersonal: false,
            flightTier: 'Airstrip',
            baseCapacity: assumedBase,
            baseLabel: 'Assumed PI Airstrip (15 base)',
            suitcaseBonus: assumedSuitcase,
            suitcaseVerified: false,
            suitcaseLabel: 'Assumed Large Suitcase (+3)',
            factionBonus: fallbackFactionBonus,
            extraGeneralBonus: 0,
            conditionalNotes: [],
            totalCapacity: totalAssumed,
            standardTicketCapacity: standardTicketTotal,
            summaryLine:
                `TRAVEL_CAPACITY (ASSUMED DEFAULT — NO LINKED API KEY): Total = ${totalAssumed} items ` +
                `[Assumed PI Airstrip (15 base) + Assumed Large Suitcase (+3) + Live ${facName} Excursion (+${fallbackFactionBonus}) = ${totalAssumed} items; ` +
                `Standard Ticket would be ${standardTicketTotal} items]. ` +
                `Quote this assumption explicitly. Cash-to-Bring = ${totalAssumed} × YATA Item Cost.`
        };
    }

    const propList = Array.isArray(perks?.property_perks) ? perks.property_perks : [];
    const stockList = Array.isArray(perks?.stock_perks) ? perks.stock_perks : [];
    const enhList = Array.isArray(perks?.enhancer_perks) ? perks.enhancer_perks : [];
    const facList = Array.isArray(perks?.faction_perks) ? perks.faction_perks : [];
    const jobList = Array.isArray(perks?.job_perks) ? perks.job_perks : [];
    const bookList = Array.isArray(perks?.book_perks) ? perks.book_perks : [];

    // 1. Flight Tier & Base Capacity (WLT > Airstrip > Standard)
    const hasWlt = stockList.some(p => /wind\s*lines|\bwlt\b|private\s*jet/i.test(String(p)));
    const hasAirstripPerk = propList.some(p => /airstrip/i.test(String(p)));

    // Inspect property details when present to explain why PI Airstrip is inactive (e.g. pilot not hired)
    let piMissingPilot = false;
    if (!hasAirstripPerk && userAccountData.properties && typeof userAccountData.properties === 'object') {
        for (const propObj of Object.values(userAccountData.properties)) {
            if (!propObj) continue;
            const hasStrip = Number(propObj?.modifications?.airstrip || 0) === 1;
            const hasPilot = Number(propObj?.staff?.pilot || 0) >= 1;
            if (hasStrip && !hasPilot) {
                piMissingPilot = true;
                break;
            }
        }
    }

    let flightTier = 'Standard';
    let baseCapacity = 10;
    let baseLabel = piMissingPilot
        ? 'Standard Ticket (10 base — PI Airstrip built, no Pilot hired)'
        : 'Standard Ticket (10 base)';

    if (hasWlt) {
        flightTier = 'WLT';
        baseCapacity = 15;
        baseLabel = hasAirstripPerk ? 'WLT Private Jet + PI Airstrip (15 base)' : 'WLT Private Jet (15 base)';
    } else if (hasAirstripPerk) {
        flightTier = 'Airstrip';
        baseCapacity = 15;
        baseLabel = 'PI Airstrip (15 base)';
    }

    // 2. Faction Excursion & Job/Book Bonuses
    let factionBonus = 0;
    for (const rawEntry of facList) {
        const m = String(rawEntry || '').match(/\+\s*(\d+)\s+travel\s+item/i);
        if (m) factionBonus += Number(m[1] || 0);
    }
    if (factionBonus === 0 && fallbackFactionBonus > 0 && userAccountData?.faction?.id) {
        factionBonus = fallbackFactionBonus;
    }

    let extraGeneralBonus = 0;
    const extraParts = [];
    const conditionalNotes = [];
    for (const rawEntry of [...jobList, ...bookList]) {
        const s = String(rawEntry || '');
        const plushM = s.match(/\+\s*(\d+)\s+plushie/i);
        if (plushM) {
            conditionalNotes.push(`+${plushM[1]} extra Plushies ONLY (${s.trim()})`);
            continue;
        }
        const flowerM = s.match(/\+\s*(\d+)\s+flower/i);
        if (flowerM) {
            conditionalNotes.push(`+${flowerM[1]} extra Flowers ONLY (${s.trim()})`);
            continue;
        }
        const genM = s.match(/\+\s*(\d+)\s+travel\s+item/i);
        if (genM) {
            const val = Number(genM[1] || 0);
            extraGeneralBonus += val;
            extraParts.push(`${s.trim()} (+${val})`);
        }
    }

    // 3. Suitcase Detection (Check enhancer_perks, inventory array, AND v2/user/travelinventory.capacity.base)
    let suitcaseBonus = 0;
    let suitcaseVerified = false;
    let suitcaseLabel = 'Suitcase: Unverified (not accessible on current key; showing base + faction only)';

    for (const rawEntry of enhList) {
        const s = String(rawEntry || '');
        if (/large\s+suitcase/i.test(s) || (/\+\s*3\s+travel\s+item/i.test(s) && /suitcase/i.test(s))) {
            suitcaseBonus = 3;
            suitcaseVerified = true;
            suitcaseLabel = 'Large Suitcase (+3)';
            break;
        }
        if (/medium\s+suitcase/i.test(s) || (/\+\s*2\s+travel\s+item/i.test(s) && /suitcase/i.test(s))) {
            if (suitcaseBonus < 2) {
                suitcaseBonus = 2;
                suitcaseVerified = true;
                suitcaseLabel = 'Medium Suitcase (+2)';
            }
        } else if (/small\s+suitcase/i.test(s) || (/\+\s*1\s+travel\s+item/i.test(s) && /suitcase/i.test(s))) {
            if (suitcaseBonus < 1) {
                suitcaseBonus = 1;
                suitcaseVerified = true;
                suitcaseLabel = 'Small Suitcase (+1)';
            }
        }
    }

    // Check v1 inventory array if accessible and suitcase not yet found in enhancer_perks
    if (!suitcaseVerified && Array.isArray(userAccountData.inventory)) {
        suitcaseVerified = true;
        for (const it of userAccountData.inventory) {
            const iName = String(it?.name || '');
            if (/large\s+suitcase/i.test(iName)) { suitcaseBonus = 3; suitcaseLabel = 'Large Suitcase (+3)'; break; }
            if (/medium\s+suitcase/i.test(iName) && suitcaseBonus < 2) { suitcaseBonus = 2; suitcaseLabel = 'Medium Suitcase (+2)'; }
            if (/small\s+suitcase/i.test(iName) && suitcaseBonus < 1) { suitcaseBonus = 1; suitcaseLabel = 'Small Suitcase (+1)'; }
        }
        if (suitcaseBonus === 0) {
            suitcaseLabel = 'No Suitcase (+0, verified in inventory)';
        }
    }

    // Check server-authoritative v2/user/travelinventory.capacity.base
    let totalCapacity = baseCapacity + suitcaseBonus + factionBonus + extraGeneralBonus;
    if (typeof v2Cap?.base === 'number' && v2Cap.base > 0) {
        totalCapacity = v2Cap.base;
        const impliedSuitcase = totalCapacity - baseCapacity - factionBonus - extraGeneralBonus;
        if (impliedSuitcase === 3) {
            suitcaseBonus = 3;
            suitcaseVerified = true;
            suitcaseLabel = 'Large Suitcase (+3)';
        } else if (impliedSuitcase === 2) {
            suitcaseBonus = 2;
            suitcaseVerified = true;
            suitcaseLabel = 'Medium Suitcase (+2)';
        } else if (impliedSuitcase === 1) {
            suitcaseBonus = 1;
            suitcaseVerified = true;
            suitcaseLabel = 'Small Suitcase (+1)';
        } else if (impliedSuitcase === 0) {
            suitcaseBonus = 0;
            suitcaseVerified = true;
            suitcaseLabel = 'No Suitcase (+0, verified via v2/user/travelinventory)';
        } else if (!suitcaseVerified && impliedSuitcase > 0) {
            suitcaseBonus = impliedSuitcase;
            suitcaseVerified = true;
            suitcaseLabel = `Other Capacity Bonus (+${impliedSuitcase}, verified via v2/user/travelinventory)`;
        }
        if (Number(v2Cap.special || 0) > 0) {
            conditionalNotes.push(`+${v2Cap.special} conditional special capacity (Plushies/Flowers)`);
        }
    }

    const extraTxt = extraParts.length > 0 ? ` + ${extraParts.join(' + ')}` : '';
    const condTxt = conditionalNotes.length > 0 ? ` | Conditional Bonus: ${conditionalNotes.join(', ')}` : '';
    const suitcaseGuardRule = suitcaseBonus === 3
        ? 'Quote this exact TRAVEL_CAPACITY breakdown verbatim.'
        : 'Quote this exact TRAVEL_CAPACITY breakdown verbatim. CRITICAL: User does NOT have Large Suitcase (+3) active here — NEVER write "Large Suitcase" or "Large Suitcase allowance"!';

    return {
        verifiedPersonal: true,
        flightTier,
        baseCapacity,
        baseLabel,
        suitcaseBonus,
        suitcaseVerified,
        suitcaseLabel,
        factionBonus,
        extraGeneralBonus,
        conditionalNotes,
        totalCapacity,
        summaryLine:
            `TRAVEL_CAPACITY (LIVE VERIFIED FOR ${userAccountData.playerName || 'Player'}): Total = ${totalCapacity} items | ` +
            `Flight Tier: ${flightTier} | Breakdown: ${baseLabel} + ${suitcaseLabel} + Faction Excursion (+${factionBonus})${extraTxt}${condTxt}. ` +
            `Cash-to-Bring = ${totalCapacity} × YATA Foreign Unit Cost. ${suitcaseGuardRule}`
    };
}

// Initialize on require
loadKeysFromDisk();

module.exports = {
    encryptKey,
    decryptKey,
    linkUserApiKey,
    linkUserApiKeyByTornId,
    unlinkUserApiKey,
    unlinkUserApiKeyByTornId,
    resolveUserApiKey,
    resolveUserApiKeyByTornId,
    getUserAccountStatus,
    hasLinkedKey,
    getDecryptedKey,
    getAllLinkedDiscordIds,
    getAllConnectedMembers,
    sanitizeErrorMessage,
    computeEnergyXanaxInference,
    computeTravelCapacityTelemetry,
    formatEnergyTelemetryState,
    fetchUserMinimalBars,
    fetchUserBarsOrFull,
    fetchUserLiveStats,
    detectUserAccountIntent,
    formatDeterministicStatsReply,
    syncOwnerDetails,
    exportEncryptedForMongo,
    importEncryptedFromMongo,
    setMongoSaveCallback,
    setVerifiedDiscordMap,
    userKeysStore
};
