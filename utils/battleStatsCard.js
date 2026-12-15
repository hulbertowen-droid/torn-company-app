'use strict';

const fs = require('fs');
const path = require('path');
const { Resvg } = require('@resvg/resvg-js');

const FONTS_DIR = path.join(__dirname, '..', 'assets', 'fonts');
const FONT_FILES = [
    path.join(FONTS_DIR, 'Inter-Regular.ttf'),
    path.join(FONTS_DIR, 'JetBrainsMono-Bold.ttf')
].filter((p) => fs.existsSync(p));

function escXml(str) {
    return String(str || '').replace(/[&<>"']/g, (c) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&apos;'
    }[c]));
}

function stripEmojis(str) {
    return String(str || '')
        .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{200D}]/gu, '')
        .replace(/\s+/g, ' ')
        .trim();
}

async function fetchAvatarDataUri(avatarUrl, timeoutMs = 2500) {
    if (!avatarUrl) return null;
    try {
        const res = await fetch(avatarUrl, { signal: AbortSignal.timeout(timeoutMs) });
        if (!res.ok) return null;
        const ct = res.headers.get('content-type') || 'image/png';
        if (!ct.startsWith('image/')) return null;
        const buf = Buffer.from(await res.arrayBuffer());
        if (!buf.length) return null;
        return `data:${ct.split(';')[0]};base64,${buf.toString('base64')}`;
    } catch (_) {
        return null;
    }
}

function approxTextWidth(text, fontSize, mono = false) {
    return String(text || '').length * fontSize * (mono ? 0.62 : 0.56);
}

function buildSpiderWebSvg({
    playerName,
    playerId,
    avatarDataUri,
    str,
    def,
    spd,
    dex,
    total,
    archetype,
    diffTotal,
    hasPrevious,
    prevStats,
    lastUpdateText
}) {
    const W = 780;
    const H = 435;

    const safeName = stripEmojis(playerName || 'Member').slice(0, 16) || 'Member';
    const initial = (safeName.trim()[0] || 'M').toUpperCase();
    const totalFmt = Number(total || 0).toLocaleString('en-US');
    const heroFontSize = totalFmt.length >= 13 ? 38 : (totalFmt.length >= 11 ? 42 : 46);

    // Delta pill formatting
    let deltaText = 'Baseline';
    let deltaFg = '#8B949E';
    let deltaBg = '#1E222B';
    let deltaBorder = '#3A4150';
    if (hasPrevious) {
        if (diffTotal > 0) {
            deltaText = `+${Number(diffTotal).toLocaleString('en-US')}`;
            deltaFg = '#22C55E';
            deltaBg = 'rgba(34, 197, 94, 0.14)';
            deltaBorder = 'rgba(34, 197, 94, 0.42)';
        } else if (diffTotal < 0) {
            deltaText = `-${Math.abs(Number(diffTotal)).toLocaleString('en-US')}`;
            deltaFg = '#EF4444';
            deltaBg = 'rgba(239, 68, 68, 0.14)';
            deltaBorder = 'rgba(239, 68, 68, 0.42)';
        } else {
            deltaText = '+0';
        }
    }

    const buildLabel = stripEmojis(archetype) || 'Balanced Build';
    const buildPillW = Math.max(96, Math.round(approxTextWidth(buildLabel, 14) + 28));
    const deltaPillW = Math.max(60, Math.round(approxTextWidth(deltaText, 14, true) + 26));
    const deltaPillX = 26 + buildPillW + 8;

    const pct = (v) => (total > 0 ? ((v / total) * 100).toFixed(1) + '%' : '0.0%');
    const statRows = [
        { code: 'STR', val: str, share: pct(str), color: '#EF4444' },
        { code: 'DEF', val: def, share: pct(def), color: '#3B82F6' },
        { code: 'SPD', val: spd, share: pct(spd), color: '#F59E0B' },
        { code: 'DEX', val: dex, share: pct(dex), color: '#22C55E' }
    ];

    const rowsSvg = statRows.map((r, i) => {
        const y = 242 + i * 38;
        const valFmt = Number(r.val || 0).toLocaleString('en-US');
        const valFontSize = valFmt.length >= 13 ? 17.5 : 20;
        const divider = i < statRows.length - 1
            ? `<line x1="26" y1="${y + 13}" x2="356" y2="${y + 13}" stroke="#1E222B" stroke-width="1"/>`
            : '';
        return `
            <circle cx="32" cy="${y - 6}" r="4.5" fill="${r.color}"/>
            <text x="46" y="${y}" fill="${r.color}" font-family="Inter, sans-serif" font-size="20" font-weight="700">${r.code}</text>
            <text x="292" y="${y}" text-anchor="end" fill="#F3F4F6" font-family="JetBrains Mono, monospace" font-size="${valFontSize}" font-weight="700">${escXml(valFmt)}</text>
            <text x="356" y="${y}" text-anchor="end" fill="#9CA3AF" font-family="JetBrains Mono, monospace" font-size="16" font-weight="500">${escXml(r.share)}</text>
            ${divider}
        `;
    }).join('');

    // Avatar SVG (50x50 at x=26, y=26 -> cx=51, cy=51, r=25)
    const avatarSvg = avatarDataUri
        ? `<image href="${avatarDataUri}" x="26" y="26" width="50" height="50" clip-path="url(#avatarClip)" preserveAspectRatio="xMidYMid slice"/>`
        : `<circle cx="51" cy="51" r="25" fill="#1E222B"/><text x="51" y="59" text-anchor="middle" fill="#38BDF8" font-family="Inter, sans-serif" font-size="21" font-weight="700">${escXml(initial)}</text>`;

    // Right Column: Orb-Weaver Spider-Web Radar
    const cx = 562;
    const cy = 216;
    const R = 146;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const pt = (deg, rad) => [cx + rad * Math.cos(toRad(deg)), cy + rad * Math.sin(toRad(deg))];

    // 8 spokes: 0=DEF(right), 90=SPD(bottom), 180=DEX(left), 270=STR(top)
    const spokeAngles = [0, 45, 90, 135, 180, 225, 270, 315];
    const spokesSvg = spokeAngles.map((deg) => {
        const isCardinal = deg % 90 === 0;
        const len = isCardinal ? R * 1.05 : R * 1.01;
        const [x2, y2] = pt(deg, len);
        return `<line x1="${cx}" y1="${cy}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" stroke="${isCardinal ? '#4B5563' : '#333B4A'}" stroke-width="${isCardinal ? '1.6' : '1.2'}" stroke-linecap="round"/>`;
    }).join('');

    // 4 Concentric Scalloped Silk Rings (0.25R, 0.50R, 0.75R, 1.00R)
    const ringFracs = [0.25, 0.50, 0.75, 1.00];
    const ringsSvg = ringFracs.map((frac, idx) => {
        const rRing = R * frac;
        const rCtrl = rRing * 0.84;
        let d = '';
        for (let i = 0; i < 8; i++) {
            const a1 = spokeAngles[i];
            const a2 = spokeAngles[(i + 1) % 8];
            const aMid = a1 + 22.5;
            const [x1, y1] = pt(a1, rRing);
            const [qx, qy] = pt(aMid, rCtrl);
            const [x2, y2] = pt(a2, rRing);
            if (i === 0) d += `M ${x1.toFixed(2)} ${y1.toFixed(2)} `;
            d += `Q ${qx.toFixed(2)} ${qy.toFixed(2)} ${x2.toFixed(2)} ${y2.toFixed(2)} `;
        }
        d += 'Z';
        const isOuter = idx >= 2;
        return `<path d="${d}" fill="none" stroke="${isOuter ? '#3E4656' : '#2B313E'}" stroke-width="1.2"/>`;
    }).join('');

    // Data Polygon
    const calcPoly = (sObj) => {
        const m = Math.max(sObj.str, sObj.def, sObj.spd, sObj.dex, 0);
        const norm = (v) => (m > 0 ? Math.max(0.14, v / m) : 0.14) * 0.92 * R;
        return [
            { code: 'STR', deg: 270, color: '#EF4444', xy: pt(270, norm(sObj.str)) },
            { code: 'DEF', deg: 0, color: '#3B82F6', xy: pt(0, norm(sObj.def)) },
            { code: 'SPD', deg: 90, color: '#F59E0B', xy: pt(90, norm(sObj.spd)) },
            { code: 'DEX', deg: 180, color: '#22C55E', xy: pt(180, norm(sObj.dex)) }
        ];
    };

    let ghostSvg = '';
    if (hasPrevious && diffTotal > 0 && prevStats) {
        const gPts = calcPoly({
            str: Number(prevStats.strength || 0),
            def: Number(prevStats.defense || 0),
            spd: Number(prevStats.speed || 0),
            dex: Number(prevStats.dexterity || 0)
        });
        const gPointsAttr = gPts.map((p) => `${p.xy[0].toFixed(2)},${p.xy[1].toFixed(2)}`).join(' ');
        ghostSvg = `<polygon points="${gPointsAttr}" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="1.2" stroke-dasharray="4 3"/>`;
    }

    const activePts = calcPoly({ str, def, spd, dex });
    const polyPointsAttr = activePts.map((p) => `${p.xy[0].toFixed(2)},${p.xy[1].toFixed(2)}`).join(' ');

    const nodesSvg = activePts.map((p) => `
        <circle cx="${p.xy[0].toFixed(2)}" cy="${p.xy[1].toFixed(2)}" r="6" fill="${p.color}" stroke="#14161B" stroke-width="1.6"/>
    `).join('');

    // Axis Tip Labels (Code 16px bold + % 14px medium)
    const tipLabelsSvg = `
        <!-- Top: STR -->
        <text x="${cx}" y="${cy - R - 30}" text-anchor="middle" fill="#EF4444" font-family="Inter, sans-serif" font-size="16" font-weight="700">STR</text>
        <text x="${cx}" y="${cy - R - 13}" text-anchor="middle" fill="#C9D1D9" font-family="JetBrains Mono, monospace" font-size="14" font-weight="500">${pct(str)}</text>

        <!-- Right: DEF -->
        <text x="${cx + R + 16}" y="${cy - 3}" text-anchor="start" fill="#3B82F6" font-family="Inter, sans-serif" font-size="16" font-weight="700">DEF</text>
        <text x="${cx + R + 16}" y="${cy + 14}" text-anchor="start" fill="#C9D1D9" font-family="JetBrains Mono, monospace" font-size="14" font-weight="500">${pct(def)}</text>

        <!-- Bottom: SPD -->
        <text x="${cx}" y="${cy + R + 27}" text-anchor="middle" fill="#F59E0B" font-family="Inter, sans-serif" font-size="16" font-weight="700">SPD</text>
        <text x="${cx}" y="${cy + R + 44}" text-anchor="middle" fill="#C9D1D9" font-family="JetBrains Mono, monospace" font-size="14" font-weight="500">${pct(spd)}</text>

        <!-- Left: DEX -->
        <text x="${cx - R - 16}" y="${cy - 3}" text-anchor="end" fill="#22C55E" font-family="Inter, sans-serif" font-size="16" font-weight="700">DEX</text>
        <text x="${cx - R - 16}" y="${cy + 14}" text-anchor="end" fill="#C9D1D9" font-family="JetBrains Mono, monospace" font-size="14" font-weight="500">${pct(dex)}</text>
    `;

    // Subtle top-right corner spider-silk accent (0.05 opacity)
    const cornerWebSvg = `
        <g opacity="0.05" stroke="#CBD5E1" stroke-width="1" fill="none">
            <line x1="${W}" y1="0" x2="${W - 125}" y2="52"/>
            <line x1="${W}" y1="0" x2="${W - 95}" y2="100"/>
            <line x1="${W}" y1="0" x2="${W - 42}" y2="135"/>
            <path d="M ${W - 62} 0 Q ${W - 52} 24 ${W - 78} 34 Q ${W - 50} 50 ${W - 52} 75 Q ${W - 24} 75 ${W} 92"/>
            <path d="M ${W - 110} 0 Q ${W - 94} 40 ${W - 125} 52 Q ${W - 82} 75 ${W - 95} 100 Q ${W - 46} 104 ${W - 42} 135"/>
        </g>
    `;

    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>
        <clipPath id="cardClip">
            <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="20"/>
        </clipPath>
        <clipPath id="avatarClip">
            <circle cx="51" cy="51" r="25"/>
        </clipPath>
        <radialGradient id="topRightGlow" cx="85%" cy="15%" r="55%">
            <stop offset="0%" stop-color="#38BDF8" stop-opacity="0.07"/>
            <stop offset="100%" stop-color="#38BDF8" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="polyGlow" cx="50%" cy="50%" r="55%">
            <stop offset="0%" stop-color="#38BDF8" stop-opacity="0.30"/>
            <stop offset="100%" stop-color="#38BDF8" stop-opacity="0.16"/>
        </radialGradient>
        <filter id="cyanShadow" x="-25%" y="-25%" width="150%" height="150%">
            <feDropShadow dx="0" dy="0" stdDeviation="5" flood-color="#38BDF8" flood-opacity="0.55"/>
        </filter>
    </defs>

    <g clip-path="url(#cardClip)">
        <rect x="0" y="0" width="${W}" height="${H}" fill="#14161B"/>
        <rect x="0" y="0" width="${W}" height="${H}" fill="url(#topRightGlow)"/>
        ${cornerWebSvg}

        <!-- Left Column: Header -->
        ${avatarSvg}
        <circle cx="51" cy="51" r="25" fill="none" stroke="#2E3440" stroke-width="1.5"/>
        <text x="88" y="59" font-family="Inter, sans-serif">
            <tspan fill="#F3F4F6" font-size="25" font-weight="700">${escXml(safeName)}</tspan>
            <tspan fill="#9CA3AF" font-size="19" font-weight="500"> [${escXml(playerId)}]</tspan>
        </text>

        <!-- Hero Total & Badges -->
        <text x="26" y="106" fill="#8B949E" font-family="Inter, sans-serif" font-size="12" font-weight="700" letter-spacing="1.4">TOTAL BATTLE STATS</text>
        <text x="26" y="152" fill="#FFFFFF" font-family="JetBrains Mono, monospace" font-size="${heroFontSize}" font-weight="800">${escXml(totalFmt)}</text>

        <!-- Pills -->
        <rect x="26" y="168" width="${buildPillW}" height="30" rx="15" fill="#1E222B" stroke="#3A4150" stroke-width="1"/>
        <text x="${26 + buildPillW / 2}" y="188" text-anchor="middle" fill="#E5E7EB" font-family="Inter, sans-serif" font-size="14" font-weight="500">${escXml(buildLabel)}</text>

        <rect x="${deltaPillX}" y="168" width="${deltaPillW}" height="30" rx="15" fill="${deltaBg}" stroke="${deltaBorder}" stroke-width="1"/>
        <text x="${deltaPillX + deltaPillW / 2}" y="188" text-anchor="middle" fill="${deltaFg}" font-family="JetBrains Mono, monospace" font-size="14" font-weight="600">${escXml(deltaText)}</text>

        <!-- 4-Row Stat Breakdown -->
        ${rowsSvg}

        <!-- Compact Footer -->
        <text x="26" y="406" fill="#8B949E" font-family="Inter, sans-serif" font-size="13" font-weight="500">
            F.R.I.D.A.Y. • Spider-Verse Security Sentinel • ${escXml(lastUpdateText)}
        </text>

        <!-- Right Column: Orb-Weaver Spider-Web Radar -->
        ${spokesSvg}
        ${ringsSvg}
        <circle cx="${cx}" cy="${cy}" r="2.5" fill="#4B5563"/>
        ${ghostSvg}
        <polygon points="${polyPointsAttr}" fill="url(#polyGlow)" stroke="#38BDF8" stroke-width="2.5" stroke-linejoin="round" filter="url(#cyanShadow)"/>
        ${nodesSvg}
        ${tipLabelsSvg}
    </g>

    <!-- Crisp outer border -->
    <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="20" fill="none" stroke="#262A34" stroke-width="1.5"/>
</svg>`;
}

async function renderBattleStatsRadarCard(opts) {
    const avatarDataUri = await fetchAvatarDataUri(opts.avatarUrl, 2500);
    const svg = buildSpiderWebSvg({ ...opts, avatarDataUri });
    const resvg = new Resvg(svg, {
        fitTo: { mode: 'width', value: 1560 },
        font: {
            fontFiles: FONT_FILES,
            loadSystemFonts: false,
            defaultFontFamily: 'Inter'
        }
    });
    const rendered = resvg.render();
    return rendered.asPng();
}

module.exports = {
    renderBattleStatsRadarCard
};
