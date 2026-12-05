/* ══════════════════════════════════════════════════════════════════════════════
   FACTIONOS LIVE WARBOARD — ZERO-INPUT TRAJECTORY & DEEP MATCHUP ENGINE
   Strict isolation: loaded only by public/index.html.
   100% Automatic: pulls everything directly from Torn API & FF Scouter.
   ══════════════════════════════════════════════════════════════════════════════ */
(function () {
    'use strict';

    window.wbModulesReady = true;
    let trajChart = null;
    let statBracketsChart = null;
    let hourlyChart = null;
    let simCache = null;

    let deepDataCache = null;
    let deepLoading = false;
    let deepPollTimer = null;
    let rosterSortBy = 'threat';
    let warLedgerSide = 'enemy';
    let timelineMode = 'auto'; // 'auto' | 'forecast' | 'live'

    function esc(s) {
        return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }
    function fmtNum(n) { return Math.round(Number(n || 0)).toLocaleString(); }
    function fmtCompact(n) {
        const v = Number(n);
        if (!v || isNaN(v)) return '—';
        if (v >= 1e12) return `${(v / 1e12).toFixed(2)}T`;
        if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
        if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
        if (v >= 1e3) return `${(v / 1e3).toFixed(0)}K`;
        return String(Math.round(v));
    }
    function fmtCash(n) {
        const v = Number(n);
        if (!v || isNaN(v)) return '$0';
        if (v >= 1e12) return `$${(v / 1e12).toFixed(2)}T`;
        if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
        if (v >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
        if (v >= 1e3) return `$${(v / 1e3).toFixed(0)}K`;
        return `$${Math.round(v)}`;
    }
    function fmtTsTct(ts) {
        if (!ts) return '—';
        const d = new Date(ts * 1000);
        const mo = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()];
        return `${mo} ${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} TCT`;
    }
    function fmtCountdown(secs) {
        const s = Math.max(0, Math.floor(secs || 0));
        const d = Math.floor(s / 86400);
        const h = Math.floor((s % 86400) / 3600);
        const m = Math.floor((s % 3600) / 60);
        if (d > 0) return `${d}d ${h}h ${m}m`;
        return `${h}h ${m}m`;
    }
    function getAuthHeaders() {
        const h = {};
        const key = typeof window.getApiKey === 'function' ? window.getApiKey() : (localStorage.getItem('warboard_apikey') || '');
        const facId = typeof window.getMyCurrentFactionId === 'function' ? window.getMyCurrentFactionId() : '';
        if (key) h['x-api-key'] = key;
        if (facId) h['x-faction-id'] = facId;
        return h;
    }

    // ─── Synthetic 100v100 Simulation Generator (Includes Full Deep Matchup) ──
    function generateSimWorld() {
        if (simCache && (Date.now() - simCache._createdMs < 300000)) return simCache;
        const now = Math.floor(Date.now() / 1000);
        const warStart = now - 32 * 3600;
        const baseTarget = 15000;

        const friendly = [];
        const enemy = [];
        for (let i = 1; i <= 100; i++) {
            const fStats = Math.round(Math.pow(10, 6.2 + ((i * 19) % 34) / 10));
            const eStats = Math.round(Math.pow(10, 6.1 + ((i * 23) % 35) / 10));
            const st = i <= 26 ? 'Okay' : (i <= 84 ? 'Hospital' : (i <= 93 ? 'Traveling' : 'Abroad'));
            const onl = i <= 32 ? 'Online' : (i <= 54 ? 'Idle' : 'Offline');
            const fOnl = i <= 36 ? 'Online' : (i <= 58 ? 'Idle' : 'Offline');
            let until = 0;
            if (st === 'Hospital') {
                if (i <= 31) until = now + 220 + (i - 27) * 14;
                else if (i <= 36) until = now + 780 + (i - 32) * 16;
                else until = now + 90 + ((i * 73) % 1650);
            }
            const landingTime = st === 'Traveling' ? (now + 120 + (i % 7) * 180) : 0;

            friendly.push({
                id: String(2100000 + i),
                name: i === 1 ? (window.myName || 'Commander') : `SpiderUnit_${i}`,
                level: 35 + (i % 65),
                position: i <= 3 ? 'Officer' : 'Member',
                state: i <= 34 ? 'Okay' : (i <= 74 ? 'Hospital' : 'Traveling'),
                until: i > 34 && i <= 74 ? now + 180 + (i * 41) % 1400 : 0,
                statusDescription: i <= 34 ? 'Okay' : (i <= 74 ? 'In hospital for 14 mins' : 'Returning from Cayman Islands'),
                onlineStatus: fOnl,
                lastActionRelative: fOnl === 'Online' ? '1 min ago' : `${5 + (i % 180)} mins ago`,
                lastActionTimestamp: now - (fOnl === 'Online' ? 60 : (5 + (i % 180)) * 60),
                estStats: fStats,
                isConfirmed: i % 2 === 0,
                statSource: i % 2 === 0 ? 'Member Key' : 'FF Est',
                warAttacks: Math.max(0, 28 - (i % 26)),
                attacks: Math.max(0, 32 - (i % 26)),
                assists: i % 7,
                defends: i % 5,
                defendsWon: i % 4,
                hitsTaken: i % 9,
                warHitsTaken: i % 9,
                outsideHitsTaken: 0,
                score: Math.round(Math.max(0, (28 - (i % 26)) * 4.6)),
                warRespectEarned: Math.round(Math.max(0, (28 - (i % 26)) * 4.6) * 100) / 100,
                warRespectLeaked: Math.round(((i % 9) * 3.85) * 100) / 100,
                netWarRespect: Math.round(((Math.max(0, (28 - (i % 26)) * 4.6)) - ((i % 9) * 3.85)) * 100) / 100,
                warFlightSec: (i % 4 === 0) ? (1200 + i * 240) : 0,
                warFlightTrips: (i % 4 === 0) ? (1 + (i % 3)) : 0,
                networth: Math.round(2e8 + (i * 1.4e8)),
                hasPI: i <= 86,
                property: i <= 86 ? 'Private Island' : 'Castle',
                xantaken: 450 + i * 18,
                xanPerDay: Number((1.4 + (i % 12) * 0.12).toFixed(2)),
                refills: 180 + i * 6,
                cansUsed: 80 + i * 5,
                seUsed: i <= 3 ? 12 : 0,
                elo: 1350 + (i % 40) * 18,
                rankedWarHits: 240 + i * 9,
                attacksWon: 900 + i * 30,
                defendsWon: 90 + i * 4,
                lifeMax: 4200 + i * 35,
                hrsPerDay: Number((2.2 + (i % 8) * 0.35).toFixed(1)),
                activeStreak: 120 + i * 4,
                revivable: i % 4 === 0,
                avgWarHits: Math.max(2, 24 - (i % 20)),
                avgWarScore: Math.round(Math.max(10, (24 - (i % 20)) * 4.8)),
                companyTypeName: ['Oil Rig', 'Fitness Center', 'Adult Novelties', 'Nightclub'][i % 4],
                companyPerk: ['High Cash / Bank', '+3% Gym Gains', '2x EDVD Happy', '-50% OD'][i % 4]
            });

            enemy.push({
                id: String(3100000 + i),
                name: `HydraViper_${i}`,
                level: 32 + (i % 68),
                position: i <= 4 ? 'Captain' : 'Member',
                state: st,
                until,
                landingTime,
                statusDescription: st === 'Okay' ? 'Okay' : (st === 'Hospital' ? `Hospitalized by SpiderUnit_${(i % 25) + 1}` : (st === 'Traveling' ? 'Traveling to South Africa' : 'In Switzerland')),
                onlineStatus: onl,
                lastActionRelative: onl === 'Online' ? '0 mins ago' : `${12 + (i % 420)} mins ago`,
                lastActionTimestamp: now - (onl === 'Online' ? 30 : (12 + (i % 420)) * 60),
                estStats: eStats,
                revivable: i % 3 !== 0,
                reviveSetting: i % 3 !== 0 ? 'Everyone' : 'Faction',
                hasEarlyDischarge: st === 'Hospital' && i % 11 === 0,
                isInOc: i % 6 === 0,
                isOnWall: i <= 8,
                score: Math.round((30 - (i % 28)) * 4.1),
                warAttacks: Math.max(0, 25 - (i % 24)),
                attacks: Math.max(0, 27 - (i % 24)),
                claimedBy: i <= 2 ? 'Commander' : (i === 29 ? 'SpiderUnit_4' : null),
                claimTime: (i <= 2 || i === 29) ? (Date.now() - 18000) : null,
                timeline: Array.from({ length: 24 }, (_, h) => ((h >= 12 && h <= 22) || h <= 2) ? (1 + ((i + h) % 4)) : 0),
                networth: Math.round(1.6e8 + (i * 1.1e8)),
                hasPI: i <= 76,
                property: i <= 76 ? 'Private Island' : 'Mansion',
                xantaken: 390 + i * 15,
                xanPerDay: Number((1.1 + (i % 10) * 0.14).toFixed(2)),
                refills: 140 + i * 5,
                cansUsed: 60 + i * 4,
                seUsed: i === 1 ? 8 : 0,
                elo: 1320 + (i % 38) * 16,
                rankedWarHits: 210 + i * 7,
                attacksWon: 780 + i * 24,
                defendsWon: 75 + i * 3,
                lifeMax: 3900 + i * 30,
                hrsPerDay: Number((1.9 + (i % 7) * 0.3).toFixed(1)),
                activeStreak: 95 + i * 3,
                threatRating: Math.max(15, 96 - (i % 75)),
                winnableByUsCount: Math.min(95, Math.max(4, 100 - i)),
                optimalFfForUsCount: Math.min(35, 6 + (i % 24)),
                avgWarHits: Math.max(1, 21 - (i % 19)),
                avgWarScore: Math.round(Math.max(8, (21 - (i % 19)) * 4.5)),
                companyTypeName: ['Restaurant', 'Ladies Strip Club', 'Fitness Center', 'Law Firm'][i % 4],
                companyPerk: ['+25% Life & Flamethrower', '+25% Defense Passive', '+3% Gym Gains', 'Bust / Stealth'][i % 4]
            });
        }

        const snapshots = [];
        let ourScore = 0, theirScore = 0;
        for (let step = 0; step <= 192; step++) {
            const ts = warStart + step * 600;
            const hr = step / 6;
            ourScore += Math.round(44 + 28 * Math.sin(hr * 0.42));
            theirScore += Math.round(34 + 24 * Math.cos(hr * 0.36));
            if (step === 68) ourScore += 185;
            if (step === 132) ourScore += 320;
            const elH = Math.max(0, (ts - warStart) / 3600);
            const decayH = elH > 24 ? Math.floor(elH - 24) : 0;
            const curTarget = Math.max(150, Math.round(baseTarget * Math.max(0.01, 1 - decayH * 0.01)));
            snapshots.push({
                ts, ourScore, theirScore, lead: ourScore - theirScore, currentTarget: curTarget,
                ourChain: step > 165 ? 241 - (192 - step) * 2 : (step % 70) + 12,
                theirChain: (step % 48) + 8,
                ourOnline: Math.round(28 + 14 * Math.sin((hr + 3) * 0.3)),
                theirOnline: Math.round(24 + 16 * Math.sin((hr + 9) * 0.28)),
                ourHosp: 28, theirHosp: 54, theirTraveling: 12
            });
        }

        const attacks = [];
        for (let k = 0; k < 240; k++) {
            const ts = now - k * 85;
            const isUs = k % 5 !== 2;
            const fM = friendly[k % 24];
            const eM = enemy[(k * 3) % 35];
            const isRetal = !isUs && k < 5;
            const chain = isUs ? Math.max(1, 241 - k) : Math.max(1, 48 - (k % 48));
            attacks.push({
                code: `sim_${k}`, ts,
                attackerId: isUs ? fM.id : eM.id, attackerName: isUs ? fM.name : eM.name, attackerFac: isUs ? '52355' : '55051',
                defenderId: isUs ? eM.id : fM.id, defenderName: isUs ? eM.name : fM.name, defenderFac: isUs ? '55051' : '52355',
                respect: Number((3.6 + (k % 15) * 0.14).toFixed(2)),
                fairFight: Number((2.2 + (k % 9) * 0.1).toFixed(2)),
                chain, isWar: true, isBonus: chain === 100 || chain === 250, isRetal,
                result: isUs ? 'Hospitalized' : (k % 4 === 0 ? 'Lost' : 'Hospitalized')
            });
        }

        const oursPres = [];
        const theirsPres = [];
        for (let h = 0; h < 24; h++) {
            const oPct = Math.round(30 + 26 * Math.max(0, Math.sin(((h - 13) / 24) * Math.PI * 2)));
            const ePct = Math.round(28 + 24 * Math.max(0, Math.sin(((h - 20) / 24) * Math.PI * 2)));
            oursPres.push({ hour: h, samples: 120, avgOnlinePct: oPct, avgActivePct: Math.min(95, oPct + 14) });
            theirsPres.push({ hour: h, samples: 120, avgOnlinePct: ePct, avgActivePct: Math.min(95, ePct + 12) });
        }

        const lastSnap = snapshots[snapshots.length - 1];
        const curve = [];
        let cUs = lastSnap.ourScore, cThem = lastSnap.theirScore;
        for (let h = 0; h <= 48; h++) {
            if (h > 0) { cUs += 410; cThem += 265; }
            const decayH = h > 24 ? h - 24 : 0;
            curve.push({
                hourOffset: h,
                ts: now + h * 3600,
                label: `T+${h}h`,
                ourScore: cUs,
                theirScore: cThem,
                lead: cUs - cThem,
                target: Math.max(150, Math.round(baseTarget * Math.max(0.01, 1 - decayH * 0.01)))
            });
        }

        const deepMatchup = {
            success: true,
            generatedAt: Date.now(),
            scanStatus: { enemyScanned: 100, enemyTotal: 100, friendlyScanned: 100, friendlyTotal: 100, queueRemaining: 0, isScanning: false },
            warContext: { mode: 'ACTIVE_WAR', warId: '99001', start: warStart, startsInSec: 0, target: baseTarget, ourScore: lastSnap.ourScore, theirScore: lastSnap.theirScore },
            ourFaction: {
                id: '52355', name: 'Spider-Verse', rankName: 'Gold', rankDivision: 1, respect: 492000, daysOld: 620, members: 100, capacity: 100, bestChain: 1000,
                warSummary: { totalWars: 18, wins: 14, losses: 4, winRate: 78, streak: 'W4', avgScore: 11200, avgOppScore: 6800, maxScore: 16400, avgDurationHours: 23.5, fastestWinHours: 8.2, longestWarHours: 49.0, avgPtsPerHr: 425, avgAttacksPerWar: 1640, avgHitsPerHr: 68, avgRespectPerHit: 6.25, avgParticipationPct: 86, top5CarrySharePct: 29, doctrine: 'High-Discipline Coordinated Pushers' },
                topWarCarries: friendly.slice(0, 8).map(f => ({ id: f.id, name: f.name, wars: 6, hits: f.avgWarHits * 6, avgHitsPerWar: f.avgWarHits, avgScorePerWar: f.avgWarScore })),
                recentWars: [{ warId: '53521', date: '2026-11-18', oppName: 'Run It Industries', won: true, ourScore: 9840, oppScore: 4120, durationHours: 21.4, attacks: 1420, ptsPerHr: 460, respectPerHit: 6.93, participationPct: 88, topCarryName: 'Commander', topCarryScore: 685 }],
                rosterAnalytics: {
                    rosterCount: 100, scannedCount: 100, statsResolvedCount: 100,
                    totalBattleStats: 68400000000, avgBattleStats: 684000000, medianBattleStats: 245000000, maxBattleStats: 4900000000, top5AvgStats: 3800000000, top15AvgStats: 1950000000, bottomHalfAvgStats: 42000000, statBrackets: [8, 22, 31, 24, 15, 0],
                    totalNetworth: 720000000000, avgNetworth: 7200000000, medianNetworth: 4100000000, billionairesCount: 84, whales5BCount: 41, piOwnersCount: 86, piOwnersPct: 86, donatorsCount: 92,
                    totalXanax: 135000, avgXanax: 1350, avgXanPerDay: 2.06, grinders2XanDay: 61, totalRefills: 48200, avgRefills: 482, totalCans: 33250, avgCans: 333, totalSEs: 36, seUsersCount: 3, totalBoosters: 14200, totalMeds: 210000,
                    avgLevel: 68, avgAgeDays: 710, avgLifeMax: 5950, avgElo: 1705, maxElo: 2052, totalAttacksWon: 210000, avgAttacksWon: 2100, totalDefendsWon: 29000, avgDefendsWon: 290, totalAssists: 12400, totalRankedWarHits: 66000, avgRankedWarHits: 660, totalRespectEarned: 1450000, totalRetals: 8200,
                    avgHrsPerDay: 3.4, avgActiveStreak: 320, revivableOpenCount: 25, inOcCount: 64, earlyDischargeCount: 4,
                    topCompanies: [{ label: 'Oil Rig (High Cash / Bank)', count: 25 }, { label: 'Fitness Center (+3% Gym Gains)', count: 25 }, { label: 'Adult Novelties (2x EDVD Happy)', count: 25 }]
                },
                members: friendly
            },
            enemyFaction: {
                id: '55051', name: 'Hydra Syndicate', rankName: 'Gold', rankDivision: 1, respect: 412000, daysOld: 510, members: 100, capacity: 100, bestChain: 500,
                warSummary: { totalWars: 14, wins: 9, losses: 5, winRate: 64, streak: 'W2', avgScore: 8900, avgOppScore: 7600, maxScore: 13200, avgDurationHours: 27.1, fastestWinHours: 11.8, longestWarHours: 54.0, avgPtsPerHr: 328, avgAttacksPerWar: 1310, avgHitsPerHr: 48, avgRespectPerHit: 6.79, avgParticipationPct: 74, top5CarrySharePct: 48, doctrine: 'Top-Heavy Carry Reliant' },
                topWarCarries: enemy.slice(0, 8).map(e => ({ id: e.id, name: e.name, wars: 6, hits: e.avgWarHits * 6, avgHitsPerWar: e.avgWarHits, avgScorePerWar: e.avgWarScore })),
                recentWars: [{ warId: '53058', date: '2026-11-10', oppName: 'Void Reapers', won: true, ourScore: 10535, oppScore: 5073, durationHours: 28.4, attacks: 1351, ptsPerHr: 371, respectPerHit: 7.80, participationPct: 78, topCarryName: 'HydraViper_1', topCarryScore: 812 }],
                rosterAnalytics: {
                    rosterCount: 100, scannedCount: 100, statsResolvedCount: 100,
                    totalBattleStats: 52100000000, avgBattleStats: 521000000, medianBattleStats: 175000000, maxBattleStats: 4100000000, top5AvgStats: 3100000000, top15AvgStats: 1420000000, bottomHalfAvgStats: 28000000, statBrackets: [14, 29, 28, 19, 10, 0],
                    totalNetworth: 565000000000, avgNetworth: 5650000000, medianNetworth: 2900000000, billionairesCount: 71, whales5BCount: 28, piOwnersCount: 76, piOwnersPct: 76, donatorsCount: 83,
                    totalXanax: 114000, avgXanax: 1140, avgXanPerDay: 1.72, grinders2XanDay: 42, totalRefills: 39200, avgRefills: 392, totalCans: 26100, avgCans: 261, totalSEs: 8, seUsersCount: 1, totalBoosters: 10400, totalMeds: 175000,
                    avgLevel: 65, avgAgeDays: 590, avgLifeMax: 5400, avgElo: 1624, maxElo: 1928, totalAttacksWon: 168000, avgAttacksWon: 1680, totalDefendsWon: 21500, avgDefendsWon: 215, totalAssists: 8900, totalRankedWarHits: 56000, avgRankedWarHits: 560, totalRespectEarned: 1180000, totalRetals: 6100,
                    avgHrsPerDay: 2.9, avgActiveStreak: 245, revivableOpenCount: 66, inOcCount: 16, earlyDischargeCount: 6,
                    topCompanies: [{ label: 'Restaurant (+25% Life & Flamethrower)', count: 25 }, { label: 'Ladies Strip Club (+25% Defense Passive)', count: 25 }, { label: 'Fitness Center (+3% Gym Gains)', count: 25 }]
                },
                members: enemy
            },
            matchup: {
                winProbPct: 68,
                pillars: { battleStats: 64, warHistoryPace: 67, ffMatchups: 63, participation: 61, grindDiscipline: 58, wealthDepth: 62 },
                matrix: { ourOptimalPairs: 394, theirOptimalPairs: 246, ourFarmableEnemies: 58, theirFarmableFriendlies: 31, ourUnbreakableWalls: 5, theirUnbreakableWalls: 2 },
                projection: { baseOurPtsHr: 410, baseTheirPtsHr: 265, netPtsHr: 145, projectedWinner: 'us', projectedWinHour: 11, projectedEndTs: now + 11 * 3600, curve },
                insights: [
                    { severity: 'high', title: 'Top-Heavy Carry Dependency (48% from Top 5)', detail: 'Suppressing HydraViper_1–5 on hospital pop cuts nearly half their war output.' },
                    { severity: 'good', title: 'Mid-Roster Stat Superiority (245M vs 175M Median)', detail: 'Spider-Verse holds 394 optimal 2.5–3.0x Fair Fight pairings across Hydra Syndicate.' },
                    { severity: 'good', title: '66 Enemy Members Have Revives Enabled', detail: 'Two-thirds of their roster leaves revives open — watch for mercenary revives during chains.' }
                ]
            }
        };

        const payload = {
            _isSim: true, _builtAt: Date.now(), friendly, enemy, detectedEnemyId: '55051', premiumActive: true,
            recentAttacks: attacks.slice(0, 50).map(a => ({
                attacker_id: a.attackerId, attacker_name: a.attackerName, defender_id: a.defenderId, defender_name: a.defenderName,
                timestamp_ended: a.ts, respect_gain: a.respect, chain: a.chain, result: a.result,
                modifiers: { fair_fight: a.fairFight, retaliation: a.isRetal ? 1.5 : 0, chain_bonus: a.isBonus ? 2 : 0 }
            })),
            warInfo: {
                active: true, warId: '99001', start: warStart, end: 0, target: baseTarget,
                myFaction: { id: '52355', name: 'Spider-Verse', score: lastSnap.ourScore, chain: 241, chainTimeout: 215, chainModifier: 2.0, chainMax: 250 },
                enemyFaction: { id: '55051', name: 'Hydra Syndicate', score: lastSnap.theirScore, chain: 48, chainTimeout: 142, chainModifier: 1.5, chainMax: 100 }
            }
        };

        const room = {
            success: true,
            activeWar: { warKey: 'sim_99001', warId: '99001', active: true, start: warStart, target: baseTarget, enemyId: '55051', enemyName: 'Hydra Syndicate' },
            snapshots,
            swings: [
                { id: 'sw_1', ts: now - 3 * 3600, type: 'friendly_surge', deltaLead: 615, label: '+615 pt Spider-Verse power-hour surge' },
                { id: 'sw_2', ts: now - 9 * 3600, type: 'friendly_bonus', deltaLead: 320, label: 'Friendly Bonus #500 (+320 respect)' },
                { id: 'sw_3', ts: now - 16 * 3600, type: 'enemy_surge', deltaLead: -480, label: '-480 pt Hydra counter-push' }
            ],
            presence: { ours: oursPres, theirs: theirsPres, perEnemy24h: {} },
            attacks,
            hourlyRespect: Array.from({ length: 12 }, (_, idx) => ({ ts: now - (11 - idx) * 3600, ourRespect: 310 + idx * 14, theirRespect: 205 + idx * 8 }))
        };

        simCache = { _createdMs: Date.now(), payload, room, deepMatchup };
        return simCache;
    }

    window.wbBuildSimWarboardPayload = function () { return generateSimWorld().payload; };

    window.wbGetSimWarHistory = function () {
        const sim = generateSimWorld();
        const now = Math.floor(Date.now() / 1000);
        const wi = sim.payload?.warInfo || {};
        const us = wi.myFaction || {};
        const them = wi.enemyFaction || {};
        const pastSpecs = [
            { id: 'sim_53521', enemyName: 'The Gambino Family', enemyId: '49012', ourScore: 7233, theirScore: 2716, isWon: true, daysAgo: 9 },
            { id: 'sim_52111', enemyName: 'The Ravens', enemyId: '48201', ourScore: 5149, theirScore: 1195, isWon: true, daysAgo: 28 },
            { id: 'sim_51235', enemyName: 'Run It Industries', enemyId: '55051', ourScore: 5738, theirScore: 1931, isWon: true, daysAgo: 49 },
            { id: 'sim_50844', enemyName: 'The Hideout', enemyId: '47112', ourScore: 6439, theirScore: 1649, isWon: true, daysAgo: 56 }
        ];
        const wars = [
            {
                id: String(wi.warId || '99001'),
                enemyName: them.name || 'Hydra Syndicate',
                enemyId: them.id || '55051',
                ourScore: Number(us.score || 0),
                theirScore: Number(them.score || 0),
                isOngoing: true,
                isWon: false,
                start: Number(wi.start || (now - 10800)),
                end: now,
                cached: true
            },
            ...pastSpecs.map(s => ({
                id: s.id,
                enemyName: s.enemyName,
                enemyId: s.enemyId,
                ourScore: s.ourScore,
                theirScore: s.theirScore,
                isOngoing: false,
                isWon: s.isWon,
                start: now - s.daysAgo * 86400,
                end: now - (s.daysAgo - 1) * 86400,
                cached: true
            }))
        ];
        const summaries = {};
        pastSpecs.forEach((sp, wIdx) => {
            const members = {};
            (sim.payload.friendly || []).forEach((m, idx) => {
                const seed = ((idx + 3) * (wIdx + 5)) % 19;
                const warAttacks = Math.max(0, Math.round((m.warAttacks || 10) * (0.65 + (seed % 7) * 0.1)));
                const warHitsTaken = Math.max(0, (m.warHitsTaken ?? m.hitsTaken ?? 3) + (seed % 5) - 1);
                const assists = Math.max(0, (m.assists || 0) + (seed % 3));
                const defendsWon = Math.max(0, (m.defendsWon || 0) + (seed % 2));
                const warRespectEarned = Math.round(warAttacks * (4.4 + (seed % 4) * 0.25) * 100) / 100;
                const warRespectLeaked = Math.round(warHitsTaken * (3.9 + (seed % 3) * 0.35) * 100) / 100;
                const netWarRespect = Math.round((warRespectEarned - warRespectLeaked) * 100) / 100;
                const warFlightSec = (seed % 3 === 0) ? (1800 + (seed + idx) * 320) : 0;
                const warFlightTrips = warFlightSec > 0 ? (1 + (seed % 3)) : 0;
                members[String(m.id)] = {
                    id: String(m.id),
                    name: m.name,
                    level: m.level,
                    warAttacks,
                    outsideAttacks: 0,
                    assists,
                    defendsWon,
                    warDefendsWon: defendsWon,
                    outsideDefendsWon: 0,
                    hitsTaken: warHitsTaken,
                    warHitsTaken,
                    outsideHitsTaken: 0,
                    warRespectEarned,
                    warRespectLeaked,
                    netWarRespect,
                    warFlightSec,
                    warFlightTrips
                };
            });
            summaries[sp.id] = {
                id: sp.id,
                enemyName: sp.enemyName,
                enemyId: sp.enemyId,
                ourScore: sp.ourScore,
                theirScore: sp.theirScore,
                start: now - sp.daysAgo * 86400,
                end: now - (sp.daysAgo - 1) * 86400,
                isOngoing: false,
                hasAttackLogs: true,
                members
            };
        });
        return { wars, summaries };
    };

    // ─── Fetch Room & Deep Matchup Automatically ───────────────────────────────
    async function fetchRoomData(force = false) {
        if (window.wbIsSimActive || window.isWarSimulationActive) {
            const sim = generateSimWorld();
            window.wbState.roomData = sim.room;
            deepDataCache = sim.deepMatchup;
            return sim.room;
        }
        if (window.wbState.roomLoading && !force) return window.wbState.roomData;
        window.wbState.roomLoading = true;
        try {
            const res = await fetch('/api/warboard/room', { headers: getAuthHeaders(), signal: AbortSignal.timeout(8000) });
            if (res.ok) window.wbState.roomData = await res.json();
        } catch (_) {}
        window.wbState.roomLoading = false;
        return window.wbState.roomData;
    }

    async function fetchDeepMatchup(force = false) {
        if (window.wbIsSimActive || window.isWarSimulationActive) {
            const sim = generateSimWorld();
            deepDataCache = sim.deepMatchup;
            return deepDataCache;
        }
        if (deepLoading && !force) return deepDataCache;
        deepLoading = true;
        try {
            const res = await fetch('/api/warboard/deep-matchup', { headers: getAuthHeaders(), signal: AbortSignal.timeout(12000) });
            if (res.ok) {
                const json = await res.json();
                if (json && json.success) {
                    deepDataCache = json;
                    window.wbDeepMatchup = json;
                    if (typeof window.wbRenderOrdersRail === 'function') window.wbRenderOrdersRail();
                }
            }
        } catch (_) {}
        deepLoading = false;
        return deepDataCache;
    }

    function scheduleDeepPollIfScanning(d) {
        if (deepPollTimer) { clearTimeout(deepPollTimer); deepPollTimer = null; }
        if (d?.scanStatus?.isScanning && window.wbState?.activeTab === 'trajectory' && !(window.wbIsSimActive || window.isWarSimulationActive)) {
            deepPollTimer = setTimeout(async () => {
                await fetchDeepMatchup(true);
                renderTrajectoryTab();
            }, 5000);
        }
    }

    // ─── Helper: Comparison Table Row Builder ─────────────────────────────────
    function cmpRow(label, usVal, themVal, usRaw, themRaw, higherIsBetter = true) {
        const a = Number(usRaw || 0), b = Number(themRaw || 0);
        let usCol = 'var(--text-primary)', themCol = 'var(--text-primary)';
        if (a !== b && (a > 0 || b > 0)) {
            const usWins = higherIsBetter ? (a > b) : (a < b);
            usCol = usWins ? 'var(--wb-good)' : 'var(--text-secondary)';
            themCol = !usWins ? 'var(--wb-enemy)' : 'var(--text-secondary)';
        }
        return `<tr style="border-top:1px solid rgba(255,255,255,0.05);">
            <td style="padding:7px 8px;color:var(--text-secondary);">${esc(label)}</td>
            <td class="wb-tnum" style="padding:7px 8px;text-align:right;font-weight:800;color:${usCol};">${esc(usVal)}</td>
            <td class="wb-tnum" style="padding:7px 8px;text-align:right;font-weight:800;color:${themCol};">${esc(themVal)}</td>
        </tr>`;
    }

    // ─── Render Complete Deep Trajectory & Matchup Intelligence Tab ───────────
    async function renderTrajectoryTab() {
        const root = document.getElementById('wb-trajectory-root');
        if (!root) return;

        if (!deepDataCache && !(window.wbIsSimActive || window.isWarSimulationActive) && root.dataset.hasRendered !== '1') {
            window.wbSetHtmlSmooth(root, `<div class="wb-card accent-friendly"><div class="wb-card-body"><div class="wb-empty-state">🛰️ Running deep Torn API reconnaissance across both rosters, war reports, networth, drugs &amp; perks...</div></div></div>`);
        }

        const [room, deep] = await Promise.all([
            window.wbState.roomData ? Promise.resolve(window.wbState.roomData) : fetchRoomData(),
            fetchDeepMatchup(false)
        ]);

        if (!deep || !deep.ourFaction || !deep.enemyFaction) {
            if (root.dataset.hasRendered !== '1') {
                window.wbSetHtmlSmooth(root, `<div class="wb-error-state"><span>⏳ Waiting for initial faction matchup warmup from server...</span><button class="wb-btn primary" onclick="window.wbRenderTrajectoryNow(true)">↻ Retry</button></div>`);
            }
            return;
        }

        scheduleDeepPollIfScanning(deep);

        const us = deep.ourFaction;
        const them = deep.enemyFaction;
        const ua = us.rosterAnalytics || {};
        const ea = them.rosterAnalytics || {};
        const uw = us.warSummary || {};
        const ew = them.warSummary || {};
        const mu = deep.matchup || {};
        const wc = deep.warContext || {};
        const proj = mu.projection || {};
        const ss = deep.scanStatus || {};

        const modeLabel = wc.mode === 'ACTIVE_WAR'
            ? '⚡ ACTIVE RANKED WAR'
            : (wc.mode === 'UPCOMING_WAR'
                ? `⏳ UPCOMING WAR #${wc.warId || ''} • Starts in ${fmtCountdown(wc.startsInSec)} (${fmtTsTct(wc.start)})`
                : '🛡️ HEAD-TO-HEAD MATCHUP SCOUT');

        const winProb = Number(mu.winProbPct || 50);
        const favName = winProb >= 50 ? (us.name || 'Spider-Verse') : (them.name || 'Opponent');
        const probColor = winProb >= 60 ? 'var(--wb-good)' : (winProb >= 45 ? 'var(--wb-caution)' : 'var(--wb-enemy)');
        const scanPct = ss.enemyTotal + ss.friendlyTotal > 0
            ? Math.round(((ss.enemyScanned + ss.friendlyScanned) / (ss.enemyTotal + ss.friendlyTotal)) * 100)
            : 100;

        // Live snapshots vs Forecast chart choice
        const liveSnaps = room?.snapshots || [];
        const useLiveChart = (timelineMode === 'live') || (timelineMode === 'auto' && wc.mode === 'ACTIVE_WAR' && liveSnaps.length >= 4);
        const curvePts = useLiveChart ? liveSnaps : (proj.curve || []);

        // Richest enemy whales
        const enemyWhales = [...(them.members || [])].filter(m => m.networth > 0).sort((a, b) => b.networth - a.networth).slice(0, 5);

        // Sortable full enemy roster deep table
        const sortedEnemies = [...(them.members || [])].sort((a, b) => {
            if (rosterSortBy === 'stats') return (b.estStats || 0) - (a.estStats || 0);
            if (rosterSortBy === 'networth') return (b.networth || 0) - (a.networth || 0);
            if (rosterSortBy === 'war_avg') return (b.avgWarScore || 0) - (a.avgWarScore || 0);
            if (rosterSortBy === 'xan') return (b.xanPerDay || 0) - (a.xanPerDay || 0);
            if (rosterSortBy === 'elo') return (b.elo || 0) - (a.elo || 0);
            if (rosterSortBy === 'rwhits') return (b.rankedWarHits || 0) - (a.rankedWarHits || 0);
            return (b.threatRating || 0) - (a.threatRating || 0);
        });

        const ledgerWars = warLedgerSide === 'us' ? (us.recentWars || []) : (them.recentWars || []);

        const trajHtml = `
            <!-- 1. EXECUTIVE MATCHUP VERDICT & UPCOMING WAR OUTLOOK -->
            <div class="wb-card accent-friendly" data-card-id="traj-verdict">
                <div class="wb-card-header">
                    <div class="wb-card-head-left">
                        <span class="wb-card-icon">⚔️</span>
                        <div class="wb-card-title-wrap">
                            <div class="wb-card-title">${esc(us.name || 'Spider-Verse')} vs ${esc(them.name || 'Opponent')} <span class="wb-badge ${wc.mode === 'ACTIVE_WAR' ? 'enemy' : 'caution'}">${esc(modeLabel)}</span></div>
                            <div class="wb-card-sub">
                                Goal: <strong class="wb-tnum">${fmtNum(wc.target)}</strong> respect lead •
                                ${ss.isScanning
                                    ? `<span style="color:var(--wb-caution);">🛰️ Scanning Torn profiles automatically (${ss.enemyScanned}/${ss.enemyTotal} enemy, ${ss.friendlyScanned}/${ss.friendlyTotal} us — ${scanPct}%)...</span>`
                                    : `<span style="color:var(--wb-good);">✅ Full Deep Scan Complete (${ss.enemyScanned}/${ss.enemyTotal} enemy, ${ss.friendlyScanned}/${ss.friendlyTotal} us)</span>`
                                }
                            </div>
                        </div>
                    </div>
                    <div class="wb-card-head-right">
                        <button type="button" class="wb-btn primary" onclick="window.wbRenderTrajectoryNow(true)">↻ Refresh Analysis</button>
                    </div>
                </div>
                <div class="wb-card-body">
                    <!-- Top 4 Forecast Headline Tiles -->
                    <div class="wb-grid-4" style="margin-bottom:14px;">
                        <div style="background:var(--bg-elevated);padding:12px;border-radius:8px;border:1px solid var(--border-subtle);">
                            <div style="font-size:0.68rem;color:var(--text-tertiary);font-weight:800;text-transform:uppercase;">WIN PROBABILITY</div>
                            <div class="wb-tnum" style="font-size:1.55rem;font-weight:900;color:${probColor};">${winProb}%</div>
                            <div style="font-size:0.72rem;color:var(--text-secondary);">Favors <strong>${esc(favName)}</strong></div>
                        </div>
                        <div style="background:var(--bg-elevated);padding:12px;border-radius:8px;border:1px solid var(--border-subtle);">
                            <div style="font-size:0.68rem;color:var(--text-tertiary);font-weight:800;text-transform:uppercase;">PROJECTED WAR FINISH</div>
                            <div class="wb-tnum" style="font-size:1.35rem;font-weight:900;color:${proj.projectedWinner === 'us' ? 'var(--wb-good)' : 'var(--wb-enemy)'};">
                                ${proj.projectedWinHour !== null ? `~${proj.projectedWinHour}h` : '> 48h'} (${proj.projectedWinner === 'us' ? 'Us' : 'Them'})
                            </div>
                            <div style="font-size:0.72rem;color:var(--text-secondary);">${proj.projectedEndTs ? fmtTsTct(proj.projectedEndTs) : 'Extended decay war'}</div>
                        </div>
                        <div style="background:var(--bg-elevated);padding:12px;border-radius:8px;border:1px solid var(--border-subtle);">
                            <div style="font-size:0.68rem;color:var(--text-tertiary);font-weight:800;text-transform:uppercase;">EXPECTED RESPECT PACE</div>
                            <div class="wb-tnum" style="font-size:1.25rem;font-weight:900;color:${(proj.netPtsHr || 0) >= 0 ? 'var(--wb-good)' : 'var(--wb-enemy)'};">
                                ${(proj.netPtsHr || 0) >= 0 ? '+' : ''}${fmtNum(proj.netPtsHr)} pts/hr net
                            </div>
                            <div class="wb-tnum" style="font-size:0.72rem;color:var(--text-secondary);">Us ~${fmtNum(proj.baseOurPtsHr)}/hr vs Them ~${fmtNum(proj.baseTheirPtsHr)}/hr</div>
                        </div>
                        <div style="background:var(--bg-elevated);padding:12px;border-radius:8px;border:1px solid var(--border-subtle);">
                            <div style="font-size:0.68rem;color:var(--text-tertiary);font-weight:800;text-transform:uppercase;">OPPONENT DOCTRINE</div>
                            <div style="font-size:0.95rem;font-weight:900;color:var(--wb-caution);margin:4px 0;">${esc(ew.doctrine || 'Analyzing...')}</div>
                            <div class="wb-tnum" style="font-size:0.72rem;color:var(--text-secondary);">${ew.wins || 0}W-${ew.losses || 0}L (${ew.winRate || 0}% WR) • Streak ${esc(ew.streak || '—')}</div>
                        </div>
                    </div>

                    <!-- 6-Pillar Edge Meters -->
                    <div class="wb-grid-3" style="margin-bottom:14px;">
                        ${[
                            ['⚔️ Battle Stats Weight', mu.pillars?.battleStats],
                            ['📈 Ranked War Pace', mu.pillars?.warHistoryPace],
                            ['🎯 Fair-Fight Matchups', mu.pillars?.ffMatchups],
                            ['👥 Shooter Participation', mu.pillars?.participation],
                            ['💊 Xanax / Refill Grind', mu.pillars?.grindDiscipline],
                            ['💰 Networth & PI Gear', mu.pillars?.wealthDepth]
                        ].map(([lbl, pct]) => {
                            const p = Math.min(100, Math.max(0, Number(pct || 50)));
                            const col = p >= 55 ? 'var(--wb-good)' : (p >= 45 ? 'var(--wb-caution)' : 'var(--wb-enemy)');
                            return `<div style="background:rgba(255,255,255,0.02);padding:8px 10px;border-radius:6px;border:1px solid var(--border-subtle);">
                                <div style="display:flex;justify-content:space-between;font-size:0.73rem;margin-bottom:4px;">
                                    <span>${lbl}</span>
                                    <strong class="wb-tnum" style="color:${col};">${p}% Us / ${100 - p}% Them</strong>
                                </div>
                                <div style="height:6px;background:var(--wb-enemy-dim);border-radius:999px;overflow:hidden;">
                                    <div style="width:${p}%;height:100%;background:${col};"></div>
                                </div>
                            </div>`;
                        }).join('')}
                    </div>

                    <!-- Automated Strategic Takeaways -->
                    <div class="wb-grid-2">
                        ${(mu.insights || []).map(ins => `
                            <div class="wb-order-item" style="border-left:3px solid ${ins.severity === 'good' ? 'var(--wb-good)' : (ins.severity === 'high' ? 'var(--wb-enemy)' : 'var(--wb-caution)')};">
                                <div style="font-weight:800;font-size:0.79rem;margin-bottom:2px;">${esc(ins.title)}</div>
                                <div style="font-size:0.74rem;color:var(--text-secondary);">${esc(ins.detail)}</div>
                            </div>
                        `).join('')}
                    </div>
                </div>
            </div>

            <!-- 2. WAR TRAJECTORY CHART (48H FORECAST + LIVE RECORDED) -->
            <div class="wb-card accent-friendly" data-card-id="traj-chart">
                <div class="wb-card-header">
                    <div class="wb-card-head-left">
                        <span class="wb-card-icon">📈</span>
                        <div class="wb-card-title-wrap">
                            <div class="wb-card-title">${useLiveChart ? 'Live Recorded War Score &amp; Lead Trajectory' : 'Projected 48-Hour War Score, Lead &amp; 1%/hr Target Decay'}</div>
                            <div class="wb-card-sub">Models past war scoring pace, 24h presence waves, and automatic -1%/hr target drop after 24h</div>
                        </div>
                    </div>
                    <div class="filter-group">
                        <button type="button" class="btn-filter ${!useLiveChart ? 'active' : ''}" onclick="window.wbSetTimelineMode('forecast')">🔮 48H War Projection</button>
                        <button type="button" class="btn-filter ${useLiveChart ? 'active' : ''}" onclick="window.wbSetTimelineMode('live')" ${liveSnaps.length < 2 ? 'disabled title="Available once active war snapshots begin"' : ''}>📡 Live Snapshots (${liveSnaps.length})</button>
                    </div>
                </div>
                <div class="wb-card-body">
                    <div style="position:relative;height:300px;width:100%;"><canvas id="wb-traj-timeline-canvas"></canvas></div>
                </div>
            </div>

            <!-- 3. FACTION PRESTIGE & WAR PACE + STAT BRACKETS -->
            <div class="wb-grid-2">
                <div class="wb-card accent-caution" data-card-id="traj-fac-compare">
                    <div class="wb-card-header">
                        <div class="wb-card-head-left">
                            <span class="wb-card-icon">🏛️</span>
                            <div class="wb-card-title-wrap">
                                <div class="wb-card-title">Faction Profile &amp; Ranked War History Comparison</div>
                                <div class="wb-card-sub">Aggregated from Torn v2 basic + rankedwarreport across last 6–12 wars</div>
                            </div>
                        </div>
                    </div>
                    <div class="wb-card-body" style="padding:8px 12px;">
                        <table style="width:100%;border-collapse:collapse;font-size:0.76rem;">
                            <thead><tr style="color:var(--text-tertiary);font-size:0.69rem;text-transform:uppercase;"><th style="text-align:left;padding:6px 8px;">Metric</th><th style="text-align:right;padding:6px 8px;color:var(--wb-friendly);">${esc(us.name)}</th><th style="text-align:right;padding:6px 8px;color:var(--wb-enemy);">${esc(them.name)}</th></tr></thead>
                            <tbody>
                                ${cmpRow('Rank Tier', `${us.rankName || '—'} ${us.rankDivision || ''}`, `${them.rankName || '—'} ${them.rankDivision || ''}`, us.rankLevel, them.rankLevel)}
                                ${cmpRow('Faction Respect', fmtCompact(us.respect), fmtCompact(them.respect), us.respect, them.respect)}
                                ${cmpRow('Faction Age / Best Chain', `${fmtNum(us.daysOld)}d / #${fmtNum(us.bestChain)}`, `${fmtNum(them.daysOld)}d / #${fmtNum(them.bestChain)}`, us.daysOld, them.daysOld)}
                                ${cmpRow('Ranked War Record (WR%)', `${uw.wins || 0}W-${uw.losses || 0}L (${uw.winRate || 0}%)`, `${ew.wins || 0}W-${ew.losses || 0}L (${ew.winRate || 0}%)`, uw.winRate, ew.winRate)}
                                ${cmpRow('Avg Respect Score / War', fmtNum(uw.avgScore), fmtNum(ew.avgScore), uw.avgScore, ew.avgScore)}
                                ${cmpRow('Avg Duration (Fastest)', `${uw.avgDurationHours || 0}h (${uw.fastestWinHours ?? '—'}h)`, `${ew.avgDurationHours || 0}h (${ew.fastestWinHours ?? '—'}h)`, uw.avgDurationHours, ew.avgDurationHours, false)}
                                ${cmpRow('Avg Pts/Hr Pace', fmtNum(uw.avgPtsPerHr), fmtNum(ew.avgPtsPerHr), uw.avgPtsPerHr, ew.avgPtsPerHr)}
                                ${cmpRow('Avg Hits/War (Hits/Hr)', `${uw.avgAttacksPerWar ?? '—'} (${uw.avgHitsPerHr ?? '—'}/hr)`, `${ew.avgAttacksPerWar ?? '—'} (${ew.avgHitsPerHr ?? '—'}/hr)`, uw.avgAttacksPerWar, ew.avgAttacksPerWar)}
                                ${cmpRow('Avg Respect / Hit', `${uw.avgRespectPerHit ?? '—'}`, `${ew.avgRespectPerHit ?? '—'}`, uw.avgRespectPerHit, ew.avgRespectPerHit)}
                                ${cmpRow('Active Shooter %', `${uw.avgParticipationPct ?? '—'}%`, `${ew.avgParticipationPct ?? '—'}%`, uw.avgParticipationPct, ew.avgParticipationPct)}
                                ${cmpRow('Top-5 Carry Concentration', `${uw.top5CarrySharePct || 0}%`, `${ew.top5CarrySharePct || 0}%`, uw.top5CarrySharePct, ew.top5CarrySharePct, false)}
                            </tbody>
                        </table>
                    </div>
                </div>

                <div class="wb-card accent-enemy" data-card-id="traj-stats-ff">
                    <div class="wb-card-header">
                        <div class="wb-card-head-left">
                            <span class="wb-card-icon">💪</span>
                            <div class="wb-card-title-wrap">
                                <div class="wb-card-title">Battle Stats Power &amp; Fair-Fight Dominance</div>
                                <div class="wb-card-sub">Roster bracket breakdown &amp; cross-roster 2.5–3.0x matchup counts</div>
                            </div>
                        </div>
                    </div>
                    <div class="wb-card-body">
                        <div style="position:relative;height:155px;margin-bottom:10px;"><canvas id="wb-traj-stat-brackets-canvas"></canvas></div>
                        <table style="width:100%;border-collapse:collapse;font-size:0.75rem;">
                            <tbody>
                                ${cmpRow('Combined Battle Stats', fmtCompact(ua.totalBattleStats), fmtCompact(ea.totalBattleStats), ua.totalBattleStats, ea.totalBattleStats)}
                                ${cmpRow('Mean / Median Battle Stats', `${fmtCompact(ua.avgBattleStats)} / ${fmtCompact(ua.medianBattleStats)}`, `${fmtCompact(ea.avgBattleStats)} / ${fmtCompact(ea.medianBattleStats)}`, ua.medianBattleStats, ea.medianBattleStats)}
                                ${cmpRow('Top-5 Apex / Top-15 Avg', `${fmtCompact(ua.top5AvgStats)} / ${fmtCompact(ua.top15AvgStats)}`, `${fmtCompact(ea.top5AvgStats)} / ${fmtCompact(ea.top15AvgStats)}`, ua.top5AvgStats, ea.top5AvgStats)}
                                ${cmpRow('Optimal 2.5–3.0x FF Pairings', fmtNum(mu.matrix?.ourOptimalPairs), fmtNum(mu.matrix?.theirOptimalPairs), mu.matrix?.ourOptimalPairs, mu.matrix?.theirOptimalPairs)}
                                ${cmpRow('Farmable Opponents / Unbreakable Walls', `${mu.matrix?.ourFarmableEnemies || 0} farmable / ${mu.matrix?.ourUnbreakableWalls || 0} walls`, `${mu.matrix?.theirFarmableFriendlies || 0} farmable / ${mu.matrix?.theirUnbreakableWalls || 0} walls`, mu.matrix?.ourFarmableEnemies, mu.matrix?.theirFarmableFriendlies)}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>

            <!-- 4. WEALTH/NETWORTH + DRUG/REFILL GRINDING + COMBAT PEDIGREE & PERKS -->
            <div class="wb-grid-3">
                <div class="wb-card accent-good" data-card-id="traj-wealth">
                    <div class="wb-card-header">
                        <div class="wb-card-head-left">
                            <span class="wb-card-icon">💰</span>
                            <div class="wb-card-title-wrap">
                                <div class="wb-card-title">Networth, Wealth &amp; Properties</div>
                                <div class="wb-card-sub">Liquidity for SEs, cans, armor &amp; mercenary revives</div>
                            </div>
                        </div>
                    </div>
                    <div class="wb-card-body" style="padding:8px 12px;">
                        <table style="width:100%;border-collapse:collapse;font-size:0.74rem;margin-bottom:8px;">
                            <tbody>
                                ${cmpRow('Total Faction Networth', fmtCash(ua.totalNetworth), fmtCash(ea.totalNetworth), ua.totalNetworth, ea.totalNetworth)}
                                ${cmpRow('Mean Networth', fmtCash(ua.avgNetworth), fmtCash(ea.avgNetworth), ua.avgNetworth, ea.avgNetworth)}
                                ${cmpRow('Median Networth', fmtCash(ua.medianNetworth), fmtCash(ea.medianNetworth), ua.medianNetworth, ea.medianNetworth)}
                                ${cmpRow('$1B+ Billionaires / $5B+ Whales', `${ua.billionairesCount || 0} / ${ua.whales5BCount || 0}`, `${ea.billionairesCount || 0} / ${ea.whales5BCount || 0}`, ua.billionairesCount, ea.billionairesCount)}
                                ${cmpRow('Private Island (PI) %', `${ua.piOwnersCount || 0} (${ua.piOwnersPct || 0}%)`, `${ea.piOwnersCount || 0} (${ea.piOwnersPct || 0}%)`, ua.piOwnersPct, ea.piOwnersPct)}
                                ${cmpRow('Active Donators', `${ua.donatorsCount || 0}`, `${ea.donatorsCount || 0}`, ua.donatorsCount, ea.donatorsCount)}
                            </tbody>
                        </table>
                        ${enemyWhales.length > 0 ? `<div style="font-size:0.69rem;color:var(--text-tertiary);font-weight:800;margin-bottom:4px;">ENEMY TOP WEALTH WHALES:</div>
                        ${enemyWhales.map(w => `<div style="display:flex;justify-content:space-between;font-size:0.72rem;padding:2px 0;">
                            <button type="button" class="wb-enemy-link" onclick="inspectTarget('${w.id}', '${esc(w.name).replace(/'/g, "\\'")}')">${esc(w.name)}</button>
                            <span class="wb-tnum" style="color:var(--wb-good);">${fmtCash(w.networth)}</span>
                        </div>`).join('')}` : ''}
                    </div>
                </div>

                <div class="wb-card accent-caution" data-card-id="traj-drugs">
                    <div class="wb-card-header">
                        <div class="wb-card-head-left">
                            <span class="wb-card-icon">💊</span>
                            <div class="wb-card-title-wrap">
                                <div class="wb-card-title">Xanax, Refills &amp; Enhancer Grind</div>
                                <div class="wb-card-sub">Energy training velocity &amp; Stat Enhancer usage</div>
                            </div>
                        </div>
                    </div>
                    <div class="wb-card-body" style="padding:8px 12px;">
                        <table style="width:100%;border-collapse:collapse;font-size:0.74rem;">
                            <tbody>
                                ${cmpRow('Total Xanax Taken', fmtNum(ua.totalXanax), fmtNum(ea.totalXanax), ua.totalXanax, ea.totalXanax)}
                                ${cmpRow('Avg Xanax / Player', fmtNum(ua.avgXanax), fmtNum(ea.avgXanax), ua.avgXanax, ea.avgXanax)}
                                ${cmpRow('Avg Xanax / Day', `${ua.avgXanPerDay || 0}/d`, `${ea.avgXanPerDay || 0}/d`, ua.avgXanPerDay, ea.avgXanPerDay)}
                                ${cmpRow('2.0+ Xan/d Hardcore Grinders', `${ua.grinders2XanDay || 0}`, `${ea.grinders2XanDay || 0}`, ua.grinders2XanDay, ea.grinders2XanDay)}
                                ${cmpRow('Total Refills (Avg)', `${fmtNum(ua.totalRefills)} (${ua.avgRefills || 0})`, `${fmtNum(ea.totalRefills)} (${ea.avgRefills || 0})`, ua.totalRefills, ea.totalRefills)}
                                ${cmpRow('Energy Cans Used (Avg)', `${fmtNum(ua.totalCans)} (${ua.avgCans || 0})`, `${fmtNum(ea.totalCans)} (${ea.avgCans || 0})`, ua.totalCans, ea.totalCans)}
                                ${cmpRow('Stat Enhancers (Users)', `${ua.totalSEs || 0} (${ua.seUsersCount || 0})`, `${ea.totalSEs || 0} (${ea.seUsersCount || 0})`, ua.totalSEs, ea.totalSEs)}
                                ${cmpRow('Boosters / Meds Used', `${fmtCompact(ua.totalBoosters)} / ${fmtCompact(ua.totalMeds)}`, `${fmtCompact(ea.totalBoosters)} / ${fmtCompact(ea.totalMeds)}`, ua.totalMeds, ea.totalMeds)}
                            </tbody>
                        </table>
                    </div>
                </div>

                <div class="wb-card accent-neutral" data-card-id="traj-pedigree">
                    <div class="wb-card-header">
                        <div class="wb-card-head-left">
                            <span class="wb-card-icon">🎖️</span>
                            <div class="wb-card-title-wrap">
                                <div class="wb-card-title">Combat Pedigree, ELO &amp; Company Perks</div>
                                <div class="wb-card-sub">Account age, fighting experience, HP &amp; job passives</div>
                            </div>
                        </div>
                    </div>
                    <div class="wb-card-body" style="padding:8px 12px;">
                        <table style="width:100%;border-collapse:collapse;font-size:0.74rem;margin-bottom:8px;">
                            <tbody>
                                ${cmpRow('Avg Level / Age (days)', `${ua.avgLevel || 0} / ${fmtNum(ua.avgAgeDays)}d`, `${ea.avgLevel || 0} / ${fmtNum(ea.avgAgeDays)}d`, ua.avgAgeDays, ea.avgAgeDays)}
                                ${cmpRow('Avg ELO (Peak ELO)', `${ua.avgElo || 0} (${ua.maxElo || 0})`, `${ea.avgElo || 0} (${ea.maxElo || 0})`, ua.avgElo, ea.avgElo)}
                                ${cmpRow('Total Attacks Won', fmtCompact(ua.totalAttacksWon), fmtCompact(ea.totalAttacksWon), ua.totalAttacksWon, ea.totalAttacksWon)}
                                ${cmpRow('Total Defends Won', fmtCompact(ua.totalDefendsWon), fmtCompact(ea.totalDefendsWon), ua.totalDefendsWon, ea.totalDefendsWon)}
                                ${cmpRow('Career RW Hits (Avg)', `${fmtCompact(ua.totalRankedWarHits)} (${ua.avgRankedWarHits || 0})`, `${fmtCompact(ea.totalRankedWarHits)} (${ea.avgRankedWarHits || 0})`, ua.totalRankedWarHits, ea.totalRankedWarHits)}
                                ${cmpRow('Avg Max Life (HP)', fmtNum(ua.avgLifeMax), fmtNum(ea.avgLifeMax), ua.avgLifeMax, ea.avgLifeMax)}
                                ${cmpRow('Hrs/Day & Active Streak', `${ua.avgHrsPerDay || 0}h / ${ua.avgActiveStreak || 0}d`, `${ea.avgHrsPerDay || 0}h / ${ea.avgActiveStreak || 0}d`, ua.avgHrsPerDay, ea.avgHrsPerDay)}
                                ${cmpRow('Revivable Open / Early Disch.', `${ua.revivableOpenCount || 0} / ${ua.earlyDischargeCount || 0}`, `${ea.revivableOpenCount || 0} / ${ea.earlyDischargeCount || 0}`, ea.revivableOpenCount, ua.revivableOpenCount)}
                            </tbody>
                        </table>
                        ${(ea.topCompanies || []).length > 0 ? `<div style="font-size:0.69rem;color:var(--text-tertiary);font-weight:800;margin-bottom:4px;">ENEMY JOB / COMPANY PERKS:</div>
                        <div style="display:flex;flex-wrap:wrap;gap:4px;">
                            ${ea.topCompanies.slice(0, 5).map(c => `<span class="wb-badge neutral">${c.count}× ${esc(c.label)}</span>`).join('')}
                        </div>` : ''}
                    </div>
                </div>
            </div>

            <!-- 5. ENEMY TOP WAR CARRIES & HISTORICAL RANKED WAR LEDGER -->
            <div class="wb-grid-2">
                <div class="wb-card accent-enemy" data-card-id="traj-carries">
                    <div class="wb-card-header">
                        <div class="wb-card-head-left">
                            <span class="wb-card-icon">👑</span>
                            <div class="wb-card-title-wrap">
                                <div class="wb-card-title">${esc(them.name)} Primary War Carries (Last 6 Ranked Wars)</div>
                                <div class="wb-card-sub">Measured from official Torn rankedwarreport scoreboards — prioritize pinning these players</div>
                            </div>
                        </div>
                    </div>
                    <div class="wb-card-body scrollable" style="max-height:280px;padding:6px 12px;">
                        ${(them.topWarCarries || []).length === 0
                            ? '<div class="wb-empty-state">No historical ranked war member scoreboards recorded for this faction.</div>'
                            : `<table style="width:100%;border-collapse:collapse;font-size:0.75rem;">
                                <thead><tr style="color:var(--text-tertiary);font-size:0.69rem;text-transform:uppercase;text-align:left;"><th style="padding:6px;">Player</th><th style="padding:6px;text-align:right;">Wars</th><th style="padding:6px;text-align:right;">Avg Hits</th><th style="padding:6px;text-align:right;">Avg Respect</th></tr></thead>
                                <tbody>
                                    ${them.topWarCarries.map((c, idx) => `<tr style="border-top:1px solid rgba(255,255,255,0.05);">
                                        <td style="padding:6px;"><span class="wb-badge enemy" style="margin-right:5px;">#${idx + 1}</span><button type="button" class="wb-enemy-link" onclick="inspectTarget('${esc(c.id)}', '${esc(c.name).replace(/'/g, "\\'")}')">${esc(c.name)}</button></td>
                                        <td class="wb-tnum" style="padding:6px;text-align:right;">${c.wars}</td>
                                        <td class="wb-tnum" style="padding:6px;text-align:right;">${c.avgHitsPerWar}</td>
                                        <td class="wb-tnum" style="padding:6px;text-align:right;font-weight:800;color:var(--wb-enemy);">${c.avgScorePerWar}</td>
                                    </tr>`).join('')}
                                </tbody>
                            </table>`
                        }
                    </div>
                </div>

                <div class="wb-card accent-neutral" data-card-id="traj-war-ledger">
                    <div class="wb-card-header">
                        <div class="wb-card-head-left">
                            <span class="wb-card-icon">📜</span>
                            <div class="wb-card-title-wrap">
                                <div class="wb-card-title">Past Ranked Wars Ledger (Torn API History)</div>
                                <div class="wb-card-sub">Full match history, duration, pace &amp; top carry per war</div>
                            </div>
                        </div>
                        <div class="filter-group">
                            <button type="button" class="btn-filter ${warLedgerSide === 'enemy' ? 'active' : ''}" onclick="window.wbSetWarLedgerSide('enemy')">${esc(them.name)}</button>
                            <button type="button" class="btn-filter ${warLedgerSide === 'us' ? 'active' : ''}" onclick="window.wbSetWarLedgerSide('us')">${esc(us.name)}</button>
                        </div>
                    </div>
                    <div class="wb-card-body scrollable" style="max-height:280px;padding:6px 12px;">
                        ${ledgerWars.length === 0
                            ? '<div class="wb-empty-state">No completed Ranked Wars in Torn history for this faction.</div>'
                            : `<table style="width:100%;border-collapse:collapse;font-size:0.74rem;">
                                <thead><tr style="color:var(--text-tertiary);font-size:0.68rem;text-transform:uppercase;text-align:left;"><th style="padding:5px;">Date / Opp</th><th style="padding:5px;">Res</th><th style="padding:5px;text-align:right;">Score</th><th style="padding:5px;text-align:right;">Dur</th><th style="padding:5px;text-align:right;">Pts/Hr</th></tr></thead>
                                <tbody>
                                    ${ledgerWars.map(w => `<tr style="border-top:1px solid rgba(255,255,255,0.05);">
                                        <td style="padding:5px;"><strong>${esc(w.oppName)}</strong><div style="font-size:0.67rem;color:var(--text-tertiary);">${esc(w.date)}${w.topCarryName ? ` • MVP: ${esc(w.topCarryName)}` : ''}</div></td>
                                        <td style="padding:5px;"><span class="wb-badge ${w.won ? 'good' : 'enemy'}">${w.won ? 'W' : 'L'}</span></td>
                                        <td class="wb-tnum" style="padding:5px;text-align:right;">${fmtNum(w.ourScore)}–${fmtNum(w.oppScore)}</td>
                                        <td class="wb-tnum" style="padding:5px;text-align:right;">${w.durationHours}h</td>
                                        <td class="wb-tnum" style="padding:5px;text-align:right;font-weight:800;">${w.ptsPerHr}</td>
                                    </tr>`).join('')}
                                </tbody>
                            </table>`
                        }
                    </div>
                </div>
            </div>

            <!-- 6. COMPLETE ENEMY ROSTER DEEP INTEL BREAKDOWN -->
            <div class="wb-card accent-enemy" data-card-id="traj-deep-roster">
                <div class="wb-card-header">
                    <div class="wb-card-head-left">
                        <span class="wb-card-icon">🔬</span>
                        <div class="wb-card-title-wrap">
                            <div class="wb-card-title">Complete ${esc(them.name)} Roster Intelligence (${sortedEnemies.length} Members)</div>
                            <div class="wb-card-sub">Battle Stats, Networth, Past War Output, ELO, Xan/d, Refills, SEs, Life, Activity &amp; Company Perks</div>
                        </div>
                    </div>
                    <select class="wb-select" onchange="window.wbSetDeepRosterSort(this.value)">
                        <option value="threat" ${rosterSortBy === 'threat' ? 'selected' : ''}>Sort: Threat Rating</option>
                        <option value="stats" ${rosterSortBy === 'stats' ? 'selected' : ''}>Sort: Battle Stats</option>
                        <option value="networth" ${rosterSortBy === 'networth' ? 'selected' : ''}>Sort: Networth</option>
                        <option value="war_avg" ${rosterSortBy === 'war_avg' ? 'selected' : ''}>Sort: Avg War Respect</option>
                        <option value="xan" ${rosterSortBy === 'xan' ? 'selected' : ''}>Sort: Xanax / Day</option>
                        <option value="elo" ${rosterSortBy === 'elo' ? 'selected' : ''}>Sort: ELO</option>
                        <option value="rwhits" ${rosterSortBy === 'rwhits' ? 'selected' : ''}>Sort: Career RW Hits</option>
                    </select>
                </div>
                <div class="wb-card-body scrollable" style="max-height:460px;overflow:auto;padding:0 12px 10px 12px;">
                    <table style="width:100%;min-width:960px;border-collapse:collapse;font-size:0.74rem;">
                        <thead>
                            <tr style="text-align:left;color:var(--text-tertiary);font-size:0.68rem;text-transform:uppercase;border-bottom:1px solid var(--border-subtle);">
                                <th style="padding:8px 6px;">Player</th>
                                <th style="padding:8px 6px;text-align:right;">Threat</th>
                                <th style="padding:8px 6px;text-align:right;">Battle Stats (Us 2.5x+)</th>
                                <th style="padding:8px 6px;text-align:right;">Networth / PI</th>
                                <th style="padding:8px 6px;text-align:right;">War Avg / RW Hits</th>
                                <th style="padding:8px 6px;text-align:right;">ELO / Win%</th>
                                <th style="padding:8px 6px;text-align:right;">Xan (Xan/d) / Refills</th>
                                <th style="padding:8px 6px;text-align:right;">Cans / SEs</th>
                                <th style="padding:8px 6px;text-align:right;">HP / Hrs/d</th>
                                <th style="padding:8px 6px;">Job Perk</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${sortedEnemies.map(m => {
                                const thCol = (m.threatRating || 0) >= 75 ? 'enemy' : ((m.threatRating || 0) >= 50 ? 'caution' : 'neutral');
                                return `<tr style="border-top:1px solid rgba(255,255,255,0.04);">
                                    <td style="padding:6px;">
                                        <button type="button" class="wb-enemy-link" onclick="inspectTarget('${m.id}', '${esc(m.name).replace(/'/g, "\\'")}')">${esc(m.name)}</button>
                                        <div style="font-size:0.67rem;color:var(--text-tertiary);">Lv ${m.level} • ${m.age ? `${m.age}d` : '—'} • ${m.revivable ? 'Revivable' : 'No-Rev'}</div>
                                    </td>
                                    <td class="wb-tnum" style="padding:6px;text-align:right;"><span class="wb-badge ${thCol}">${m.threatRating || 0}</span></td>
                                    <td class="wb-tnum" style="padding:6px;text-align:right;">
                                        <strong style="color:var(--wb-caution);">${fmtCompact(m.estStats)}</strong>
                                        <div style="font-size:0.66rem;color:var(--wb-good);">${m.optimalFfForUsCount || 0} opt / ${m.winnableByUsCount || 0} beat</div>
                                    </td>
                                    <td class="wb-tnum" style="padding:6px;text-align:right;">
                                        <strong style="color:var(--wb-good);">${m.hasDeep ? fmtCash(m.networth) : 'Scanning...'}</strong>
                                        <div style="font-size:0.66rem;color:var(--text-tertiary);">${m.hasPI ? '🏝️ PI' : esc(m.property || '—')}</div>
                                    </td>
                                    <td class="wb-tnum" style="padding:6px;text-align:right;">
                                        <strong>${m.avgWarScore || 0} pts (${m.avgWarHits || 0})</strong>
                                        <div style="font-size:0.66rem;color:var(--text-tertiary);">${fmtNum(m.rankedWarHits)} career RW</div>
                                    </td>
                                    <td class="wb-tnum" style="padding:6px;text-align:right;">
                                        <strong>${m.elo || '—'}</strong>
                                        <div style="font-size:0.66rem;color:var(--text-tertiary);">${m.attackWinPct || 0}% WR</div>
                                    </td>
                                    <td class="wb-tnum" style="padding:6px;text-align:right;">
                                        <strong>${fmtNum(m.xantaken)} (${m.xanPerDay || 0}/d)</strong>
                                        <div style="font-size:0.66rem;color:var(--text-tertiary);">${fmtNum(m.refills)} refills</div>
                                    </td>
                                    <td class="wb-tnum" style="padding:6px;text-align:right;">${fmtNum(m.cansUsed)} / ${m.seUsed || 0}</td>
                                    <td class="wb-tnum" style="padding:6px;text-align:right;">${fmtNum(m.lifeMax)}<div style="font-size:0.66rem;color:var(--text-tertiary);">${m.hrsPerDay || 0}h/d</div></td>
                                    <td style="padding:6px;font-size:0.69rem;color:var(--text-secondary);">${esc(m.companyTypeName ? `${m.companyTypeName}${m.companyPerk ? ` (${m.companyPerk})` : ''}` : '—')}</td>
                                </tr>`;
                            }).join('')}
                        </tbody>
                    </table>
                </div>
            </div>

            ${(room?.swings?.length > 0 || room?.hourlyRespect?.length > 0) ? `
                <div class="wb-grid-2">
                    <div class="wb-card accent-neutral" data-card-id="traj-swings">
                        <div class="wb-card-header"><div class="wb-card-head-left"><span class="wb-card-icon">⚡</span><div class="wb-card-title-wrap"><div class="wb-card-title">Live War Swing Log (${room.swings?.length || 0})</div></div></div></div>
                        <div class="wb-card-body scrollable" style="max-height:200px;">
                            ${(room.swings || []).slice(0, 12).map(sw => `<div class="wb-order-item" style="margin-bottom:5px;border-left:3px solid ${sw.deltaLead >= 0 ? 'var(--wb-good)' : 'var(--wb-enemy)'};display:flex;justify-content:space-between;"><span>${esc(sw.label)}</span><span class="wb-tnum" style="font-size:0.7rem;color:var(--text-tertiary);">${fmtTsTct(sw.ts)}</span></div>`).join('') || '<div class="wb-empty-state">No swings logged yet.</div>'}
                        </div>
                    </div>
                    <div class="wb-card accent-friendly" data-card-id="traj-hourly">
                        <div class="wb-card-header"><div class="wb-card-head-left"><span class="wb-card-icon">📊</span><div class="wb-card-title-wrap"><div class="wb-card-title">Hourly Respect Breakdown</div></div></div></div>
                        <div class="wb-card-body"><div style="position:relative;height:185px;"><canvas id="wb-traj-hourly-canvas"></canvas></div></div>
                    </div>
                </div>
            ` : ''}
        `;

        root.dataset.hasRendered = '1';
        const trajChanged = window.wbSetHtmlSmooth ? window.wbSetHtmlSmooth(root, trajHtml) : ((root.innerHTML = trajHtml), true);
        if (trajChanged) {
            window.wbInitCards();
        }
        window.wbUpdateUpdatedStamps();

        // Draw Timeline / 48h Projection Chart
        if (typeof Chart !== 'undefined' && curvePts.length > 0) {
            const cEl = document.getElementById('wb-traj-timeline-canvas');
            if (cEl) {
                const labels = curvePts.map(p => useLiveChart ? fmtTsTct(p.ts) : p.label);
                trajChart = window.wbUpsertChart(trajChart, cEl, () => ({
                    type: 'line',
                    data: {
                        labels,
                        datasets: [
                            { label: us.name || 'Spider-Verse', data: curvePts.map(p => p.ourScore), borderColor: '#3b82f6', backgroundColor: 'rgba(59,130,246,0.1)', borderWidth: 2, tension: 0.25, pointRadius: 0 },
                            { label: them.name || 'Opponent', data: curvePts.map(p => p.theirScore), borderColor: '#ef4444', borderWidth: 2, tension: 0.25, pointRadius: 0 },
                            { label: 'Net Lead', data: curvePts.map(p => p.lead), borderColor: '#10b981', borderWidth: 2.5, tension: 0.25, pointRadius: 0 },
                            { label: 'Win Target Ceiling (1%/hr Decay >24h)', data: curvePts.map(p => useLiveChart ? p.currentTarget : p.target), borderColor: '#f59e0b', borderDash: [5, 4], borderWidth: 1.8, pointRadius: 0 }
                        ]
                    },
                    options: {
                        animation: false,
                        responsive: true,
                        maintainAspectRatio: false,
                        interaction: { mode: 'index', intersect: false },
                        plugins: { legend: { labels: { color: '#94a3b8', font: { size: 11 } } } },
                        scales: {
                            x: { grid: { color: 'rgba(255,255,255,0.04)' }, ticks: { color: '#64748b', maxTicksLimit: 12, font: { size: 10 } } },
                            y: { grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#94a3b8', font: { size: 10 } } }
                        }
                    }
                }));
            }

            // Draw 6-Bracket Battle Stats Histogram
            const bEl = document.getElementById('wb-traj-stat-brackets-canvas');
            if (bEl) {
                statBracketsChart = window.wbUpsertChart(statBracketsChart, bEl, () => ({
                    type: 'bar',
                    data: {
                        labels: ['<5M', '5M–50M', '50M–250M', '250M–1B', '1B–5B', '5B+'],
                        datasets: [
                            { label: us.name || 'Us', data: ua.statBrackets || [0, 0, 0, 0, 0, 0], backgroundColor: 'rgba(59,130,246,0.78)', borderRadius: 3 },
                            { label: them.name || 'Them', data: ea.statBrackets || [0, 0, 0, 0, 0, 0], backgroundColor: 'rgba(239,68,68,0.72)', borderRadius: 3 }
                        ]
                    },
                    options: {
                        animation: false,
                        responsive: true,
                        maintainAspectRatio: false,
                        plugins: { legend: { labels: { color: '#94a3b8', font: { size: 10 } } } },
                        scales: {
                            x: { grid: { display: false }, ticks: { color: '#94a3b8', font: { size: 9 } } },
                            y: { beginAtZero: true, grid: { color: 'rgba(255,255,255,0.04)' }, ticks: { color: '#64748b', font: { size: 9 } } }
                        }
                    }
                }));
            }

            // Draw Live Hourly Breakdown if present
            const hEl = document.getElementById('wb-traj-hourly-canvas');
            const hrs = room?.hourlyRespect || [];
            if (hEl && hrs.length > 0) {
                hourlyChart = window.wbUpsertChart(hourlyChart, hEl, () => ({
                    type: 'bar',
                    data: {
                        labels: hrs.map(h => `${String(new Date(h.ts * 1000).getUTCHours()).padStart(2, '0')}:00`),
                        datasets: [
                            { label: 'Our Respect', data: hrs.map(h => h.ourRespect), backgroundColor: 'rgba(59,130,246,0.75)', borderRadius: 3 },
                            { label: 'Enemy Respect', data: hrs.map(h => h.theirRespect), backgroundColor: 'rgba(239,68,68,0.65)', borderRadius: 3 }
                        ]
                    },
                    options: { animation: false, responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: '#94a3b8', font: { size: 10 } } } } }
                }));
            }
        }
    }

    window.wbRenderTrajectoryNow = function (force) {
        if (force) Promise.all([fetchRoomData(true), fetchDeepMatchup(true)]).then(renderTrajectoryTab);
        else renderTrajectoryTab();
    };
    window.wbSetDeepRosterSort = function (s) { rosterSortBy = s; renderTrajectoryTab(); };
    window.wbSetWarLedgerSide = function (s) { warLedgerSide = s; renderTrajectoryTab(); };
    window.wbSetTimelineMode = function (m) { timelineMode = m; renderTrajectoryTab(); };

    window.wbOnTabActivated = function (tabId) {
        if (tabId === 'trajectory') renderTrajectoryTab();
        if (tabId === 'strategy' && typeof window.wbRenderStrategyLab === 'function') window.wbRenderStrategyLab();
        if (tabId === 'intel' && typeof window.wbRenderIntelTab === 'function') window.wbRenderIntelTab();
        if (tabId === 'our-side' && typeof window.wbRenderOurSideTab === 'function') window.wbRenderOurSideTab();
    };

    window.wbOnWarboardPayload = function () {
        if (window.wbState.activeTab === 'trajectory') renderTrajectoryTab();
        if (window.wbState.activeTab === 'strategy' && typeof window.wbRenderStrategyLab === 'function') window.wbRenderStrategyLab();
        if (window.wbState.activeTab === 'intel' && typeof window.wbRenderIntelTab === 'function') window.wbRenderIntelTab();
        if (window.wbState.activeTab === 'our-side' && typeof window.wbRenderOurSideTab === 'function') window.wbRenderOurSideTab();
        if (typeof window.wbRenderOrdersRail === 'function') window.wbRenderOrdersRail();
        if (typeof window.wbEvaluateSmartAlerts === 'function') window.wbEvaluateSmartAlerts();
    };

    window.wbOnSimulationToggled = function () {
        Promise.all([fetchRoomData(true), fetchDeepMatchup(true)]).then(() => window.wbOnWarboardPayload());
    };

    document.addEventListener('DOMContentLoaded', () => {
        fetchRoomData();
        fetchDeepMatchup();
    });
})();
