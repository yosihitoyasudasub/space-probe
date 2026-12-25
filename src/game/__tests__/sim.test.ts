import { describe, expect, it } from 'vitest';
import { Autopilot } from '../../engine/autopilot';
import { FIXED_DT } from '../../lib/constants';
import { SolarSystem } from '../../lib/ephemeris';
import { GameEvent, GameMode, GameSim } from '../sim';
import { NO_UPGRADES, getShipStats } from '../upgrades';

const system = new SolarSystem();
const EARTH = 3;
const MARS = 4;

const create = (mode: GameMode = 'tour', seed = 1): GameSim =>
    new GameSim({ mode, ship: getShipStats(NO_UPGRADES), seed, beltCount: 0 }, system);

const launch = (sim: GameSim): GameSim => {
    while (sim.countdown > 0) sim.step();
    sim.drainEvents();
    return sim;
};

/** Put the probe beside a planet, moving relative to it. `aside` and `ahead` are in planet radii. */
const placeAt = (sim: GameSim, body: number, aside: number, ahead: number, vx: number, vz: number): void => {
    const r = system.radius[body];
    Object.assign(sim.probe, {
        x: system.x(body) + aside * r, z: system.z(body) + ahead * r, vx: system.vx(body) + vx, vz: system.vz(body) + vz,
    });
};

const run = (sim: GameSim, seconds: number): GameEvent[] => {
    const events: GameEvent[] = [];
    for (let i = 0; i < seconds / FIXED_DT && !sim.over; i++) {
        sim.step();
        events.push(...sim.drainEvents());
    }
    return events;
};

describe('GameSim', () => {
    it('holds the probe at Earth until ignition, then lets it escape', () => {
        const sim = create();
        expect(sim.countdown).toBeGreaterThan(0);
        launch(sim);
        expect(sim.stats.time).toBe(0);
        // Without touching the controls at all
        let seconds = 0;
        while (sim.zoneBody === EARTH && seconds < 20) {
            run(sim, 0.5);
            seconds += 0.5;
        }
        expect(sim.over).toBeNull();
        expect(sim.stats.hits).toBe(0);
        expect(seconds).toBeLessThan(8);
        // ... and standing by must not be a way to score
        run(sim, 30);
        expect(sim.score).toBeLessThan(5000);
    });

    it('rates a close fly-by and pays for it', () => {
        const sim = launch(create());
        placeAt(sim, MARS, 1.9, -6, 0, 45);
        const events = run(sim, 3);
        const slingshot = events.find((e) => e.type === 'slingshot');
        expect(slingshot).toBeDefined();
        expect(sim.stats.slingshots).toBe(1);
        expect(events.some((e) => e.type === 'hit')).toBe(false);
        expect(sim.score).toBeGreaterThan(0);
    });

    it('gives no rating for crashing into a planet, but takes a shield', () => {
        const sim = launch(create());
        const shield = sim.shield;
        placeAt(sim, MARS, 0, -5, 0, 60);
        const events = run(sim, 2);
        expect(events.some((e) => e.type === 'hit')).toBe(true);
        expect(events.some((e) => e.type === 'slingshot')).toBe(false);
        // Mars was new, so its relay repairs nothing that was not broken before the hit
        expect(sim.shield).toBe(shield - 1);
    });

    it('ends when contact is lost', () => {
        const sim = launch(create());
        sim.signal = 0.5;
        run(sim, 1);
        expect(sim.over).toBe('signal');
    });

    it('smashes a rock while boosting and is hit by it otherwise', () => {
        const meet = (boost: boolean): GameSim => {
            const sim = launch(create());
            run(sim, 3);
            sim.input.boost = boost;
            const { x, z, vx, vz } = sim.probe;
            sim.addRock(x + vx * 0.4, z + vz * 0.4, 0, 0, 4);
            run(sim, 0.8);
            return sim;
        };
        expect(meet(true).stats).toMatchObject({ smashed: 1, hits: 0 });
        expect(meet(false).stats).toMatchObject({ smashed: 0, hits: 1 });
    });

    it('spends no fuel and keeps no score in free flight', () => {
        const sim = create('free');
        sim.input.up = true;
        run(sim, 5);
        expect(sim.fuel).toBe(sim.ship.fuelMax);
        expect(sim.score).toBe(0);
        expect(sim.over).toBeNull();
    });

    it('replays identically from the same seed', () => {
        const fly = (): number[] => {
            const sim = create('tour', 7);
            const pilot = new Autopilot(0.6);
            for (let i = 0; i < 20 / FIXED_DT && !sim.over; i++) {
                pilot.steer(sim, FIXED_DT);
                sim.step();
            }
            return [sim.probe.x, sim.probe.z, sim.score];
        };
        expect(fly()).toEqual(fly());
    });

    it('can be flown all the way out of the heliosphere', () => {
        const sim = create('tour', 3);
        const pilot = new Autopilot(0.6);
        for (let i = 0; i < 200 / FIXED_DT && !sim.over; i++) {
            // The autopilot ignores rocks; this test is about the route
            sim.shield = 3;
            pilot.steer(sim, FIXED_DT);
            sim.step();
        }
        expect(sim.over).toBe('interstellar');
        expect(sim.stats.finished).toBe(true);
        expect(sim.stats.slingshots).toBeGreaterThan(1);
        expect(sim.track.every((v) => Number.isFinite(v))).toBe(true);
    }, 30000);
});
