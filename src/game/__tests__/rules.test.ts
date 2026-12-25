import { describe, expect, it } from 'vitest';
import { ALL_MISSIONS, newlyCompleted, nextMission } from '../../data/missions';
import { DEFAULT_SETTINGS, buyUpgrade, newProgress, parseGhost, parseProgress } from '../progress';
import { Combo, RANKS, rankFor, rateSlingshot } from '../scoring';
import type { RunStats } from '../sim';
import { COMBO, SLINGSHOT } from '../tuning';
import { NO_UPGRADES, UPGRADES, getShipStats, nextCost } from '../upgrades';

const stats = (patch: Partial<RunStats> = {}): RunStats => ({
    time: 0, velocity: 0, distanceFromSun: 1, distance: 0, topSpeed: 0, maxDistance: 1, minDistance: 1, fuel: 100, slingshots: 0,
    ratings: { good: 0, great: 0, perfect: 0 }, visited: ['Earth'], orbs: 0, gates: 0, nearMisses: 0, smashed: 0, hits: 0, laps: 0,
    lapped: [], sunDives: 0, bestMultiplier: 1, score: 0, finished: false, ...patch,
});

describe('scoring', () => {
    it('rates closer fly-bys higher', () => {
        expect(rateSlingshot(SLINGSHOT.perfect)).toBe('perfect');
        expect(rateSlingshot(SLINGSHOT.great)).toBe('great');
        expect(rateSlingshot(SLINGSHOT.good)).toBe('good');
        expect(rateSlingshot(SLINGSHOT.good + 0.01)).toBeNull();
    });

    it('builds the combo step by step and loses it level by level', () => {
        const combo = new Combo();
        combo.add(COMBO.levels[2]);
        expect(combo.multiplier).toBe(3);
        expect(combo.tick(COMBO.window + 0.01)).toBe(true);
        expect(combo.multiplier).toBe(2);
        expect(combo.best).toBe(3);
    });

    it('has a rank for every score', () => {
        for (const { rank, from } of RANKS) expect(rankFor(from).rank).toBe(rank);
        expect(rankFor(0).rank).toBe('D');
    });
});

describe('upgrades', () => {
    it('never make the ship worse', () => {
        const base = getShipStats(NO_UPGRADES);
        for (const { id, costs } of UPGRADES) {
            const best = getShipStats({ ...NO_UPGRADES, [id]: costs.length });
            const keys = Object.keys(base) as (keyof typeof base)[];
            expect(keys.every((k) => best[k] >= base[k])).toBe(true);
            expect(keys.some((k) => best[k] > base[k])).toBe(true);
            expect(nextCost(id, costs.length)).toBeNull();
        }
    });

    it('are sold only for enough credits', () => {
        const poor = { ...newProgress(), credits: 199 };
        expect(buyUpgrade(poor, 'engine')).toBeNull();
        expect(buyUpgrade({ ...poor, credits: 200 }, 'engine')).toMatchObject({ credits: 0, upgrades: { engine: 1 } });
    });
});

describe('missions', () => {
    it('have unique ids and are open at the start', () => {
        expect(new Set(ALL_MISSIONS.map((m) => m.id)).size).toBe(ALL_MISSIONS.length);
        expect(newlyCompleted(stats(), [])).toEqual([]);
    });

    it('pay only once', () => {
        const flown = stats({ slingshots: 1 });
        expect(newlyCompleted(flown, []).map((m) => m.id)).toEqual(['slingshot-1']);
        expect(newlyCompleted(flown, ['slingshot-1'])).toEqual([]);
    });

    it('run out in the end', () => {
        expect(nextMission([])?.category).toBe('beginner');
        expect(nextMission(ALL_MISSIONS.map((m) => m.id))).toBeNull();
    });
});

describe('saved progress', () => {
    it('survives a round trip', () => {
        const progress = { ...newProgress(), credits: 1234, missions: ['slingshot-1'], briefed: true };
        progress.upgrades = { ...NO_UPGRADES, hull: 2 };
        expect(parseProgress(JSON.stringify({ version: 1, ...progress }))).toEqual(progress);
    });

    it('starts afresh when missing, broken or from another version', () => {
        for (const json of [null, '', '{', '[]', 'null', '{"version":99,"credits":5}']) expect(parseProgress(json)).toEqual(newProgress());
    });

    it('repairs values that make no sense', () => {
        const parsed = parseProgress(JSON.stringify({
            version: 1, credits: -5, upgrades: { engine: 99, hull: 'x' }, missions: [1, 'a'], records: null,
            settings: { view: 'sideways', musicVolume: 7, gravityG: 1e9, sound: 'yes' },
        }));
        expect(parsed.credits).toBe(0);
        expect(parsed.upgrades).toMatchObject({ engine: 5, hull: 0 });
        expect(parsed.missions).toEqual(['a']);
        expect(parsed.settings).toMatchObject({ view: 'probe', musicVolume: 1, gravityG: 1, sound: DEFAULT_SETTINGS.sound });
    });

    it('drops a damaged ghost', () => {
        expect(parseGhost('{"path":[1,null],"scores":[1,2]}')).toBeNull();
        expect(parseGhost('{"path":[1,2],"scores":[1,2],"score":9}')).toEqual({ path: [1, 2], scores: [1, 2], score: 9 });
    });
});
