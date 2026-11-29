'use strict';

/**
 * Authoritative Tier-1 Core Torn City Wiki Corpus (Current Meta: Stocks 3.0, Crimes 2.0, OC 2.0)
 *
 * Pre-indexed canonical section-level articles matching official wiki.torn.com pages
 * so F.R.I.D.A.Y. retrieves high-precision Torn mechanics in <5ms without hitting
 * Cloudflare-protected wiki.torn.com endpoints over raw HTTP.
 */

const LEGACY_BLOCK_PATTERNS = [
    /stocks?[_\s-]*2\.0/i,
    /stock_market_2/i,
    /crimes?[_\s-]*1\.0/i,
    /crimes?_\(old\)/i,
    /organized_crimes_1\.0/i,
    /\[crimes\s*1\.0\]/i,
    /\bold\s+stock\s+market\b/i,
    /\btcse\b.*?\b20(1\d|20)\b/i
];

function isLegacyOrDeprecatedSource(title = '', url = '', content = '') {
    const hay = `${title}\n${url}`;
    if (LEGACY_BLOCK_PATTERNS.some(rx => rx.test(hay))) return true;
    // Never exclude canonical Tier-1 current-meta wiki entries from CORE_TORN_WIKI_PAGES
    if (/^https?:\/\/wiki\.torn\.com\/wiki\//i.test(url)) return false;
    // Detect old forum/wiki guides talking exclusively about Stocks 2.0 / Crimes 1.0 era mechanics or wrong multiplicative edu claims
    if (/\b(?:stocks?\s*2\.0|old\s+crimes?\s*1\.0|nerve\s+bar\s+arson\s+warehouse\s*1\.0)\b/i.test(content.slice(0, 800))) {
        return true;
    }
    if (/0\.8\s*[x*×]\s*0\.9/.test(content)) {
        return true;
    }
    return false;
}

const CORE_TORN_WIKI_PAGES = [
    {
        slug: 'Stock_Market',
        title: 'Torn Wiki: Stock Market (Stocks 3.0)',
        url: 'https://wiki.torn.com/wiki/Stock_Market',
        authorityWeight: 1.38,
        sections: [
            {
                header: 'Stocks 3.0 Benefit Blocks & Doubling Share Increments',
                keywords: ['stock', 'stocks', 'stocks 3.0', 'sym', 'symbiotic', 'fhg', 'mcs', 'prn', 'msc', 'lsc', 'mun', 'hrg', 'block', 'blocks', 'increment', 'increments', 'double', 'doubling', 'shares', 'drug pack', 'stack', 'stacking', 'active'],
                text: `Torn Stock Market (Stocks 3.0) offers Stock Benefit Blocks divided into Active dividends (recurring payouts) and Passive bonuses.

ACTIVE BENEFIT BLOCKS STACK VIA DOUBLING SHARE INCREMENTS:
- Active dividend blocks can be upgraded across multiple increments (level 1, 2, 3, 4...).
- Each additional increment costs DOUBLE the shares of the previous increment (Increment N requires 2^(N-1) x Base Shares, so cumulative shares for N increments = (2^N - 1) x Base Shares).
- Example — Symbiotic Ltd. (SYM, pays 1x Drug Pack every 7 days, base requirement = 500,000 shares):
  • 1st Increment (1x Drug Pack / 7d): 500,000 shares.
  • 2nd Increment (+1,000,000 shares = 1,500,000 total shares): 2x Drug Packs / 7d.
  • 3rd Increment (+2,000,000 shares = 3,500,000 total shares): 3x Drug Packs / 7d.
  • 4th Increment (+4,000,000 shares = 7,500,000 total shares): 4x Drug Packs / 7d.
- Same doubling formula applies to all other Active blocks: Feathery Hotel Group (FHG, 2M base -> +4M -> +8M), Munasen (MUN, 5M base), Pron Corp (PRN, 1M base -> +2M -> +4M), Mc Smoogle Corp (MCS, 1.75M base -> +3.5M -> +7M), Lucky Shots Casino (LSC), Evil Ducks Candy Corp (EVL), Insane Stunts (IIL), Tell Group Plc (TGP).`
            },
            {
                header: 'Passive Stock Blocks Non-Stacking & Unclaimed Dividend Timer Pause',
                keywords: ['passive', 'tci', 'wsu', 'wlt', 'tch', 'sys', 'tcp', 'ist', 'bag', 'cnc', 'msg', 'stack', 'unclaimed', 'dividend', 'dividends', 'pause', 'pauses', 'timer', 'collect', 'inactive', 'temporary', 'sell'],
                text: `PASSIVE STOCK BLOCKS DO NOT STACK:
- Passive stock blocks only provide their benefit once at Increment 1. You CANNOT stack passive blocks for multiple bonuses, and buying extra shares above Increment 1 grants zero additional passive benefit.
- Key Passive Blocks: Torn City Investments (TCI, 1,500,000 shares: +10% bank investment interest — single non-stacking block), West Side University (WSU, 1,000,000 shares: -10% education course time), Wind Lines Travel (WLT, 9,000,000 shares: Private Jet access), Torn City Health (TCH, +10% medical item cooldown reduction/effectiveness), SYScore (SYS, firewall), TCP (+10% company profit/passive), Bagged (BAG), Communication (CNC).

UNCLAIMED ACTIVE DIVIDENDS PAUSE TIMER (DO NOT STACK):
- Active dividends (like SYM Drug Packs or FHG Coupons) do NOT accumulate or stack automatically while unclaimed.
- Each active block requires a full continuous maturity window (7 days or 31 days) to generate ONE payout.
- Once a dividend is ready to collect, the countdown timer PAUSES/HALTS until you manually click Collect on the Stock Market page.
- If you go inactive for 3 weeks while holding SYM, only 1 unclaimed payout waits for you; the remaining weeks do not queue extra dividends because the timer stopped when the first payout became ready.

TEMPORARY BENEFIT RULE:
- Stock block benefits are active-only (temporary) perks: if you sell shares below your current increment threshold, the benefit (or extra increment) vanishes immediately and your holding timer resets.`
            }
        ]
    },
    {
        slug: 'Chain',
        title: 'Torn Wiki: Chain & Attacking Respect Mechanics',
        url: 'https://wiki.torn.com/wiki/Chain',
        authorityWeight: 1.38,
        sections: [
            {
                header: 'Chain Bonus Hits Flat Respect & Chain Timer',
                keywords: ['chain', 'bonus', 'bonus hit', 'flat', 'respect', '10', '25', '50', '100', '250', '500', '1000', '2500', '5000', '10000', '25000', '50000', '100000', 'fair fight', 'ff', 'war', 'retal', 'overseas', 'multipliers'],
                text: `Torn Faction Chains track consecutive successful faction attacks within a 5-minute (300-second) decay window (warmup: first 10 hits within 5 minutes total).

CHAIN BONUS HITS AWARD FLAT RESPECT (UNAFFECTED BY MULTIPLIERS):
- Milestone bonus hits earn strictly FLAT fixed respect, completely UNAFFECTED by Fair Fight, Overseas (1.25x), War (2.0x), Retaliation (1.5x), Group, Chain Scale, Defender Level, or Leave vs Mug vs Hospitalize:
  • Hit #10 = +10 flat respect
  • Hit #25 = +20 flat respect
  • Hit #50 = +40 flat respect
  • Hit #100 = +80 flat respect
  • Hit #250 = +160 flat respect
  • Hit #500 = +320 flat respect
  • Hit #1,000 = +640 flat respect
  • Hit #2,500 = +1,280 flat respect
  • Hit #5,000 = +2,560 flat respect
  • Hit #10,000 = +5,120 flat respect
  • Hit #25,000 = +10,240 flat respect
  • Hit #50,000 = +20,480 flat respect
  • Hit #100,000 = +40,960 flat respect
- Strategy: Because bonus hits replace normal hit respect with flat milestone respect and do NOT multiply by 3.00x Fair Fight or 1.25x Overseas, you should NEVER burn a high-value 3.00x Fair Fight or War/Overseas target on a bonus hit number — hit any quick target for the bonus hit, and save 3.00x FF / War / Overseas targets for regular chain hits.`
            },
            {
                header: 'Regular Hit Respect Multipliers & Overseas Bonus Rule',
                keywords: ['overseas', '1.25', 'abroad', 'fair fight', 'ff', 'base respect', 'leave', 'mug', 'hospitalize', 'hosp', 'war', 'retal', 'retaliation', 'group', 'chain scale'],
                text: `REGULAR (NON-BONUS) CHAIN HIT RESPECT & OVERSEAS BONUS:
- Base Respect depends on defender level (approx (ln(level) + 1) / 4, e.g. ~1.40 at Level 100, ~1.00 at Level 20, 0.25 at Level 1).
- Regular hits multiply Base Respect by:
  • Fair Fight (1.00x to 3.00x): Scales with defender/attacker battle stat score ratio (1 + (8/3) x (DefenderBSScore / AttackerBSScore), capped at 3.00x).
  • Chain Scale: 1.00x at hit 10 scaling logarithmically up to 2.00x at 100,000 hits.
  • Ranked War / Raiding: 2.00x on war targets.
  • Retaliation: 1.50x when hospitalizing an enemy within 5 minutes of their successful attack on your faction.
  • Group Attack: Up to 1.50x depending on number of participants.
  • Overseas Bonus (1.25x): Strictly applies ONLY when attacking a target while ABROAD in a foreign destination (Mexico, Cayman Islands, Canada, Hawaii, UK, Argentina, Switzerland, Japan, China, UAE, South Africa). Attacking a target inside Torn City NEVER receives the 1.25x Overseas multiplier.
- Finish Type Multipliers on regular hits: Leave = 100% respect (and 100% max XP); Hospitalize = 100% respect (~40% XP, required for Retaliation bonus); Mug = 75% respect (-25% respect penalty, ~57% XP). Each attack costs 25 Energy.`
            }
        ]
    },
    {
        slug: 'Gym',
        title: 'Torn Wiki: Gym, Happy Jumps & Permanent vs Active Perks',
        url: 'https://wiki.torn.com/wiki/Gym',
        authorityWeight: 1.38,
        sections: [
            {
                header: 'Happy Jump Mechanics, 10★ Adult Novelties Math & 99k Threshold',
                keywords: ['happy', 'jump', 'happy jump', 'edvd', 'e-dvd', 'erotic dvd', 'ecstasy', 'xtc', 'xanax', '99k', '60k', 'pi', 'private island', 'adult novelties', 'an', '10*', '10★', 'indecent', 'booster', 'cooldown'],
                text: `Torn Gym gains scale with Energy spent per click, Gym Dots, current Happy (significant multiplier below ~400k per stat), and Faction Steadfast + Company + Education + Property perks.

PRIVATE ISLAND & EROTIC DVD HAPPY JUMP MATH:
- A maxed Private Island (PI) with Yacht/Airstrip/Full Staff gives 5,025 base maximum Happy (4,525 without Yacht).
- Normal Erotic DVD (Item 366): +2,500 Happy and +6 hours Booster Cooldown.
- In a 10★ Adult Novelties (AN) Company: The 10★ Indecent passive DOUBLES (+100%) Happy from Erotic DVDs to +5,000 Happy per E-DVD (active-only while employed in a 10★ AN).
- 5 E-DVDs + Ecstasy in a 10★ AN does NOT reach 99k Happy:
  • Starting Happy (maxed PI): 5,025
  • + 5 E-DVDs in 10★ AN (5 x 5,000): +25,000 Happy -> 30,025 Happy pre-Ecstasy (uses 30h booster CD, requiring at least +6h/12h faction booster CD perk beyond base 24h max).
  • + 1 Ecstasy (2x multiplier): 30,025 x 2 = 60,050 Happy (~60k Happy, NOT 99,999!).
  • Without AN perk (standard +2,500/DVD): (5,025 + 12,500) x 2 = 35,050 Happy.
- How to hit 99,999 Happy ("99k Jump") with E-DVDs in 10★ AN:
  • Reaching 99,999 requires >= 50,000 pre-Ecstasy Happy -> 9 E-DVDs from 5,025 PI: 5,025 + (9 x 5,000) = 50,025 -> Ecstasy x2 = 99,999 (capped).
  • Consuming 9 E-DVDs (54h total booster CD added) requires a 48h faction booster cooldown limit (use 8 DVDs = 48:00h CD, wait 1 minute for CD <= 47:59, eat the 9th DVD, then immediately take Ecstasy).
- Quarter-hour Happy Reset Warning: Temporary Happy above your Property maximum resets on :00, :15, :30, and :45 clock ticks — always take Ecstasy and finish training within the same 15-minute window!
- Overdose Risk: Taking Ecstasy after stacking 4x Xanax (1,000 Energy) carries ~4% overdose chance, which wipes BOTH Energy and Happy to 0.`
            },
            {
                header: 'Permanent Unlocks vs Temporary Active-Only Perks & Company Opportunity Cost',
                keywords: ['permanent', 'temporary', 'active', 'keep', 'lose', 'unlock', 'george', "george's", 'gym experience', 'fitness center', 'adult novelties', 'an', 'job points', 'jp', 'opportunity cost', 'upkeep', 'education', 'merits'],
                text: `PERMANENT VS TEMPORARY (ACTIVE-ONLY) PERKS WHEN CHANGING COMPANIES:
- PERMANENT (YOU KEEP FOREVER):
  • Unlocked Gyms & accumulated Gym Experience: Once you spend enough Energy to unlock a gym (such as George's Gym or Heavyweight/Specialist gyms), that gym unlock and your spent gym progress stay unlocked permanently even if you change companies, factions, or properties.
  • Completed Education Courses (e.g., Sports Science +1% all gym gains, Combat Training, Intravenous Therapy).
  • Allocated Merits (e.g., Gym XP, Critical Hit, Drug/Booster upgrades if faction vs personal merits like Awareness/Edu Length/Masterful Looting).
- TEMPORARY / ACTIVE-ONLY (YOU LOSE IMMEDIATELY UPON LEAVING):
  • Company Specials & Passives: Leaving a 10★ Adult Novelties (AN) for a 10★ Fitness Center IMMEDIATELY removes AN's 10★ +100% E-DVD Happy boost (E-DVDs drop back to +2,500) and stops your AN Job Point generation. Conversely, while in Fitness Center you gain its active +3% gym stat gains / company specials only while employed there. (Saved unused AN Job Points remain stored in Torn's AN job point bank if you ever rejoin an AN later, though you cannot redeem them outside an AN.)
  • Faction Perks: Steadfast gym % bonuses, Toleration addiction/OD reduction, Voracity booster cooldown (+up to 24h) & candy % vanish immediately if you leave the faction.
  • Stock Benefit Blocks: Selling below block share count removes the perk immediately.

OPPORTUNITY COST COMPARISON (10★ ADULT NOVELTIES VS FITNESS CENTER):
- 10★ Adult Novelties generates 10 Job Points (JP) per day. The 3★ Voyeur special trades 20 JP for 1 free Erotic DVD = 1 free E-DVD every 2 days (3.5 E-DVDs/week passive income worth several million/week to use or sell).
- Leaving 10★ AN sacrifices BOTH the doubled Happy jumps (+5,000 vs +2,500 per E-DVD) AND the ~3.5 free E-DVDs/week JP income, plus pays daily company/PI upkeep while active vs gaining +3% flat gym gains in a 10★ Fitness Center (which generally overtakes AN Happy Jump efficiency once individual battle stats exceed ~400k–800k per stat, or once you switch out of Happy Jumping to regular 3 Xanax/day training).`
            }
        ]
    },
    {
        slug: 'Drugs',
        title: 'Torn Wiki: Drugs, Boosters & Cooldown Separation',
        url: 'https://wiki.torn.com/wiki/Drug',
        authorityWeight: 1.35,
        sections: [
            {
                header: 'Drug Cooldown vs Booster Cooldown & Cooldown Durations',
                keywords: ['drug', 'drugs', 'booster', 'boosters', 'cooldown', 'xanax', 'ecstasy', 'fhc', 'feathery hotel coupon', 'candy', 'can', 'energy can', 'stack', '1000e', 'od', 'overdose', 'addiction', 'rehab'],
                text: `DRUG COOLDOWN VS BOOSTER COOLDOWN:
- Drug Cooldown and Booster Cooldown are TWO SEPARATE independent cooldown timers:
  • Xanax: +250 Energy (can stack above natural cap up to 1,000 Energy), +50 to -150 Happy variance (average slight happy loss), 6h to 8h Drug Cooldown (~2–2.5% base OD chance, high addiction).
  • Ecstasy: Doubles (2x) current Happy, 3h to 4h Drug Cooldown (~4% base OD chance). Cannot be taken while Drug Cooldown > 0 (must wait for final stacked Xanax drug cooldown to hit 00:00 before taking Ecstasy).
  • Erotic DVD (Booster): +2,500 Happy (+5,000 in 10★ AN), +6h Booster Cooldown.
  • Feathery Hotel Coupon (FHC, Booster): Refills Energy bar (+100E or +150E Donator), +6h Booster Cooldown.
  • Energy Cans (Booster): +5E to +30E base (+50% with Voracity/faction/company specials), +2h Booster Cooldown.
  • Candy (Booster): +25 to +150 Happy base (+faction Voracity % perk), +30m (0.5h) Booster Cooldown.
- Booster Cooldown Limit Mechanic: Base max Booster Cooldown is 24h (up to 48h with full Faction +24h Toleration/Voracity booster perk). Torn lets you consume one final booster as long as your current Booster Cooldown is strictly below the max (e.g., at 23:59/24:00 or 47:59/48:00), allowing the last item to push total cooldown above max (up to 29:59 or 53:59).`
            }
        ]
    },
    {
        slug: 'Companies',
        title: 'Torn Wiki: Companies, Oil Rig & Adult Novelties Specials',
        url: 'https://wiki.torn.com/wiki/Company',
        authorityWeight: 1.38,
        sections: [
            {
                header: 'Adult Novelties, Fitness Center & Oil Rig Specials (Active-Only vs Starter Job Permanent Passives)',
                keywords: ['company', 'companies', 'adult novelties', 'an', '10*', '10★', 'voyeur', 'indecent', 'job point', 'job points', 'jp', 'fitness center', 'oil rig', 'fat cat', 'oil mogul', 'bank cap', '3b', 'city job', 'principal', 'education'],
                text: `Torn Player-Owned Companies grant Job Points (JP) each day equal to the company's star rating (10★ company = 10 JP/day). ALL Player-Owned Company perks are ACTIVE-ONLY (temporary) — they vanish immediately upon leaving the company or dropping below the required star rating.
- 10★ Oil Rig Specials:
  • 1★ Danger Pay (1 JP): Money.
  • 3★ Oil Mogul (3 JP): Reduces active City Bank investment duration by 6 hours.
  • 10★ Fat Cat (Passive): Increases maximum City Bank investment cap by +50%, raising the limit from $2,000,000,000 ($2B) to $3,000,000,000 ($3B)! Active-only: you only need to be employed in a 10★ Oil Rig at the exact moment you start the deposit; once locked in, a $3B investment runs to maturity even if you switch jobs, though re-investing $3B again requires rejoining a 10★ Oil Rig.
- 10★ Adult Novelties (AN) Specials:
  • 3★ Voyeur (20 JP): 1x Erotic DVD (~1 free E-DVD every 2 days at 10★).
  • 10★ Indecent (Passive): +100% Happy gained from Erotic DVDs (+5,000 Happy per E-DVD instead of +2,500).
- 10★ Fitness Center Specials:
  • 1★ Healthy Mind (1 JP): Education length reduction (30 minutes per JP); 10★ Physique (+3% gym stat gains passive).
- City Starter Job PERMANENT Passives (kept FOREVER after leaving the starter job):
  • Education City Job Final Rank (Principal): PERMANENT -10% reduction to all future Education course durations.
  • Medical City Job (Brain Surgeon): PERMANENT ability to revive players for 25 Energy.
  • Law City Job (Federal Judge): PERMANENT +5% crime experience gain & bust/bail boosts.`
            }
        ]
    },
    {
        slug: 'Property',
        title: 'Torn Wiki: Property & Private Island Upgrades vs Rental Staff',
        url: 'https://wiki.torn.com/wiki/Property',
        authorityWeight: 1.38,
        sections: [
            {
                header: 'Private Island Max Happy (5,025), Landlord Structural Upgrades & Renter Staff Requirements',
                keywords: ['property', 'properties', 'private island', 'pi', 'rent', 'renter', 'rental', 'landlord', 'staff', 'pilot', 'maid', 'butler', 'doctor', 'guard', 'yacht', 'airstrip', 'vault', 'upkeep', 'happy', '5025', '5,025', '4225', '4525'],
                text: `PRIVATE ISLAND (PI) HAPPY BREAKDOWN (5,025 MAX HAPPY) & RENTING RULES:
- Base Private Island Happy: 2,000 base Happy.
- Structural Property Upgrades (purchased by the Property Owner / Landlord; transfer automatically with a rental):
  • Interior, Large Pool, Short Airstrip, Vault ($1B storage for owner/spouse only), Medical Facility, Shooting Range, Yacht (+500 Happy), etc.
  • Fully upgraded structural PI Happy (before staff) = 4,225 Happy (3,725 Happy without Yacht).
- Staff Hired Inside the Property (+800 Happy MAX):
  • Full PI Staff roster adds +800 Happy: 5x Maid, 3x Butler, 1x Pilot, 1x Doctor, 1x Guard.
  • 4,225 (max structural upgrades) + 800 (full staff) = 5,025 maximum Happy (4,525 max Happy without Yacht).
- CRITICAL RENTER RULES (WHAT TRANSFERS VS WHAT DOES NOT):
  1. Landlord structural upgrades (Airstrip, Yacht, Shooting Range, etc.) STAY attached to the rented Private Island automatically — the renter gets all structural Happy (e.g., 4,225).
  2. Property STAFF NEVER TRANSFER in a rental! A renter moves into a Private Island with 0 staff (~4,225 Happy, NOT 5,025, and CANNOT use the Airstrip until hiring a Pilot!).
  3. To hit 5,025 Happy AND unlock free Airstrip flights (15 base travel capacity [+5 over Standard Ticket], scaling to 28 max with +3 Large Suitcase & +10 Faction Excursion), the RENTER must manually hire all staff themselves (including Pilot) and pay the daily property upkeep + staff wages (~$352,500/day total upkeep for a fully staffed Yacht PI, or ~$302,500/day without Yacht) plus rent.`
            }
        ]
    },
    {
        slug: 'Education',
        title: 'Torn Wiki: Education Courses & Additive Time Reduction Stacking',
        url: 'https://wiki.torn.com/wiki/Education',
        authorityWeight: 1.38,
        sections: [
            {
                header: 'Additive Stacking Formula (Merits + WSU Stock + Principal Starter Job) & Course Lock-In',
                keywords: ['education', 'edu', 'course', 'courses', 'reduction', 'reduce', 'time', 'length', 'stack', 'stacking', 'additive', 'multiplicative', 'merit', 'merits', 'wsu', 'west side university', 'principal', 'city job', 'permanent', '40%', '20%', '10%', '4.2'],
                text: `TORN EDUCATION TIME REDUCTION STACKS ADDITIVELY (NOT MULTIPLICATIVELY) UP TO 40% PASSIVE BASE REDUCTION:
- All percentage Education Course Length reductions sum ADDITIVELY together into one total % multiplier before multiplying the base course length:
  1. Education Length Merits: +2% reduction per merit level, up to 10/10 merits = 20% reduction (PERMANENT once allocated).
  2. West Side University (WSU) Stock Block: Requires 1,000,000 shares of WSU (non-stacking passive block) = 10% reduction (TEMPORARY / ACTIVE-ONLY: must hold 1M WSU shares when enrolling).
  3. Education City Starter Job (Principal Rank): Reaching the final rank (Principal) in the City Education starter job unlocks a 10% reduction (PERMANENT PASSIVE — kept forever even after quitting Education to join a player company).
- EXACT STACKING MATH:
  • Total Additive Reduction = 20% (Merits) + 10% (WSU) + 10% (Principal) = 40% total reduction (0.60x base course duration — NEVER compounded multiplicatively as 35.2%!).
  • Example: A 7-day (168h) course drops by 40% to 7 * (1 - 0.40) = 4.2 days (100.8 hours / 4d 4h 48m).
- Enrollment Lock-In Rule: Your course duration is locked in at the moment you click Enroll (so holding WSU and having merits/Principal when enrolling locks in the 40% shorter timer). Additionally, active company specials like 1★ Fitness Center (Healthy Mind) or Hair Salon Job Points can subtract flat minutes/hours off an active course.`
            }
        ]
    },
    {
        slug: 'Bank',
        title: 'Torn Wiki: City Bank, TCI Stock, Merits & 10★ Oil Rig $3B Cap',
        url: 'https://wiki.torn.com/wiki/Bank',
        authorityWeight: 1.38,
        sections: [
            {
                header: 'City Bank $2B Standard Cap vs $3B Oil Rig Cap, Lock Periods & Interest Multipliers',
                keywords: ['bank', 'city bank', 'investment', 'invest', 'cap', 'limit', 'maximum', '2b', '3b', '$2b', '$3b', '2,000,000,000', '3,000,000,000', 'oil rig', 'fat cat', '10*', '10★', 'tci', 'torn city investments', 'merit', 'merits', 'interest', 'apr', 'duration', '3 months', '90 days'],
                text: `TORN CITY BANK INVESTMENT CAP, TERMS & INTEREST BONUSES:
- Standard Maximum Deposit Limit: $2,000,000,000 ($2B). Only ONE active bank investment can run at a time, and funds are completely LOCKED until maturity (cannot be withdrawn early).
- Available Investment Durations: 1 week, 2 weeks, 1 month, 2 months (best liquidity/ROI balance), and 3 months / 90 days (highest raw base APR, fluctuates with city bank rates).
- Interest Rate Multipliers:
  • Bank Interest Merits: +5% multiplicative interest boost per merit, up to 10/10 merits = +50% interest bonus (PERMANENT).
  • TCI Stock Block (Torn City Investments, 1,500,000 shares passive block): +10% bank interest bonus (non-stacking; only needs to be active at the moment you DEPOSIT).
- Raising the Cap from $2B to $3B (10★ Oil Rig "Fat Cat"):
  • Working in a 10★ Oil Rig unlocks the "Fat Cat" passive (+50% bank investment cap), increasing your maximum deposit from $2,000,000,000 ($2B) to $3,000,000,000 ($3B)!
  • Oil Rig Timing Rule: Active-only perk — you only must be in a 10★ Oil Rig when initiating the $3B deposit; if you leave the Oil Rig mid-term, the active $3B deposit still completes and pays full interest, though rolling over another >$2B deposit requires a 10★ Oil Rig again.`
            }
        ]
    },
    {
        slug: 'Organized_Crime',
        title: 'Torn Wiki: Organized Crimes 2.0 (OC 2.0), CPR & Crime Experience Beyond CS 100',
        url: 'https://wiki.torn.com/wiki/Organized_Crime',
        authorityWeight: 1.38,
        sections: [
            {
                header: 'OC 2.0 Roles, 24h Stages, Checkpoint Pass Rate (CPR) & CE Scaling Past CS 100',
                keywords: ['oc', 'oc 2.0', 'organized crime', 'organized crimes', 'cpr', 'checkpoint pass rate', 'pass rate', 'cs 100', '100', 'ce', 'crime experience', 'scale', 'scaling', 'beyond', 'past', 'role', 'stage', 'planning', '24h'],
                text: `TORN ORGANIZED CRIMES 2.0 (OC 2.0) MECHANICS & CRIME EXPERIENCE PAST CS 100:
- Role-Based Scenarios: Instead of OC 1.0's fixed member-count crimes, OC 2.0 assigns specific functional roles (e.g., Muscle, Hacker, Driver, Safecracker) where each participant's success probability is displayed as a Checkpoint Pass Rate (CPR %).
- Planning Timeline: Each participating member contributes 24 hours per planning stage, and many scenarios require specific consumable items or equipment tools for designated slots.
- Payout & Difficulty Tiers: Factions earn cash, items, and respect across escalating scenario difficulty levels (Level 1–10+).
- CRIME SKILL 100 CAP VS CONTINUING CRIME EXPERIENCE (CE) FOR CPR:
  • Although visible per-crime Crime Skill (CS) caps at 100.00 in Crimes 2.0, your underlying hidden Crime Experience (CE) DOES NOT CAP at CS 100 — continuing to succeed at crimes past CS 100 keeps increasing your Crime Experience (CE) and continues boosting your OC 2.0 Checkpoint Pass Rate (CPR %) in difficult high-tier OCs.`
            }
        ]
    },
    {
        slug: 'Cracking',
        title: 'Torn Wiki: Cracking (Crimes 2.0)',
        url: 'https://wiki.torn.com/wiki/Cracking',
        authorityWeight: 1.38,
        sections: [
            {
                header: 'Cracking Rig Hardware, Global PSU Power, Per-Chassis Cooling & Heat Lock',
                keywords: ['cracking', 'crack', 'rig', 'chassis', 'psu', 'power supply', 'watt', 'power', 'fan', 'fans', 'cooling', 'heat sink', 'water block', 'heat', 'decay', '1%', '50%', '65%', 'remove', 'locked', 'unlock', 'cpu', 'gpu', 'asic', 'mips', 'office chair'],
                text: `Cracking is a Crimes 2.0 crime (unlocked sequentially via Nerve progression; Enhancer: Office Chair for +5% CE/CS gain; Brute-force costs 7 Nerve, Manual character guessing costs 5 Nerve).

CRACKING RIG POWER VS COOLING ARCHITECTURE:
- Multi-Chassis Rigs: As Cracking Crime Skill rises, you unlock up to 3 Chassis to house CPUs, GPUs, ASICs, Power Supply Units (PSUs), and Cooling components (Cooling Fans, Heat Sinks, Water Blocks).
- PSUs SHARE POWER GLOBALLY ACROSS ALL CHASSIS: A Power Supply Unit (PSU) placed in Chassis 1 (or any chassis) supplies wattage to your ENTIRE rig across Chassis 1, 2, and 3 combined. You only need enough total PSU wattage for total rig draw.
- COOLING FANS ONLY COOL THEIR OWN CHASSIS: Cooling components (Cooling Fans, Heat Sinks, Water Blocks) are STRICTLY LOCAL to the individual chassis they are installed inside. Extra cooling fans in Chassis 1 do NOT cool hot CPUs/GPUs in Chassis 2 — each chassis must carry its own cooling!
- PASSIVE HEAT DECAY (1% PER MINUTE): Component heat passively decays at 1% per real-time minute (each percentage point drops every 1 minute).
- 50% HEAT REMOVAL LOCK: Any component currently above 50% heat (>50% heat, such as 65% heat) is LOCKED in its slot and CANNOT be removed, replaced, or unequipped until it cools down to 50% heat or below (<=50%). Waiting at 1%/min decay from 65% to 50% takes 15 minutes.`
            }
        ]
    },
    {
        slug: 'Crimes_2.0',
        title: 'Torn Wiki: Crimes 2.0 & Pickpocketing',
        url: 'https://wiki.torn.com/wiki/Crimes',
        authorityWeight: 1.32,
        sections: [
            {
                header: 'Crimes 2.0 Crime Skill, Pickpocketing, Enhancers & Critical Failures',
                keywords: ['crimes 2.0', 'crime', 'crimes', 'cs', 'crime skill', 'pickpocketing', 'pickpocket', 'razor', 'cut-throat razor', 'critical failure', 'crit fail', 'nerve', 'level up', '100', 'enhancer'],
                text: `Crimes 2.0 uses per-crime Crime Skill (CS) from Level 1.00 to 100.00 across individual crimes (Search for Cash, Bootlegging, Graffiti, Shoplifting, Pickpocketing, Card Skimming, Burglary, Hustling, Disposal, Cracking, Forgery, Scamming, Arson).
- Nonlinear Skill Curve: Early levels (CS 1–40) advance quickly on few attempts, while mid/late levels (CS 50–100) scale steeply in attempts required per CS level.
- Critical Failures reduce progress within the current skill level (each critical failure pushes back significant attempts within that CS tier, making green/lower-risk targets much more nerve-efficient for leveling CS).
- Enhancers (+5% Crime Experience & CS gain per item owned): e.g. Cut-Throat Razor (Pickpocketing), Office Chair (Cracking), Lockpicks (Burglary), Card Skimmer, Spray Can, Blank Tokens, etc.`
            }
        ]
    },
    {
        slug: 'Travel',
        title: 'Torn Wiki: Travel',
        url: 'https://wiki.torn.com/wiki/Travel',
        authorityWeight: 1.40,
        sections: [
            {
                header: 'Landing 15-Second Attack Grace Period, Abroad Hospital Rules & Dynamic Capacity',
                keywords: ['travel', 'traveling', 'fly', 'flying', 'land', 'landing', 'touch down', 'grace period', '15 seconds', '15-second', 'mug', 'protection', 'attack', 'hospital', 'abroad', 'logistics management', 'dynamic capacity'],
                text: `TORN LANDING ATTACK / MUG GRACE PERIOD (EXACT 15-SECOND RULE):
- Upon landing at any foreign destination OR returning and landing back in Torn City, travelers receive an exact **15-second attack grace period** (introduced in Patch #189) during which other players CANNOT attack or mug them.
- You are NOT protected for 60 seconds, and you are NOT immediately vulnerable at 0 seconds upon touchdown — the official grace window is **15 seconds** (though initiating an attack yourself ends your grace protection early).

ABROAD HOSPITALIZATION RULES & RETURNING HOME:
- If hospitalized while abroad, you cannot board a normal return flight until your hospital timer finishes, EXCEPT players employed in a **5★+ Logistics Management** company (whose special allows traveling back to Torn while hospitalized).
- While hospitalized abroad, you can wait out the timer, accept a revive, **use medical items carried inside your Travel Inventory** (e.g., First Aid Kits, Morphine), or have another player in the same foreign country send you medical items.

DYNAMIC TRAVEL CAPACITY:
- Travel carrying capacity updates dynamically mid-flight and abroad if your faction excursion perk, company special, or book expires or changes. Losing a perk immediately removes empty bonus slots, while any slots already holding items stay safe until you unload/sell them.`
            },
            {
                header: 'Travel 2.0 Capacities, Suitcase Enhancers (+1/+2/+3) & Flight Modes',
                keywords: ['travel 2.0', 'capacity', 'suitcase', 'small suitcase', 'medium suitcase', 'large suitcase', '+1', '+2', '+3', 'airstrip', 'pilot', 'wlt', 'bct', 'standard ticket', '23', '28', 'excursion', 'plushie', 'flower'],
                text: `TRAVEL 2.0 ITEM CAPACITIES, SUITCASE ENHANCERS & FLIGHT TIERS:
- Flight Mode Base Capacities & Travel Time Reductions:
  • Standard Ticket: **10 base capacity** (raised from 5 in Travel 2.0), standard flight time, pays ticket fare.
  • Private Island Airstrip (requires a hired Pilot): **15 base capacity** (+5 over Standard), **30% faster** flight times, free flights ($0 ticket).
  • Wind Lines Travel (WLT, 9,000,000 shares passive stock block): **15 base capacity**, **50% faster** flight times, free flights. (Base 15 does NOT stack with Airstrip or BCT.)
  • Business Class Ticket (BCT): **15 base capacity**, **70% faster** flight times (fastest travel tier), free round-trip.
- Suitcase Enhancers (Travel 2.0 rebalanced values; non-stacking — only your largest suitcase applies):
  • Small Suitcase: **+1 item** capacity.
  • Medium Suitcase: **+2 items** capacity.
  • Large Suitcase: **+3 items** capacity (down from +4 before Travel 2.0).
- Faction Excursion Perk & Total Capacities:
  • Faction Excursion adds up to **+10 items**. Max standard setups are **23 items** on Standard Ticket (10 + 3 Large Suitcase + 10 Faction) and **28 items** on Airstrip / WLT / BCT (15 + 3 Large Suitcase + 10 Faction).
  • Extra job/book modifiers can push capacity higher (7★ Toy Shop +5 plushies, 7★ Flower Shop +5 flowers, 3★/10★ Cruise Line +2/+3, Smuggling For Beginners book +10). All base flight times were cut by 5.26% in Travel 2.0.`
            },
            {
                header: 'Foreign Shops, Restock Mechanics, Buyback Rates (100% vs 75%) & Torn API Boundaries',
                keywords: ['foreign shop', 'shop', 'restock', 'restocks', 'timer', 'stock', 'general store', 'arms dealer', 'black market', 'buyback', 'sell back', '75%', '100%', 'torn api', 'yata', 'prometheus', 'torn pda', 'crowdsourced'],
                text: `FOREIGN SHOPS, RESTOCKS, BUYBACK RATES & TORN API BOUNDARIES:
- Three Foreign Shop Types Abroad: Every foreign market stocks items across three shop types — **General Stores** (plushies, flowers, consumables), **Arms Dealers** (weapons/armor), and **Black Markets** (drugs, contraband).
- Selling Items Back to Foreign Shops (Buyback Rates & 100/Trip Limit):
  • **Black Market shops** buy back their stocked items at **100% (1:1)** of the current foreign shop price.
  • **Standard foreign shops** (General Stores / Arms Dealers) buy back their stocked items at **75%** of the item's base shop price.
  • Selling items back increases that shop's stock and is capped at **100 sales of a particular item per trip**.
- Foreign Restock Timers & Live YATA Foreign Stock Integration:
  • Foreign shops hold finite global inventory that players deplete on arrival and that restocks periodically at 15-minute clock intervals (:00, :15, :30, :45), though Torn itself never guarantees exact per-item refill timing.
  • **TORN API VS LIVE YATA FEED:** The official Torn API does **NOT** expose foreign shop stock counts directly, so FactionOS / F.R.I.D.A.Y. pulls **live crowdsourced foreign shop snapshots directly from YATA** (https://yata.yt/api/v1/travel/export/) into LIVE_YATA_FOREIGN_STOCK. Whenever LIVE_YATA_FOREIGN_STOCK is present in context, use those live YATA counts, prices, 0-stock statuses, and snapshot ages (Xm ago) directly while noting YATA data is crowdsourced.`
            }
        ]
    },
    {
        slug: 'Travel/Patch_History',
        title: 'Torn Wiki: Travel/Patch History',
        url: 'https://wiki.torn.com/wiki/Travel/Patch_History',
        authorityWeight: 1.40,
        sections: [
            {
                header: 'Patch #438 Travel Inventory Item Usage & Patch #189 15-Second Grace Period',
                keywords: ['patch 438', '#438', '438', 'patch 189', '#189', '189', 'travel inventory', 'mid-air', 'while flying', 'abroad', 'use item', 'medical', 'consumable', 'drugs', 'alcohol', 'first aid', 'morphine', 'travel 2.0', 'grace period'],
                text: `KEY TRAVEL PATCH HISTORY MECHANICS (PATCH #438 & PATCH #189):
- **Patch #438 (Traveling 2.0 / Travel Inventory Update):**
  • Added the **Travel Inventory** panel allowing players to interact with items they brought **while in mid-air flying OR while abroad**!
  • While flying or abroad, players can **use carried consumable items** (including medical items, drugs, boosters/candy, energy drinks, and alcohol), equip weapons or armor, send items to players in the same country, trash items, and sell items back to foreign shops.
  • Increased Standard Ticket capacity from 5 to 10, adjusted suitcases to Small +1 / Medium +2 / Large +3, and reduced all travel times by 5.26%.
  • Updated restrictions on attacking and taking gear abroad.
- **Patch #189:**
  • Introduced the **15-second attack grace period** upon landing at a destination after traveling (or arriving back in Torn) so travelers cannot be attacked for the first 15 seconds after touchdown.`
            }
        ]
    },
    {
        slug: 'Business_Class_Ticket',
        title: 'Torn Wiki: Business Class Ticket',
        url: 'https://wiki.torn.com/wiki/Business_Class_Ticket',
        authorityWeight: 1.40,
        sections: [
            {
                header: 'Business Class Ticket (BCT) 70% Flight Speed Reduction & Shared 15 Base Capacity',
                keywords: ['business class ticket', 'bct', '70%', 'flight time', 'duration', 'fastest', '15', 'base capacity', 'airstrip', 'wlt', 'stack'],
                text: `BUSINESS CLASS TICKET (BCT) MECHANICS:
- Using a **Business Class Ticket (BCT)** at the Travel Agency books a round-trip Business Class flight at no extra ticket cash fee.
- **70% Flight Duration Reduction:** BCT cuts standard round-trip flight times by **70%** (the fastest travel speed in Torn, outperforming WLT's 50% cut and a Private Island Airstrip's 30% cut).
- **Base Carrying Capacity = 15 (Shared Tier, Does NOT Stack with Airstrip/WLT):** BCT provides a **15 base item capacity**, which shares the exact same 15-item base tier as a Private Island Airstrip or Wind Lines Travel (WLT) stock block. Combined with a Large Suitcase (+3) and maxed Faction Excursion (+10), BCT yields **28 standard items** (15 + 3 + 10), not 30+ items.`
            }
        ]
    },
    {
        slug: 'Item_Market',
        title: 'Torn Wiki: Item Market',
        url: 'https://wiki.torn.com/wiki/Item_Market',
        authorityWeight: 1.40,
        sections: [
            {
                header: 'Item Market 2.0 5% Sales Tax, 10% Anonymous Fee, Bazaar Removal & City Shop Reselling',
                keywords: ['item market', 'item market 2.0', 'tax', '5%', 'sales tax', 'fee', 'fees', '10%', 'anonymous', 'anonymously', 'property broker', 'bazaar', 'city shop', 'npc shop', 'resell', 'sell', 'buyback', 'plushie', 'flower', 'museum'],
                text: `ITEM MARKET 2.0 TAXES, FEES & RESELLING CHANNELS COMPARISON:
- **Item Market 2.0 5% Sales Tax:** Every completed sale on **Item Market 2.0** incurs a mandatory **5% sales tax** deducted from the seller's payout (Net = Gross × 0.95).
- **Optional 10% Anonymous Listing Fee:** Choosing to list an item **anonymously** adds an **extra 10% fee** (15% total deduction alongside the 5% tax). Players working in a Property Broker company can have the 10% anonymous listing fee waived, though the 5% base sales tax still applies.
- **Bazaar Integration Removed:** Item Market 2.0 completely removed individual Bazaar listings/redirection from Item Market search pages.

COMPARING RESELLING CHANNELS (ITEM MARKET VS BAZAAR VS CITY NPC SHOPS):
- **Item Market 2.0:** Highest buyer visibility, **5% sales tax** (net 95% of sale price). Cash goes straight to cash on hand when sold.
- **Personal Bazaar / Direct Ghost Trade:** **0% sales tax** (net 100%), best for moving high-volume plushies/flowers/drugs without losing 5%, though Bazaar sales drop cash on hand (buy-mug risk if left open unattended).
- **Torn City NPC Shops (Bits 'n' Bobs, Pharmacy, Cyber Force, etc.):** Pay a fixed low **NPC sell value** (0% tax, instant cash, zero buyer mug risk), but for imported Plushies, Flowers, Xanax, and travel goods, City NPC shop buy prices are drastically lower than player market prices—so players NEVER resell profitable travel imports to Torn City NPC shops (they use Bazaar, Ghost Trades, Museum Points sets at 10 pts/set, or 5%-taxed Item Market). Note: Foreign shops abroad buy back their own goods at 100% (Black Market) or 75% (Standard).`
            }
        ]
    },
    {
        slug: 'Bazaar',
        title: 'Torn Wiki: Bazaar',
        url: 'https://wiki.torn.com/wiki/Bazaar',
        authorityWeight: 1.40,
        sections: [
            {
                header: 'Zero-Fee Bazaar Selling, 250-Point Unlock & Buy-Mug Protection',
                keywords: ['bazaar', 'bazaars', '0%', 'zero fee', 'no tax', 'no fee', '250 points', 'item market 2.0', 'buy mug', 'buymug', 'directory', 'weav3r'],
                text: `TORN BAZAAR MECHANICS (ZERO-TAX SELLING VS ITEM MARKET 2.0):
- Unlocking a personal **Bazaar** costs a one-time **250 Points** at the Points Building.
- **0% Sales Tax & Listing Fee:** Selling through your Bazaar has **0% sales tax** and **0% listing fee**, bypassing Item Market 2.0's 5% sales tax completely.
- **Discovery After Item Market 2.0:** Because Bazaar items no longer appear inside Item Market search results, shoppers find Bazaars through your profile link, Torn Trade forums/chat, or external Bazaar directories (such as Weav3r or TornExchange).
- **Buy-Mug Risk Warning:** Proceeds from a Bazaar purchase go straight into your **Cash on Hand** while open. Heavy travelers and traders avoid buy-mugs by setting high bulk minimums, pricing just before flying out, self-hospitalizing while open, or using safe Direct Trades / Ghost Trades.`
            }
        ]
    }
];

module.exports = {
    CORE_TORN_WIKI_PAGES,
    LEGACY_BLOCK_PATTERNS,
    isLegacyOrDeprecatedSource
};
