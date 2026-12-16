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
    return String(str ?? '').replace(/[&<>"']/g, (c) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&apos;'
    }[c]));
}

function stripEmojis(str) {
    return String(str ?? '')
        .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{200D}]/gu, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function approxTextWidth(text, fontSize, mono = false) {
    return String(text || '').length * fontSize * (mono ? 0.62 : 0.54);
}

function formatCompactMoney(n) {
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

function formatDuration(sec) {
    const s = Math.max(0, Math.floor(Number(sec || 0)));
    if (s <= 0) return '0s';
    const d = Math.floor(s / 86400);
    const h = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    if (d > 0) return `${d}d ${h}h`;
    if (h > 0) return `${h}h ${m}m`;
    if (m > 0) return `${m}m ${rem}s`;
    return `${rem}s`;
}

async function fetchAvatarBase64(url, fallbackInitial = 'F') {
    const initial = (stripEmojis(fallbackInitial || 'F')[0] || 'F').toUpperCase();
    if (!url) return { dataUri: null, initial };
    try {
        const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
        if (!res.ok) return { dataUri: null, initial };
        const ct = res.headers.get('content-type') || 'image/png';
        if (!ct.startsWith('image/')) return { dataUri: null, initial };
        const buf = Buffer.from(await res.arrayBuffer());
        if (!buf.length) return { dataUri: null, initial };
        return { dataUri: `data:${ct.split(';')[0]};base64,${buf.toString('base64')}`, initial };
    } catch (_) {
        return { dataUri: null, initial };
    }
}

function drawAvatar({ x = 28, y = 26, size = 44, avatar, accent = '#38BDF8', clipId = 'fceAvatarClip' }) {
    const r = size / 2;
    const cx = x + r;
    const cy = y + r;
    const dataUri = avatar?.dataUri || null;
    const initial = avatar?.initial || 'F';
    const inner = dataUri
        ? `<image href="${dataUri}" x="${x}" y="${y}" width="${size}" height="${size}" clip-path="url(#${clipId})" preserveAspectRatio="xMidYMid slice"/>`
        : `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#1E222B"/><text x="${cx}" y="${cy + Math.round(size * 0.16)}" text-anchor="middle" fill="${accent}" font-family="Inter, sans-serif" font-size="${Math.round(size * 0.42)}" font-weight="700">${escXml(initial)}</text>`;
    return {
        clipDef: `<clipPath id="${clipId}"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath>`,
        svg: `${inner}<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#2E3440" stroke-width="1.5"/>`
    };
}

function drawPill({ x, y, text, color = '#E5E7EB', bg = '#1E222B', border = '#303643', fontSize = 12, height = 26, mono = false, align = 'left', minWidth = 56, dotColor = null }) {
    const clean = stripEmojis(text);
    const padX = dotColor ? 30 : 22;
    const w = Math.max(minWidth, Math.round(approxTextWidth(clean, fontSize, mono) + padX));
    const px = align === 'right' ? (x - w) : (align === 'center' ? (x - w / 2) : x);
    const rx = Math.round(height / 2);
    const font = mono ? 'JetBrains Mono, monospace' : 'Inter, sans-serif';
    const dotSvg = dotColor ? `<circle cx="${px + 13}" cy="${y + height / 2}" r="4" fill="${dotColor}"/>` : '';
    const textX = dotColor ? (px + 22) : (px + w / 2);
    const anchor = dotColor ? 'start' : 'middle';
    const svg = `
        <rect x="${px}" y="${y}" width="${w}" height="${height}" rx="${rx}" fill="${bg}" stroke="${border}" stroke-width="1"/>
        ${dotSvg}
        <text x="${textX}" y="${y + Math.round(height * 0.66)}" text-anchor="${anchor}" fill="${color}" font-family="${font}" font-size="${fontSize}" font-weight="700">${escXml(clean)}</text>
    `;
    return { svg, width: w, x: px };
}

function drawKpiTile({ x, y, w, h = 76, label, value, valueColor = '#F3F4F6', sub = '', subColor = '#8B949E', labelColor = '#8B949E', borderColor = '#2A303D' }) {
    const valStr = stripEmojis(value);
    const fSize = valStr.length >= 13 ? 13.5 : (valStr.length >= 11 ? 15 : 17.5);
    const subSvg = sub
        ? `<text x="${x + 12}" y="${y + h - 12}" fill="${subColor}" font-family="Inter, sans-serif" font-size="11.5" font-weight="500">${escXml(stripEmojis(sub))}</text>`
        : '';
    return `
        <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="#1B1F28" stroke="${borderColor}" stroke-width="1"/>
        <text x="${x + 12}" y="${y + 23}" fill="${labelColor}" font-family="Inter, sans-serif" font-size="11" font-weight="700" letter-spacing="0.8">${escXml(stripEmojis(label))}</text>
        <text x="${x + 12}" y="${y + (sub ? 48 : 53)}" fill="${valueColor}" font-family="JetBrains Mono, monospace" font-size="${fSize}" font-weight="700">${escXml(valStr)}</text>
        ${subSvg}
    `;
}

function drawDonutRing({ cx, cy, r = 92, stroke = 18, pct = 0, color = '#38BDF8', trackColor = '#475569', centerTop = '', centerBottom = '', centerColor = '#FFFFFF', glow = true, filterId = 'fceDonutGlow' }) {
    const clamped = Math.min(100, Math.max(0, Number(pct || 0)));
    const circ = 2 * Math.PI * r;
    const dash = (clamped / 100) * circ;
    const topStr = stripEmojis(centerTop);
    const topSize = topStr.length >= 8 ? 24 : 30;
    const filterAttr = glow ? `filter="url(#${filterId})"` : '';
    const filterDef = glow
        ? `<filter id="${filterId}" x="-25%" y="-25%" width="150%" height="150%"><feDropShadow dx="0" dy="0" stdDeviation="4" flood-color="${color}" flood-opacity="0.5"/></filter>`
        : '';
    return {
        defs: filterDef,
        svg: `
            <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${trackColor}" stroke-width="${stroke}"/>
            ${clamped > 0 ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-dasharray="${dash.toFixed(2)} ${circ.toFixed(2)}" stroke-linecap="round" transform="rotate(-90 ${cx} ${cy})" ${filterAttr}/>` : ''}
            ${topStr ? `<text x="${cx}" y="${cy + 4}" text-anchor="middle" fill="${centerColor}" font-family="JetBrains Mono, monospace" font-size="${topSize}" font-weight="800">${escXml(topStr)}</text>` : ''}
            ${centerBottom ? `<text x="${cx}" y="${cy + 26}" text-anchor="middle" fill="#8B949E" font-family="Inter, sans-serif" font-size="12" font-weight="700" letter-spacing="1.4">${escXml(stripEmojis(centerBottom))}</text>` : ''}
        `
    };
}

function drawProgressBar({ x, y, w, h = 12, pct = 0, color = '#22C55E', trackColor = '#1E222B', glow = true }) {
    const clamped = Math.min(100, Math.max(0, Number(pct || 0)));
    const fillW = clamped > 0 ? Math.max(h, Math.round((clamped / 100) * w)) : 0;
    const rx = Math.round(h / 2);
    return `
        <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${trackColor}" stroke="#2A303D" stroke-width="1"/>
        ${fillW > 0 ? `<rect x="${x}" y="${y}" width="${fillW}" height="${h}" rx="${rx}" fill="${color}"${glow ? ` fill-opacity="0.92"` : ''}/>` : ''}
    `;
}

function drawVectorIcon(name, { x = 0, y = 0, size = 16, color = '#38BDF8' } = {}) {
    const s = size / 24;
    const t = `translate(${x}, ${y}) scale(${s.toFixed(4)})`;
    const strokeAttrs = `fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"`;
    switch (name) {
        case 'check':
            return `<g transform="${t}"><polyline points="20 6 9 17 4 12" ${strokeAttrs}/></g>`;
        case 'x':
            return `<g transform="${t}"><line x1="18" y1="6" x2="6" y2="18" ${strokeAttrs}/><line x1="6" y1="6" x2="18" y2="18" ${strokeAttrs}/></g>`;
        case 'bolt':
            return `<g transform="${t}"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" fill="${color}" stroke="${color}" stroke-width="1.5" stroke-linejoin="round"/></g>`;
        case 'shield':
            return `<g transform="${t}"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" ${strokeAttrs}/></g>`;
        case 'clock':
            return `<g transform="${t}"><circle cx="12" cy="12" r="9" ${strokeAttrs}/><polyline points="12 7 12 12 15 14" ${strokeAttrs}/></g>`;
        case 'flame':
            return `<g transform="${t}"><path d="M12 2c1.5 3.5 5 5.5 5 10a5 5 0 1 1-10 0c0-2.5 1.3-4.5 2.5-6 0 2 1.2 3 2.5 3 0-2.5 0-4.5 0-7z" ${strokeAttrs}/></g>`;
        case 'skull':
            return `<g transform="${t}"><circle cx="12" cy="10" r="7" ${strokeAttrs}/><circle cx="9.5" cy="10" r="1.2" fill="${color}"/><circle cx="14.5" cy="10" r="1.2" fill="${color}"/><path d="M9 17v3h6v-3" ${strokeAttrs}/></g>`;
        case 'plane':
            return `<g transform="${t}"><path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z" fill="${color}"/></g>`;
        case 'coins':
            return `<g transform="${t}"><circle cx="9" cy="12" r="6" ${strokeAttrs}/><path d="M15 6a6 6 0 0 1 0 12" ${strokeAttrs}/></g>`;
        case 'trophy':
            return `<g transform="${t}"><path d="M6 9H4a2 2 0 0 1-2-2V5h4M18 9h2a2 2 0 0 0 2-2V5h-4M6 4h12v6a6 6 0 0 1-12 0V4zM12 16v4M8 20h8" ${strokeAttrs}/></g>`;
        default:
            return `<g transform="${t}"><circle cx="12" cy="12" r="5" fill="${color}"/></g>`;
    }
}

function buildCardShell({ width = 820, height = 455, accentColor = '#38BDF8', cornerWeb = true, defs = '', body = '' }) {
    const W = width;
    const H = height;
    const webSvg = cornerWeb ? `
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
    ` : '';

    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>
        <clipPath id="fceCardClip">
            <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="20"/>
        </clipPath>
        <radialGradient id="fceTopGlow" cx="50%" cy="0%" r="70%">
            <stop offset="0%" stop-color="${accentColor}" stop-opacity="0.14"/>
            <stop offset="100%" stop-color="${accentColor}" stop-opacity="0"/>
        </radialGradient>
        ${defs}
    </defs>
    <g clip-path="url(#fceCardClip)">
        <rect x="0" y="0" width="${W}" height="${H}" fill="#14161B"/>
        <rect x="0" y="0" width="${W}" height="180" fill="url(#fceTopGlow)"/>
        <rect x="0" y="0" width="${W}" height="3.5" fill="${accentColor}"/>
        ${webSvg}
        ${body}
    </g>
    <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="20" fill="none" stroke="#262A34" stroke-width="1.5"/>
</svg>`;
}

function renderCardToPng(svgOrFn, { width = 820, height = 455, scale = 2 } = {}) {
    const svg = typeof svgOrFn === 'function' ? svgOrFn({ width, height }) : svgOrFn;
    const resvg = new Resvg(svg, {
        fitTo: { mode: 'width', value: Math.round(width * scale) },
        font: {
            fontFiles: FONT_FILES,
            loadSystemFonts: false,
            defaultFontFamily: 'Inter'
        }
    });
    return resvg.render().asPng();
}

async function sendCardReply(interaction, bufferOrFn, filename, fallbackEmbed, extraOptions = {}) {
    const { isEdit = false, content = '', components = undefined, ephemeral = undefined } = extraOptions;
    let payload;
    try {
        const buf = typeof bufferOrFn === 'function' ? await bufferOrFn() : bufferOrFn;
        payload = {
            content: content || '',
            embeds: [],
            files: [{ attachment: buf, name: filename }]
        };
    } catch (err) {
        console.warn(`[FridayCardEngine] PNG render failed for ${filename}, falling back to embed:`, err.message);
        payload = {
            content: content || '',
            embeds: fallbackEmbed ? [fallbackEmbed] : []
        };
    }
    if (isEdit) payload.attachments = [];
    if (components !== undefined) payload.components = components;
    if (ephemeral !== undefined) payload.ephemeral = ephemeral;

    if (interaction.deferred || interaction.replied) {
        return await interaction.editReply(payload);
    }
    return await interaction.reply(payload);
}

function isChristmasThemeActive() {
    if (process.env.FRIDAY_CHRISTMAS_THEME === 'true') return true;
    if (process.env.FRIDAY_CHRISTMAS_THEME === 'false') return false;
    return new Date().getUTCMonth() === 11;
}

module.exports = {
    isChristmasThemeActive,
    escXml,
    stripEmojis,
    approxTextWidth,
    formatCompactMoney,
    formatDuration,
    fetchAvatarBase64,
    drawAvatar,
    drawPill,
    drawKpiTile,
    drawDonutRing,
    drawProgressBar,
    drawVectorIcon,
    buildCardShell,
    renderCardToPng,
    sendCardReply
};
