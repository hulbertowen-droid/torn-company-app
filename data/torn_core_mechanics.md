# Torn City Core Mechanics Reference

## Fair Fight Formula
- **Formula:** `FF = 1 + (8 / 3) * (DefenderBattleStats / AttackerBattleStats)`
- **Clamping:** Clamped between a minimum of `1.00x` and a maximum of `3.00x`.
- **Max Multiplier Threshold:** Reaches the maximum `3.00x` Fair Fight multiplier whenever the defender's total battle stats are at least `75%` (`0.75x`) of the attacker's total battle stats (including when the defender is stronger than the attacker).
- **Respect Impact:** Fair Fight directly multiplies base respect gained on winning hits (`Base Respect × FF × Chain Multiplier × War/Retal Modifiers`).

## Ranked War Score Decay
- **First 24 Hours:** Zero target decay during the first 24 hours of a Ranked War.
- **After 24 Hours:** Starting at hour 24, the required target lead decays by **1% of the original target score per hour** (e.g., on a `15,000` target, it decays by `150 pts/hr` after 24h) until one faction's lead reaches or exceeds the decayed target.

## Chain Mechanics & Milestones
- **Chain Timeout:** Each hit resets the chain cooldown timer to **5 minutes (300 seconds)**. If the timer hits `00:00`, the chain breaks and enters cooldown.
- **Bonus Respect Milestones:** `10, 25, 50, 100, 250, 500, 1,000, 2,500, 5,000, 10,000, 25,000, 50,000, 100,000`.
- **Chain Multiplier Scaling:** Increases with chain length from `1.00x` up to `2.00x` at `100+` hits (and higher at larger chains).

## Travel 2.0 & Item Market 2.0
- **Travel Capacity:** Base capacity (`5` standard, `10` with Airstrip / Private Island) + Suitcase (`+1` Small, `+2` Medium, `+3` Large) + Faction Excursion upgrades (up to `+10`).
- **Item Market 2.0 Tax:** Selling on the Item Market incurs a **5% tax**; selling via a personal Bazaar has **0% listing fee**.

## Training, Drugs & Medical Cooldowns
- **Xanax:** Grants `+250` energy, `+0` happy, and adds `6–8 hours` of drug cooldown (plus overdose risk). Can stack energy above max up to `1,000E`.
- **Ecstasy:** Doubles current happiness (used for Happy Jumps after stacking energy/EDVDs).
- **Medical Cooldown & Blood Bags:** Filling empty blood bags requires `150` life and adds medical cooldown; blood bags restore life and reduce hospital time.

## Organized Crimes 2.0 (OC 2.0)
- **States:** Crimes move through `Recruiting` (assigning members and required items to roles), `Planning` (countdown to readiness), and `Ready` (can be initiated by leadership).
- **CPR (Crime Pass Rate):** Each role has a minimum recommended CPR threshold by crime level to avoid critical failures and lost items.
