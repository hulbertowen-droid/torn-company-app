'use strict';

const fce = require('./friday-card-engine');

async function renderEnergyCard({
    playerName,
    playerId,
    avatarUrl,
    energy,
    nerve,
    happy,
    life,
    cooldowns,
    status,
    travel
}) {
    const eCur = Number(energy?.current || 0);
    const eMax = Math.max(1, Number(energy?.maximum || 100));
    const isFull = eCur >= eMax;
    const isStacked = eCur > eMax;
    const accent = isFull ? '#22C55E' : '#38BDF8';
    const avatar = await fce.fetchAvatarBase64(avatarUrl, playerName || 'F');
    const av = fce.drawAvatar({ x: 28, y: 26, size: 44, avatar, accent, clipId: 'nrgAvClip' });

    const stRaw = fce.stripEmojis(status?.state || 'Okay').toUpperCase();
    let stColor = '#22C55E', stBg = 'rgba(34,197,94,0.14)', stBorder = 'rgba(34,197,94,0.45)';
    if (travel?.isTraveling || stRaw.includes('TRAVEL') || stRaw.includes('ABROAD')) {
        stColor = '#38BDF8'; stBg = 'rgba(56,189,248,0.14)'; stBorder = 'rgba(56,189,248,0.45)';
    } else if (stRaw.includes('HOSP')) {
        stColor = '#EF4444'; stBg = 'rgba(239,68,68,0.14)'; stBorder = 'rgba(239,68,68,0.45)';
    } else if (stRaw.includes('JAIL')) {
        stColor = '#F59E0B'; stBg = 'rgba(245,158,11,0.14)'; stBorder = 'rgba(245,158,11,0.45)';
    }
    const statusPill = fce.drawPill({ x: 792, y: 35, text: stRaw || 'OKAY', color: stColor, bg: stBg, border: stBorder, align: 'right' });

    const bars = [
        { label: 'ENERGY', cur: eCur, max: eMax, color: isStacked ? '#38BDF8' : '#22C55E', fulltime: energy?.fulltime || 0, stacked: isStacked },
        { label: 'NERVE', cur: Number(nerve?.current || 0), max: Math.max(1, Number(nerve?.maximum || 1)), color: '#F59E0B', fulltime: nerve?.fulltime || 0, stacked: false },
        { label: 'HAPPY', cur: Number(happy?.current || 0), max: Math.max(1, Number(happy?.maximum || 1)), color: '#38BDF8', fulltime: happy?.fulltime || 0, stacked: Number(happy?.current || 0) > Number(happy?.maximum || 1) },
        { label: 'LIFE', cur: Number(life?.current || 0), max: Math.max(1, Number(life?.maximum || 1)), color: '#EF4444', fulltime: life?.fulltime || 0, stacked: false }
    ];

    const barsSvg = bars.map((b, i) => {
        const y = 104 + i * 76;
        const pct = b.max > 0 ? Math.min(100, (b.cur / b.max) * 100) : 0;
        const subText = b.stacked
            ? 'OVERCAP STACKED'
            : (b.cur >= b.max ? 'Full' : (b.fulltime > 0 ? `Full in ${fce.formatDuration(b.fulltime)}` : `${Math.round(pct)}%`));
        const subColor = b.stacked ? '#38BDF8' : (b.cur >= b.max ? '#22C55E' : '#8B949E');
        const stackedPill = (b.label === 'ENERGY' && b.stacked)
            ? fce.drawPill({ x: 112, y: y - 16, text: 'STACKED', color: '#F59E0B', bg: 'rgba(245,158,11,0.14)', border: 'rgba(245,158,11,0.45)', fontSize: 10.5, height: 20 }).svg
            : '';
        return `
            <text x="28" y="${y}" fill="${b.color}" font-family="Inter, sans-serif" font-size="13" font-weight="800" letter-spacing="1">${b.label}</text>
            ${stackedPill}
            <text x="495" y="${y}" text-anchor="end" fill="#F3F4F6" font-family="JetBrains Mono, monospace" font-size="19" font-weight="700">${fce.escXml(b.cur.toLocaleString('en-US'))} <tspan fill="#6E7681" font-size="14">/ ${fce.escXml(b.max.toLocaleString('en-US'))}</tspan></text>
            ${fce.drawProgressBar({ x: 28, y: y + 10, w: 467, h: 12, pct, color: b.color })}
            <text x="28" y="${y + 39}" fill="${subColor}" font-family="Inter, sans-serif" font-size="11.5" font-weight="600">${fce.escXml(subText)}</text>
        `;
    }).join('');

    const cdDrug = Number(cooldowns?.drug || 0);
    const cdMed = Number(cooldowns?.medical || 0);
    const cdBoost = Number(cooldowns?.booster || 0);
    const cdItems = [
        { label: 'DRUG COOLDOWN', sec: cdDrug, maxSec: 28800, icon: 'bolt', activeColor: '#F59E0B' },
        { label: 'MEDICAL COOLDOWN', sec: cdMed, maxSec: 21600, icon: 'shield', activeColor: cdMed > 14400 ? '#EF4444' : '#38BDF8' },
        { label: 'BOOSTER COOLDOWN', sec: cdBoost, maxSec: 86400, icon: 'flame', activeColor: '#A855F7' }
    ];

    const cdSvg = cdItems.map((c, i) => {
        const cy = 122 + i * 94;
        const ready = c.sec <= 0;
        const valText = ready ? 'READY' : fce.formatDuration(c.sec);
        const valColor = ready ? '#22C55E' : c.activeColor;
        const pct = ready ? 0 : Math.min(100, (c.sec / c.maxSec) * 100);
        return `
            <rect x="520" y="${cy}" width="272" height="80" rx="12" fill="#1B1F28" stroke="#2A303D" stroke-width="1"/>
            ${fce.drawVectorIcon(c.icon, { x: 534, y: cy + 16, size: 16, color: valColor })}
            <text x="558" y="${cy + 29}" fill="#8B949E" font-family="Inter, sans-serif" font-size="11" font-weight="700" letter-spacing="0.8">${c.label}</text>
            <text x="534" y="${cy + 56}" fill="${valColor}" font-family="JetBrains Mono, monospace" font-size="20" font-weight="800">${fce.escXml(valText)}</text>
            ${fce.drawProgressBar({ x: 534, y: cy + 65, w: 244, h: 5, pct, color: valColor })}
        `;
    }).join('');

    const locText = travel?.isTraveling
        ? `Flying to ${fce.stripEmojis(travel.destination)} (${travel.timeLeftMinutes || 0}m left)`
        : `In ${fce.stripEmojis(travel?.destination || 'Torn')}`;

    const body = `
        ${av.svg}
        <text x="84" y="56" font-family="Inter, sans-serif">
            <tspan fill="#F3F4F6" font-size="22" font-weight="700">${fce.escXml(fce.stripEmojis(playerName || 'Member').slice(0, 16))}</tspan>
            <tspan fill="#8B949E" font-size="18" font-weight="500"> [${fce.escXml(playerId)}]</tspan>
        </text>
        ${statusPill.svg}
        ${barsSvg}
        <text x="520" y="106" fill="#8B949E" font-family="Inter, sans-serif" font-size="12" font-weight="700" letter-spacing="1.4">COOLDOWNS</text>
        ${cdSvg}
        <text x="28" y="430" fill="#6E7681" font-family="Inter, sans-serif" font-size="12" font-weight="500">
            F.R.I.D.A.Y. • Live Telemetry • ${fce.escXml(locText)}
        </text>
    `;

    const svg = fce.buildCardShell({ width: 820, height: 455, accentColor: accent, defs: av.clipDef, body });
    return fce.renderCardToPng(svg, { width: 820, height: 455, scale: 2 });
}

async function renderMeritsCard({ playerName, playerId, avatarUrl, meritsObj }) {
    const accent = '#A855F7';
    const avatar = await fce.fetchAvatarBase64(avatarUrl, playerName || 'F');
    const av = fce.drawAvatar({ x: 28, y: 26, size: 44, avatar, accent, clipId: 'mrtAvClip' });

    const entries = Object.entries(meritsObj || {})
        .map(([k, v]) => [fce.stripEmojis(k), Number(v || 0)])
        .filter(([, v]) => v > 0)
        .sort((a, b) => b[1] - a[1]);

    const totalSpent = entries.reduce((s, [, v]) => s + v, 0);
    const maxedCount = entries.filter(([, v]) => v >= 10).length;
    const top12 = entries.slice(0, 12);

    const pillTop = fce.drawPill({ x: 28, y: 178, text: `Perks: ${entries.length}`, color: '#E5E7EB', bg: '#1E222B', border: '#303643' });
    const pillMax = fce.drawPill({ x: 28 + pillTop.width + 8, y: 178, text: `Maxed: ${maxedCount}`, color: '#22C55E', bg: 'rgba(34,197,94,0.14)', border: 'rgba(34,197,94,0.4)' });

    const top12Pct = top12.length > 0 ? Math.min(100, (top12.reduce((s, [, v]) => s + Math.min(10, v), 0) / (top12.length * 10)) * 100) : 0;
    const ring = fce.drawDonutRing({
        cx: 165, cy: 318, r: 64, stroke: 13, pct: top12Pct, color: accent, trackColor: '#262A34',
        centerTop: `${Math.round(top12Pct)}%`, centerBottom: 'TOP 12', filterId: 'mrtRingGlow'
    });

    const gridSvg = top12.length === 0
        ? `<text x="578" y="235" text-anchor="middle" fill="#8B949E" font-family="Inter, sans-serif" font-size="15">No merit upgrades allocated yet.</text>`
        : top12.map(([name, val], idx) => {
            const col = idx % 2;
            const row = Math.floor(idx / 2);
            const x = 365 + col * 218;
            const y = 96 + row * 54;
            const shortName = name.length > 18 ? name.slice(0, 17) + '…' : name;
            const capped = Math.min(10, Math.max(0, val));
            const pips = Array.from({ length: 10 }, (_, pi) => {
                const px = x + 10 + pi * 15;
                const fill = pi < capped ? (capped === 10 ? '#22C55E' : '#A855F7') : '#262A34';
                return `<rect x="${px}" y="${y + 28}" width="11" height="7" rx="2" fill="${fill}"/>`;
            }).join('');
            return `
                <rect x="${x}" y="${y}" width="206" height="44" rx="8" fill="#1B1F28" stroke="#2A303D" stroke-width="1"/>
                <text x="${x + 10}" y="${y + 18}" fill="#E5E7EB" font-family="Inter, sans-serif" font-size="12" font-weight="600">${fce.escXml(shortName)}</text>
                <text x="${x + 196}" y="${y + 18}" text-anchor="end" fill="#A855F7" font-family="JetBrains Mono, monospace" font-size="12" font-weight="700">${val}/10</text>
                ${pips}
            `;
        }).join('');

    const headerPill = fce.drawPill({ x: 792, y: 35, text: 'MERIT PROFILE', color: accent, bg: 'rgba(168,85,247,0.14)', border: 'rgba(168,85,247,0.45)', align: 'right' });

    const body = `
        ${av.svg}
        <text x="84" y="56" font-family="Inter, sans-serif">
            <tspan fill="#F3F4F6" font-size="22" font-weight="700">${fce.escXml(fce.stripEmojis(playerName || 'Member').slice(0, 16))}</tspan>
            <tspan fill="#8B949E" font-size="18" font-weight="500"> [${fce.escXml(playerId)}]</tspan>
        </text>
        ${headerPill.svg}
        <text x="28" y="106" fill="#8B949E" font-family="Inter, sans-serif" font-size="12" font-weight="700" letter-spacing="1.4">MERITS SPENT</text>
        <text x="28" y="156" fill="#FFFFFF" font-family="JetBrains Mono, monospace" font-size="46" font-weight="800">${totalSpent}</text>
        ${pillTop.svg}
        ${pillMax.svg}
        ${ring.svg}
        <text x="365" y="78" fill="#8B949E" font-family="Inter, sans-serif" font-size="12" font-weight="700" letter-spacing="1.4">TOP ALLOCATED PERKS</text>
        ${gridSvg}
        <text x="28" y="430" fill="#6E7681" font-family="Inter, sans-serif" font-size="12" font-weight="500">F.R.I.D.A.Y. • Spider-Verse Sentinel</text>
    `;

    const svg = fce.buildCardShell({ width: 820, height: 455, accentColor: accent, defs: av.clipDef + ring.defs, body });
    return fce.renderCardToPng(svg, { width: 820, height: 455, scale: 2 });
}

async function renderDonatorCard({ playerName, playerId, avatarUrl, isSubscriber, isDonator, daysLeft }) {
    const active = Boolean(isSubscriber || isDonator || Number(daysLeft || 0) > 0);
    const lowWarn = active && Number(daysLeft || 0) > 0 && Number(daysLeft) <= 3;
    const accent = !active ? '#EF4444' : (lowWarn ? '#F59E0B' : (isSubscriber ? '#F59E0B' : '#22C55E'));
    const avatar = await fce.fetchAvatarBase64(avatarUrl, playerName || 'F');
    const av = fce.drawAvatar({ x: 28, y: 28, size: 50, avatar, accent, clipId: 'donAvClip' });

    const pillText = isSubscriber ? 'SUBSCRIBER' : (isDonator ? 'DONATOR' : 'NONE');
    const pill = fce.drawPill({
        x: 28, y: 102, text: pillText,
        color: accent,
        bg: active ? 'rgba(245,158,11,0.14)' : 'rgba(239,68,68,0.14)',
        border: active ? 'rgba(245,158,11,0.45)' : 'rgba(239,68,68,0.45)'
    });

    const dNum = Math.max(0, Number(daysLeft || 0));
    const heroLine = !active
        ? 'No Active Donator Status'
        : (dNum > 0 ? `${dNum} Day${dNum === 1 ? '' : 's'} Remaining` : 'Active Donator Status');
    const pct = !active ? 0 : (dNum > 0 ? Math.min(100, (dNum / 30) * 100) : 100);
    const centerVal = !active ? '0d' : (dNum > 0 ? `${dNum}d` : 'ON');

    const ring = fce.drawDonutRing({
        cx: 685, cy: 130, r: 74, stroke: 14, pct, color: accent, trackColor: '#262A34',
        centerTop: centerVal, centerBottom: 'CYCLE', filterId: 'donRingGlow'
    });

    const body = `
        ${av.svg}
        <text x="92" y="61" font-family="Inter, sans-serif">
            <tspan fill="#F3F4F6" font-size="24" font-weight="700">${fce.escXml(fce.stripEmojis(playerName || 'Member').slice(0, 16))}</tspan>
            <tspan fill="#8B949E" font-size="18" font-weight="500"> [${fce.escXml(playerId)}]</tspan>
        </text>
        ${pill.svg}
        <text x="28" y="176" fill="${active ? '#FFFFFF' : '#F87171'}" font-family="Inter, sans-serif" font-size="30" font-weight="800">${fce.escXml(heroLine)}</text>
        ${ring.svg}
        <text x="28" y="232" fill="#6E7681" font-family="Inter, sans-serif" font-size="12" font-weight="500">F.R.I.D.A.Y. • Spider-Verse Sentinel</text>
    `;

    const svg = fce.buildCardShell({ width: 820, height: 260, accentColor: accent, defs: av.clipDef + ring.defs, body });
    return fce.renderCardToPng(svg, { width: 820, height: 260, scale: 2 });
}

async function renderWarCard({
    mode = 'active', // 'active' | 'upcoming' | 'peacetime'
    ourName = 'Our Faction',
    enemyName = 'Enemy Faction',
    ourScore = 0,
    enemyScore = 0,
    targetScore = 0,
    elapsedText = '',
    topHitters = [],
    onlineUs = 0,
    onlineEnemy = 0,
    inHosp = 0,
    flying = 0
}) {
    if (mode === 'peacetime') {
        const pill = fce.drawPill({ x: 28, y: 34, text: 'PEACETIME STANDBY', color: '#38BDF8', bg: 'rgba(56,189,248,0.14)', border: 'rgba(56,189,248,0.45)' });
        const body = `
            ${pill.svg}
            <text x="28" y="112" fill="#FFFFFF" font-family="Inter, sans-serif" font-size="32" font-weight="800">No Active Ranked War</text>
            <text x="28" y="146" fill="#8B949E" font-family="Inter, sans-serif" font-size="15" font-weight="500">${fce.escXml(fce.stripEmojis(ourName))} — Live scores, tug-of-war bars, and top hitters appear when a war begins.</text>
            <text x="28" y="196" fill="#6E7681" font-family="Inter, sans-serif" font-size="12" font-weight="500">F.R.I.D.A.Y. • Spider-Verse Warboard</text>
        `;
        const svg = fce.buildCardShell({ width: 820, height: 220, accentColor: '#38BDF8', body });
        return fce.renderCardToPng(svg, { width: 820, height: 220, scale: 2 });
    }

    const lead = ourScore - enemyScore;
    const isLeading = lead > 0;
    const isTied = lead === 0;
    const accent = mode === 'upcoming' ? '#F59E0B' : (isLeading ? '#22C55E' : (isTied ? '#F59E0B' : '#EF4444'));

    const badge = fce.drawPill({ x: 28, y: 26, text: 'RANKED WAR', color: '#E5E7EB', bg: '#1E222B', border: '#303643' });
    const statusText = mode === 'upcoming'
        ? `UPCOMING`
        : (isLeading ? `LEADING BY +${lead.toLocaleString('en-US')}` : (isTied ? 'TIED MATCH' : `TRAILING BY -${Math.abs(lead).toLocaleString('en-US')}`));
    const statusPill = fce.drawPill({
        x: 28 + badge.width + 8, y: 26, text: statusText,
        color: accent,
        bg: accent === '#22C55E' ? 'rgba(34,197,94,0.14)' : (accent === '#EF4444' ? 'rgba(239,68,68,0.14)' : 'rgba(245,158,11,0.14)'),
        border: accent === '#22C55E' ? 'rgba(34,197,94,0.45)' : (accent === '#EF4444' ? 'rgba(239,68,68,0.45)' : 'rgba(245,158,11,0.45)')
    });

    const rightMeta = `${targetScore > 0 ? `TARGET: ${targetScore.toLocaleString('en-US')}` : 'LIVE WAR'}${elapsedText ? `  •  ${elapsedText}` : ''}`;

    const cleanOur = fce.stripEmojis(ourName).slice(0, 22);
    const cleanEnemy = fce.stripEmojis(enemyName).slice(0, 22);
    const totalSum = Math.max(1, ourScore + enemyScore);
    const ourPct = (ourScore + enemyScore) > 0 ? (ourScore / totalSum) * 100 : 50;
    const enemyPct = 100 - ourPct;

    const barX = 28, barY = 178, barW = 764, barH = 16;
    const ourBarW = Math.max(8, Math.round((ourPct / 100) * barW));
    const winPct = targetScore > 0 ? Math.min(100, (Math.max(ourScore, enemyScore) / targetScore) * 100).toFixed(1) : '0.0';

    const medalColors = ['#F59E0B', '#9CA3AF', '#D97706'];
    const hittersSvg = topHitters.length === 0
        ? `<text x="28" y="310" fill="#6E7681" font-family="Inter, sans-serif" font-size="13">No war hits recorded yet.</text>`
        : topHitters.slice(0, 3).map((m, idx) => {
            const ry = 278 + idx * 44;
            const mc = medalColors[idx] || '#6E7681';
            const hName = fce.stripEmojis(m.name || `Player #${m.id}`).slice(0, 18);
            const respStr = m.score > 0 ? `${Math.round(m.score).toLocaleString('en-US')} resp` : `${m.assists || 0} ast`;
            return `
                <rect x="28" y="${ry}" width="442" height="36" rx="8" fill="#1B1F28" stroke="#2A303D" stroke-width="1"/>
                <circle cx="46" cy="${ry + 18}" r="10" fill="${mc}22" stroke="${mc}" stroke-width="1.2"/>
                <text x="46" y="${ry + 22}" text-anchor="middle" fill="${mc}" font-family="JetBrains Mono, monospace" font-size="11" font-weight="800">#${idx + 1}</text>
                <text x="66" y="${ry + 22}" fill="#F3F4F6" font-family="Inter, sans-serif" font-size="13.5" font-weight="700">${fce.escXml(hName)}</text>
                <text x="360" y="${ry + 22}" text-anchor="end" fill="#22C55E" font-family="JetBrains Mono, monospace" font-size="13" font-weight="700">${Number(m.attacks || 0).toLocaleString('en-US')} hits</text>
                <text x="458" y="${ry + 22}" text-anchor="end" fill="#8B949E" font-family="JetBrains Mono, monospace" font-size="12" font-weight="500">${fce.escXml(respStr)}</text>
            `;
        }).join('');

    const kpis = [
        fce.drawKpiTile({ x: 495, y: 278, w: 142, h: 60, label: 'ONLINE US', value: String(onlineUs), valueColor: '#22C55E' }),
        fce.drawKpiTile({ x: 650, y: 278, w: 142, h: 60, label: 'ONLINE ENEMY', value: String(onlineEnemy), valueColor: '#EF4444' }),
        fce.drawKpiTile({ x: 495, y: 348, w: 142, h: 60, label: 'IN HOSP', value: String(inHosp), valueColor: '#F59E0B' }),
        fce.drawKpiTile({ x: 650, y: 348, w: 142, h: 60, label: 'FLYING', value: String(flying), valueColor: '#38BDF8' })
    ].join('');

    const body = `
        ${badge.svg}
        ${statusPill.svg}
        <text x="792" y="44" text-anchor="end" fill="#8B949E" font-family="JetBrains Mono, monospace" font-size="12" font-weight="700">${fce.escXml(rightMeta)}</text>

        <!-- Hero Matchup -->
        <text x="28" y="96" fill="#22C55E" font-family="Inter, sans-serif" font-size="19" font-weight="700">${fce.escXml(cleanOur)}</text>
        <text x="28" y="144" fill="#FFFFFF" font-family="JetBrains Mono, monospace" font-size="40" font-weight="800">${ourScore.toLocaleString('en-US')}</text>

        <text x="410" y="128" text-anchor="middle" fill="#6E7681" font-family="Inter, sans-serif" font-size="15" font-weight="800" letter-spacing="2">VS</text>

        <text x="792" y="96" text-anchor="end" fill="#EF4444" font-family="Inter, sans-serif" font-size="19" font-weight="700">${fce.escXml(cleanEnemy)}</text>
        <text x="792" y="144" text-anchor="end" fill="#FFFFFF" font-family="JetBrains Mono, monospace" font-size="40" font-weight="800">${enemyScore.toLocaleString('en-US')}</text>

        <!-- Tug-of-War Bar -->
        <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="8" fill="#EF4444"/>
        <rect x="${barX}" y="${barY}" width="${ourBarW}" height="${barH}" rx="8" fill="#22C55E"/>
        <rect x="${barX + ourBarW - 1.5}" y="${barY - 2}" width="3" height="${barH + 4}" rx="1.5" fill="#FFFFFF"/>
        <text x="28" y="216" fill="#22C55E" font-family="JetBrains Mono, monospace" font-size="12" font-weight="700">${ourPct.toFixed(1)}%</text>
        <text x="410" y="216" text-anchor="middle" fill="#8B949E" font-family="Inter, sans-serif" font-size="12" font-weight="600">${targetScore > 0 ? `${winPct}% to win target` : 'Live Ranked War'}</text>
        <text x="792" y="216" text-anchor="end" fill="#EF4444" font-family="JetBrains Mono, monospace" font-size="12" font-weight="700">${enemyPct.toFixed(1)}%</text>

        <!-- Bottom 2-Column Split -->
        <text x="28" y="262" fill="#8B949E" font-family="Inter, sans-serif" font-size="12" font-weight="700" letter-spacing="1.4">TOP WAR HITTERS</text>
        ${hittersSvg}
        <text x="495" y="262" fill="#8B949E" font-family="Inter, sans-serif" font-size="12" font-weight="700" letter-spacing="1.4">FACTION TELEMETRY</text>
        ${kpis}

        <text x="28" y="434" fill="#6E7681" font-family="Inter, sans-serif" font-size="12" font-weight="500">F.R.I.D.A.Y. • Spider-Verse Warboard • Updated just now</text>
    `;

    const svg = fce.buildCardShell({ width: 820, height: 455, accentColor: accent, body });
    return fce.renderCardToPng(svg, { width: 820, height: 455, scale: 2 });
}

async function renderChainCard({
    factionName = 'Faction',
    current = 0,
    max = 10,
    timeout = 0,
    cooldown = 0,
    modifier = '1.00',
    alertsOn = true,
    watchers = null
}) {
    const tiers = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000];
    const nextMilestone = tiers.find((t) => t > current) || max || 100000;
    const prevMilestone = [...tiers].reverse().find((t) => t <= current) || 0;

    let statusText = 'IDLE';
    let accent = '#38BDF8';
    if (cooldown > 0) {
        statusText = 'COOLDOWN';
        accent = '#38BDF8';
    } else if (current > 0) {
        if (timeout <= 60) { statusText = 'DANGER'; accent = '#EF4444'; }
        else if (timeout <= 120) { statusText = 'WARNING'; accent = '#F59E0B'; }
        else { statusText = 'ACTIVE'; accent = '#22C55E'; }
    }

    const statusPill = fce.drawPill({
        x: 485, y: 28, text: statusText, align: 'right',
        color: accent,
        bg: accent === '#22C55E' ? 'rgba(34,197,94,0.14)' : (accent === '#EF4444' ? 'rgba(239,68,68,0.14)' : (accent === '#F59E0B' ? 'rgba(245,158,11,0.14)' : 'rgba(56,189,248,0.14)')),
        border: accent === '#22C55E' ? 'rgba(34,197,94,0.45)' : (accent === '#EF4444' ? 'rgba(239,68,68,0.45)' : (accent === '#F59E0B' ? 'rgba(245,158,11,0.45)' : 'rgba(56,189,248,0.45)'))
    });

    const span = Math.max(1, nextMilestone - prevMilestone);
    const milestonePct = current > 0 ? Math.min(100, Math.max(4, ((current - prevMilestone) / span) * 100)) : 0;
    const hitsToBonus = Math.max(0, nextMilestone - current);

    const kpi1 = fce.drawKpiTile({ x: 28, y: 236, w: 145, h: 76, label: 'MULTIPLIER', value: `${modifier}x`, valueColor: '#F3F4F6' });
    const kpi2 = fce.drawKpiTile({ x: 185, y: 236, w: 145, h: 76, label: 'NEXT BONUS', value: `${hitsToBonus.toLocaleString('en-US')} hits`, valueColor: accent });
    const kpi3 = fce.drawKpiTile({
        x: 342, y: 236, w: 143, h: 76,
        label: Array.isArray(watchers) ? 'FIGHTERS' : 'ALERTS',
        value: Array.isArray(watchers) ? `${watchers.length} ready` : (alertsOn ? 'ON' : 'OFF'),
        valueColor: alertsOn ? '#22C55E' : '#8B949E'
    });

    let watcherSvg = '';
    if (Array.isArray(watchers) && watchers.length > 0) {
        let wx = 28;
        const wy = 332;
        for (const w of watchers.slice(0, 4)) {
            const p = fce.drawPill({ x: wx, y: wy, text: w.name, color: '#E5E7EB', bg: '#1B1F28', border: '#2A303D', dotColor: w.online ? '#22C55E' : '#F59E0B', fontSize: 11.5, height: 24 });
            if (wx + p.width > 485) break;
            watcherSvg += p.svg;
            wx += p.width + 6;
        }
    }

    const ringPct = cooldown > 0 ? Math.min(100, (cooldown / 1800) * 100) : (current > 0 ? Math.min(100, (timeout / 300) * 100) : 0);
    const fmtMMSS = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    const centerTop = cooldown > 0 ? fce.formatDuration(cooldown) : (current > 0 ? fmtMMSS(timeout) : '0:00');
    const centerBot = cooldown > 0 ? 'COOLDOWN' : (current > 0 ? 'UNTIL DROP' : 'STANDBY');

    const ring = fce.drawDonutRing({
        cx: 655, cy: 215, r: 96, stroke: 18, pct: ringPct, color: accent, trackColor: '#262A34',
        centerTop, centerBottom: centerBot, filterId: 'chnRingGlow'
    });

    const body = `
        <text x="28" y="46" fill="#8B949E" font-family="Inter, sans-serif" font-size="12" font-weight="700" letter-spacing="1.4">CHAIN SENTINEL • ${fce.escXml(fce.stripEmojis(factionName).toUpperCase().slice(0, 18))}</text>
        ${statusPill.svg}

        <text x="28" y="148" font-family="JetBrains Mono, monospace">
            <tspan fill="#FFFFFF" font-size="56" font-weight="800">${current.toLocaleString('en-US')}</tspan>
            <tspan fill="#8B949E" font-size="26" font-weight="600"> / ${nextMilestone.toLocaleString('en-US')}</tspan>
        </text>

        ${fce.drawProgressBar({ x: 28, y: 184, w: 457, h: 10, pct: milestonePct, color: accent })}
        <text x="28" y="212" fill="#8B949E" font-family="Inter, sans-serif" font-size="12" font-weight="500">Progress to ${nextMilestone.toLocaleString('en-US')} bonus hit</text>

        ${kpi1}${kpi2}${kpi3}
        ${watcherSvg}
        ${ring.svg}
        <text x="28" y="430" fill="#6E7681" font-family="Inter, sans-serif" font-size="12" font-weight="500">F.R.I.D.A.Y. • Spider-Verse Chain Sentinel</text>
    `;

    const svg = fce.buildCardShell({ width: 820, height: 455, accentColor: accent, defs: ring.defs, body });
    return fce.renderCardToPng(svg, { width: 820, height: 455, scale: 2 });
}

async function renderDossierCard({
    mode = 'profile', // 'profile' | 'spy'
    playerName = 'Player',
    playerId = '',
    avatarUrl = null,
    level = 0,
    age = 0,
    rank = 'Unknown',
    factionName = 'Factionless',
    factionPosition = '',
    statusState = 'Okay',
    statusDesc = 'In Torn',
    lastActionRel = 'Unknown',
    lastActionStatus = 'Offline',
    revivable = null,
    awards = 0,
    life = null,
    spyStats = null, // { str, def, spd, dex, total, sourceLabel, ageText }
    summaryRows = []
}) {
    const stUp = fce.stripEmojis(statusState || 'Okay').toUpperCase();
    let stColor = '#22C55E', stBg = 'rgba(34,197,94,0.14)', stBorder = 'rgba(34,197,94,0.45)';
    if (stUp.includes('HOSP')) { stColor = '#EF4444'; stBg = 'rgba(239,68,68,0.14)'; stBorder = 'rgba(239,68,68,0.45)'; }
    else if (stUp.includes('TRAVEL') || stUp.includes('ABROAD')) { stColor = '#38BDF8'; stBg = 'rgba(56,189,248,0.14)'; stBorder = 'rgba(56,189,248,0.45)'; }
    else if (stUp.includes('JAIL')) { stColor = '#F59E0B'; stBg = 'rgba(245,158,11,0.14)'; stBorder = 'rgba(245,158,11,0.45)'; }
    else if (stUp.includes('FALLEN')) { stColor = '#9CA3AF'; stBg = 'rgba(156,163,175,0.14)'; stBorder = 'rgba(156,163,175,0.4)'; }

    const accent = mode === 'spy' ? '#A855F7' : '#38BDF8';
    const avatar = await fce.fetchAvatarBase64(avatarUrl, playerName || 'P');
    const av = fce.drawAvatar({ x: 28, y: 26, size: 50, avatar, accent, clipId: 'dosAvClip' });
    const statusPill = fce.drawPill({ x: 425, y: 36, text: stUp || 'OKAY', color: stColor, bg: stBg, border: stBorder, align: 'right' });

    const subLine = `Level ${level || '—'} • ${fce.stripEmojis(factionName || 'Factionless').slice(0, 18)} • ${fce.stripEmojis(lastActionRel)}`;

    // 2x2 KPI Grid (x: 28..425, width 397 -> 2 cols of 192 with 13px gap)
    const lifeVal = life ? `${Number(life.current || 0).toLocaleString()} / ${Number(life.maximum || 0).toLocaleString()}` : (revivable === 1 ? 'Revivable' : (revivable === 0 ? 'No Revives' : '—'));
    const lifeSub = life ? `${Math.round((life.current / Math.max(1, life.maximum)) * 100)}% HP` : `Awards: ${awards || 0}`;
    const kpi1 = fce.drawKpiTile({ x: 28, y: 152, w: 192, h: 96, label: life ? 'LIFE' : 'REVIVES', value: lifeVal, valueColor: life ? '#EF4444' : (revivable === 1 ? '#22C55E' : '#F3F4F6'), sub: lifeSub });
    const kpi2 = fce.drawKpiTile({ x: 233, y: 152, w: 192, h: 96, label: 'AGE / RANK', value: `${Number(age || 0).toLocaleString()}d`, valueColor: '#F3F4F6', sub: fce.stripEmojis(rank).slice(0, 22) });
    const kpi3 = fce.drawKpiTile({ x: 28, y: 262, w: 192, h: 96, label: 'FACTION', value: fce.stripEmojis(factionName || 'None').slice(0, 14), valueColor: '#38BDF8', sub: fce.stripEmojis(factionPosition || 'Member').slice(0, 22) });
    const kpi4 = fce.drawKpiTile({ x: 233, y: 262, w: 192, h: 96, label: 'STATUS DETAIL', value: fce.stripEmojis(lastActionStatus || stUp), valueColor: stColor, sub: fce.stripEmojis(statusDesc).slice(0, 24) });

    let rightSvg = '';
    if (spyStats && spyStats.total > 0) {
        const s = Number(spyStats.str || 0), d = Number(spyStats.def || 0), sp = Number(spyStats.spd || 0), dx = Number(spyStats.dex || 0), tot = Number(spyStats.total || 0);
        const pct = (v) => (tot > 0 ? ((v / tot) * 100).toFixed(1) + '%' : '0.0%');
        const cx = 620, cy = 248, R = 108;
        const toRad = (deg) => (deg * Math.PI) / 180;
        const pt = (deg, rad) => [cx + rad * Math.cos(toRad(deg)), cy + rad * Math.sin(toRad(deg))];
        const spokeAngles = [0, 45, 90, 135, 180, 225, 270, 315];
        const spokes = spokeAngles.map((deg) => {
            const isC = deg % 90 === 0;
            const [x2, y2] = pt(deg, isC ? R * 1.05 : R * 1.01);
            return `<line x1="${cx}" y1="${cy}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${isC ? '#4B5563' : '#333B4A'}" stroke-width="${isC ? '1.5' : '1.1'}"/>`;
        }).join('');
        const rings = [0.25, 0.5, 0.75, 1.0].map((frac, idx) => {
            const rr = R * frac, rc = rr * 0.84;
            let pathD = '';
            for (let i = 0; i < 8; i++) {
                const a1 = spokeAngles[i], a2 = spokeAngles[(i + 1) % 8];
                const [x1, y1] = pt(a1, rr), [qx, qy] = pt(a1 + 22.5, rc), [x2, y2] = pt(a2, rr);
                if (i === 0) pathD += `M ${x1.toFixed(1)} ${y1.toFixed(1)} `;
                pathD += `Q ${qx.toFixed(1)} ${qy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)} `;
            }
            return `<path d="${pathD}Z" fill="none" stroke="${idx >= 2 ? '#3E4656' : '#2B313E'}" stroke-width="1.1"/>`;
        }).join('');
        const maxS = Math.max(s, d, sp, dx, 0);
        const norm = (v) => (maxS > 0 ? Math.max(0.14, v / maxS) : 0.14) * 0.92 * R;
        const pts = [
            { color: '#EF4444', xy: pt(270, norm(s)) },
            { color: '#3B82F6', xy: pt(0, norm(d)) },
            { color: '#F59E0B', xy: pt(90, norm(sp)) },
            { color: '#22C55E', xy: pt(180, norm(dx)) }
        ];
        const polyAttr = pts.map((p) => `${p.xy[0].toFixed(1)},${p.xy[1].toFixed(1)}`).join(' ');
        const nodes = pts.map((p) => `<circle cx="${p.xy[0].toFixed(1)}" cy="${p.xy[1].toFixed(1)}" r="5" fill="${p.color}" stroke="#14161B" stroke-width="1.5"/>`).join('');
        const freshPill = fce.drawPill({ x: 792, y: 36, text: fce.stripEmojis(spyStats.sourceLabel || 'SPY EST.'), color: accent, bg: 'rgba(168,85,247,0.14)', border: 'rgba(168,85,247,0.45)', align: 'right', fontSize: 11 });

        rightSvg = `
            ${freshPill.svg}
            <text x="620" y="92" text-anchor="middle" fill="#8B949E" font-family="Inter, sans-serif" font-size="11" font-weight="700" letter-spacing="1.2">EST. BATTLE STATS</text>
            <text x="620" y="120" text-anchor="middle" fill="#FFFFFF" font-family="JetBrains Mono, monospace" font-size="24" font-weight="800">${fce.escXml(tot.toLocaleString('en-US'))}</text>
            ${spokes}${rings}
            <polygon points="${polyAttr}" fill="rgba(56,189,248,0.22)" stroke="#38BDF8" stroke-width="2.2" stroke-linejoin="round"/>
            ${nodes}
            <text x="${cx}" y="${cy - R - 10}" text-anchor="middle" fill="#EF4444" font-family="Inter, sans-serif" font-size="12" font-weight="700">STR ${pct(s)}</text>
            <text x="${cx + R + 10}" y="${cy + 4}" text-anchor="start" fill="#3B82F6" font-family="Inter, sans-serif" font-size="12" font-weight="700">DEF ${pct(d)}</text>
            <text x="${cx}" y="${cy + R + 22}" text-anchor="middle" fill="#F59E0B" font-family="Inter, sans-serif" font-size="12" font-weight="700">SPD ${pct(sp)}</text>
            <text x="${cx - R - 10}" y="${cy + 4}" text-anchor="end" fill="#22C55E" font-family="Inter, sans-serif" font-size="12" font-weight="700">DEX ${pct(dx)}</text>
        `;
    } else {
        const rows = summaryRows.length > 0 ? summaryRows : [
            { label: 'AWARDS', value: String(awards || 0), color: '#F59E0B' },
            { label: 'REVIVABLE', value: revivable === 1 ? 'Enabled' : (revivable === 0 ? 'Disabled' : 'Unknown'), color: revivable === 1 ? '#22C55E' : '#8B949E' },
            { label: 'LAST ACTION', value: fce.stripEmojis(lastActionRel), color: '#38BDF8' },
            { label: 'SPY RECORD', value: 'None on file', color: '#6E7681' }
        ];
        const rowsSvg = rows.slice(0, 4).map((r, i) => {
            const ry = 132 + i * 62;
            return `
                <rect x="448" y="${ry}" width="344" height="50" rx="10" fill="#1B1F28" stroke="#2A303D" stroke-width="1"/>
                <text x="462" y="${ry + 30}" fill="#8B949E" font-family="Inter, sans-serif" font-size="12" font-weight="700" letter-spacing="0.8">${fce.escXml(r.label)}</text>
                <text x="778" y="${ry + 30}" text-anchor="end" fill="${r.color || '#F3F4F6'}" font-family="JetBrains Mono, monospace" font-size="15" font-weight="700">${fce.escXml(fce.stripEmojis(r.value).slice(0, 22))}</text>
            `;
        }).join('');
        rightSvg = `
            <text x="448" y="114" fill="#8B949E" font-family="Inter, sans-serif" font-size="12" font-weight="700" letter-spacing="1.4">ACTIVITY &amp; COMBAT SUMMARY</text>
            ${rowsSvg}
        `;
    }

    const body = `
        ${av.svg}
        <text x="90" y="57" font-family="Inter, sans-serif">
            <tspan fill="#F3F4F6" font-size="22" font-weight="700">${fce.escXml(fce.stripEmojis(playerName).slice(0, 15))}</tspan>
            <tspan fill="#8B949E" font-size="17" font-weight="500"> [${fce.escXml(playerId)}]</tspan>
        </text>
        ${statusPill.svg}
        <text x="28" y="114" fill="#9CA3AF" font-family="Inter, sans-serif" font-size="13.5" font-weight="500">${fce.escXml(subLine)}</text>
        ${kpi1}${kpi2}${kpi3}${kpi4}
        ${rightSvg}
        <text x="28" y="430" fill="#6E7681" font-family="Inter, sans-serif" font-size="12" font-weight="500">F.R.I.D.A.Y. • Spider-Verse Recon</text>
    `;

    const svg = fce.buildCardShell({ width: 820, height: 455, accentColor: accent, defs: av.clipDef, body });
    return fce.renderCardToPng(svg, { width: 820, height: 455, scale: 2 });
}

// ── 7. VAULT BALANCE & LEADERBOARD CARD (/balance) ───────────────────────────
async function renderVaultBalanceCard(opts) {
    const {
        factionName = 'Faction',
        mode = 'member', // 'member' | 'leaderboard'
        playerName = 'Member',
        playerId = '',
        avatarUrl = '',
        moneyBalance = 0,
        pointsBalance = 0,
        totalTreasury = 0,
        topBalances = [],
        note = ''
    } = opts;

    if (mode === 'member') {
        const isNeg = moneyBalance < 0;
        const accent = isNeg ? '#EF4444' : '#22C55E';
        const avData = await fce.fetchAvatarBase64(avatarUrl, playerName);
        const av = fce.drawAvatar({ x: 28, y: 30, size: 48, avatar: avData, accent });
        const statusText = isNeg ? 'OVERDRAWN' : (moneyBalance === 0 ? 'ZERO BALANCE' : 'IN STANDING');
        const pill = fce.drawPill({ x: 792, y: 38, align: 'right', text: statusText, color: accent, bg: isNeg ? 'rgba(239,68,68,0.14)' : 'rgba(34,197,94,0.14)', border: isNeg ? 'rgba(239,68,68,0.4)' : 'rgba(34,197,94,0.4)' });

        const sign = moneyBalance < 0 ? '-' : '';
        const absMoney = Math.abs(Math.round(moneyBalance));
        const moneyStr = `${sign}$${absMoney.toLocaleString('en-US')}`;
        const heroSize = moneyStr.length > 13 ? 34 : (moneyStr.length > 10 ? 38 : 44);

        const kpi1 = fce.drawKpiTile({ x: 28, y: 224, w: 178, h: 86, label: 'POINTS BALANCE', value: `${Number(pointsBalance || 0).toLocaleString('en-US')} pts`, sub: 'Vault Points', valueColor: '#38BDF8' });
        const kpi2 = fce.drawKpiTile({ x: 218, y: 224, w: 186, h: 86, label: 'FACTION LIQUID', value: fce.formatCompactMoney(totalTreasury), sub: fce.stripEmojis(factionName).slice(0, 18), valueColor: '#A855F7' });

        const topRows = topBalances.slice(0, 5).map((d, idx) => {
            const ry = 136 + idx * 50;
            const dName = fce.stripEmojis(d.name || 'Unknown').slice(0, 16);
            const isSelf = String(d.id) === String(playerId);
            const rowBg = isSelf ? 'rgba(56,189,248,0.10)' : '#1B1F27';
            const rowBorder = isSelf ? 'rgba(56,189,248,0.35)' : '#262A34';
            return `
                <rect x="434" y="${ry}" width="358" height="40" rx="8" fill="${rowBg}" stroke="${rowBorder}" stroke-width="1"/>
                <text x="450" y="${ry + 25}" fill="#8B949E" font-family="JetBrains Mono, monospace" font-size="13" font-weight="700">#${idx + 1}</text>
                <text x="484" y="${ry + 25}" fill="#F3F4F6" font-family="Inter, sans-serif" font-size="14" font-weight="600">${fce.escXml(dName)}</text>
                <text x="776" y="${ry + 25}" text-anchor="end" fill="#22C55E" font-family="JetBrains Mono, monospace" font-size="14" font-weight="700">${fce.escXml(fce.formatCompactMoney(d.money))}</text>
            `;
        }).join('');

        const body = `
            ${av.svg}
            <text x="90" y="54" font-family="Inter, sans-serif">
                <tspan fill="#F3F4F6" font-size="22" font-weight="700">${fce.escXml(fce.stripEmojis(playerName).slice(0, 16))}</tspan>
                <tspan fill="#8B949E" font-size="17" font-weight="500"> [${fce.escXml(playerId)}]</tspan>
            </text>
            <text x="90" y="75" fill="#9CA3AF" font-family="Inter, sans-serif" font-size="13" font-weight="500">${fce.escXml(fce.stripEmojis(factionName).slice(0, 32))}</text>
            ${pill.svg}

            <text x="28" y="132" fill="#8B949E" font-family="Inter, sans-serif" font-size="12" font-weight="700" letter-spacing="1.4">AVAILABLE VAULT BALANCE</text>
            <text x="28" y="184" fill="${accent}" font-family="JetBrains Mono, monospace" font-size="${heroSize}" font-weight="700">${fce.escXml(moneyStr)}</text>

            ${kpi1}${kpi2}

            <rect x="28" y="330" width="376" height="62" rx="10" fill="#1B1F27" stroke="#262A34" stroke-width="1"/>
            <text x="44" y="354" fill="#8B949E" font-family="Inter, sans-serif" font-size="11.5" font-weight="700" letter-spacing="1.1">VAULT NOTE</text>
            <text x="44" y="376" fill="#C9D1D9" font-family="Inter, sans-serif" font-size="12.5" font-weight="500">${fce.escXml(fce.stripEmojis(note || 'Use /withdraw to submit a faction payout request.').slice(0, 52))}</text>

            <text x="434" y="116" fill="#8B949E" font-family="Inter, sans-serif" font-size="12" font-weight="700" letter-spacing="1.4">TOP TREASURY DEPOSITORS</text>
            ${topRows || '<text x="434" y="160" fill="#8B949E" font-family="Inter, sans-serif" font-size="13">No depositor records available.</text>'}

            <text x="28" y="430" fill="#6E7681" font-family="Inter, sans-serif" font-size="12" font-weight="500">F.R.I.D.A.Y. • Faction Treasury Vault</text>
        `;

        const svg = fce.buildCardShell({ width: 820, height: 455, accentColor: accent, defs: av.clipDef, body });
        return fce.renderCardToPng(svg, { width: 820, height: 455, scale: 2 });
    }

    // Leaderboard mode
    const accent = '#38BDF8';
    const pill = fce.drawPill({ x: 792, y: 36, align: 'right', text: 'VAULT LEADERBOARD', color: '#38BDF8', bg: 'rgba(56,189,248,0.14)', border: 'rgba(56,189,248,0.4)' });
    const heroStr = `$${Math.round(totalTreasury).toLocaleString('en-US')}`;
    const heroSize = heroStr.length > 14 ? 32 : 38;

    const kpi1 = fce.drawKpiTile({ x: 28, y: 232, w: 344, h: 86, label: 'TRACKED DEPOSITORS', value: `${topBalances.length}`, sub: 'Top 10 liquid balances', valueColor: '#22C55E' });

    const rows = topBalances.slice(0, 7).map((d, idx) => {
        const ry = 104 + idx * 44;
        const dName = fce.stripEmojis(d.name || 'Unknown').slice(0, 17);
        const rankCol = idx === 0 ? '#F59E0B' : (idx === 1 ? '#C9D1D9' : (idx === 2 ? '#D97706' : '#8B949E'));
        return `
            <rect x="404" y="${ry}" width="388" height="36" rx="8" fill="#1B1F27" stroke="#262A34" stroke-width="1"/>
            <text x="420" y="${ry + 23}" fill="${rankCol}" font-family="JetBrains Mono, monospace" font-size="13" font-weight="700">#${idx + 1}</text>
            <text x="456" y="${ry + 23}" fill="#F3F4F6" font-family="Inter, sans-serif" font-size="13.5" font-weight="600">${fce.escXml(dName)}</text>
            <text x="776" y="${ry + 23}" text-anchor="end" fill="#22C55E" font-family="JetBrains Mono, monospace" font-size="13.5" font-weight="700">${fce.escXml('$' + Math.round(d.money).toLocaleString('en-US'))}</text>
        `;
    }).join('');

    const body = `
        <text x="28" y="54" fill="#F3F4F6" font-family="Inter, sans-serif" font-size="24" font-weight="700">${fce.escXml(fce.stripEmojis(factionName).slice(0, 26))} Treasury</text>
        <text x="28" y="76" fill="#9CA3AF" font-family="Inter, sans-serif" font-size="13.5" font-weight="500">Live Faction Vault Balances</text>
        ${pill.svg}

        <text x="28" y="138" fill="#8B949E" font-family="Inter, sans-serif" font-size="12" font-weight="700" letter-spacing="1.4">TOP 10 LIQUID TOTAL</text>
        <text x="28" y="186" fill="#FFFFFF" font-family="JetBrains Mono, monospace" font-size="${heroSize}" font-weight="700">${fce.escXml(heroStr)}</text>

        ${kpi1}

        <rect x="28" y="334" width="344" height="58" rx="10" fill="#1B1F27" stroke="#262A34" stroke-width="1"/>
        <text x="44" y="368" fill="#C9D1D9" font-family="Inter, sans-serif" font-size="12.5" font-weight="500">${fce.escXml(fce.stripEmojis(note || 'Run /balance member:<name> for individual lookup.').slice(0, 48))}</text>

        <text x="404" y="88" fill="#8B949E" font-family="Inter, sans-serif" font-size="12" font-weight="700" letter-spacing="1.4">TOP BALANCES</text>
        ${rows || '<text x="404" y="130" fill="#8B949E" font-family="Inter, sans-serif" font-size="13">No member vault deposits recorded.</text>'}

        <text x="28" y="430" fill="#6E7681" font-family="Inter, sans-serif" font-size="12" font-weight="500">F.R.I.D.A.Y. • Faction Treasury Vault</text>
    `;

    const svg = fce.buildCardShell({ width: 820, height: 455, accentColor: accent, body });
    return fce.renderCardToPng(svg, { width: 820, height: 455, scale: 2 });
}

// ── 8. WAR PAYOUT CARD (/payout) ─────────────────────────────────────────────
async function renderPayoutCard(opts) {
    const {
        factionName = 'Faction',
        mode = 'summary', // 'member' | 'summary'
        memberName = '',
        memberId = '',
        avatarUrl = '',
        hits = 0,
        score = 0,
        cpm = 0,
        totalEarned = 0,
        totalFactionHits = 0,
        totalFactionPayout = 0,
        topHitters = []
    } = opts;

    if (mode === 'member') {
        const accent = '#22C55E';
        const avData = await fce.fetchAvatarBase64(avatarUrl, memberName);
        const av = fce.drawAvatar({ x: 28, y: 30, size: 48, avatar: avData, accent });
        const pill = fce.drawPill({ x: 792, y: 38, align: 'right', text: 'WAR PAYOUT', color: '#22C55E', bg: 'rgba(34,197,94,0.14)', border: 'rgba(34,197,94,0.4)' });
        const heroStr = `$${Math.round(totalEarned).toLocaleString('en-US')}`;
        const heroSize = heroStr.length > 13 ? 34 : 42;
        const sharePct = totalFactionHits > 0 ? ((hits / totalFactionHits) * 100).toFixed(1) : '0.0';

        const kpi1 = fce.drawKpiTile({ x: 28, y: 226, w: 178, h: 86, label: 'WAR HITS', value: `${hits.toLocaleString()}`, sub: `${sharePct}% of faction`, valueColor: '#38BDF8' });
        const kpi2 = fce.drawKpiTile({ x: 218, y: 226, w: 186, h: 86, label: 'RESPECT GAINED', value: `${Number(score || 0).toFixed(1)}`, sub: 'War score contribution', valueColor: '#F59E0B' });
        const kpi3 = fce.drawKpiTile({ x: 28, y: 324, w: 178, h: 80, label: 'RATE PER HIT', value: fce.formatCompactMoney(cpm), sub: 'Configured CPM', valueColor: '#22C55E' });
        const kpi4 = fce.drawKpiTile({ x: 218, y: 324, w: 186, h: 80, label: 'FACTION POOL', value: fce.formatCompactMoney(totalFactionPayout), sub: `${totalFactionHits} total hits`, valueColor: '#A855F7' });

        const rows = topHitters.slice(0, 6).map((m, idx) => {
            const ry = 132 + idx * 45;
            const isSelf = String(m.id) === String(memberId);
            const owed = m.hits * cpm;
            return `
                <rect x="434" y="${ry}" width="358" height="37" rx="8" fill="${isSelf ? 'rgba(34,197,94,0.12)' : '#1B1F27'}" stroke="${isSelf ? 'rgba(34,197,94,0.4)' : '#262A34'}" stroke-width="1"/>
                <text x="450" y="${ry + 24}" fill="#8B949E" font-family="JetBrains Mono, monospace" font-size="13" font-weight="700">#${idx + 1}</text>
                <text x="484" y="${ry + 24}" fill="#F3F4F6" font-family="Inter, sans-serif" font-size="13.5" font-weight="600">${fce.escXml(fce.stripEmojis(m.name).slice(0, 15))}</text>
                <text x="665" y="${ry + 24}" text-anchor="end" fill="#9CA3AF" font-family="JetBrains Mono, monospace" font-size="12.5">${m.hits} hits</text>
                <text x="776" y="${ry + 24}" text-anchor="end" fill="#22C55E" font-family="JetBrains Mono, monospace" font-size="13.5" font-weight="700">${fce.escXml(fce.formatCompactMoney(owed))}</text>
            `;
        }).join('');

        const body = `
            ${av.svg}
            <text x="90" y="54" font-family="Inter, sans-serif">
                <tspan fill="#F3F4F6" font-size="22" font-weight="700">${fce.escXml(fce.stripEmojis(memberName).slice(0, 16))}</tspan>
                <tspan fill="#8B949E" font-size="17" font-weight="500"> [${fce.escXml(memberId)}]</tspan>
            </text>
            <text x="90" y="75" fill="#9CA3AF" font-family="Inter, sans-serif" font-size="13" font-weight="500">${fce.escXml(fce.stripEmojis(factionName).slice(0, 32))} War Payout</text>
            ${pill.svg}

            <text x="28" y="132" fill="#8B949E" font-family="Inter, sans-serif" font-size="12" font-weight="700" letter-spacing="1.4">CALCULATED PAYOUT</text>
            <text x="28" y="184" fill="#22C55E" font-family="JetBrains Mono, monospace" font-size="${heroSize}" font-weight="700">${fce.escXml(heroStr)}</text>

            ${kpi1}${kpi2}${kpi3}${kpi4}

            <text x="434" y="114" fill="#8B949E" font-family="Inter, sans-serif" font-size="12" font-weight="700" letter-spacing="1.4">WAR PAYOUT LEADERBOARD</text>
            ${rows}

            <text x="28" y="432" fill="#6E7681" font-family="Inter, sans-serif" font-size="12" font-weight="500">F.R.I.D.A.Y. • War Treasury Payouts</text>
        `;

        const svg = fce.buildCardShell({ width: 820, height: 455, accentColor: accent, defs: av.clipDef, body });
        return fce.renderCardToPng(svg, { width: 820, height: 455, scale: 2 });
    }

    const accent = '#38BDF8';
    const pill = fce.drawPill({ x: 792, y: 36, align: 'right', text: 'WAR PAYOUTS', color: '#38BDF8', bg: 'rgba(56,189,248,0.14)', border: 'rgba(56,189,248,0.4)' });
    const heroStr = `$${Math.round(totalFactionPayout).toLocaleString('en-US')}`;
    const heroSize = heroStr.length > 14 ? 32 : 38;

    const kpi1 = fce.drawKpiTile({ x: 28, y: 224, w: 166, h: 86, label: 'TOTAL HITS', value: `${totalFactionHits.toLocaleString()}`, sub: `${topHitters.length} fighters`, valueColor: '#22C55E' });
    const kpi2 = fce.drawKpiTile({ x: 206, y: 224, w: 166, h: 86, label: 'RATE / HIT', value: fce.formatCompactMoney(cpm), sub: 'Configured CPM', valueColor: '#F59E0B' });

    const rows = topHitters.slice(0, 6).map((m, idx) => {
        const ry = 108 + idx * 48;
        const owed = m.hits * cpm;
        return `
            <rect x="404" y="${ry}" width="388" height="40" rx="8" fill="#1B1F27" stroke="#262A34" stroke-width="1"/>
            <text x="420" y="${ry + 25}" fill="#8B949E" font-family="JetBrains Mono, monospace" font-size="13" font-weight="700">#${idx + 1}</text>
            <text x="456" y="${ry + 25}" fill="#F3F4F6" font-family="Inter, sans-serif" font-size="14" font-weight="600">${fce.escXml(fce.stripEmojis(m.name).slice(0, 16))}</text>
            <text x="664" y="${ry + 25}" text-anchor="end" fill="#9CA3AF" font-family="JetBrains Mono, monospace" font-size="13">${m.hits} hits</text>
            <text x="776" y="${ry + 25}" text-anchor="end" fill="#22C55E" font-family="JetBrains Mono, monospace" font-size="14" font-weight="700">${fce.escXml(fce.formatCompactMoney(owed))}</text>
        `;
    }).join('');

    const body = `
        <text x="28" y="54" fill="#F3F4F6" font-family="Inter, sans-serif" font-size="24" font-weight="700">${fce.escXml(fce.stripEmojis(factionName).slice(0, 24))} War Treasury</text>
        <text x="28" y="76" fill="#9CA3AF" font-family="Inter, sans-serif" font-size="13.5" font-weight="500">Ranked War Hit Payout Summary</text>
        ${pill.svg}

        <text x="28" y="134" fill="#8B949E" font-family="Inter, sans-serif" font-size="12" font-weight="700" letter-spacing="1.4">TOTAL PAYOUT POOL</text>
        <text x="28" y="184" fill="#FFFFFF" font-family="JetBrains Mono, monospace" font-size="${heroSize}" font-weight="700">${fce.escXml(heroStr)}</text>

        ${kpi1}${kpi2}

        <rect x="28" y="328" width="344" height="64" rx="10" fill="#1B1F27" stroke="#262A34" stroke-width="1"/>
        <text x="44" y="352" fill="#8B949E" font-family="Inter, sans-serif" font-size="11.5" font-weight="700" letter-spacing="1">INDIVIDUAL LOOKUP</text>
        <text x="44" y="374" fill="#C9D1D9" font-family="Inter, sans-serif" font-size="12.5" font-weight="500">Run /payout member:&lt;name or ID&gt; for breakdown.</text>

        <text x="404" y="90" fill="#8B949E" font-family="Inter, sans-serif" font-size="12" font-weight="700" letter-spacing="1.4">TOP WAR EARNERS</text>
        ${rows || '<text x="404" y="136" fill="#8B949E" font-family="Inter, sans-serif" font-size="13">No war hit records found.</text>'}

        <text x="28" y="430" fill="#6E7681" font-family="Inter, sans-serif" font-size="12" font-weight="500">F.R.I.D.A.Y. • War Treasury Payouts</text>
    `;

    const svg = fce.buildCardShell({ width: 820, height: 455, accentColor: accent, body });
    return fce.renderCardToPng(svg, { width: 820, height: 455, scale: 2 });
}

// ── 9. MY OC ASSIGNMENT CARD (/myoc) ─────────────────────────────────────────
async function renderMyOcCard(opts) {
    const {
        playerName = 'Member',
        playerId = '',
        avatarUrl = '',
        assigned = false,
        crimeName = '',
        isReady = false,
        hoursLeft = 0,
        teammates = [],
        note = ''
    } = opts;

    if (!assigned) {
        const accent = '#F59E0B';
        const pill = fce.drawPill({ x: 792, y: 36, align: 'right', text: 'UNASSIGNED', color: '#F59E0B', bg: 'rgba(245,158,11,0.14)', border: 'rgba(245,158,11,0.4)' });
        const body = `
            <text x="28" y="54" fill="#F3F4F6" font-family="Inter, sans-serif" font-size="24" font-weight="700">My OC Assignment</text>
            <text x="28" y="78" fill="#9CA3AF" font-family="Inter, sans-serif" font-size="13.5" font-weight="500">Target: ${fce.escXml(fce.stripEmojis(playerName).slice(0, 32))}</text>
            ${pill.svg}
            <rect x="28" y="108" width="764" height="66" rx="10" fill="#1B1F27" stroke="#262A34" stroke-width="1"/>
            <text x="48" y="138" fill="#F59E0B" font-family="Inter, sans-serif" font-size="16" font-weight="700">No Active Organized Crime Found</text>
            <text x="48" y="160" fill="#9CA3AF" font-family="Inter, sans-serif" font-size="13" font-weight="500">${fce.escXml(fce.stripEmojis(note || 'Use /myoc player:<Your Torn ID> or match your Discord nickname to Torn.').slice(0, 88))}</text>
            <text x="28" y="198" fill="#6E7681" font-family="Inter, sans-serif" font-size="12" font-weight="500">F.R.I.D.A.Y. • Organized Crime Tracker</text>
        `;
        const svg = fce.buildCardShell({ width: 820, height: 220, accentColor: accent, body });
        return fce.renderCardToPng(svg, { width: 820, height: 220, scale: 2 });
    }

    const accent = isReady ? '#22C55E' : '#38BDF8';
    const avData = await fce.fetchAvatarBase64(avatarUrl, playerName);
    const av = fce.drawAvatar({ x: 28, y: 30, size: 48, avatar: avData, accent });
    const pill = fce.drawPill({
        x: 792, y: 38, align: 'right', text: isReady ? 'READY TO LAUNCH' : `READY IN ${hoursLeft}H`, color: accent,
        bg: isReady ? 'rgba(34,197,94,0.14)' : 'rgba(56,189,248,0.14)',
        border: isReady ? 'rgba(34,197,94,0.4)' : 'rgba(56,189,248,0.4)'
    });

    const cleanCrime = fce.stripEmojis(crimeName || 'Organized Crime');
    const crimeSize = cleanCrime.length > 22 ? 26 : 32;

    const kpi1 = fce.drawKpiTile({ x: 28, y: 224, w: 178, h: 86, label: 'STATUS', value: isReady ? 'Ready' : 'Planning', sub: isReady ? 'All participants prepped' : `~${hoursLeft}h remaining`, valueColor: accent });
    const kpi2 = fce.drawKpiTile({ x: 218, y: 224, w: 186, h: 86, label: 'SQUAD SIZE', value: `${teammates.length} Members`, sub: 'Assigned to crime', valueColor: '#A855F7' });

    const teamRows = teammates.slice(0, 6).map((t, idx) => {
        const ry = 132 + idx * 45;
        const isSelf = String(t.id) === String(playerId);
        return `
            <rect x="434" y="${ry}" width="358" height="37" rx="8" fill="${isSelf ? 'rgba(56,189,248,0.12)' : '#1B1F27'}" stroke="${isSelf ? 'rgba(56,189,248,0.4)' : '#262A34'}" stroke-width="1"/>
            <circle cx="454" cy="${ry + 18}" r="4.5" fill="${accent}"/>
            <text x="468" y="${ry + 23}" fill="#F3F4F6" font-family="Inter, sans-serif" font-size="14" font-weight="600">${fce.escXml(fce.stripEmojis(t.name).slice(0, 22))}</text>
            <text x="776" y="${ry + 23}" text-anchor="end" fill="#8B949E" font-family="JetBrains Mono, monospace" font-size="12.5">[${fce.escXml(t.id)}]</text>
        `;
    }).join('');

    const body = `
        ${av.svg}
        <text x="90" y="54" font-family="Inter, sans-serif">
            <tspan fill="#F3F4F6" font-size="22" font-weight="700">${fce.escXml(fce.stripEmojis(playerName).slice(0, 16))}</tspan>
            <tspan fill="#8B949E" font-size="17" font-weight="500"> [${fce.escXml(playerId)}]</tspan>
        </text>
        <text x="90" y="75" fill="#9CA3AF" font-family="Inter, sans-serif" font-size="13" font-weight="500">Assigned Organized Crime</text>
        ${pill.svg}

        <text x="28" y="132" fill="#8B949E" font-family="Inter, sans-serif" font-size="12" font-weight="700" letter-spacing="1.4">ASSIGNED CRIME</text>
        <text x="28" y="176" fill="#FFFFFF" font-family="Inter, sans-serif" font-size="${crimeSize}" font-weight="700">${fce.escXml(cleanCrime.slice(0, 26))}</text>

        ${kpi1}${kpi2}

        <rect x="28" y="330" width="376" height="62" rx="10" fill="#1B1F27" stroke="#262A34" stroke-width="1"/>
        <text x="44" y="354" fill="#8B949E" font-family="Inter, sans-serif" font-size="11.5" font-weight="700" letter-spacing="1">LEADERSHIP NOTE</text>
        <text x="44" y="376" fill="#C9D1D9" font-family="Inter, sans-serif" font-size="12.5" font-weight="500">${isReady ? 'Crime is prepped and ready for leadership initiation.' : `Estimated readiness in approximately ${hoursLeft} hour(s).`}</text>

        <text x="434" y="114" fill="#8B949E" font-family="Inter, sans-serif" font-size="12" font-weight="700" letter-spacing="1.4">ASSIGNED TEAM (${teammates.length})</text>
        ${teamRows}

        <text x="28" y="430" fill="#6E7681" font-family="Inter, sans-serif" font-size="12" font-weight="500">F.R.I.D.A.Y. • Organized Crime Tracker</text>
    `;

    const svg = fce.buildCardShell({ width: 820, height: 455, accentColor: accent, defs: av.clipDef, body });
    return fce.renderCardToPng(svg, { width: 820, height: 455, scale: 2 });
}

// ── 10. FACTION OC OVERVIEW CARD (/oc) ───────────────────────────────────────
async function renderOcOverviewCard(opts) {
    const {
        factionName = 'Faction',
        readyList = [],
        planningList = []
    } = opts;

    const accent = readyList.length > 0 ? '#22C55E' : '#38BDF8';
    const pill = fce.drawPill({
        x: 792, y: 36, align: 'right', text: `${readyList.length} READY`, color: accent,
        bg: readyList.length > 0 ? 'rgba(34,197,94,0.14)' : 'rgba(56,189,248,0.14)',
        border: readyList.length > 0 ? 'rgba(34,197,94,0.4)' : 'rgba(56,189,248,0.4)'
    });

    const kpi1 = fce.drawKpiTile({ x: 28, y: 96, w: 244, h: 72, label: 'READY TO INITIATE', value: `${readyList.length}`, sub: 'Awaiting leadership', valueColor: '#22C55E' });
    const kpi2 = fce.drawKpiTile({ x: 288, y: 96, w: 244, h: 72, label: 'IN PLANNING', value: `${planningList.length}`, sub: 'Preparing members', valueColor: '#38BDF8' });
    const kpi3 = fce.drawKpiTile({ x: 548, y: 96, w: 244, h: 72, label: 'TOTAL ACTIVE OCs', value: `${readyList.length + planningList.length}`, sub: 'Uninitiated queue', valueColor: '#A855F7' });

    const readyRows = readyList.slice(0, 4).map((c, idx) => {
        const ry = 216 + idx * 48;
        return `
            <rect x="28" y="${ry}" width="372" height="40" rx="8" fill="#1B1F27" stroke="#262A34" stroke-width="1"/>
            <circle cx="46" cy="${ry + 20}" r="4.5" fill="#22C55E"/>
            <text x="60" y="${ry + 25}" fill="#F3F4F6" font-family="Inter, sans-serif" font-size="13.5" font-weight="600">${fce.escXml(fce.stripEmojis(c.name).slice(0, 24))}</text>
            <text x="384" y="${ry + 25}" text-anchor="end" fill="#22C55E" font-family="JetBrains Mono, monospace" font-size="12.5" font-weight="700">${c.members} mbrs</text>
        `;
    }).join('') || `<rect x="28" y="216" width="372" height="48" rx="8" fill="#1B1F27" stroke="#262A34" stroke-width="1"/><text x="44" y="245" fill="#8B949E" font-family="Inter, sans-serif" font-size="13">No crimes currently ready to launch.</text>`;

    const planRows = planningList.slice(0, 4).map((c, idx) => {
        const ry = 216 + idx * 48;
        return `
            <rect x="420" y="${ry}" width="372" height="40" rx="8" fill="#1B1F27" stroke="#262A34" stroke-width="1"/>
            <circle cx="438" cy="${ry + 20}" r="4.5" fill="#F59E0B"/>
            <text x="452" y="${ry + 25}" fill="#F3F4F6" font-family="Inter, sans-serif" font-size="13.5" font-weight="600">${fce.escXml(fce.stripEmojis(c.name).slice(0, 24))}</text>
            <text x="776" y="${ry + 25}" text-anchor="end" fill="#F59E0B" font-family="JetBrains Mono, monospace" font-size="12.5" font-weight="700">${c.hours}h</text>
        `;
    }).join('') || `<rect x="420" y="216" width="372" height="48" rx="8" fill="#1B1F27" stroke="#262A34" stroke-width="1"/><text x="436" y="245" fill="#8B949E" font-family="Inter, sans-serif" font-size="13">No crimes currently in planning.</text>`;

    const body = `
        <text x="28" y="54" fill="#F3F4F6" font-family="Inter, sans-serif" font-size="24" font-weight="700">${fce.escXml(fce.stripEmojis(factionName).slice(0, 24))} OC Command</text>
        <text x="28" y="76" fill="#9CA3AF" font-family="Inter, sans-serif" font-size="13.5" font-weight="500">Organized Crimes Readiness &amp; Planning Queue</text>
        ${pill.svg}

        ${kpi1}${kpi2}${kpi3}

        <text x="28" y="198" fill="#8B949E" font-family="Inter, sans-serif" font-size="12" font-weight="700" letter-spacing="1.4">READY TO INITIATE</text>
        ${readyRows}

        <text x="420" y="198" fill="#8B949E" font-family="Inter, sans-serif" font-size="12" font-weight="700" letter-spacing="1.4">IN PLANNING</text>
        ${planRows}

        <text x="28" y="432" fill="#6E7681" font-family="Inter, sans-serif" font-size="12" font-weight="500">F.R.I.D.A.Y. • Organized Crime Command</text>
    `;

    const svg = fce.buildCardShell({ width: 820, height: 455, accentColor: accent, body });
    return fce.renderCardToPng(svg, { width: 820, height: 455, scale: 2 });
}

// ── 11. BAZAAR PRICE CHECK CARD (/bazaar) ────────────────────────────────────
async function renderBazaarCard(opts) {
    const {
        itemName = 'Item',
        itemId = '',
        itemType = 'Item',
        circulation = 0,
        marketPrice = 0,
        bazaarAvg = 0,
        bestPrice = 0,
        listings = [],
        itemMarket = []
    } = opts;

    const accent = '#22C55E';
    const pill = fce.drawPill({ x: 792, y: 36, align: 'right', text: fce.stripEmojis(itemType || 'ITEM').toUpperCase(), color: '#22C55E', bg: 'rgba(34,197,94,0.14)', border: 'rgba(34,197,94,0.4)' });

    const heroVal = bestPrice > 0 ? bestPrice : marketPrice;
    const heroStr = heroVal > 0 ? `$${Math.round(heroVal).toLocaleString('en-US')}` : 'N/A';
    const heroSize = heroStr.length > 13 ? 34 : 42;

    const kpi1 = fce.drawKpiTile({ x: 28, y: 224, w: 178, h: 86, label: 'MARKET VALUE', value: marketPrice > 0 ? fce.formatCompactMoney(marketPrice) : 'N/A', sub: 'Official Torn avg', valueColor: '#38BDF8' });
    const kpi2 = fce.drawKpiTile({ x: 218, y: 224, w: 178, h: 86, label: 'BAZAAR AVG', value: bazaarAvg > 0 ? fce.formatCompactMoney(bazaarAvg) : 'N/A', sub: 'Live bazaar average', valueColor: '#F59E0B' });
    const kpi3 = fce.drawKpiTile({ x: 28, y: 324, w: 368, h: 76, label: 'TOTAL CIRCULATION', value: `${Number(circulation || 0).toLocaleString('en-US')} units`, sub: `Item ID #${itemId}`, valueColor: '#A855F7' });

    const rows = listings.slice(0, 5).map((l, idx) => {
        const ry = 132 + idx * 48;
        const seller = fce.stripEmojis(l.seller || `Player #${l.playerId || ''}`).slice(0, 16);
        const rankCol = idx === 0 ? '#F59E0B' : (idx === 1 ? '#C9D1D9' : (idx === 2 ? '#D97706' : '#8B949E'));
        return `
            <rect x="424" y="${ry}" width="368" height="40" rx="8" fill="#1B1F27" stroke="#262A34" stroke-width="1"/>
            <text x="440" y="${ry + 25}" fill="${rankCol}" font-family="JetBrains Mono, monospace" font-size="13" font-weight="700">#${idx + 1}</text>
            <text x="476" y="${ry + 25}" fill="#F3F4F6" font-family="Inter, sans-serif" font-size="13.5" font-weight="600">${fce.escXml(seller)}</text>
            <text x="652" y="${ry + 25}" text-anchor="end" fill="#8B949E" font-family="JetBrains Mono, monospace" font-size="12">x${Number(l.quantity || 1).toLocaleString()}</text>
            <text x="776" y="${ry + 25}" text-anchor="end" fill="#22C55E" font-family="JetBrains Mono, monospace" font-size="13.5" font-weight="700">$${Math.round(l.price).toLocaleString('en-US')}</text>
        `;
    }).join('');

    const imBest = itemMarket && itemMarket.length > 0 ? `Item Market Low: $${Math.round(itemMarket[0].cost).toLocaleString('en-US')} (x${itemMarket[0].quantity || 1})` : 'Live prices sourced via Weav3r & Torn Market';

    const body = `
        <text x="28" y="54" fill="#F3F4F6" font-family="Inter, sans-serif" font-size="24" font-weight="700">${fce.escXml(fce.stripEmojis(itemName).slice(0, 28))}</text>
        <text x="28" y="76" fill="#9CA3AF" font-family="Inter, sans-serif" font-size="13.5" font-weight="500">Live Torn Bazaar &amp; Market Price Check</text>
        ${pill.svg}

        <text x="28" y="132" fill="#8B949E" font-family="Inter, sans-serif" font-size="12" font-weight="700" letter-spacing="1.4">${bestPrice > 0 ? 'CHEAPEST LIVE BAZAAR' : 'MARKET VALUE'}</text>
        <text x="28" y="184" fill="#22C55E" font-family="JetBrains Mono, monospace" font-size="${heroSize}" font-weight="700">${fce.escXml(heroStr)}</text>

        ${kpi1}${kpi2}${kpi3}

        <text x="424" y="114" fill="#8B949E" font-family="Inter, sans-serif" font-size="12" font-weight="700" letter-spacing="1.4">CHEAPEST LIVE BAZAARS</text>
        ${rows || '<rect x="424" y="132" width="368" height="48" rx="8" fill="#1B1F27" stroke="#262A34" stroke-width="1"/><text x="440" y="161" fill="#8B949E" font-family="Inter, sans-serif" font-size="13">No live bazaar listings currently recorded.</text>'}
        <text x="424" y="394" fill="#8B949E" font-family="Inter, sans-serif" font-size="12.5" font-weight="500">${fce.escXml(imBest)}</text>

        <text x="28" y="432" fill="#6E7681" font-family="Inter, sans-serif" font-size="12" font-weight="500">F.R.I.D.A.Y. • Bazaar Price Desk</text>
    `;

    const svg = fce.buildCardShell({ width: 820, height: 455, accentColor: accent, body });
    return fce.renderCardToPng(svg, { width: 820, height: 455, scale: 2 });
}

// ── 12. GIVEAWAY CARD (/giveaway, 820x380) ───────────────────────────────────
async function renderGiveawayCard(opts) {
    const {
        prize = 'Faction Prize',
        winnersCount = 1,
        hostName = 'Host',
        entriesCount = 0,
        endsAt = Date.now(),
        ended = false,
        winnersText = ''
    } = opts;

    const hasWinners = ended && winnersText && winnersText.length > 0;
    const accent = ended ? (hasWinners ? '#22C55E' : '#F59E0B') : '#A855F7';
    const pillText = ended ? 'CONCLUDED' : 'LIVE GIVEAWAY';
    const pill = fce.drawPill({
        x: 792, y: 36, align: 'right', text: pillText, color: accent,
        bg: ended ? (hasWinners ? 'rgba(34,197,94,0.14)' : 'rgba(245,158,11,0.14)') : 'rgba(168,85,247,0.14)',
        border: ended ? (hasWinners ? 'rgba(34,197,94,0.4)' : 'rgba(245,158,11,0.4)') : 'rgba(168,85,247,0.4)'
    });

    const cleanPrize = fce.stripEmojis(prize);
    const prizeSize = cleanPrize.length > 28 ? 28 : 36;
    const remSec = Math.max(0, Math.floor((endsAt - Date.now()) / 1000));
    const timeLabel = ended ? 'Ended' : (remSec > 0 ? fce.formatDuration(remSec) : 'Drawing...');

    const kpi1 = fce.drawKpiTile({ x: 28, y: 186, w: 244, h: 82, label: 'WINNERS', value: `${winnersCount}`, sub: winnersCount === 1 ? 'Single winner draw' : 'Multi-winner draw', valueColor: '#A855F7' });
    const kpi2 = fce.drawKpiTile({ x: 288, y: 186, w: 244, h: 82, label: 'TOTAL ENTRIES', value: `${entriesCount}`, sub: 'Verified participants', valueColor: '#38BDF8' });
    const kpi3 = fce.drawKpiTile({ x: 548, y: 186, w: 244, h: 82, label: ended ? 'STATUS' : 'TIME REMAINING', value: timeLabel, sub: ended ? 'Giveaway closed' : 'Click Enter below', valueColor: accent });

    const footerBannerTitle = ended ? (hasWinners ? 'WINNERS DRAWN' : 'NO ENTRIES') : 'HOW TO PARTICIPATE';
    const footerBannerBody = ended
        ? (hasWinners ? `Congratulations: ${fce.stripEmojis(winnersText)}` : 'This giveaway concluded with 0 participants.')
        : `Hosted by ${fce.stripEmojis(hostName)} — Click the Enter Giveaway button below!`;

    const body = `
        <text x="28" y="54" fill="#8B949E" font-family="Inter, sans-serif" font-size="13" font-weight="700" letter-spacing="1.4">FACTION GIVEAWAY</text>
        ${pill.svg}

        <text x="28" y="114" fill="#FFFFFF" font-family="Inter, sans-serif" font-size="${prizeSize}" font-weight="700">${fce.escXml(cleanPrize.slice(0, 38))}</text>
        <text x="28" y="144" fill="#9CA3AF" font-family="Inter, sans-serif" font-size="14" font-weight="500">Hosted by ${fce.escXml(fce.stripEmojis(hostName).slice(0, 28))}</text>

        ${kpi1}${kpi2}${kpi3}

        <rect x="28" y="284" width="764" height="58" rx="10" fill="#1B1F27" stroke="#262A34" stroke-width="1"/>
        <text x="46" y="306" fill="${accent}" font-family="Inter, sans-serif" font-size="11.5" font-weight="700" letter-spacing="1.1">${footerBannerTitle}</text>
        <text x="46" y="328" fill="#F3F4F6" font-family="Inter, sans-serif" font-size="13.5" font-weight="600">${fce.escXml(footerBannerBody.slice(0, 82))}</text>

        <text x="28" y="364" fill="#6E7681" font-family="Inter, sans-serif" font-size="12" font-weight="500">F.R.I.D.A.Y. • Faction Giveaway Engine</text>
    `;

    const svg = fce.buildCardShell({ width: 820, height: 380, accentColor: accent, body });
    return fce.renderCardToPng(svg, { width: 820, height: 380, scale: 2 });
}

module.exports = {
    renderEnergyCard,
    renderMeritsCard,
    renderDonatorCard,
    renderWarCard,
    renderChainCard,
    renderDossierCard,
    renderVaultBalanceCard,
    renderPayoutCard,
    renderMyOcCard,
    renderOcOverviewCard,
    renderBazaarCard,
    renderGiveawayCard
};

