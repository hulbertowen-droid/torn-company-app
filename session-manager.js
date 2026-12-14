'use strict';

const crypto = require('crypto');
const mongoose = require('mongoose');

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const sessionsMemory = new Map();
const SESSIONS_COL = 'web_sessions';

/**
 * Initialize session store from MongoDB Atlas on startup
 */
let _configuredFactionId = null;

function setConfiguredFactionId(facId) {
    if (facId) _configuredFactionId = String(facId);
}

async function initSessionStore() {
    try {
        if (mongoose.connection && mongoose.connection.readyState === 1) {
            const col = mongoose.connection.db.collection(SESSIONS_COL);
            col.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }).catch(() => {});
            
            const activeDocs = await col.find({ expiresAt: { $gt: new Date() } }).toArray();
            let count = 0;
            for (const doc of activeDocs) {
                if (doc.token && doc.playerId) {
                    sessionsMemory.set(doc.token, {
                        token: doc.token,
                        playerId: doc.playerId,
                        playerName: doc.playerName,
                        level: doc.level || 1,
                        factionId: String(doc.factionId || '0'),
                        factionName: doc.factionName || 'None',
                        factionRole: doc.factionRole || '',
                        isSpiderVerse: doc.isSpiderVerse !== undefined ? Boolean(doc.isSpiderVerse) : Boolean(_configuredFactionId && String(doc.factionId || '') === _configuredFactionId),
                        hasFactionApiAccess: Boolean(doc.hasFactionApiAccess),
                        factionCheckedAt: doc.factionCheckedAt ? Number(doc.factionCheckedAt) : 0,
                        bars: doc.bars || null,
                        createdAt: doc.createdAt ? doc.createdAt.getTime() : Date.now(),
                        expiresAt: doc.expiresAt ? doc.expiresAt.getTime() : (Date.now() + SESSION_TTL_MS)
                    });
                    count++;
                }
            }
            if (count > 0) {
                console.log(`[SessionManager] Preloaded ${count} active web sessions from database.`);
            }
        }
    } catch (err) {
        console.warn('[SessionManager] DB init warning:', err.message);
    }
}

/**
 * Create a new cryptographically secure session for an authenticated Torn player
 */
async function createSession(userData) {
    const token = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    const expiresAt = now + SESSION_TTL_MS;

    const session = {
        token,
        playerId: Number(userData.playerId),
        playerName: userData.playerName || `Player #${userData.playerId}`,
        level: userData.level || 1,
        factionId: String(userData.factionId || '0'),
        factionName: userData.factionName || 'None',
        factionRole: userData.factionRole || '',
        isSpiderVerse: userData.isSpiderVerse !== undefined ? Boolean(userData.isSpiderVerse) : Boolean(_configuredFactionId && String(userData.factionId || '') === _configuredFactionId),
        hasFactionApiAccess: Boolean(userData.hasFactionApiAccess),
        factionCheckedAt: Number(userData.factionCheckedAt || Date.now()),
        bars: userData.bars || null,
        createdAt: now,
        expiresAt
    };

    sessionsMemory.set(token, session);

    try {
        if (mongoose.connection && mongoose.connection.readyState === 1) {
            const col = mongoose.connection.db.collection(SESSIONS_COL);
            await col.updateOne(
                { token },
                {
                    $set: {
                        token,
                        playerId: session.playerId,
                        playerName: session.playerName,
                        level: session.level,
                        factionId: session.factionId,
                        factionName: session.factionName,
                        factionRole: session.factionRole,
                        isSpiderVerse: session.isSpiderVerse,
                        hasFactionApiAccess: session.hasFactionApiAccess,
                        factionCheckedAt: session.factionCheckedAt,
                        bars: session.bars,
                        createdAt: new Date(now),
                        expiresAt: new Date(expiresAt)
                    }
                },
                { upsert: true }
            );
        }
    } catch (e) {
        console.warn('[SessionManager] Error persisting session to DB:', e.message);
    }

    return session;
}

/**
 * Retrieve active session by token
 */
function getSession(token) {
    if (!token || typeof token !== 'string') return null;
    const clean = token.trim();
    if (!clean) return null;

    const sess = sessionsMemory.get(clean);
    if (!sess) return null;

    if (sess.expiresAt && sess.expiresAt < Date.now()) {
        deleteSession(clean);
        return null;
    }

    return sess;
}

/**
 * Retrieve active session by token, falling back to MongoDB on in-memory miss (e.g. cold restart)
 */
async function getSessionAsync(token) {
    const cached = getSession(token);
    if (cached) return cached;
    if (!token || typeof token !== 'string') return null;
    const clean = token.trim();
    if (!clean) return null;

    try {
        if (mongoose.connection && mongoose.connection.readyState === 1) {
            const col = mongoose.connection.db.collection(SESSIONS_COL);
            const doc = await col.findOne({ token: clean, expiresAt: { $gt: new Date() } });
            if (doc && doc.playerId) {
                const hydrated = {
                    token: doc.token,
                    playerId: doc.playerId,
                    playerName: doc.playerName,
                    level: doc.level || 1,
                    factionId: String(doc.factionId || '0'),
                    factionName: doc.factionName || 'None',
                    factionRole: doc.factionRole || '',
                    isSpiderVerse: doc.isSpiderVerse !== undefined ? Boolean(doc.isSpiderVerse) : Boolean(_configuredFactionId && String(doc.factionId || '') === _configuredFactionId),
                    hasFactionApiAccess: Boolean(doc.hasFactionApiAccess),
                    factionCheckedAt: doc.factionCheckedAt ? Number(doc.factionCheckedAt) : 0,
                    bars: doc.bars || null,
                    createdAt: doc.createdAt ? new Date(doc.createdAt).getTime() : Date.now(),
                    expiresAt: doc.expiresAt ? new Date(doc.expiresAt).getTime() : (Date.now() + SESSION_TTL_MS)
                };
                sessionsMemory.set(clean, hydrated);
                return hydrated;
            }
        }
    } catch (e) {}
    return null;
}

async function updateSession(token, patch) {
    if (!token || !patch || typeof patch !== 'object') return null;
    const clean = String(token).trim();
    const sess = await getSessionAsync(clean);
    if (!sess) return null;

    const allowedFields = ['playerName', 'level', 'factionId', 'factionName', 'factionRole', 'isSpiderVerse', 'hasFactionApiAccess', 'factionCheckedAt', 'bars'];
    const dbPatch = {};
    for (const k of allowedFields) {
        if (patch[k] !== undefined) {
            sess[k] = patch[k];
            dbPatch[k] = patch[k];
        }
    }
    sessionsMemory.set(clean, sess);

    try {
        if (Object.keys(dbPatch).length > 0 && mongoose.connection && mongoose.connection.readyState === 1) {
            const col = mongoose.connection.db.collection(SESSIONS_COL);
            await col.updateOne({ token: clean }, { $set: dbPatch });
        }
    } catch (e) {
        console.warn('[SessionManager] Error updating session in DB:', e.message);
    }
    return sess;
}

/**
 * Invalidate and delete a session
 */
async function deleteSession(token) {
    if (!token) return false;
    const clean = String(token).trim();
    const deleted = sessionsMemory.delete(clean);

    try {
        if (mongoose.connection && mongoose.connection.readyState === 1) {
            const col = mongoose.connection.db.collection(SESSIONS_COL);
            await col.deleteOne({ token: clean });
        }
    } catch (e) {}

    return deleted;
}

/**
 * Extract token from standard authorization headers or cookies
 */
function extractTokenFromRequest(req) {
    const authHeader = req.headers['authorization'] || '';
    if (authHeader.startsWith('Bearer ')) {
        return authHeader.slice(7).trim();
    }
    const headerToken = req.headers['x-session-token'];
    if (headerToken) return String(headerToken).trim();

    if (req.cookies && req.cookies.sv_session_token) {
        return String(req.cookies.sv_session_token).trim();
    }
    const rawCookie = req.headers['cookie'];
    if (rawCookie && typeof rawCookie === 'string') {
        const match = rawCookie.match(/(?:^|;\s*)sv_session_token=([^;]+)/);
        if (match && match[1]) {
            try { return decodeURIComponent(match[1].trim()); } catch (_) { return match[1].trim(); }
        }
    }
    return '';
}

/**
 * Express middleware to attach authenticated session and Torn API key to req
 */
function resolveSessionMiddleware(userKeys) {
    return async function(req, res, next) {
        try {
            const token = extractTokenFromRequest(req);
            if (token) {
                const session = await getSessionAsync(token);
                if (session) {
                    req.userSession = session;
                    const keyRec = userKeys.resolveUserApiKeyByTornId(session.playerId);
                    if (keyRec && keyRec.key) {
                        req.userTornKey = keyRec.key;
                    }
                }
            }

            // Backwards-compatible fallback for userscript or developer calls with direct x-api-key
            if (!req.userTornKey) {
                const directKey = String(req.headers['x-api-key'] || req.query.apiKey || '').trim();
                if (directKey && directKey !== 'null' && directKey !== 'undefined' && directKey.length >= 16) {
                    req.userTornKey = directKey;
                }
            }
        } catch (e) {}

        next();
    };
}

// Clean in-memory map periodically
const cleanupInterval = setInterval(() => {
    const now = Date.now();
    for (const [token, sess] of sessionsMemory.entries()) {
        if (sess.expiresAt && sess.expiresAt < now) {
            sessionsMemory.delete(token);
        }
    }
}, 15 * 60 * 1000);
if (cleanupInterval.unref) cleanupInterval.unref();

module.exports = {
    initSessionStore,
    setConfiguredFactionId,
    createSession,
    getSession,
    getSessionAsync,
    updateSession,
    deleteSession,
    revokeSession: deleteSession,
    extractTokenFromRequest,
    resolveSessionMiddleware
};
