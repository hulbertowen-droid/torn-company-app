'use strict';

/**
 * FactionOS — 3-Layer Torn City Auction House Valuation Engine
 *
 * Layer 1: Live Bunker Buck (BB) Hard Floor (Big Al's Bunker trade-in rates)
 * Layer 2: Historical Auction Comps (last 90 days, >=3 comps, trimmed median + roll/quality adj)
 * Layer 3: Formula Fallback (bbFloor + baseWeaponPremium * bonusTierMultiplier * rollFactor * rarityFactor)
 */

const VALUATION_CONFIG = {
    fallbackBBValue: 6_000_000,
    cacheBBItems: {
        1120: { name: 'Small Arms Cache',  bbCost: 20 },
        1121: { name: 'Medium Arms Cache', bbCost: 35 },
        1122: { name: 'Heavy Arms Cache',  bbCost: 70 },
        1119: { name: 'Melee Cache',       bbCost: 35 },
        1118: { name: 'Armor Cache',       bbCost: 60 }
    },
    bunkerBucksTable: {
        pistol_smg:  { yellow: 4,  orange: { single: 12, double: 18 }, red: { single: 36,  double: 54 } },
        melee:       { yellow: 6,  orange: { single: 18, double: 27 }, red: { single: 54,  double: 81 } },
        rifle_shot:  { yellow: 10, orange: { single: 30, double: 45 }, red: { single: 90,  double: 135 } },
        armor:       { yellow: 12, orange: { single: 36, double: 36 }, red: { single: 108, double: 108 } },
        heavy_mg:    { yellow: 14, orange: { single: 42, double: 63 }, red: { single: 126, double: 189 } }
    },
    rarityFactor: {
        yellow: 1.0,
        orange: 1.35,
        red: 2.0
    },
    tierDefaultMultiplier: {
        S: 2.5,
        A: 1.25,
        B: 0.45,
        C: 0
    },
    bonuses: {
        // ── S-TIER (2.0x – 3.5x) ──
        'Revitalize':     { tier: 'S', min: 10, max: 25, mult: 3.4 },
        'Warlord':        { tier: 'S', min: 15, max: 30, mult: 3.1 },
        'Impenetrable':   { tier: 'S', min: 20, max: 30, mult: 2.8 },
        'Impregnable':    { tier: 'S', min: 20, max: 30, mult: 2.6 },
        'Insurmountable': { tier: 'S', min: 30, max: 50, mult: 2.7 },
        'Sentinel':       { tier: 'S', min: 15, max: 30, mult: 2.5 },
        'Empower':        { tier: 'S', min: 25, max: 50, mult: 2.3 },
        'Quicken':        { tier: 'S', min: 25, max: 50, mult: 2.3 },
        'Execute':        { tier: 'S', min: 15, max: 25, mult: 2.4 },
        'Deadly':         { tier: 'S', min: 2,  max: 6,  mult: 2.3 },
        'Specialist':     { tier: 'S', min: 20, max: 30, mult: 2.2 },
        'Stricken':       { tier: 'S', min: 30, max: 50, mult: 2.1 },
        'Eviscerate':     { tier: 'S', min: 15, max: 25, mult: 2.2 },

        // ── A-TIER (1.0x – 1.5x) ──
        'Expose':         { tier: 'A', min: 7,  max: 15, mult: 1.45 },
        'Puncture':       { tier: 'A', min: 20, max: 40, mult: 1.35 },
        'Powerful':       { tier: 'A', min: 15, max: 30, mult: 1.35 },
        'Invulnerable':   { tier: 'A', min: 5,  max: 12, mult: 1.35 },
        'Deadeye':        { tier: 'A', min: 25, max: 50, mult: 1.30 },
        'Sure Shot':      { tier: 'A', min: 3,  max: 10, mult: 1.25 },
        'Parry':          { tier: 'A', min: 40, max: 70, mult: 1.25 },
        'Impassable':     { tier: 'A', min: 20, max: 35, mult: 1.25 },
        'Frenzy':         { tier: 'A', min: 5,  max: 12, mult: 1.20 },
        'Motivation':     { tier: 'A', min: 15, max: 35, mult: 1.15 },
        'Penetrate':      { tier: 'A', min: 25, max: 40, mult: 1.15 },
        'Focus':          { tier: 'A', min: 15, max: 30, mult: 1.10 },
        'Berserk':        { tier: 'A', min: 20, max: 40, mult: 1.10 },
        'Grace':          { tier: 'A', min: 20, max: 40, mult: 1.10 },
        'Imperviable':    { tier: 'A', min: 5,  max: 15, mult: 1.10 },

        // ── B-TIER (0.3x – 0.6x) ──
        'Plunder':        { tier: 'B', min: 20, max: 40, mult: 0.55 },
        'Slow':           { tier: 'B', min: 20, max: 40, mult: 0.50 },
        'Weaken':         { tier: 'B', min: 20, max: 40, mult: 0.50 },
        'Wither':         { tier: 'B', min: 20, max: 40, mult: 0.50 },
        'Bloodlust':      { tier: 'B', min: 10, max: 20, mult: 0.45 },
        'Bleed':          { tier: 'B', min: 20, max: 40, mult: 0.45 },
        'Disarm':         { tier: 'B', min: 3,  max: 8,  mult: 0.45 },
        'Cripple':        { tier: 'B', min: 20, max: 40, mult: 0.45 },
        'Assassinate':    { tier: 'B', min: 50, max: 100, mult: 0.45 },
        'Crusher':        { tier: 'B', min: 20, max: 40, mult: 0.40 },
        'Stun':           { tier: 'B', min: 10, max: 30, mult: 0.40 },
        'Throttle':       { tier: 'B', min: 20, max: 40, mult: 0.40 },
        'Conserve':       { tier: 'B', min: 25, max: 40, mult: 0.35 },
        'Comeback':       { tier: 'B', min: 50, max: 100, mult: 0.35 },
        'Achilles':       { tier: 'B', min: 50, max: 100, mult: 0.35 },
        'Wind-up':        { tier: 'B', min: 100, max: 160, mult: 0.35 },
        'Smurf':          { tier: 'B', min: 20, max: 40, mult: 0.35 },

        // ── C-TIER / JUNK (0x -> BB Floor) ──
        'Home Run':       { tier: 'C', min: 30, max: 60, mult: 0 },
        'Rage':           { tier: 'C', min: 5,  max: 15, mult: 0 },
        'Double-edged':   { tier: 'C', min: 10, max: 30, mult: 0 },
        'Fury':           { tier: 'C', min: 10, max: 25, mult: 0 },
        'Proficient':     { tier: 'C', min: 20, max: 40, mult: 0 },
        'Cupid':          { tier: 'C', min: 25, max: 50, mult: 0 },
        'Burn':           { tier: 'C', min: 15, max: 35, mult: 0 },
        'Poison':         { tier: 'C', min: 15, max: 35, mult: 0 },
        'Irradiate':      { tier: 'C', min: 10, max: 30, mult: 0 },
        'Shock':          { tier: 'C', min: 15, max: 35, mult: 0 }
    },
    baseWeaponPremium: {
        // S-Tier Meta Bases ($150M–$300M)
        'ArmaLite M-15A4':       260_000_000,
        'Enfield SA-80':         240_000_000,
        'Tavor TAR-21':          185_000_000,
        'SIG 552':               175_000_000,
        'Kodachi':               185_000_000,
        'Macana':                165_000_000,
        'Diamond Bladed Knife':  175_000_000,
        'Dual Scimitars':        200_000_000,
        'BT MP9':                160_000_000,
        'Jackhammer':            170_000_000,
        'Rheinmetall MG 3':      175_000_000,
        'Minigun':               175_000_000,
        'Negev NG-5':            155_000_000,
        'EOD':                   300_000_000,
        'Sentinel':              265_000_000,
        'Vanguard':              230_000_000,
        'Delta':                 200_000_000,
        'Assault':               175_000_000,
        'Riot':                  160_000_000,

        // A-Tier Solid Bases ($50M–$100M)
        'M4A1 Colt Carbine':      95_000_000,
        'M16 A2 Rifle':           75_000_000,
        'Steyr AUG':              75_000_000,
        'AK-47':                  55_000_000,
        'Benelli M4 Super':       75_000_000,
        'PKM':                    80_000_000,
        'P90':                    75_000_000,
        'Qsz-92':                 95_000_000,
        'USP':                    80_000_000,
        'Desert Eagle':           65_000_000,
        'Cobra Derringer':        75_000_000,
        'Five Seven':             60_000_000,
        'Katana':                 65_000_000,
        'Yasukuni Sword':         70_000_000,
        'Marauder':              100_000_000,
        'Dune':                   85_000_000
        // Unlisted / low-demand bases default to $0 -> BB Floor
    }
};

function classifyItemCategory(item = {}) {
    const typeStr = String(item.type || '').toLowerCase();
    const subStr = String(item.sub_type || '').toLowerCase();
    const nameStr = String(item.name || '').toLowerCase();

    if (typeStr === 'armor' || typeStr === 'defensive' || (item?.stats?.armor !== null && item?.stats?.armor !== undefined)) {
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

function getBunkerBuckClass(item = {}, category = 'Primary') {
    if (category === 'Armor') return 'armor';
    if (category === 'Melee') return 'melee';
    if (category === 'Secondary') return 'pistol_smg';

    const subStr = String(item.sub_type || '').toLowerCase();
    const nameStr = String(item.name || '').toLowerCase();
    if (subStr === 'smg' || /mp9|p90|mp5|uzi|mac-10|thompson|skorpion/i.test(nameStr)) return 'pistol_smg';
    if (subStr === 'heavy artillery' || subStr === 'machine gun' || /minigun|mg 3|negev|pkm|rpg|china lake|flamethrower/i.test(nameStr)) return 'heavy_mg';
    return 'rifle_shot';
}

function calculateBunkerBucks(item = {}, category = 'Primary', rarity = 'yellow', bonusCount = 1) {
    const bbClass = getBunkerBuckClass(item, category);
    const row = VALUATION_CONFIG.bunkerBucksTable[bbClass] || VALUATION_CONFIG.bunkerBucksTable.rifle_shot;
    const isDouble = Number(bonusCount || 0) >= 2;
    if (rarity === 'red') return isDouble ? row.red.double : row.red.single;
    if (rarity === 'orange') return isDouble ? row.orange.double : row.orange.single;
    return row.yellow;
}

function getBaseWeaponPremium(itemName) {
    const name = String(itemName || '').trim();
    if (!name) return 0;
    if (VALUATION_CONFIG.baseWeaponPremium[name] !== undefined) {
        return VALUATION_CONFIG.baseWeaponPremium[name];
    }
    for (const [key, val] of Object.entries(VALUATION_CONFIG.baseWeaponPremium)) {
        if (name.toLowerCase().includes(key.toLowerCase())) {
            return val;
        }
    }
    return 0; // Junk / low-demand bases drop to BB Floor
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
            rollFactor: 1.0,
            bonusTierMultiplier: 0,
            summary: 'C-Tier • Mid Roll'
        };
    }
    const title = String(bonusObj.title).trim();
    const val = Number(bonusObj.value || 0);
    const desc = String(bonusObj.description || '').trim();

    let cfg = VALUATION_CONFIG.bonuses[title];
    if (!cfg) {
        const matchKey = Object.keys(VALUATION_CONFIG.bonuses).find(k => k.toLowerCase() === title.toLowerCase());
        if (matchKey) cfg = VALUATION_CONFIG.bonuses[matchKey];
    }

    const tier = cfg?.tier || 'C';
    const min = cfg?.min ?? 10;
    const max = cfg?.max ?? Math.max(30, val || 30);
    const span = Math.max(1, max - min);
    const rollRatio = Math.max(0, Math.min(1, (val - min) / span));

    let rollStrength = 'Mid Roll';
    if (rollRatio >= 0.67) rollStrength = 'High Roll';
    else if (rollRatio < 0.34) rollStrength = 'Low Roll';

    const rollFactor = Number((0.85 + (rollRatio * 0.50)).toFixed(3)); // 0.85 to 1.35
    const bonusTierMultiplier = cfg?.mult ?? VALUATION_CONFIG.tierDefaultMultiplier[tier] ?? 0;

    return {
        id: bonusObj.id || null,
        name: title,
        value: val,
        description: desc,
        bonusTier: tier,
        rollStrength,
        rollRatio: Number(rollRatio.toFixed(2)),
        rollFactor,
        bonusTierMultiplier,
        summary: `${tier}-Tier • ${rollStrength}`
    };
}

function computeQualityFactor(category, rarity, quality) {
    const q = Number(quality || 0);
    if (category === 'Armor') {
        if (q <= 0) return 0.25;
        if (rarity === 'yellow' && q < 15) {
            // Ultra-low quality yellow armor loses most of its base premium
            return Number((0.15 + (q / 15) * 0.45).toFixed(3));
        }
        return Number(Math.max(0.35, Math.min(1.25, 0.50 + (q / 40) * 0.50)).toFixed(3));
    }
    // Weapons (Primary / Secondary / Melee)
    if (q <= 0) return 0.70;
    if (rarity === 'yellow' && q < 70) {
        return Number((0.35 + (q / 70) * 0.45).toFixed(3));
    }
    return Number(Math.max(0.65, Math.min(1.30, 0.75 + (q / 120) * 0.25)).toFixed(3));
}

function computeDealVerdict(currentBid, estimatedWorth, bbFloor) {
    const bid = Number(currentBid || 0);
    const est = Math.max(1, Number(estimatedWorth || 1));
    const floor = Math.max(0, Number(bbFloor || 0));

    if (bid <= 0) {
        return { verdict: 'NO BIDS', percentDiff: 0, ratio: 0 };
    }

    const percentDiff = Math.round(((bid - est) / est) * 100);
    let verdict = 'FAIR';

    if (floor > 0 && bid < floor) {
        const belowFloorPct = (floor - bid) / floor;
        const belowFloorDollars = floor - bid;
        if (belowFloorPct >= 0.10 || belowFloorDollars >= 5_000_000) {
            verdict = 'GUARANTEED STEAL';
        } else {
            verdict = 'BELOW BB';
        }
    } else {
        const ratio = bid / est;
        if (ratio <= 0.75) verdict = 'STEAL';
        else if (ratio <= 0.90) verdict = 'GOOD DEAL';
        else if (ratio > 1.10) verdict = 'OVERPRICED';
    }

    return { verdict, percentDiff, ratio: Number((bid / est).toFixed(3)) };
}

function computeNextMinBid(currentBid) {
    const b = Number(currentBid || 0);
    if (b <= 0) return 1;
    if (b < 10_000) return b + 100;
    if (b < 100_000) return b + 1_000;
    if (b < 1_000_000) return b + 10_000;
    if (b < 10_000_000) return b + 100_000;
    if (b < 100_000_000) return b + 500_000;
    if (b < 1_000_000_000) return b + 1_000_000;
    return b + 10_000_000;
}

function classifyWeaponClassOrArmorSet(item = {}, category = 'Primary') {
    const nameStr = String(item.name || '');
    const subStr = String(item.sub_type || '').trim();
    if (category === 'Armor') {
        for (const setName of ['EOD', 'Sentinel', 'Vanguard', 'Marauder', 'Delta', 'Assault', 'Riot', 'Dune', 'Spectre', 'Combat', 'Kevlar', 'Leather']) {
            if (nameStr.toLowerCase().includes(setName.toLowerCase())) return `${setName} Armor`;
        }
        return 'Other Armor';
    }
    if (subStr) {
        if (/^rifle$/i.test(subStr)) return 'Rifles';
        if (/^heavy artillery$/i.test(subStr)) return 'Heavy Artillery';
        if (/^machine gun$/i.test(subStr)) return 'Machine Guns';
        if (/^smg$/i.test(subStr)) return 'SMGs';
        if (/^shotgun$/i.test(subStr)) return 'Shotguns';
        if (/^pistol$/i.test(subStr)) return 'Pistols';
        if (/^piercing$/i.test(subStr)) return 'Piercing';
        if (/^slashing$/i.test(subStr)) return 'Slashing';
        if (/^clubbing$/i.test(subStr)) return 'Clubbing';
        if (/^mechanical$/i.test(subStr)) return 'Mechanical';
        return subStr;
    }
    return category;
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
 * 3-Layer Enrichment for an active RW Weapon or Armor auction listing.
 */
function enrichAuctionListing(raw, historyRecords = [], liveBBValue = VALUATION_CONFIG.fallbackBBValue) {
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
    const sortedBonuses = [...ratedBonuses].sort((a, b) => (tierOrder[b.bonusTier] - tierOrder[a.bonusTier]) || (b.rollRatio - a.rollRatio));
    const primaryBonus = sortedBonuses[0] || rateBonus(null);
    const secondaryBonus = sortedBonuses[1] || null;

    // ── Layer 1: Live Bunker Buck (BB) Hard Floor ──
    const bbRate = Number(liveBBValue) > 0 ? Number(liveBBValue) : VALUATION_CONFIG.fallbackBBValue;
    const bbBucks = calculateBunkerBucks(item, category, rarity, bonusesRaw.length);
    const bbFloor = Math.round(bbBucks * bbRate);

    // ── Layer 2: Historical Auction Comps (Last 90 Days, >= 3 Matches) ──
    const ninetyDaysAgoSec = Math.floor(Date.now() / 1000) - (90 * 86400);
    const matchingComps = (Array.isArray(historyRecords) ? historyRecords : []).filter(h =>
        Number(h.item_id) === Number(item.id) &&
        String(h.rarity || '').toLowerCase() === rarity &&
        String(h.bonus_name || '').toLowerCase() === String(primaryBonus.name || '').toLowerCase() &&
        Number(h.final_price || 0) > 0 &&
        Number(h.timestamp || 0) >= ninetyDaysAgoSec
    );

    let estimatedWorth = bbFloor;
    let estimateSource = 'BB Floor';
    let valuationBreakdown = null;

    if (matchingComps.length >= 3) {
        const sortedComps = [...matchingComps].sort((a, b) => Number(a.final_price) - Number(b.final_price));
        let trimmed = sortedComps;
        let trimmedCount = 0;
        if (sortedComps.length >= 5) {
            const trimEach = Math.max(1, Math.floor(sortedComps.length * 0.10));
            trimmed = sortedComps.slice(trimEach, sortedComps.length - trimEach);
            trimmedCount = trimEach * 2;
        }

        const baseCompPrice = median(trimmed.map(c => Number(c.final_price)));
        const bonusVals = trimmed.map(c => Number(c.bonus_value || 0)).filter(v => v > 0);
        const medianBonusPct = bonusVals.length ? median(bonusVals) : primaryBonus.value;
        const qualVals = trimmed.map(c => Number(c.quality || 0)).filter(q => q > 0);
        const medianQuality = qualVals.length ? median(qualVals) : quality;

        // Bonus % adjustment (±2% per point for S/A, ±1% for B/C, capped ±25%)
        const perPctScale = (primaryBonus.bonusTier === 'S' || primaryBonus.bonusTier === 'A') ? 0.02 : 0.01;
        const bonusDelta = primaryBonus.value - medianBonusPct;
        const bonusAdjFactor = Math.max(-0.25, Math.min(0.25, bonusDelta * perPctScale));

        // Quality adjustment (±0.4% per quality point, capped ±15%)
        const qualDelta = quality > 0 && medianQuality > 0 ? (quality - medianQuality) : 0;
        const qualAdjFactor = Math.max(-0.15, Math.min(0.15, qualDelta * 0.004));

        const adjustedCompPrice = Math.round(baseCompPrice * (1 + bonusAdjFactor + qualAdjFactor));
        estimatedWorth = Math.max(bbFloor, adjustedCompPrice);
        estimateSource = `Based on ${matchingComps.length} sales`;

        valuationBreakdown = {
            method: 'Sales Data',
            bbRate,
            bbBucks,
            bbFloor,
            compsCount: matchingComps.length,
            trimmedOutliers: trimmedCount,
            baseCompPrice,
            medianBonusPct,
            medianQuality: Number((medianQuality || 0).toFixed(2)),
            bonusAdjustmentPct: Math.round(bonusAdjFactor * 100),
            qualityAdjustmentPct: Math.round(qualAdjFactor * 100),
            finalEstimate: estimatedWorth
        };
    } else {
        // ── Layer 3: Formula Fallback ──
        const basePremium = getBaseWeaponPremium(item.name);
        const rarityFactor = VALUATION_CONFIG.rarityFactor[rarity] || 1.0;
        const primaryMult = primaryBonus.bonusTierMultiplier || 0;
        const rollFactor = primaryBonus.rollFactor || 1.0;
        const qualityFactor = computeQualityFactor(category, rarity, quality);

        const primaryPremium = Math.round(basePremium * primaryMult * rollFactor * rarityFactor * qualityFactor);
        let secondaryPremium = 0;
        if (secondaryBonus && ['S', 'A', 'B'].includes(secondaryBonus.bonusTier) && secondaryBonus.bonusTierMultiplier > 0) {
            secondaryPremium = Math.round(
                basePremium * secondaryBonus.bonusTierMultiplier * secondaryBonus.rollFactor * rarityFactor * qualityFactor * 0.40
            );
        }

        const totalFormulaPremium = primaryPremium + secondaryPremium;
        estimatedWorth = Math.max(bbFloor, bbFloor + totalFormulaPremium);
        estimateSource = totalFormulaPremium > 0 ? 'Formula Estimate' : 'BB Floor';

        valuationBreakdown = {
            method: totalFormulaPremium > 0 ? 'Formula Estimate' : 'BB Floor',
            bbRate,
            bbBucks,
            bbFloor,
            compsCount: matchingComps.length,
            baseWeaponPremium: basePremium,
            bonusTierMultiplier: primaryMult,
            rollFactor,
            rarityFactor,
            qualityFactor,
            primaryPremium,
            secondaryPremium,
            finalEstimate: estimatedWorth
        };
    }

    const deal = computeDealVerdict(currentBid, estimatedWorth, bbFloor);
    const nextMinBid = computeNextMinBid(currentBid);
    const bbMeltProfit = bbFloor - nextMinBid;
    const bbRoiPct = nextMinBid > 0 ? Math.round(((bbFloor - nextMinBid) / nextMinBid) * 1000) / 10 : 0;
    const weaponClass = classifyWeaponClassOrArmorSet(item, category);

    return {
        id: raw.id,
        item_id: item.id,
        item_uid: item.uid || null,
        item_name: item.name || 'Unknown Item',
        type: item.type || (category === 'Armor' ? 'Armor' : 'Weapon'),
        sub_type: item.sub_type || null,
        category,
        weaponClass,
        rarity,
        quality: Number(quality.toFixed(2)),
        stats: {
            damage: stats.damage !== null && stats.damage !== undefined ? Number(stats.damage) : null,
            accuracy: stats.accuracy !== null && stats.accuracy !== undefined ? Number(stats.accuracy) : null,
            armor: stats.armor !== null && stats.armor !== undefined ? Number(stats.armor) : null,
            quality: Number(quality.toFixed(2))
        },
        bonuses: sortedBonuses,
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
        nextMinBid,
        bbMeltProfit,
        bbRoiPct,
        bids: Number(raw.bids || 0),
        end_timestamp: Number(raw.timestamp || 0),
        seller: raw.seller || null,
        buyer: raw.buyer || null,
        bbFloor,
        bbBucks,
        bbValuePerBuck: bbRate,
        estimatedWorth,
        estimated_worth: estimatedWorth, // backward-compatible alias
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
    VALUATION_CONFIG,
    classifyItemCategory,
    classifyWeaponClassOrArmorSet,
    getBunkerBuckClass,
    calculateBunkerBucks,
    computeNextMinBid,
    rateBonus,
    computeDealVerdict,
    enrichAuctionListing
};
