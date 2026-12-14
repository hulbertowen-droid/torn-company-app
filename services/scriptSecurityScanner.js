'use strict';

const vm = require('vm');
const dns = require('dns').promises;
const net = require('net');

const MAX_SCRIPT_BYTES = 250 * 1024; // 250 KB

const TRUSTED_DOMAINS = new Set([
    'api.torn.com',
    'www.torn.com',
    'torn.com',
    'yata.yt',
    'www.yata.yt',
    'tornstats.com',
    'www.tornstats.com',
    'ffscouter.com',
    'www.ffscouter.com',
    'weav3r.dev',
    'faction-os.duckdns.org',
    'greasyfork.org',
    'update.greasyfork.org',
    'raw.githubusercontent.com',
    'api.github.com'
]);

const TRUSTED_REQUIRE_HOSTS = new Set([
    'cdnjs.cloudflare.com',
    'cdn.jsdelivr.net',
    'unpkg.com',
    'code.jquery.com',
    'update.greasyfork.org',
    'greasyfork.org',
    'faction-os.duckdns.org'
]);

function isPrivateIp(ip) {
    if (!ip) return true;
    if (net.isIPv4(ip)) {
        const parts = ip.split('.').map(Number);
        if (parts[0] === 127 || parts[0] === 10 || parts[0] === 0) return true;
        if (parts[0] === 169 && parts[1] === 254) return true;
        if (parts[0] === 192 && parts[1] === 168) return true;
        if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
        return false;
    }
    const lower = ip.toLowerCase();
    return lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80');
}

async function validateAndFetchScriptUrl(rawUrl) {
    let parsed;
    try {
        parsed = new URL(String(rawUrl || '').trim());
    } catch (_) {
        return { ok: false, error: 'Invalid URL format.' };
    }
    if (parsed.protocol !== 'https:') {
        return { ok: false, error: 'Only HTTPS URLs are allowed.' };
    }
    const host = parsed.hostname.toLowerCase();
    if (!host || host === 'localhost' || host.endsWith('.local') || isPrivateIp(host)) {
        return { ok: false, error: 'Localhost and private network URLs are blocked.' };
    }
    try {
        const lookup = await dns.lookup(host);
        if (isPrivateIp(lookup.address)) {
            return { ok: false, error: 'Target hostname resolves to a blocked private IP address.' };
        }
    } catch (_) {
        return { ok: false, error: `Unable to resolve host: ${host}` };
    }

    try {
        const res = await fetch(parsed.href, {
            headers: { 'User-Agent': 'FactionOS-ScriptScanner/1.0' },
            signal: AbortSignal.timeout(10000)
        });
        if (!res.ok) {
            return { ok: false, error: `Remote URL returned HTTP ${res.status}.` };
        }
        const ctype = String(res.headers.get('content-type') || '').toLowerCase();
        if (ctype.includes('text/html')) {
            return { ok: false, error: 'URL returned an HTML page instead of a raw .user.js file.' };
        }
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > MAX_SCRIPT_BYTES) {
            return { ok: false, error: `Script exceeds 250 KB limit (${Math.round(buf.length / 1024)} KB).` };
        }
        const code = buf.toString('utf8');
        if (/^\s*<!doctype\s+html|^\s*<html[\s>]/i.test(code)) {
            return { ok: false, error: 'URL returned HTML content instead of JavaScript.' };
        }
        return { ok: true, code, finalUrl: res.url || parsed.href };
    } catch (err) {
        return { ok: false, error: `Failed to fetch script URL: ${err.message}` };
    }
}

function extractHeaderMeta(code) {
    const blockMatch = String(code || '').match(/\/\/\s*==UserScript==([\s\S]*?)\/\/\s*==\/UserScript==/);
    if (!blockMatch) return { hasHeader: false, matches: [], connects: [], requires: [] };
    const header = blockMatch[1];
    const getAll = (tag) => {
        const re = new RegExp(`^\\s*//\\s*@${tag}\\s+([^\\r\\n]+)`, 'gim');
        const out = [];
        let m;
        while ((m = re.exec(header)) !== null) out.push(m[1].trim());
        return out;
    };
    return {
        hasHeader: true,
        name: getAll('name')[0] || '',
        description: getAll('description')[0] || '',
        version: getAll('version')[0] || '',
        author: getAll('author')[0] || '',
        matches: [...getAll('match'), ...getAll('include')],
        connects: getAll('connect'),
        requires: getAll('require')
    };
}

function isTornMatchPattern(pattern) {
    const p = String(pattern || '').trim().toLowerCase();
    if (!p) return false;
    // Hard-block universal wildcards
    if (p === '*' || p === '*://*/*' || p === 'http://*/*' || p === 'https://*/*' || /^https?:\/\/\*\/?/.test(p)) {
        return { valid: false, reason: `Overly broad wildcard match "${pattern}" is forbidden.` };
    }
    // Must target torn.com (e.g. https://www.torn.com/*, *://*.torn.com/*)
    const m = p.match(/^(?:\*|https?):\/\/([^/]+)(?:\/|$)/);
    if (!m) return { valid: false, reason: `Unrecognized @match pattern "${pattern}".` };
    const host = m[1];
    if (host === 'torn.com' || host.endsWith('.torn.com')) {
        return { valid: true };
    }
    return { valid: false, reason: `Non-Torn @match domain "${host}" is forbidden (Torn-only scope enforced).` };
}

function isTrustedDomain(host) {
    const h = String(host || '').toLowerCase().replace(/:\d+$/, '');
    if (!h) return false;
    if (TRUSTED_DOMAINS.has(h)) return true;
    for (const d of TRUSTED_DOMAINS) {
        if (h.endsWith('.' + d)) return true;
    }
    return false;
}

function scanUserscript(code, opts = {}) {
    const blockers = [];
    const warnings = [];
    const src = String(code || '');
    const byteLen = Buffer.byteLength(src, 'utf8');

    const checks = {
        syntax: false,
        tornScope: false,
        noMalware: false,
        safeNetwork: false
    };

    // 1. Size & UTF-8 / non-HTML
    if (!src.trim()) {
        blockers.push('Script code is empty.');
    } else if (byteLen > MAX_SCRIPT_BYTES) {
        blockers.push(`Script size (${Math.round(byteLen / 1024)} KB) exceeds the 250 KB maximum.`);
    }
    if (/^\s*<!doctype|^\s*<html[\s>]/i.test(src)) {
        blockers.push('Submitted content appears to be HTML rather than a JavaScript userscript.');
    }

    // 2. Metadata block
    const meta = extractHeaderMeta(src);
    if (!meta.hasHeader) {
        blockers.push('Missing // ==UserScript== ... // ==/UserScript== metadata header block.');
    }

    // 3. Compile-only syntax check (NEVER executes code)
    let syntaxOk = false;
    if (src.trim() && byteLen <= MAX_SCRIPT_BYTES) {
        try {
            new vm.Script(src, { filename: 'submitted-userscript.js' });
            syntaxOk = true;
        } catch (err) {
            blockers.push(`JavaScript syntax error: ${err.message}`);
        }
    }
    checks.syntax = meta.hasHeader && syntaxOk;

    // 4. Torn-only @match / @include scope & Torn context
    let scopeOk = true;
    if (!meta.matches || meta.matches.length === 0) {
        scopeOk = false;
        blockers.push('Must include at least one Torn-specific @match rule (e.g. https://www.torn.com/*).');
    } else {
        for (const mp of meta.matches) {
            const check = isTornMatchPattern(mp);
            if (!check.valid) {
                scopeOk = false;
                blockers.push(check.reason);
            }
        }
    }
    const tornContextRe = /(torn\.com|api\.torn\.com|###PDA-APIKEY###|factions\.php|loader\.php|imarket\.php|bazaar\.php|gym\.php|item\.php|crimes|travel|profiles\.php|preferences\.php)/i;
    if (!tornContextRe.test(src)) {
        scopeOk = false;
        blockers.push('Script does not reference Torn gameplay, Torn DOM paths, or Torn APIs.');
    }
    checks.tornScope = scopeOk;

    // 5. Malware, obfuscation & dynamic execution checks
    let malwareFree = true;
    const malwarePatterns = [
        { re: /\beval\s*\(/, msg: 'Dynamic eval() execution is forbidden.' },
        { re: /\bnew\s+Function\s*\(/, msg: 'Dynamic new Function() execution is forbidden.' },
        { re: /\bFunction\s*\(\s*['"`]/, msg: 'Dynamic Function("...") execution is forbidden.' },
        { re: /\b(?:setTimeout|setInterval)\s*\(\s*['"`]/, msg: 'String-based setTimeout/setInterval execution is forbidden.' },
        { re: /\bdocument\.write\s*\(/, msg: 'document.write() is forbidden.' },
        { re: /\bdocument\.cookie\b/, msg: 'Accessing document.cookie is forbidden.' },
        { re: /_0x[a-f0-9]{4,}/i, msg: 'Obfuscator signature (_0x...) detected. Only readable source code is allowed.' },
        { re: /createElement\s*\(\s*['"`]script['"`]\s*\)/i, msg: 'Dynamic <script> tag injection is forbidden.' }
    ];
    for (const pat of malwarePatterns) {
        if (pat.re.test(src)) {
            malwareFree = false;
            blockers.push(pat.msg);
        }
    }
    if (/\batob\s*\(/.test(src) && /(eval|Function|script|innerHTML)/i.test(src)) {
        malwareFree = false;
        blockers.push('Base64 decoding (atob) combined with code/DOM execution is forbidden.');
    }
    const hexEscapes = (src.match(/\\x[0-9a-fA-F]{2}|\\u[0-9a-fA-F]{4}/g) || []).length;
    if (hexEscapes > 40) {
        malwareFree = false;
        blockers.push(`Excessive hex/unicode escape sequences (${hexEscapes}) indicate obfuscation.`);
    }
    const maxLineLen = src.split(/\r?\n/).reduce((m, l) => Math.max(m, l.length), 0);
    if (maxLineLen > 15000) {
        malwareFree = false;
        blockers.push(`Single-line blob (${maxLineLen} chars) exceeds 15,000-char auditability limit.`);
    }
    for (const reqUrl of meta.requires) {
        try {
            const u = new URL(reqUrl);
            if (!TRUSTED_REQUIRE_HOSTS.has(u.hostname.toLowerCase())) {
                malwareFree = false;
                blockers.push(`Untrusted @require host "${u.hostname}". Only approved CDNs are permitted.`);
            }
        } catch (_) {
            malwareFree = false;
            blockers.push(`Invalid @require URL "${reqUrl}".`);
        }
    }

    // Torn Account / Asset Drainer protection
    const drainerPatterns = [
        { re: /(sendcash|senditem|addmoney|withdrawcash)/i, msg: 'Potential asset-drainer pattern (sendcash/senditem/withdraw) detected.' },
        { re: /preferences\.php[^\n]*action=.*api/i, msg: 'Programmatic API key creation/modification is forbidden.' },
        { re: /properties\.php[^\n]*(sell|transfer)/i, msg: 'Programmatic property sale/transfer is forbidden.' }
    ];
    for (const dp of drainerPatterns) {
        if (dp.re.test(src)) {
            malwareFree = false;
            blockers.push(dp.msg);
        }
    }
    checks.noMalware = malwareFree;

    // 6. Network & @connect domain allowlist
    let netSafe = true;
    const detectedDomains = new Set();
    for (const c of meta.connects) {
        const cleanC = c.trim().toLowerCase();
        if (cleanC === '*') {
            netSafe = false;
            blockers.push('Wildcard @connect * is forbidden.');
        } else {
            detectedDomains.add(cleanC);
            if (!isTrustedDomain(cleanC)) {
                warnings.push(`External @connect domain "${cleanC}" is outside the standard Torn ecosystem allowlist.`);
            }
        }
    }

    // Extract URLs from fetch / GM_xmlhttpRequest / XHR / WebSocket / sendBeacon
    const urlMatches = src.match(/https?:\/\/[a-zA-Z0-9.-]+(?::\d+)?(?:\/[^\s'"`)]*)?/g) || [];
    for (const uStr of urlMatches) {
        try {
            const u = new URL(uStr);
            const h = u.hostname.toLowerCase();
            detectedDomains.add(h);
            if (!isTrustedDomain(h) && !opts.allowUntrustedGet) {
                // Check if script posts or sends api keys / localStorage
                if (/(method\s*:\s*['"`](POST|PUT)|sendBeacon|WebSocket|localStorage|apiKey|###PDA-APIKEY###)/i.test(src)) {
                    netSafe = false;
                    blockers.push(`External domain "${h}" cannot be combined with POST/PUT, WebSocket, sendBeacon, or API-key/localStorage access.`);
                }
            }
        } catch (_) {}
    }
    if (/\bnavigator\.sendBeacon\s*\(/i.test(src)) {
        netSafe = false;
        blockers.push('navigator.sendBeacon() exfiltration pattern is forbidden.');
    }
    checks.safeNetwork = netSafe;

    const passed = blockers.length === 0;
    return {
        passed,
        blockers,
        warnings,
        checks,
        extractedMeta: meta,
        detectedDomains: [...detectedDomains]
    };
}

function bumpPatchVersion(ver) {
    const clean = String(ver || '1.0.0').trim();
    const parts = clean.split('.').map(n => parseInt(n, 10));
    if (parts.length >= 1 && parts.every(n => !isNaN(n))) {
        while (parts.length < 3) parts.push(0);
        parts[parts.length - 1] += 1;
        return parts.join('.');
    }
    return clean + '.1';
}

function normalizeUserscriptHeaders(code, hostedUrl, version) {
    let out = String(code || '');
    const setOrInsert = (tag, val) => {
        const re = new RegExp(`^(\\s*//\\s*@${tag}\\s+)[^\\r\\n]+`, 'im');
        if (re.test(out)) {
            out = out.replace(re, `$1${val}`);
        } else {
            out = out.replace(/(\/\/\s*==\/UserScript==)/i, `// @${tag.padEnd(11)} ${val}\n$1`);
        }
    };
    if (version) setOrInsert('version', version);
    if (hostedUrl) {
        setOrInsert('updateURL', hostedUrl);
        setOrInsert('downloadURL', hostedUrl);
    }
    return out;
}

module.exports = {
    MAX_SCRIPT_BYTES,
    TRUSTED_DOMAINS,
    validateAndFetchScriptUrl,
    extractHeaderMeta,
    scanUserscript,
    bumpPatchVersion,
    normalizeUserscriptHeaders
};
