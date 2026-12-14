'use strict';

const express = require('express');
const router = express.Router();
const userKeys = require('../user-keys');
const sessionManager = require('../session-manager');

let targetFactionGetter = () => '';
let activeEnemyGetter = () => '';

function setTargetFactionGetter(fn) {
    if (typeof fn === 'function') targetFactionGetter = fn;
}

function setActiveEnemyGetter(fn) {
    if (typeof fn === 'function') activeEnemyGetter = fn;
}

/**
 * Live-check user faction identity + Faction API (AA) permission against Torn API.
 */
async function probeUserFactionAndAccess(apiKey, previousAccess = null) {
    const tornRes = await fetch(`https://api.torn.com/user/?selections=basic,profile,bars&key=${encodeURIComponent(apiKey)}&timestamp=${Date.now()}`, {
        signal: AbortSignal.timeout(8000)
    });
    const data = await tornRes.json();
    if (data.error) {
        return { ok: false, error: data.error };
    }
    if (!data.player_id) {
        return { ok: false, error: { code: 0, error: 'Unable to retrieve player profile with this key.' } };
    }

    const playerId = data.player_id;
    const playerName = data.name || `Player #${playerId}`;
    const userFacId = String(data.faction?.faction_id || '0');
    const userFacName = (userFacId !== '0' && data.faction?.faction_name) ? data.faction.faction_name : (userFacId === '0' ? 'Factionless' : 'None');
    const userFacRole = userFacId !== '0' ? (data.faction?.position || '') : '';
    const targetFaction = String(targetFactionGetter() || '');
    const isSpiderVerse = Boolean(targetFaction ? (userFacId === targetFaction) : (userFacId && userFacId !== '0'));

    let hasFactionApiAccess = false;
    if (userFacId !== '0') {
        try {
            const permRes = await fetch(`https://api.torn.com/faction/${encodeURIComponent(userFacId)}?selections=currency&key=${encodeURIComponent(apiKey)}&timestamp=${Date.now()}`, {
                signal: AbortSignal.timeout(6000)
            });
            const permData = await permRes.json();
            if (permData && permData.error) {
                const code = Number(permData.error.code || 0);
                if (code === 6 || code === 7 || code === 16 || /permission|access level|incorrect id-entity/i.test(String(permData.error.error || ''))) {
                    hasFactionApiAccess = false;
                } else {
                    hasFactionApiAccess = previousAccess !== null ? Boolean(previousAccess) : false;
                }
            } else if (permData && (permData.points !== undefined || permData.money !== undefined || permData.faction_id !== undefined)) {
                hasFactionApiAccess = true;
            }
        } catch (_) {
            hasFactionApiAccess = previousAccess !== null ? Boolean(previousAccess) : false;
        }
    }

    return {
        ok: true,
        user: {
            playerId,
            playerName,
            level: data.level || 1,
            factionId: userFacId,
            factionName: userFacName,
            factionRole: userFacRole,
            isSpiderVerse,
            hasFactionApiAccess,
            factionCheckedAt: Date.now(),
            bars: {
                energy: data.energy || null,
                nerve: data.nerve || null,
                happy: data.happy || null,
                life: data.life || null
            }
        }
    };
}

// GET /api/session (or /api/session/me, /api/auth/me) — Check current authenticated session & refresh live faction
router.get(['/', '/me'], async (req, res) => {
    if (!req.userSession) {
        return res.json({ authenticated: false, message: "No active session" });
    }
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const lastChecked = Number(req.userSession.factionCheckedAt || 0);
    const isStale = !lastChecked || (Date.now() - lastChecked) > 30_000 || req.userSession.hasFactionApiAccess === undefined;

    if (req.userTornKey && (forceRefresh || isStale)) {
        try {
            const probe = await probeUserFactionAndAccess(req.userTornKey, req.userSession.hasFactionApiAccess);
            if (probe.ok && probe.user) {
                await sessionManager.updateSession(req.userSession.token, probe.user);
                Object.assign(req.userSession, probe.user);
            }
        } catch (_) {}
    }

    const detectedEnemyFacId = String(activeEnemyGetter(req.userSession.factionId) || '');
    return res.json({
        authenticated: true,
        detectedEnemyFacId,
        user: {
            playerId: req.userSession.playerId,
            playerName: req.userSession.playerName,
            level: req.userSession.level,
            factionId: req.userSession.factionId,
            factionName: req.userSession.factionName,
            factionRole: req.userSession.factionRole,
            isSpiderVerse: req.userSession.isSpiderVerse,
            hasFactionApiAccess: Boolean(req.userSession.hasFactionApiAccess),
            bars: req.userSession.bars
        }
    });
});

// GET/POST /api/auth/verify — Live validation against Torn API user/?selections=basic&key={API_KEY}
router.all('/verify', async (req, res) => {
    try {
        const candidateKey = String(
            req.body?.apiKey ||
            req.headers['x-api-key'] ||
            req.query?.apiKey ||
            req.userTornKey ||
            ''
        ).trim().replace(/['"\s]/g, '');

        if (!candidateKey || candidateKey === 'null' || candidateKey === 'undefined') {
            return res.status(401).json({
                ok: false,
                connected: false,
                error: 'No API Key configured'
            });
        }

        const probe = await probeUserFactionAndAccess(candidateKey, req.userSession?.hasFactionApiAccess ?? null);
        if (!probe.ok) {
            return res.status(400).json({
                ok: false,
                connected: false,
                code: probe.error?.code || 0,
                error: probe.error?.error || 'Torn API key validation failed'
            });
        }

        const u = probe.user;
        if (req.userSession?.token) {
            await sessionManager.updateSession(req.userSession.token, u);
            Object.assign(req.userSession, u);
        }

        const detectedEnemyFacId = String(activeEnemyGetter(u.factionId) || '');
        return res.json({
            ok: true,
            connected: true,
            player_id: u.playerId,
            name: u.playerName,
            faction_id: u.factionId,
            faction_name: u.factionName,
            hasFactionApiAccess: u.hasFactionApiAccess,
            detectedEnemyFacId
        });
    } catch (err) {
        return res.status(502).json({
            ok: false,
            connected: false,
            error: err?.message || 'Unable to reach Torn API'
        });
    }
});

// POST /api/session/connect (or /api/auth/connect) — Authenticate Torn API key, encrypt in vault, issue session
router.post('/connect', async (req, res) => {
    try {
        const apiKey = String(req.body.apiKey || req.headers['x-api-key'] || '').trim().replace(/['"\s]/g, '');
        if (!apiKey || apiKey.length < 16) {
            return res.status(400).json({ success: false, error: "Valid Torn API Key required (16 characters)." });
        }

        const probe = await probeUserFactionAndAccess(apiKey);
        if (!probe.ok) {
            const errCode = probe.error?.code;
            const errMsg = probe.error?.error || "Unknown Torn API error";
            if (errCode === 2) return res.status(400).json({ success: false, error: "Incorrect or invalid Torn API key." });
            if (errCode === 7) return res.status(400).json({ success: false, error: "Access level too low. Key must have at least Public or Limited Access." });
            return res.status(400).json({ success: false, error: `Torn API error [${errCode}]: ${errMsg}` });
        }

        const u = probe.user;
        await userKeys.linkUserApiKeyByTornId(u.playerId, apiKey);
        const session = await sessionManager.createSession(u);

        return res.json({
            success: true,
            sessionToken: session.token,
            user: {
                playerId: u.playerId,
                playerName: u.playerName,
                level: session.level,
                factionId: u.factionId,
                factionName: u.factionName,
                factionRole: u.factionRole,
                isSpiderVerse: u.isSpiderVerse,
                hasFactionApiAccess: u.hasFactionApiAccess,
                bars: session.bars
            }
        });
    } catch (err) {
        return res.status(500).json({ success: false, error: err.message });
    }
});

// POST /api/session/logout (or /api/auth/logout) — Invalidate current session
router.post('/logout', async (req, res) => {
    const token = sessionManager.extractTokenFromRequest(req);
    if (token) {
        await sessionManager.deleteSession(token);
    }
    return res.json({ success: true });
});

// POST /api/session/verify-faction-access (or /api/auth/verify-faction-access)
router.post('/verify-faction-access', async (req, res) => {
    try {
        const apiKey = String(req.body.apiKey || '').trim();
        if (!apiKey) return res.status(400).json({ success: false, authorized: false, reason: "Torn API Key is required." });

        const probe = await probeUserFactionAndAccess(apiKey);
        if (!probe.ok) {
            return res.status(400).json({ success: false, authorized: false, reason: probe.error?.error || "Invalid Torn API key." });
        }

        const u = probe.user;
        const isMember = u.isSpiderVerse;

        await userKeys.linkUserApiKeyByTornId(u.playerId, apiKey);
        const session = await sessionManager.createSession(u);

        res.json({
            success: true,
            authorized: isMember,
            sessionToken: session.token,
            isSpiderVerse: isMember,
            hasFactionApiAccess: u.hasFactionApiAccess,
            reason: isMember ? undefined : `You are currently in "${u.factionName}" [ID: ${u.factionId}]. Only active faction members are authorized for faction-specific tools.`,
            player: {
                id: u.playerId,
                name: u.playerName,
                level: u.level,
                role: u.factionRole || 'Member',
                factionId: u.factionId,
                factionName: u.factionName,
                hasFactionApiAccess: u.hasFactionApiAccess,
                isMember
            }
        });
    } catch (err) {
        res.status(500).json({ success: false, authorized: false, reason: err.message });
    }
});

module.exports = router;
module.exports.setTargetFactionGetter = setTargetFactionGetter;
module.exports.setActiveEnemyGetter = setActiveEnemyGetter;
