'use strict';

/**
 * FactionOS — Torn City Auction House Valuation & RW Bonus Engine
 *
 * Easily customizable configuration for:
 * - Ranked War bonus meta tiers (S / A / B / C) & typical roll ranges
 * - Rarity multipliers (yellow / orange / red)
 * - Baseline item values for popular RW weapons & armor
 * - Deal verdict thresholds (STEAL / GOOD DEAL / FAIR / OVERPRICED)
 */

const BONUS_CONFIG = {
    // ── S-TIER (Top War & Economy Meta) ──
    'Warlord':       { tier: 'S', min: 15, max: 30, valueBonus: 280_000_000 },
    'Revitalize':    { tier: 'S', min: 10, max: 25, valueBonus: 320_000_000 },
    'Empower':       { tier: 'S', min: 25, max: 50, valueBonus: 190_000_000 },
    'Quicken':       { tier: 'S', min: 25, max: 50, valueBonus: 190_000_000 },
    'Impenetrable':  { tier: 'S', min: 20, max: 30, valueBonus: 240_000_000 },
    'Impregnable':   { tier: 'S', min: 20, max: 30, valueBonus: 220_000_000 },
    'Insurmountable':{ tier: 'S', min: 30, max: 50, valueBonus: 230_000_000 },
    'Sentinel':      { tier: 'S', min: 15, max: 30, valueBonus: 210_000_000 },
    'Specialist':    { tier: 'S', min: 20, max: 30, valueBonus: 185_000_000 },
    'Stricken':      { tier: 'S', min: 30, max: 50, valueBonus: 175_000_000 },
    'Eviscerate':    { tier: 'S', min: 15, max: 25, valueBonus: 185_000_000 },
    'Execute':       { tier: 'S', min: 15, max: 25, valueBonus: 210_000_000 },
    'Deadly':        { tier: 'S', min: 2,  max: 6,  valueBonus: 200_000_000 },

    // ── A-TIER (Strong Combat & Utility) ──
    'Puncture':      { tier: 'A', min: 20, max: 40, valueBonus: 120_000_000 },
    'Deadeye':       { tier: 'A', min: 25, max: 50, valueBonus: 115_000_000 },
    'Expose':        { tier: 'A', min: 7,  max: 15, valueBonus: 125_000_000 },
    'Powerful':      { tier: 'A', min: 15, max: 30, valueBonus: 120_000_000 },
    'Sure Shot':     { tier: 'A', min: 3,  max: 10, valueBonus: 110_000_000 },
    'Motivation':    { tier: 'A', min: 15, max: 35, valueBonus: 105_000_000 },
    'Frenzy':        { tier: 'A', min: 5,  max: 12, valueBonus: 110_000_000 },
    'Focus':         { tier: 'A', min: 15, max: 30, valueBonus: 95_000_000 },
    'Parry':         { tier: 'A', min: 40, max: 70, valueBonus: 115_000_000 },
    'Penetrate':     { tier: 'A', min: 25, max: 40, valueBonus: 105_000_000 },
    'Berserk':       { tier: 'A', min: 20, max: 40, valueBonus: 95_000_000 },
    'Grace':         { tier: 'A', min: 20, max: 40, valueBonus: 95_000_000 },
    'Invulnerable':  { tier: 'A', min: 5,  max: 12, valueBonus: 120_000_000 },
    'Impassable':    { tier: 'A', min: 20, max: 35, valueBonus: 115_000_000 },
    'Imperviable':   { tier: 'A', min: 5,  max: 15, valueBonus: 100_000_000 },

    // ── B-TIER (Solid / Situational) ──
    'Bleed':         { tier: 'B', min: 20, max: 40, valueBonus: 55_000_000 },
    'Disarm':        { tier: 'B', min: 3,  max: 8,  valueBonus: 55_000_000 },
    'Slow':          { tier: 'B', min: 20, max: 40, valueBonus: 60_000_000 },
    'Weaken':        { tier: 'B', min: 20, max: 40, valueBonus: 60_000_000 },
    'Wither':        { tier: 'B', min: 20, max: 40, valueBonus: 60_000_000 },
    'Cripple':       { tier: 'B', min: 20, max: 40, valueBonus: 55_000_000 },
    'Crusher':       { tier: 'B', min: 20, max: 40, valueBonus: 50_000_000 },
    'Stun':          { tier: 'B', min: 10, max: 30, valueBonus: 50_000_000 },
    'Assassinate':   { tier: 'B', min: 50, max: 100, valueBonus: 55_000_000 },
    'Comeback':      { tier: 'B', min: 50, max: 100, valueBonus: 45_000_000 },
    'Plunder':       { tier: 'B', min: 20, max: 40, valueBonus: 65_000_000 },
    'Bloodlust':     { tier: 'B', min: 10, max: 20, valueBonus: 60_000_000 },
    'Throttle':      { tier: 'B', min: 20, max: 40, valueBonus: 50_000_000 },
    'Conserve':      { tier: 'B', min: 25, max: 40, valueBonus: 45_000_000 },
    'Achilles':      { tier: 'B', min: 50, max: 100, valueBonus: 45_000_000 },
    'Wind-up':       { tier: 'B', min: 100, max: 160, valueBonus: 45_000_000 },
    'Smurf':         { tier: 'B', min: 20, max: 40, valueBonus: 45_000_000 },

    // ── C-TIER (Niche / Low Demand) ──
    'Home Run':      { tier: 'C', min: 30, max: 60, valueBonus: 20_000_000 },
    'Rage':          { tier: 'C', min: 5,  max: 15, valueBonus: 25_000_000 },
    'Double-edged':  { tier: 'C', min: 10, max: 30, valueBonus: 20_000_000 },
    'Fury':          { tier: 'C', min: 10, max: 25, valueBonus: 25_000_000 },
    'Proficient':    { tier: 'C', min: 20, max: 40, valueBonus: 25_000_000 },
    'Cupid':         { tier: 'C', min: 25, max: 50, valueBonus: 18_000_000 },
    'Burn':          { tier: 'C', min: 15, max: 35, valueBonus: 20_000_000 },
    'Poison':        { tier: 'C', min: 15, max: 35, valueBonus: 20_000_000 },
    'Irradiate':     { tier: 'C', min: 10, max: 30, valueBonus: 25_000_000 },
    'Shock':         { tier: 'C', min: 15, max: 35, valueBonus: 20_000_000 }
};

const RARITY_MULTIPLIERS = {
    yellow: 1.0,
    orange: 1.6,
    red: 2.8
};

const TIER_DEFAULT_BONUS_VALUE = {
    S: 190_000_000,
    A: 105_000_000,
    B: 50_000_000,
    C: 20_000_000
};

// Popular RW weapon & armor baseline prices (Yellow base before rarity & bonus multipliers)
const BASE_ITEM_VALUES = {
    // Primary Rifles / Heavy / Shotguns / SMGs
    'ArmaLite M-15A4': 240_000_000,
    'Enfield SA-80': 210_000_000,
    'SIG 552': 160_000_000,
    'Tavor TAR-21': 150_000_000,
    'M4A1 Colt Carbine': 115_000_000,
    'M16 A2 Rifle': 95_000_000,
    'Steyr AUG': 95_000_000,
    'AK-47': 75_000_000,
    'Jackhammer': 145_000_000,
    'Benelli M4 Super': 95_000_000,
    'Minigun': 160_000_000,
    'Rheinmetall MG 3': 165_000_000,
    'Negev NG-5': 130_000_000,
    'PKM': 110_000_000,
    'BT MP9': 135_000_000,
    'P90': 105_000_000,
    'MP5k': 65_000_000,
    'RPG Launcher': 85_000_000,
    'China Lake': 95_000_000,

    // Secondary
    'Qsz-92': 115_000_000,
    'USP': 95_000_000,
    'Desert Eagle': 85_000_000,
    'Cobra Derringer': 90_000_000,
    'Beretta 92FS': 65_000_000,
    'Five Seven': 80_000_000,
    'BT MP9': 135_000_000,

    // Melee
    'Dual Scimitars': 170_000_000,
    'Kodachi': 135_000_000,
    'Diamond Bladed Knife': 130_000_000,
    'Macana': 115_000_000,
    'Metal Nunchaku': 110_000_000,
    'Katana': 85_000_000,
    'Yasukuni Sword': 90_000_000,
    'Dagger': 65_000_000,
    'Cattle Prod': 75_000_000,

    // Armor Sets
    'Riot': 135_000_000,
    'Assault': 145_000_000,
    'Delta': 175_000_000,
    'Vanguard': 205_000_000,
    'Marauder': 225_000_000,
    'Sentinel': 245_000_000,
    'EOD': 285_000_000,
    'Dune': 125_000_000
};

const CATEGORY_BASE_FALLBACK = {
    Primary: 90_000_000,
    Secondary: 75_000_000,
    Melee: 80_000_000,
    Armor: 140_000_000
};

function classifyItemCategory(item = {}) {
    const typeStr = String(item.type || '').toLowerCase();
    const subStr = String(item.sub_type || '').toLowerCase();
    const nameStr = String(item.name || '').toLowerCase();

    if (typeStr === 'armor' || typeStr === 'defensive' || item?.stats?.armor !== null && item?.stats?.armor !== undefined) {
        return 'Armor';
    }
    if (subStr === 'pistol') return 'Secondary';
    if (['clubbing', 'piercing', 'slashing', 'mechanical', 'melee'].includes(subStr)) return 'Melee';
    if (['rifle', 'shotgun', 'smg', 'heavy artillery', 'machine gun', 'primary'].includes(subStr)) return 'Primary';
    if (typeStr === 'weapon') {
        if (/pistol|revolver|glock|beretta|desert eagle|usp|qsz|derringer|magnum/i.test(nameStr)) return 'Secondary';
        if (/knife|sword|katana|kodachi|macana|dagger|axe|hammer|bat|nunchaku|scimitar|spear|whip|club/i.test(nameStr)) return 'Melee';
        return 'Primary';
    }
    if (/helmet|body|pants|gloves|boots|armor|vest|riot|assault|delta|vanguard|marauder|sentinel|eod|dune/i.test(nameStr)) {
        return 'Armor';
    }
    return 'Primary';
}

function getBaseItemValue(itemName, category) {
    const name = String(itemName || '').trim();
    if (BASE_ITEM_VALUES[name]) return BASE_ITEM_VALUES[name];
    for (const [key, val] of Object.entries(BASE_ITEM_VALUES)) {
        if (name.toLowerCase().includes(key.toLowerCase())) {
            return val;
        }
    }
    return CATEGORY_BASE_FALLBACK[category] || 85_000_000;
}

function rateBonus(bonusObj) {
    if (!bonusObj || !bonusObj.title) {
        return {
            name: 'None',
            value: 0,
            description: 'No Ranked War bonus',
            bonusTier: 'C',
            rollStrength: 'Mid Roll',
            rollRatio: 0.5,
            summary: 'C-Tier • Mid Roll',
            valueBonus: 0
        };
    }
    const title = String(bonusObj.title).trim();
    const val = Number(bonusObj.value || 0);
    const desc = String(bonusObj.description || '').trim();

    // Case-insensitive lookup in BONUS_CONFIG
    let cfg = BONUS_CONFIG[title];
    if (!cfg) {
        const matchKey = Object.keys(BONUS_CONFIG).find(k => k.toLowerCase() === title.toLowerCase());
        if (matchKey) cfg = BONUS_CONFIG[matchKey];
    }

    const tier = cfg?.tier || 'C';
    const min = cfg?.min ?? 10;
    const max = cfg?.max ?? Math.max(30, val || 30);
    const span = Math.max(1, max - min);
    const rollRatio = Math.max(0, Math.min(1, (val - min) / span));

    let rollStrength = 'Mid Roll';
    if (rollRatio >= 0.67) rollStrength = 'High Roll';
    else if (rollRatio < 0.34) rollStrength = 'Low Roll';

    const baseBonusVal = cfg?.valueBonus ?? TIER_DEFAULT_BONUS_VALUE[tier] ?? 20_000_000;
    const rollMultiplier = 0.72 + (rollRatio * 0.56); // 0.72x (low) to 1.28x (high)

    return {
        id: bonusObj.id || null,
        name: title,
        value: val,
        description: desc,
        bonusTier: tier,
        rollStrength,
        rollRatio: Number(rollRatio.toFixed(2)),
        summary: `${tier}-Tier • ${rollStrength}`,
        valueBonus: Math.round(baseBonusVal * rollMultiplier)
    };
}

function computeDealVerdict(currentBid, estimatedWorth) {
    const bid = Number(currentBid || 0);
    const est = Math.max(1, Number(estimatedWorth || 1));
    const ratio = bid / est;
    const percentDiff = Math.round(((bid - est) / est) * 100);

    let verdict = 'FAIR';
    if (ratio <= 0.75) verdict = 'STEAL';
    else if (ratio <= 0.90) verdict = 'GOOD DEAL';
    else if (ratio > 1.10) verdict = 'OVERPRICED';

    return { verdict, percentDiff, ratio: Number(ratio.toFixed(3)) };
}

function median(numbers) {
    if (!numbers.length) return 0;
    const sorted = [...numbers].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 !== 0
        ? sorted[mid]
        : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

/**
 * Enrich a raw Torn API v2 auctionhouse listing with category, bonus ratings,
 * estimated worth (Sales Data if >=3 comps else Formula Estimate), and Deal Verdict.
 */
function enrichAuctionListing(raw, historyRecords = []) {
    const item = raw?.item || {};
    const stats = item?.stats || {};
    const bonusesRaw = Array.isArray(item.bonuses) ? item.bonuses : [];

    const category = classifyItemCategory(item);
    const rarityRaw = String(item.rarity || 'yellow').toLowerCase();
    const rarity = ['yellow', 'orange', 'red'].includes(rarityRaw) ? rarityRaw : 'yellow';
    const quality = Number(stats.quality || 0);
    const currentBid = Number(raw?.price || 0);

    const ratedBonuses = bonusesRaw.map(rateBonus);
    const tierOrder = { S: 4, A: 3, B: 2, C: 1 };
    const primaryBonus = ratedBonuses.length > 0
        ? [...ratedBonuses].sort((a, b) => (tierOrder[b.bonusTier] - tierOrder[a.bonusTier]) || (b.rollRatio - a.rollRatio))[0]
        : rateBonus(null);

    // 1. Primary Method: Historical Sales Data (>= 3 matching comps)
    const matchingComps = (Array.isArray(historyRecords) ? historyRecords : []).filter(h =>
        Number(h.item_id) === Number(item.id) &&
        String(h.rarity || '').toLowerCase() === rarity &&
        String(h.bonus_name || '').toLowerCase() === String(primaryBonus.name || '').toLowerCase() &&
        Number(h.final_price || 0) > 0
    );

    let estimatedWorth = 0;
    let estimateSource = 'Formula Estimate';
    let valuationBreakdown = null;

    if (matchingComps.length >= 3) {
        const prices = matchingComps.map(c => Number(c.final_price));
        const qualities = matchingComps.map(c => Number(c.quality || 100)).filter(q => q > 0);
        const medianPrice = median(prices);
        const medianQuality = qualities.length ? median(qualities) : 100;
        const qualFactor = quality > 0
            ? Math.max(0.80, Math.min(1.25, 1 + ((quality - medianQuality) * 0.004)))
            : 1.0;

        estimatedWorth = Math.round(medianPrice * qualFactor);
        estimateSource = 'Sales Data';
        valuationBreakdown = {
            source: 'Sales Data',
            compsCount: matchingComps.length,
            medianPrice,
            medianQuality: Number(medianQuality.toFixed(2)),
            qualityAdjustmentPct: Math.round((qualFactor - 1) * 100),
            finalEstimate: estimatedWorth
        };
    } else {
        // 2. Fallback Method: Formula Estimate
        const baseValue = getBaseItemValue(item.name, category);
        const rarityMult = RARITY_MULTIPLIERS[rarity] || 1.0;
        const rarityScaledBase = Math.round(baseValue * rarityMult);

        const primaryBonusVal = primaryBonus.valueBonus || 0;
        const secondaryBonusVal = ratedBonuses.length > 1
            ? ratedBonuses.slice(1).reduce((s, b) => s + Math.round((b.valueBonus || 0) * 0.55), 0)
            : 0;

        // Quality adjustment centered around 100% (or 35% for armor if lower scale, handled gracefully)
        const refQuality = category === 'Armor' ? 40 : 100;
        const qualityDelta = quality > 0 ? Math.max(-0.20, Math.min(0.45, (quality - refQuality) * 0.003)) : 0;
        const qualityAdjustment = Math.round((rarityScaledBase + primaryBonusVal) * qualityDelta);

        estimatedWorth = Math.max(1_000_000, rarityScaledBase + primaryBonusVal + secondaryBonusVal + qualityAdjustment);
        estimateSource = 'Formula Estimate';
        valuationBreakdown = {
            source: 'Formula Estimate',
            compsCount: matchingComps.length,
            baseItemValue: baseValue,
            rarityMultiplier: rarityMult,
            rarityScaledBase,
            primaryBonusValue: primaryBonusVal,
            secondaryBonusValue: secondaryBonusVal,
            qualityAdjustment,
            finalEstimate: estimatedWorth
        };
    }

    const deal = computeDealVerdict(currentBid, estimatedWorth);

    return {
        id: raw.id,
        item_id: item.id,
        item_uid: item.uid || null,
        item_name: item.name || 'Unknown Item',
        type: item.type || (category === 'Armor' ? 'Armor' : 'Weapon'),
        sub_type: item.sub_type || null,
        category,
        rarity,
        quality: Number(quality.toFixed(2)),
        stats: {
            damage: stats.damage !== null && stats.damage !== undefined ? Number(stats.damage) : null,
            accuracy: stats.accuracy !== null && stats.accuracy !== undefined ? Number(stats.accuracy) : null,
            armor: stats.armor !== null && stats.armor !== undefined ? Number(stats.armor) : null,
            quality: Number(quality.toFixed(2))
        },
        bonuses: ratedBonuses,
        bonus_name: primaryBonus.name,
        bonus_value: primaryBonus.value,
        bonus_description: primaryBonus.description,
        bonusRating: {
            bonusTier: primaryBonus.bonusTier,
            rollStrength: primaryBonus.rollStrength,
            rollRatio: primaryBonus.rollRatio,
            summary: primaryBonus.summary
        },
        current_bid: currentBid,
        bids: Number(raw.bids || 0),
        end_timestamp: Number(raw.timestamp || 0),
        seller: raw.seller || null,
        buyer: raw.buyer || null,
        estimated_worth: estimatedWorth,
        estimateSource,
        valuationBreakdown,
        dealVerdict: deal.verdict,
        percentDiff: deal.percentDiff,
        dealRatio: deal.ratio,
        image_url: item.id ? `https://www.torn.com/images/items/${item.id}/large.png` : null,
        torn_url: item.id ? `https://www.torn.com/amarket.php#item=${item.id}` : 'https://www.torn.com/amarket.php'
    };
}

module.exports = {
    BONUS_CONFIG,
    RARITY_MULTIPLIERS,
    BASE_ITEM_VALUES,
    classifyItemCategory,
    rateBonus,
    computeDealVerdict,
    enrichAuctionListing
};
