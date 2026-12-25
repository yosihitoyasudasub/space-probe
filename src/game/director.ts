// The director keeps something interesting a few seconds ahead of the probe, wherever it goes.
//
// It works out a course that leads to the current target, then lays energy, gates and debris along
// it. Chasing the glowing line therefore teaches the route and ends in a slingshot.

import { FIXED_DT, PHYSICS_SCALE } from '../lib/constants';
import type { PredictControls, Prediction } from '../lib/ephemeris';
import { Rng, clamp, pick, range } from '../lib/rng';
import type { GameSim } from './sim';
import { SLINGSHOT } from './tuning';

type Pattern = 'line' | 'wave' | 'gates' | 'debris' | 'comet';

/** Turn durations tried by the course solver, in seconds */
const TURNS = [0, 0.35, 0.8, 1.4, 2.2, 3.2];
const BURNS = [0, 2, 5];

export class Director {
    /** Seconds until the next pattern */
    private wait = 0.4;
    private recent: Pattern[] = [];
    private cometWait: number;
    private cometDrop = 0;
    private scratch: Prediction | undefined;
    private route: Prediction | undefined;

    constructor(private readonly sim: GameSim, private readonly rng: Rng) {
        this.cometWait = range(rng, 28, 45);
    }

    tick(dt: number): void {
        this.tickComet(dt);
        this.wait -= dt;
        if (this.wait > 0) return;
        const pattern = this.choose();
        this.wait = this.lay(pattern);
        this.recent = [pattern, ...this.recent].slice(0, 2);
    }

    private choose(): Pattern {
        const { sim, rng } = this;
        const r = sim.stats.distanceFromSun;
        if (sim.stats.time < 6) return 'line';
        const nearPlanet = sim.zoneBody > 0;
        if (nearPlanet) return 'line';
        if (this.cometWait <= 0 && r > 1.8 && sim.comet.life <= 0) {
            this.cometWait = range(rng, 40, 65);
            return 'comet';
        }
        const options: Pattern[] = ['line', 'wave', 'gates'];
        // The belt brings its own rocks; further out the director scatters some
        if (r > 4) options.push('debris', 'debris');
        const fresh = options.filter((p) => !this.recent.includes(p));
        return pick(rng, fresh.length ? fresh : options);
    }

    /** Place a pattern. @returns seconds until the next one */
    private lay(pattern: Pattern): number {
        const { sim, rng } = this;
        const course = this.solveCourse();
        this.route = sim.system.predict(sim.probe, { seconds: 11, sampleEvery: 2, controls: course }, this.route);
        const speed = Math.max(sim.speed, 18);
        const lead = 2.4;

        switch (pattern) {
            case 'line':
            case 'wave': {
                const gap = clamp(speed * 0.24, 6, 22);
                const count = pattern === 'wave' ? 12 : 10;
                const width = pattern === 'wave' ? range(rng, 7, 11) * pick(rng, [-1, 1]) : 0;
                const used = this.along(lead, gap, count, (x, z, dx, dz, i) => {
                    const aside = Math.sin((i / (count - 1)) * Math.PI * 2) * width;
                    sim.addOrb(x + dz * aside, z - dx * aside, i === count - 1);
                });
                return used + range(rng, 0.5, 1.4);
            }
            case 'gates': {
                const used = this.along(lead + 0.4, speed * 1.15, 3, (x, z, dx, dz) => sim.addGate(x, z, dx, dz));
                return used + range(rng, 0.4, 1.2);
            }
            case 'debris': {
                const used = this.along(lead + 0.6, speed * 0.28, 9, (x, z, dx, dz, i) => {
                    // Rocks on both sides, a clear lane with gold in the middle
                    for (const side of [-1, 1]) {
                        const aside = side * range(rng, 6.5, 26);
                        const jitter = range(rng, -6, 6);
                        sim.addRock(
                            x + dz * aside + dx * jitter, z - dx * aside + dz * jitter,
                            range(rng, -1.2, 1.2), range(rng, -1.2, 1.2), range(rng, 1.4, 4),
                        );
                    }
                    if (i % 2 === 1) sim.addOrb(x, z, true);
                });
                return used + range(rng, 0.8, 1.6);
            }
            case 'comet':
                this.launchComet(speed);
                return 5.5;
        }
    }

    /**
     * Walk along the planned course and call `place` every `gap` units.
     * @returns seconds of flight the pattern covers
     */
    private along(
        leadSeconds: number,
        gap: number,
        count: number,
        place: (x: number, z: number, dx: number, dz: number, i: number) => void,
    ): number {
        const { route, sim } = this;
        if (!route) return 1;
        const { points, interval } = route;
        const { system } = sim;
        let placed = 0;
        let walked = 0;
        const first = Math.max(1, Math.round(leadSeconds / interval));
        let last = first;
        for (let i = first; i < route.count && placed < count; i++) {
            const x = points[i * 2];
            const z = points[i * 2 + 1];
            const dx = x - points[i * 2 - 2];
            const dz = z - points[i * 2 - 1];
            const d = Math.hypot(dx, dz) || 1;
            walked += d;
            if (placed > 0 && walked < gap) continue;
            walked = 0;
            // Never inside a planet (check where it will be when the probe gets there)
            const step = Math.min(system.horizon - 1, Math.round((i * interval) / FIXED_DT));
            let blocked = false;
            for (let b = 0; b < system.bodyCount && !blocked; b++) {
                blocked = Math.hypot(x - system.x(b, step), z - system.z(b, step)) < system.radius[b] * 1.25;
            }
            if (!blocked) place(x, z, dx / d, dz / d, placed);
            placed++;
            last = i;
        }
        return (last - first) * interval;
    }

    /**
     * Try a few burns and turns and keep the one that passes closest behind the target.
     * Passing behind a planet (against its direction of travel) is what makes a slingshot speed you up.
     */
    solveCourse(): PredictControls {
        const { sim } = this;
        const { system, probe, ship } = sim;
        const target = sim.targetBody;
        const speed = Math.max(sim.speed, 15);
        const away = target > 0
            ? Math.hypot(system.x(target) - probe.x, system.z(target) - probe.z)
            : 600;
        const seconds = clamp((away / speed) * 1.4 + 2, 6, 31);
        let best: PredictControls = { turn: 0, turnSeconds: 0, thrust: 0, thrustSeconds: 0 };
        let bestCost = Infinity;

        for (const burn of BURNS) {
            for (const time of TURNS) {
                for (const side of time === 0 ? [1] : [-1, 1]) {
                    const controls: PredictControls = {
                        turn: side * ship.turnRate * 0.8, turnSeconds: time, thrust: ship.thrust, thrustSeconds: burn,
                    };
                    this.scratch = system.predict(
                        probe, { seconds, sampleEvery: 1000, stride: 3, controls, watch: target }, this.scratch,
                    );
                    const cost = this.cost(this.scratch, target) + time * 1.5 + burn * 0.8;
                    if (cost < bestCost) {
                        bestCost = cost;
                        best = controls;
                    }
                }
            }
        }
        return best;
    }

    private cost(path: Prediction, target: number): number {
        const { system } = this.sim;
        const crash = path.impact ? 4000 : 0;
        if (target <= 0) return crash - Math.hypot(path.end.x, path.end.z);
        const near = path.watched;
        if (!near) return 1e6;
        const radius = system.radius[target];
        const ideal = radius * SLINGSHOT.perfect * 0.9;
        let cost = crash + Math.abs(near.distance - ideal) + near.step * FIXED_DT * 0.4;
        if (near.distance < radius * 1.2) cost += 200;
        if (near.distance < system.reach[target]) {
            const ahead = (near.x - system.x(target, near.step)) * system.vx(target, Math.min(near.step, system.horizon - 1))
                + (near.z - system.z(target, near.step)) * system.vz(target, Math.min(near.step, system.horizon - 1));
            if (ahead > 0) cost += radius * 0.8;
        }
        return cost;
    }

    // ---------------------------------------------------------------- comet

    /** A comet overtakes the probe and sheds gold along its tail. */
    private launchComet(speed: number): void {
        const { sim, rng, route } = this;
        if (!route || route.count < 60) return;
        const at = Math.min(route.count - 1, Math.round(1.2 / route.interval));
        const x = route.points[at * 2];
        const z = route.points[at * 2 + 1];
        const dx = x - route.points[at * 2 - 2];
        const dz = z - route.points[at * 2 - 1];
        const d = Math.hypot(dx, dz) || 1;
        const side = pick(rng, [-1, 1]);
        const fx = dx / d;
        const fz = dz / d;
        const { comet } = sim;
        // Start off to one side and drift across the lane while pulling ahead
        comet.x = x + fz * side * 34;
        comet.z = z - fx * side * 34;
        const drift = -side * speed * 0.2;
        comet.vx = fx * speed * 1.3 + fz * drift;
        comet.vz = fz * speed * 1.3 - fx * drift;
        comet.life = 6;
        this.cometDrop = 0.5;
        sim.emit({ type: 'comet' });
    }

    private tickComet(dt: number): void {
        this.cometWait -= dt;
        const { comet } = this.sim;
        if (comet.life <= 0) return;
        this.cometDrop -= dt;
        if (this.cometDrop > 0) return;
        this.cometDrop = 0.28;
        this.sim.addOrb(comet.x, comet.z, true);
    }
}

/** Distance in AU from the probe to a body, for the HUD. */
export function distanceToBody(sim: GameSim, body: number): number {
    return Math.hypot(sim.system.x(body) - sim.probe.x, sim.system.z(body) - sim.probe.z) / PHYSICS_SCALE.AU;
}
