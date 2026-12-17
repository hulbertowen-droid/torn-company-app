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

function fmtCompactMoney(n) {
    const num = Number(n || 0);
    const sign = num < 0 ? '-' : '';
    const abs = Math.abs(num);
    if (abs === 0) return '$0';
    if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
    if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
    if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
    if (abs >= 1e3) return `${sign}$${Math.round(abs / 1e3)}K`;
    return `${sign}$${abs.toLocaleString('en-US')}`;
}

function fmtSignedFull(n) {
    const num = Number(n || 0);
    if (num < 0) return `-$${Math.abs(num).toLocaleString('en-US')}`;
    return `$${num.toLocaleString('en-US')}`;
}

function buildVaultWithdrawalSvg(req, avatarDataUri) {
    const W = 820;
    const H = 455;

    const amount = Number(req.amount || 0);
    const name = stripEmojis(req.tornName || req.userName || 'Member').slice(0, 16) || 'Member';
    const tornId = req.tornId || req.tornUserId || '';
    const reqId = String(req.id || req.withdrawalId || '0');
    const initial = (name.trim()[0] || 'M').toUpperCase();

    const st = String(req.status || 'pending').toLowerCase();
    const isFulfilled = st === 'fulfilled' || st === 'completed';
    const isCancelled = st === 'cancelled' || st === 'expired' || st === 'denied';
    const isApproved = st === 'verifying' || st === 'claimed' || st === 'approved';

    let statusLabel = 'PENDING';
    let accent = '#F59E0B';
    let heroColor = '#F59E0B';
    let pillBg = 'rgba(245, 158, 11, 0.14)';
    let pillBorder = 'rgba(245, 158, 11, 0.45)';
    if (isFulfilled) {
        statusLabel = 'DISBURSED';
        accent = '#22C55E';
        heroColor = '#22C55E';
        pillBg = 'rgba(34, 197, 94, 0.14)';
        pillBorder = 'rgba(34, 197, 94, 0.45)';
    } else if (isApproved) {
        statusLabel = 'APPROVED';
        accent = '#38BDF8';
        heroColor = '#38BDF8';
        pillBg = 'rgba(56, 189, 248, 0.14)';
        pillBorder = 'rgba(56, 189, 248, 0.45)';
    } else if (isCancelled) {
        statusLabel = st === 'expired' ? 'EXPIRED' : (st === 'denied' ? 'DENIED' : 'CANCELLED');
        accent = '#EF4444';
        heroColor = '#F87171';
        pillBg = 'rgba(239, 68, 68, 0.14)';
        pillBorder = 'rgba(239, 68, 68, 0.45)';
    }

    const hasPrior = (req.balanceBefore !== undefined && req.balanceBefore !== null && !isNaN(req.balanceBefore))
        || (req.remainingBalance !== undefined && req.remainingBalance !== null && !isNaN(req.remainingBalance));

    const priorBal = hasPrior
        ? Number(req.balanceBefore !== undefined && req.balanceBefore !== null
            ? req.balanceBefore
            : Number(req.remainingBalance) + amount)
        : amount;

    const rawRemaining = priorBal - amount;
    const newBal = hasPrior
        ? ((req.allowOverdraw || rawRemaining < 0) ? rawRemaining : Math.max(0, rawRemaining))
        : 0;

    // Header layout
    const namePart = tornId ? `${name} [${tornId}]` : name;
    const reqTag = `#${reqId}`;
    const pillW = Math.max(76, Math.round(approxTextWidth(statusLabel, 12) + 22));
    const pillX = 495 - pillW;

    // Hero amount
    const heroAmtStr = `$${amount.toLocaleString('en-US')}`;
    const heroSize = heroAmtStr.length >= 13 ? 36 : (heroAmtStr.length >= 11 ? 40 : 44);

    // 3-Step Timeline (x = 56, 261, 466 at y = 218)
    const n1 = 56, n2 = 261, n3 = 466, ny = 218, nr = 12;
    const step2Label = isCancelled ? (st === 'denied' ? 'Denied' : (st === 'expired' ? 'Expired' : 'Cancelled')) : 'Approved';
    const checkSvg = (x, y, col = '#14161B') =>
        `<polyline points="${x - 5},${y} ${x - 1.5},${y + 3.5} ${x + 5.5},${y - 4}" fill="none" stroke="${col}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`;
    const crossSvg = (x, y, col = '#14161B') =>
        `<line x1="${x - 4}" y1="${y - 4}" x2="${x + 4}" y2="${y + 4}" stroke="${col}" stroke-width="2.2" stroke-linecap="round"/><line x1="${x + 4}" y1="${y - 4}" x2="${x - 4}" y2="${y + 4}" stroke="${col}" stroke-width="2.2" stroke-linecap="round"/>`;

    const xmas = isChristmasThemeActive();

    let line12Color = '#262A34';
    let line23Color = '#262A34';
    let n1Fill = '#F59E0B', n1Stroke = '#F59E0B', n1Icon = checkSvg(n1, ny), l1Color = '#E5E7EB';
    let n2Fill = '#14161B', n2Stroke = '#262A34', n2Icon = '', l2Color = '#6E7681';
    let n3Fill = '#14161B', n3Stroke = '#262A34', n3Icon = '', l3Color = '#6E7681';

    if (isApproved) {
        line12Color = '#38BDF8';
        n1Fill = '#38BDF8'; n1Stroke = '#38BDF8'; n1Icon = checkSvg(n1, ny); l1Color = '#C9D1D9';
        n2Fill = '#38BDF8'; n2Stroke = '#38BDF8'; n2Icon = checkSvg(n2, ny); l2Color = '#E5E7EB';
    } else if (isFulfilled) {
        line12Color = xmas ? '#22C55E' : '#22C55E';
        line23Color = xmas ? '#22C55E' : '#22C55E';
        n1Fill = '#22C55E'; n1Stroke = '#22C55E'; n1Icon = checkSvg(n1, ny); l1Color = '#C9D1D9';
        n2Fill = '#22C55E'; n2Stroke = '#22C55E'; n2Icon = checkSvg(n2, ny); l2Color = '#C9D1D9';
        n3Fill = '#22C55E'; n3Stroke = '#22C55E'; n3Icon = checkSvg(n3, ny); l3Color = '#F3F4F6';
    } else if (isCancelled) {
        line12Color = '#EF4444';
        n1Fill = 'rgba(34,197,94,0.28)'; n1Stroke = '#22C55E'; n1Icon = checkSvg(n1, ny, '#22C55E'); l1Color = '#8B949E';
        n2Fill = '#EF4444'; n2Stroke = '#EF4444'; n2Icon = crossSvg(n2, ny); l2Color = '#F87171';
    }

    // 3-Tile Horizontal Balance Strip (x: 28..495, 3 tiles of width 147.6, gap 12)
    const tileW = 147.5;
    const tileGap = 12;
    const tileY = 278;
    const tileH = 78;
    const tiles = [
        { label: 'PRIOR BAL', val: hasPrior ? fmtSignedFull(priorBal) : '—', color: '#F3F4F6' },
        { label: isFulfilled ? 'SENT' : 'REQUESTED', val: `-${heroAmtStr}`, color: '#F87171' },
        { label: isFulfilled ? 'NEW BAL' : 'EST. NEW BAL', val: hasPrior ? fmtSignedFull(newBal) : '—', color: newBal < 0 ? '#F87171' : '#FFFFFF' }
    ];
    const tilesSvg = tiles.map((t, idx) => {
        const tx = 28 + idx * (tileW + tileGap);
        const fSize = t.val.length >= 13 ? 13.5 : (t.val.length >= 11 ? 15 : 17);
        const tFill = xmas ? 'rgba(18, 8, 12, 0.72)' : '#1B1F28';
        const tBorder = xmas ? (idx === 1 ? 'rgba(239, 68, 68, 0.45)' : 'rgba(200, 162, 74, 0.25)') : '#2A303D';
        return `
            <rect x="${tx.toFixed(1)}" y="${tileY}" width="${tileW}" height="${tileH}" rx="10" fill="${tFill}" stroke="${tBorder}" stroke-width="1"/>
            <text x="${(tx + 12).toFixed(1)}" y="${tileY + 25}" fill="${xmas ? '#D6B4B8' : '#8B949E'}" font-family="Inter, sans-serif" font-size="11" font-weight="700" letter-spacing="0.8">${t.label}</text>
            <text x="${(tx + 12).toFixed(1)}" y="${tileY + 56}" fill="${t.color}" font-family="JetBrains Mono, monospace" font-size="${fSize}" font-weight="700">${escXml(t.val)}</text>
        `;
    }).join('');

    // Footer text
    const actor = stripEmojis(req.fulfillerName || req.cancellerName || '');
    let footerLeft = 'Awaiting banker';
    if (isFulfilled) footerLeft = actor ? `By ${actor}` : 'Disbursed';
    else if (isApproved) footerLeft = actor ? `Claimed by ${actor}` : 'Approved';
    else if (isCancelled) footerLeft = actor ? `Voided by ${actor}` : 'Cancelled';

    // Avatar
    const avatarSvg = avatarDataUri
        ? `<image href="${avatarDataUri}" x="28" y="28" width="44" height="44" clip-path="url(#avatarClip)" preserveAspectRatio="xMidYMid slice"/>`
        : `<circle cx="50" cy="50" r="22" fill="#1E222B"/><text x="50" y="57" text-anchor="middle" fill="${accent}" font-family="Inter, sans-serif" font-size="18" font-weight="700">${escXml(initial)}</text>`;

    // Right Column: Vault Drain Donut Gauge (cx=655, cy=205, r=92, stroke=18)
    const cx = 655;
    const cy = 205;
    const r = 92;
    const circ = 2 * Math.PI * r;
    const withdrawnPct = priorBal > 0 ? Math.min(100, Math.max(0, (amount / priorBal) * 100)) : 100;
    const remainingPct = Math.max(0, 100 - withdrawnPct);
    const dashLen = (withdrawnPct / 100) * circ;
    const pctCenterStr = withdrawnPct >= 99.95 ? '100%' : `${withdrawnPct.toFixed(1)}%`;
    const isPending = !isApproved && !isFulfilled && !isCancelled;
    const centerSubLabel = isPending ? 'REQUESTED' : 'WITHDRAWN';

    // Single centered remaining / overdraft pill below ring (y = 338)
    const isOverdraft = newBal < 0;
    const remMoneyStr = hasPrior ? fmtCompactMoney(newBal) : '$0';
    const remPctStr = remainingPct >= 99.95 ? '100%' : `${remainingPct.toFixed(1)}%`;
    const legText = isOverdraft
        ? `Overdraft: ${fmtCompactMoney(newBal)}`
        : `${remMoneyStr} Left (${remPctStr})`;
    const legTextColor = isOverdraft ? '#FCA5A5' : '#C9D1D9';
    const legDotColor = isOverdraft ? '#EF4444' : '#64748B';
    const legW = Math.round(approxTextWidth(legText, 13) + 38);
    const legStartX = Math.round(cx - legW / 2);

    // Subtle 0.06 opacity spider-web lines in top-right and bottom-right corners
    const cornerWebsSvg = `
        <g opacity="0.06" stroke="#CBD5E1" stroke-width="1" fill="none">
            <line x1="${W}" y1="0" x2="${W - 120}" y2="50"/>
            <line x1="${W}" y1="0" x2="${W - 92}" y2="96"/>
            <line x1="${W}" y1="0" x2="${W - 40}" y2="132"/>
            <path d="M ${W - 60} 0 Q ${W - 50} 22 ${W - 76} 32 Q ${W - 48} 48 ${W - 50} 72 Q ${W - 22} 72 ${W} 88"/>
            <path d="M ${W - 106} 0 Q ${W - 90} 38 ${W - 120} 50 Q ${W - 80} 72 ${W - 92} 96 Q ${W - 44} 100 ${W - 40} 132"/>

            <line x1="${W}" y1="${H}" x2="${W - 115}" y2="${H - 48}"/>
            <line x1="${W}" y1="${H}" x2="${W - 88}" y2="${H - 92}"/>
            <line x1="${W}" y1="${H}" x2="${W - 38}" y2="${H - 126}"/>
            <path d="M ${W - 58} ${H} Q ${W - 48} ${H - 22} ${W - 72} ${H - 30} Q ${W - 46} ${H - 46} ${W - 48} ${H - 70} Q ${W - 20} ${H - 70} ${W} ${H - 84}"/>
        </g>
    `;

    // Velvet Crimson & Gold Fairy Lights (matching /bs update & /giveaway)
    const evalQ = (p0, p1, p2, t) => ({
        x: (1 - t) * (1 - t) * p0.x + 2 * (1 - t) * t * p1.x + t * t * p2.x,
        y: (1 - t) * (1 - t) * p0.y + 2 * (1 - t) * t * p1.y + t * t * p2.y
    });
    const flArcs = [
        [{ x: 0, y: 7 }, { x: 102, y: 34 }, { x: 205, y: 9 }],
        [{ x: 205, y: 9 }, { x: 307, y: 34 }, { x: 410, y: 7 }],
        [{ x: 410, y: 7 }, { x: 512, y: 34 }, { x: 615, y: 9 }],
        [{ x: 615, y: 9 }, { x: 717, y: 34 }, { x: 820, y: 7 }]
    ];
    const flBulbs = [];
    flArcs.forEach((arc, ai) => {
        const ts = ai % 2 === 0 ? [0.18, 0.48, 0.78] : [0.22, 0.52, 0.82];
        ts.forEach(t => flBulbs.push(evalQ(arc[0], arc[1], arc[2], t)));
    });
    const fairyLightsSvg = `
        <path d="M 0,7 Q 102,34 205,9 Q 307,34 410,7 Q 512,34 615,9 Q 717,34 820,7" fill="none" stroke="#5C4622" stroke-width="1.2"/>
        ${flBulbs.map(pt => `
            <circle cx="${pt.x.toFixed(1)}" cy="${(pt.y + 5).toFixed(1)}" r="10" fill="url(#xmasBulbGlow)" opacity="0.72"/>
            <path d="M ${pt.x.toFixed(1)},${(pt.y + 1).toFixed(1)} C ${(pt.x + 3.6).toFixed(1)},${(pt.y + 3.8).toFixed(1)} ${(pt.x + 2.8).toFixed(1)},${(pt.y + 9.5).toFixed(1)} ${pt.x.toFixed(1)},${(pt.y + 10.5).toFixed(1)} C ${(pt.x - 2.8).toFixed(1)},${(pt.y + 9.5).toFixed(1)} ${(pt.x - 3.6).toFixed(1)},${(pt.y + 3.8).toFixed(1)} ${pt.x.toFixed(1)},${(pt.y + 1).toFixed(1)} Z" fill="#FEF08A"/>
        `).join('')}
    `;
    const bokehDots = [
        [68, 74, 4, 0.06, '#FFFFFF'], [190, 56, 6, 0.07, '#FDE047'], [330, 82, 3, 0.06, '#FFFFFF'],
        [455, 62, 5, 0.07, '#FDE047'], [540, 88, 7, 0.05, '#FFFFFF'], [768, 76, 5, 0.07, '#FDE047'],
        [784, 150, 4, 0.06, '#FFFFFF'], [528, 285, 6, 0.05, '#FFFFFF'], [774, 315, 5, 0.07, '#FDE047'],
        [155, 396, 4, 0.06, '#FFFFFF'], [385, 408, 6, 0.07, '#FDE047'], [595, 404, 4, 0.06, '#FFFFFF']
    ].map(([dx, dy, dr, op, col]) => `<circle cx="${dx}" cy="${dy}" r="${dr}" fill="${col}" opacity="${op}"/>`).join('');

    // Clean geometric holly cluster on top-right rim of the donut ring
    const ringHollySvg = `
        <g transform="translate(${cx + 58},${cy - 86}) rotate(22)">
            <ellipse cx="10" cy="4" rx="11" ry="5" fill="#15803D" stroke="#22C55E" stroke-width="0.7"/>
            <ellipse cx="-2" cy="11" rx="10" ry="4.5" transform="rotate(-48 -2 11)" fill="#166534" stroke="#22C55E" stroke-width="0.7"/>
            <circle cx="4" cy="7" r="3" fill="#EF4444"/>
            <circle cx="9" cy="10" r="2.6" fill="#DC2626"/>
            <circle cx="2" cy="12" r="2.5" fill="#EF4444"/>
        </g>
    `;

    const xmasBgSvg = `
        <rect x="0" y="0" width="${W}" height="${H}" fill="url(#xmasVelvetBg)"/>
        ${bokehDots}
        ${fairyLightsSvg}
    `;

    const bgSvg = xmas
        ? xmasBgSvg
        : `<rect x="0" y="0" width="${W}" height="${H}" fill="#14161B"/>
           <rect x="0" y="0" width="${W}" height="170" fill="url(#topGlow)"/>
           <rect x="0" y="0" width="${W}" height="3.5" fill="${accent}"/>
           ${cornerWebsSvg}`;

    const outerBorderColor = xmas ? '#C8A24A' : '#262A34';
    const xmasArcStroke = isFulfilled
        ? 'url(#xmasDisbursedGrad)'
        : (isApproved ? '#38BDF8' : (isCancelled ? '#EF4444' : 'url(#xmasPendingGrad)'));
    const xmasHeroCol = isFulfilled
        ? '#4ADE80'
        : (isApproved ? '#38BDF8' : (isCancelled ? '#EF4444' : '#FDE68A'));
    const arcStroke = xmas ? xmasArcStroke : accent;
    const effectiveHeroColor = xmas ? xmasHeroCol : heroColor;
    const trackStroke = xmas ? '#2B1D22' : '#475569';
    const arcFilter = 'url(#arcGlow)';
    const donutSubColor = xmas ? '#D6B4B8' : '#8B949E';
    const pillFill = xmas ? 'rgba(18, 8, 12, 0.72)' : '#1B1F28';
    const pillStroke = xmas ? 'rgba(200, 162, 74, 0.25)' : '#2E3544';
    const footerBrand = xmas ? 'Holiday Vault' : 'Spider-Verse Vault';

    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>
        <clipPath id="cardClip">
            <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="20"/>
        </clipPath>
        <clipPath id="avatarClip">
            <circle cx="50" cy="50" r="22"/>
        </clipPath>
        <linearGradient id="xmasVelvetBg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#320911"/>
            <stop offset="55%" stop-color="#1C060B"/>
            <stop offset="100%" stop-color="#120508"/>
        </linearGradient>
        <radialGradient id="xmasBulbGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="#F59E0B" stop-opacity="0.75"/>
            <stop offset="100%" stop-color="#F59E0B" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="xmasPendingGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#F59E0B"/>
            <stop offset="100%" stop-color="#FDE68A"/>
        </linearGradient>
        <linearGradient id="xmasDisbursedGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#22C55E"/>
            <stop offset="100%" stop-color="#4ADE80"/>
        </linearGradient>
        <radialGradient id="topGlow" cx="50%" cy="0%" r="70%">
            <stop offset="0%" stop-color="${accent}" stop-opacity="0.14"/>
            <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
        </radialGradient>
        <filter id="arcGlow" x="-25%" y="-25%" width="150%" height="150%">
            <feDropShadow dx="0" dy="0" stdDeviation="4" flood-color="${accent}" flood-opacity="0.5"/>
        </filter>
    </defs>

    <g clip-path="url(#cardClip)">
        ${bgSvg}

        <!-- Left Column: Header -->
        ${avatarSvg}
        <circle cx="50" cy="50" r="22" fill="none" stroke="${xmas ? '#D4AF37' : '#2E3440'}" stroke-width="1.5"/>
        <text x="84" y="57" font-family="Inter, sans-serif">
            <tspan fill="#F3F4F6" font-size="22" font-weight="700">${escXml(namePart)}</tspan>
            <tspan fill="#8B949E" font-size="18" font-weight="500">  ${escXml(reqTag)}</tspan>
        </text>
        <rect x="${pillX}" y="37" width="${pillW}" height="26" rx="13" fill="${pillBg}" stroke="${pillBorder}" stroke-width="1"/>
        <text x="${pillX + pillW / 2}" y="54" text-anchor="middle" fill="${accent}" font-family="Inter, sans-serif" font-size="12" font-weight="700">${escXml(statusLabel)}</text>

        <!-- Hero Amount Block -->
        <text x="28" y="106" fill="${xmas ? '#D6B4B8' : '#8B949E'}" font-family="Inter, sans-serif" font-size="12" font-weight="700" letter-spacing="1.4">VAULT WITHDRAWAL</text>
        <text x="28" y="154" fill="${effectiveHeroColor}" font-family="JetBrains Mono, monospace" font-size="${heroSize}" font-weight="800">${escXml(heroAmtStr)}</text>

        <!-- 3-Step Horizontal Status Timeline -->
        <line x1="${n1}" y1="${ny}" x2="${n2}" y2="${ny}" stroke="${line12Color}" stroke-width="2"/>
        <line x1="${n2}" y1="${ny}" x2="${n3}" y2="${ny}" stroke="${line23Color}" stroke-width="2"/>
        <circle cx="${n1}" cy="${ny}" r="${nr}" fill="${n1Fill}" stroke="${n1Stroke}" stroke-width="2"/>
        ${n1Icon}
        <text x="${n1}" y="${ny + 28}" text-anchor="middle" fill="${l1Color}" font-family="Inter, sans-serif" font-size="12" font-weight="600">Requested</text>

        <circle cx="${n2}" cy="${ny}" r="${nr}" fill="${n2Fill}" stroke="${n2Stroke}" stroke-width="2"/>
        ${n2Icon}
        <text x="${n2}" y="${ny + 28}" text-anchor="middle" fill="${l2Color}" font-family="Inter, sans-serif" font-size="12" font-weight="600">${escXml(step2Label)}</text>

        <circle cx="${n3}" cy="${ny}" r="${nr}" fill="${n3Fill}" stroke="${n3Stroke}" stroke-width="2"/>
        ${n3Icon}
        <text x="${n3}" y="${ny + 28}" text-anchor="middle" fill="${l3Color}" font-family="Inter, sans-serif" font-size="12" font-weight="600">Disbursed</text>

        <!-- 3-Tile Horizontal Balance Strip -->
        ${tilesSvg}

        <!-- Footer -->
        <text x="28" y="426" fill="#6E7681" font-family="Inter, sans-serif" font-size="12.5" font-weight="500">
            ${escXml(footerLeft)} • F.R.I.D.A.Y. • ${footerBrand}
        </text>

        <!-- Right Column: Vault Drain Donut Gauge -->
        ${(xmas && isFulfilled) ? `<circle cx="${cx}" cy="${cy}" r="${r + 12}" fill="none" stroke="#C8A24A" stroke-width="1" opacity="0.65"/>` : ''}
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${trackStroke}" stroke-width="18"/>
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${arcStroke}" stroke-width="18"
            stroke-dasharray="${dashLen.toFixed(2)} ${circ.toFixed(2)}"
            stroke-linecap="round"
            transform="rotate(-90 ${cx} ${cy})"
            filter="${arcFilter}"/>
        ${xmas ? ringHollySvg : ''}

        <text x="${cx}" y="${cy + 6}" text-anchor="middle" fill="#FFFFFF" font-family="JetBrains Mono, monospace" font-size="34" font-weight="800">${escXml(pctCenterStr)}</text>
        <text x="${cx}" y="${cy + 28}" text-anchor="middle" fill="${donutSubColor}" font-family="Inter, sans-serif" font-size="12" font-weight="700" letter-spacing="1.5">${centerSubLabel}</text>

        <!-- Remaining / Overdraft Pill -->
        <rect x="${legStartX}" y="338" width="${legW}" height="30" rx="15" fill="${pillFill}" stroke="${isOverdraft ? 'rgba(239, 68, 68, 0.45)' : pillStroke}" stroke-width="1"/>
        <circle cx="${legStartX + 16}" cy="353" r="4.5" fill="${legDotColor}"/>
        <text x="${legStartX + 28}" y="357.5" fill="${legTextColor}" font-family="Inter, sans-serif" font-size="13" font-weight="600">${escXml(legText)}</text>
    </g>

    <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="20" fill="none" stroke="${outerBorderColor}" stroke-width="1.5"/>
</svg>`;
}

async function renderVaultWithdrawalCard(req) {
    const tornId = req.tornId || req.tornUserId;
    const avatarUrl = req.authorIcon || (tornId ? `https://profileimages.torn.com/${tornId}` : null);
    const avatarDataUri = await fetchAvatarDataUri(avatarUrl, 2500);
    const svg = buildVaultWithdrawalSvg(req, avatarDataUri);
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
    renderVaultWithdrawalCard
};
