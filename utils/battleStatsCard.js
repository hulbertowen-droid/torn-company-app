'use strict';

const fs = require('fs');
const path = require('path');
const { Resvg } = require('@resvg/resvg-js');
const { isChristmasThemeActive } = require('./friday-card-engine');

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
    return String(text || '').length * fontSize * (mono ? 0.62 : 0.54);
}

function buildSpiderWebSvg({
    playerName,
    playerId,
    avatarDataUri,
    str,
    def,
    spd,
    dex,
    diffStr = 0,
    diffDef = 0,
    diffSpd = 0,
    diffDex = 0,
    total,
    archetype,
    diffTotal,
    hasPrevious,
    prevStats,
    lastUpdateText
}) {
    const xmas = isChristmasThemeActive();

    const W = 820;
    const H = 455;
    const LEFT_MAX_X = 405;

    const safeName = stripEmojis(playerName || 'Member').slice(0, 16) || 'Member';
    const initial = (safeName.trim()[0] || 'M').toUpperCase();
    const totalFmt = Number(total || 0).toLocaleString('en-US');
    const heroFontSize = totalFmt.length >= 13 ? 36 : (totalFmt.length >= 11 ? 40 : 44);

    // Total Gain Pill (placed on the same line as TOTAL BATTLE STATS, right-aligned to LEFT_MAX_X)
    let deltaText = 'Baseline';
    let deltaFg = '#8B949E';
    let deltaBg = '#1E222B';
    let deltaBorder = '#3A4150';
    if (hasPrevious) {
        if (diffTotal > 0) {
            deltaText = `+${Number(diffTotal).toLocaleString('en-US')}`;
            deltaFg = '#4ADE80';
            deltaBg = 'rgba(34, 197, 94, 0.16)';
            deltaBorder = '#22C55E';
        } else if (diffTotal < 0) {
            deltaText = `-${Math.abs(Number(diffTotal)).toLocaleString('en-US')}`;
            deltaFg = '#F87171';
            deltaBg = 'rgba(239, 68, 68, 0.16)';
            deltaBorder = '#EF4444';
        } else {
            deltaText = '+0';
        }
    }

    const deltaPillW = Math.min(210, Math.max(70, Math.round(approxTextWidth(deltaText, 18, true) + 32)));
    const deltaPillX = LEFT_MAX_X - deltaPillW;

    // Build Pill on its own row beneath hero total (constrained to <= 377px)
    let buildLabel = stripEmojis(archetype) || 'Balanced Build';
    let buildFontSize = 13.5;
    if (approxTextWidth(buildLabel, buildFontSize) + 28 > 377) {
        buildFontSize = 12.5;
        while (buildLabel.length > 10 && approxTextWidth(buildLabel + '...', buildFontSize) + 28 > 377) {
            buildLabel = buildLabel.slice(0, -1).trim();
        }
        if (approxTextWidth(buildLabel, buildFontSize) + 28 > 377) {
            buildLabel += '...';
        }
    }
    const buildPillW = Math.min(377, Math.max(96, Math.round(approxTextWidth(buildLabel, buildFontSize) + 28)));

    const pct = (v) => (total > 0 ? ((v / total) * 100).toFixed(1) + '%' : '0.0%');
    const statRows = [
        { code: 'STR', val: str, delta: hasPrevious ? Number(diffStr || 0) : 0, share: pct(str), color: '#EF4444' },
        { code: 'DEF', val: def, delta: hasPrevious ? Number(diffDef || 0) : 0, share: pct(def), color: '#3B82F6' },
        { code: 'SPD', val: spd, delta: hasPrevious ? Number(diffSpd || 0) : 0, share: pct(spd), color: '#F59E0B' },
        { code: 'DEX', val: dex, delta: hasPrevious ? Number(diffDex || 0) : 0, share: pct(dex), color: '#22C55E' }
    ];

    let curY = 208;
    const rowsSvg = statRows.map((r, i) => {
        const hasDelta = r.delta !== 0;
        const rowH = hasDelta ? 53 : 37;
        const baseY = curY + 21;
        const valFmt = Number(r.val || 0).toLocaleString('en-US');
        const valFontSize = valFmt.length >= 13 ? 17 : 19.5;

        let rowHighlight = '';
        let gainSvg = '';
        if (hasDelta) {
            const isGain = r.delta > 0;
            const gainColor = isGain ? '#4ADE80' : '#F87171';
            const gainBg = isGain ? (xmas ? 'rgba(34, 197, 94, 0.08)' : 'rgba(34, 197, 94, 0.06)') : 'rgba(239, 68, 68, 0.08)';
            const gainStr = `${isGain ? '+' : '-'}${Math.abs(r.delta).toLocaleString('en-US')}`;
            const gainW = approxTextWidth(gainStr, 16.5, true);
            const triX = 336 - gainW - 14;
            const triY = baseY + 15;
            const triSvg = isGain
                ? `<polygon points="${triX},${triY + 5} ${triX + 4.5},${triY - 4} ${triX + 9},${triY + 5}" fill="${gainColor}"/>`
                : `<polygon points="${triX},${triY - 4} ${triX + 4.5},${triY + 5} ${triX + 9},${triY - 4}" fill="${gainColor}"/>`;
            rowHighlight = `<rect x="24" y="${curY}" width="385" height="${rowH - 2}" rx="6" fill="${gainBg}"/>`;
            gainSvg = `
                ${triSvg}
                <text x="336" y="${baseY + 20}" text-anchor="end" fill="${gainColor}" font-family="JetBrains Mono, monospace" font-size="16.5" font-weight="800">${escXml(gainStr)}</text>
            `;
        }

        const divider = i < statRows.length - 1
            ? `<line x1="28" y1="${curY + rowH - 1}" x2="405" y2="${curY + rowH - 1}" stroke="#1E222B" stroke-width="1"/>`
            : '';

        const svgOut = `
            ${rowHighlight}
            <circle cx="34" cy="${baseY - 6}" r="4.5" fill="${r.color}"/>
            <text x="48" y="${baseY}" fill="${r.color}" font-family="Inter, sans-serif" font-size="19" font-weight="700">${r.code}</text>
            <text x="336" y="${baseY}" text-anchor="end" fill="#F3F4F6" font-family="JetBrains Mono, monospace" font-size="${valFontSize}" font-weight="700">${escXml(valFmt)}</text>
            <text x="405" y="${baseY}" text-anchor="end" fill="#9CA3AF" font-family="JetBrains Mono, monospace" font-size="15.5" font-weight="500">${escXml(r.share)}</text>
            ${gainSvg}
            ${divider}
        `;
        curY += rowH;
        return svgOut;
    }).join('');

    // Avatar SVG (50x50 at x=28, y=26 -> cx=53, cy=51, r=25)
    const avatarSvg = avatarDataUri
        ? `<image href="${avatarDataUri}" x="28" y="26" width="50" height="50" clip-path="url(#avatarClip)" preserveAspectRatio="xMidYMid slice"/>`
        : `<circle cx="53" cy="51" r="25" fill="#1E222B"/><text x="53" y="59" text-anchor="middle" fill="#38BDF8" font-family="Inter, sans-serif" font-size="21" font-weight="700">${escXml(initial)}</text>`;

    // Right Column: Orb-Weaver Spider-Web Radar (x: 430..792)
    const cx = 616;
    const cy = 228;
    const R = 136;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const pt = (deg, rad) => [cx + rad * Math.cos(toRad(deg)), cy + rad * Math.sin(toRad(deg))];

    const spokeAngles = [0, 45, 90, 135, 180, 225, 270, 315];
    const spokesSvg = spokeAngles.map((deg) => {
        const isCardinal = deg % 90 === 0;
        const len = isCardinal ? R * 1.05 : R * 1.01;
        const [x2, y2] = pt(deg, len);
        const strokeCol = xmas ? (isCardinal ? '#EAB308' : '#9A7B2C') : (isCardinal ? '#4B5563' : '#333B4A');
        const filterAttr = (xmas && isCardinal) ? ' filter="url(#xmasGoldGlow)"' : '';
        return `<line x1="${cx}" y1="${cy}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" stroke="${strokeCol}" stroke-width="${isCardinal ? '1.6' : '1.1'}" stroke-linecap="round"${filterAttr}/>`;
    }).join('');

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
        const ringCol = xmas ? (isOuter ? '#FACC15' : '#9A7B2C') : (isOuter ? '#3E4656' : '#2B313E');
        const ringFilter = (xmas && isOuter) ? ' filter="url(#xmasGoldGlow)"' : '';
        return `<path d="${d}" fill="none" stroke="${ringCol}" stroke-width="${isOuter ? '1.4' : '1.1'}"${ringFilter}/>`;
    }).join('');

    const calcPoly = (sObj) => {
        const m = Math.max(sObj.str, sObj.def, sObj.spd, sObj.dex, 0);
        const norm = (v) => (m > 0 ? Math.max(0.14, v / m) : 0.14) * 0.92 * R;
        return [
            { code: 'STR', delta: Number(diffStr || 0), color: '#EF4444', xy: pt(270, norm(sObj.str)) },
            { code: 'DEF', delta: Number(diffDef || 0), color: '#3B82F6', xy: pt(0, norm(sObj.def)) },
            { code: 'SPD', delta: Number(diffSpd || 0), color: '#F59E0B', xy: pt(90, norm(sObj.spd)) },
            { code: 'DEX', delta: Number(diffDex || 0), color: '#22C55E', xy: pt(180, norm(sObj.dex)) }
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

    const nodesSvg = activePts.map((p) => {
        const halo = (hasPrevious && p.delta > 0)
            ? `<circle cx="${p.xy[0].toFixed(2)}" cy="${p.xy[1].toFixed(2)}" r="9.5" fill="none" stroke="${p.color}" stroke-opacity="0.5" stroke-width="2"/>`
            : '';
        return `
            ${halo}
            <circle cx="${p.xy[0].toFixed(2)}" cy="${p.xy[1].toFixed(2)}" r="6" fill="${p.color}" stroke="#14161B" stroke-width="1.6"/>
        `;
    }).join('');

    const pctTextCol = xmas ? '#FDE68A' : '#C9D1D9';
    const tipLabelsSvg = `
        <!-- Top: STR -->
        <text x="${cx}" y="${cy - R - 28}" text-anchor="middle" fill="${xmas ? '#F8FAFC' : '#EF4444'}" font-family="Inter, sans-serif" font-size="16" font-weight="700">STR</text>
        <text x="${cx}" y="${cy - R - 11}" text-anchor="middle" fill="${pctTextCol}" font-family="JetBrains Mono, monospace" font-size="14" font-weight="500">${pct(str)}</text>

        <!-- Right: DEF -->
        <text x="${cx + R + 15}" y="${cy - 3}" text-anchor="start" fill="${xmas ? '#F8FAFC' : '#3B82F6'}" font-family="Inter, sans-serif" font-size="16" font-weight="700">DEF</text>
        <text x="${cx + R + 15}" y="${cy + 14}" text-anchor="start" fill="${pctTextCol}" font-family="JetBrains Mono, monospace" font-size="14" font-weight="500">${pct(def)}</text>

        <!-- Bottom: SPD -->
        <text x="${cx}" y="${cy + R + 27}" text-anchor="middle" fill="${xmas ? '#F8FAFC' : '#F59E0B'}" font-family="Inter, sans-serif" font-size="16" font-weight="700">SPD</text>
        <text x="${cx}" y="${cy + R + 44}" text-anchor="middle" fill="${pctTextCol}" font-family="JetBrains Mono, monospace" font-size="14" font-weight="500">${pct(spd)}</text>

        <!-- Left: DEX -->
        <text x="${cx - R - 15}" y="${cy - 3}" text-anchor="end" fill="${xmas ? '#F8FAFC' : '#22C55E'}" font-family="Inter, sans-serif" font-size="16" font-weight="700">DEX</text>
        <text x="${cx - R - 15}" y="${cy + 14}" text-anchor="end" fill="${pctTextCol}" font-family="JetBrains Mono, monospace" font-size="14" font-weight="500">${pct(dex)}</text>
    `;

    // Velvet Crimson & Gold Web Christmas Atmosphere (fairy lights + vector holly corners)
    const bsEvalQ = (p0, p1, p2, t) => ({
        x: (1 - t) * (1 - t) * p0.x + 2 * (1 - t) * t * p1.x + t * t * p2.x,
        y: (1 - t) * (1 - t) * p0.y + 2 * (1 - t) * t * p1.y + t * t * p2.y
    });
    const bsArcs = [
        [{ x: 0, y: 6 }, { x: 102, y: 28 }, { x: 205, y: 8 }],
        [{ x: 205, y: 8 }, { x: 307, y: 28 }, { x: 410, y: 6 }],
        [{ x: 410, y: 6 }, { x: 512, y: 28 }, { x: 615, y: 8 }],
        [{ x: 615, y: 8 }, { x: 717, y: 28 }, { x: 820, y: 6 }]
    ];
    const bsBulbs = [];
    bsArcs.forEach((arc, ai) => {
        const ts = ai % 2 === 0 ? [0.18, 0.48, 0.78] : [0.22, 0.52, 0.82];
        ts.forEach(t => bsBulbs.push(bsEvalQ(arc[0], arc[1], arc[2], t)));
    });
    const bsFairySvg = `
        <path d="M 0,6 Q 102,28 205,8 Q 307,28 410,6 Q 512,28 615,8 Q 717,28 820,6" fill="none" stroke="#5C4622" stroke-width="1.2"/>
        ${bsBulbs.map(pt => `
            <circle cx="${pt.x.toFixed(1)}" cy="${(pt.y + 5).toFixed(1)}" r="9" fill="url(#xmasBulbGlow)" opacity="0.72"/>
            <path d="M ${pt.x.toFixed(1)},${(pt.y + 1).toFixed(1)} C ${(pt.x + 3.5).toFixed(1)},${(pt.y + 3.5).toFixed(1)} ${(pt.x + 2.8).toFixed(1)},${(pt.y + 9).toFixed(1)} ${pt.x.toFixed(1)},${(pt.y + 10).toFixed(1)} C ${(pt.x - 2.8).toFixed(1)},${(pt.y + 9).toFixed(1)} ${(pt.x - 3.5).toFixed(1)},${(pt.y + 3.5).toFixed(1)} ${pt.x.toFixed(1)},${(pt.y + 1).toFixed(1)} Z" fill="#FEF08A"/>
        `).join('')}
    `;
    const hollyCorner = (hx, hy, sx = 1, sy = 1) => `
        <g transform="translate(${hx},${hy}) scale(${sx},${sy})" opacity="0.88">
            <path d="M 2,2 Q 18,4 26,18 Q 14,20 2,2 Z" fill="#15803D" stroke="#22C55E" stroke-width="0.7"/>
            <path d="M 2,2 Q 4,18 16,26 Q 18,14 2,2 Z" fill="#166534" stroke="#22C55E" stroke-width="0.7"/>
            <circle cx="8" cy="8" r="2.8" fill="#EF4444"/>
            <circle cx="13" cy="6" r="2.3" fill="#DC2626"/>
            <circle cx="6" cy="13" r="2.3" fill="#EF4444"/>
        </g>
    `;

    const cornerWebSvg = `
        <g opacity="0.05" stroke="#CBD5E1" stroke-width="1" fill="none">
            <line x1="${W}" y1="0" x2="${W - 125}" y2="52"/>
            <line x1="${W}" y1="0" x2="${W - 95}" y2="100"/>
            <line x1="${W}" y1="0" x2="${W - 42}" y2="135"/>
            <path d="M ${W - 62} 0 Q ${W - 52} 24 ${W - 78} 34 Q ${W - 50} 50 ${W - 52} 75 Q ${W - 24} 75 ${W} 92"/>
            <path d="M ${W - 110} 0 Q ${W - 94} 40 ${W - 125} 52 Q ${W - 82} 75 ${W - 95} 100 Q ${W - 46} 104 ${W - 42} 135"/>
        </g>
    `;

    const bsBgSvg = xmas
        ? `<rect x="0" y="0" width="${W}" height="${H}" fill="url(#xmasVelvetBg)"/>
           ${bsFairySvg}
           ${hollyCorner(0, 0, 1, 1)}
           ${hollyCorner(W, 0, -1, 1)}
           ${hollyCorner(W, H, -1, -1)}`
        : `<rect x="0" y="0" width="${W}" height="${H}" fill="#14161B"/>
           <rect x="0" y="0" width="${W}" height="${H}" fill="url(#topRightGlow)"/>
           ${cornerWebSvg}`;

    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>
        <clipPath id="cardClip">
            <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="20"/>
        </clipPath>
        <clipPath id="avatarClip">
            <circle cx="53" cy="51" r="25"/>
        </clipPath>
        <linearGradient id="xmasVelvetBg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#340A12"/>
            <stop offset="55%" stop-color="#1E060B"/>
            <stop offset="100%" stop-color="#120508"/>
        </linearGradient>
        <radialGradient id="xmasBulbGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="#F59E0B" stop-opacity="0.75"/>
            <stop offset="100%" stop-color="#F59E0B" stop-opacity="0"/>
        </radialGradient>
        <filter id="xmasGoldGlow" x="-25%" y="-25%" width="150%" height="150%">
            <feDropShadow dx="0" dy="0" stdDeviation="3.5" flood-color="#EAB308" flood-opacity="0.35"/>
        </filter>
        <radialGradient id="topRightGlow" cx="85%" cy="15%" r="55%">
            <stop offset="0%" stop-color="#38BDF8" stop-opacity="0.07"/>
            <stop offset="100%" stop-color="#38BDF8" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="polyGlow" cx="50%" cy="50%" r="55%">
            <stop offset="0%" stop-color="${xmas ? '#22C55E' : '#38BDF8'}" stop-opacity="${xmas ? '0.28' : '0.30'}"/>
            <stop offset="100%" stop-color="${xmas ? '#22C55E' : '#38BDF8'}" stop-opacity="${xmas ? '0.18' : '0.16'}"/>
        </radialGradient>
        <filter id="cyanShadow" x="-25%" y="-25%" width="150%" height="150%">
            <feDropShadow dx="0" dy="0" stdDeviation="5" flood-color="${xmas ? '#4ADE80' : '#38BDF8'}" flood-opacity="0.55"/>
        </filter>
    </defs>

    <g clip-path="url(#cardClip)">
        ${bsBgSvg}

        <!-- Left Column: Header -->
        ${avatarSvg}
        <circle cx="53" cy="51" r="25" fill="none" stroke="${xmas ? '#D4AF37' : '#2E3440'}" stroke-width="1.5"/>
        <text x="90" y="59" font-family="Inter, sans-serif">
            <tspan fill="#F3F4F6" font-size="24" font-weight="700">${escXml(safeName)}</tspan>
            <tspan fill="#9CA3AF" font-size="18" font-weight="500"> [${escXml(playerId)}]</tspan>
        </text>

        <!-- Total Battle Stats + Total Gain Pill on same line -->
        <text x="28" y="106" fill="${xmas ? '#D6B4B8' : '#8B949E'}" font-family="Inter, sans-serif" font-size="12" font-weight="700" letter-spacing="1.4">TOTAL BATTLE STATS</text>
        <rect x="${deltaPillX}" y="82" width="${deltaPillW}" height="34" rx="17" fill="${deltaBg}" stroke="${deltaBorder}" stroke-width="1.5"/>
        <text x="${deltaPillX + deltaPillW / 2}" y="105" text-anchor="middle" fill="${deltaFg}" font-family="JetBrains Mono, monospace" font-size="18" font-weight="800">${escXml(deltaText)}</text>

        <!-- Hero Total -->
        <text x="28" y="150" fill="#FFFFFF" font-family="JetBrains Mono, monospace" font-size="${heroFontSize}" font-weight="800">${escXml(totalFmt)}</text>

        <!-- Build Pill on its own full-width row -->
        <rect x="28" y="164" width="${buildPillW}" height="28" rx="14" fill="${xmas ? '#1E1216' : '#1E222B'}" stroke="${xmas ? '#C8A24A' : '#3A4150'}" stroke-width="1"/>
        <text x="${28 + buildPillW / 2}" y="182" text-anchor="middle" fill="#E5E7EB" font-family="Inter, sans-serif" font-size="${buildFontSize}" font-weight="500">${escXml(buildLabel)}</text>

        <!-- 4-Row Stat Breakdown -->
        ${rowsSvg}

        <!-- Compact Footer -->
        <text x="28" y="436" fill="${xmas ? '#D6B4B8' : '#8B949E'}" font-family="Inter, sans-serif" font-size="12.5" font-weight="500">
            F.R.I.D.A.Y. • ${xmas ? 'Holiday Sentinel' : 'Spider-Verse Security Sentinel'} • ${escXml(lastUpdateText)}
        </text>

        <!-- Right Column: Orb-Weaver Spider-Web Radar -->
        ${spokesSvg}
        ${ringsSvg}
        <circle cx="${cx}" cy="${cy}" r="2.5" fill="${xmas ? '#EAB308' : '#4B5563'}"/>
        ${ghostSvg}
        <polygon points="${polyPointsAttr}" fill="url(#polyGlow)" stroke="${xmas ? '#4ADE80' : '#38BDF8'}" stroke-width="2.5" stroke-linejoin="round" filter="url(#cyanShadow)"/>
        ${nodesSvg}
        ${tipLabelsSvg}
    </g>

    <!-- Crisp outer border -->
    <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="20" fill="none" stroke="${xmas ? '#C8A24A' : '#262A34'}" stroke-width="1.5"/>
</svg>`;
}

async function renderBattleStatsRadarCard(opts) {
    const avatarDataUri = await fetchAvatarDataUri(opts.avatarUrl, 2500);
    const svg = buildSpiderWebSvg({ ...opts, avatarDataUri });
    const resvg = new Resvg(svg, {
        fitTo: { mode: 'width', value: 1640 },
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
