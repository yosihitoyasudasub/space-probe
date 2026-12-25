import { describe, expect, it } from 'vitest';
import { FIXED_DT, PHYSICS_SCALE } from '../constants';
import { SUN, SolarSystem } from '../ephemeris';
import { Body, centerOnMass, computeAccelerations, createWorld, stepWorld, totalEnergy } from '../physics';

const { G, SUN_MASS, AU } = PHYSICS_SCALE;

const twoBodies = (): Body[] => {
    const v = Math.sqrt((G * SUN_MASS) / AU);
    const bodies: Body[] = [
        { id: 'star', mass: SUN_MASS, position: [0, 0, 0], velocity: [0, 0, 0] },
        { id: 'planet', mass: 300, position: [0, 0, AU], velocity: [v, 0, 0] },
    ];
    centerOnMass(bodies);
    return bodies;
};

describe('N-body integrator', () => {
    it('keeps energy and momentum over a full orbit', () => {
        const world = createWorld(twoBodies());
        computeAccelerations(world, G);
        const before = totalEnergy(world, G);
        for (let i = 0; i < 30 / FIXED_DT; i++) stepWorld(world, FIXED_DT, G);
        expect(Math.abs(totalEnergy(world, G) / before - 1)).toBeLessThan(1e-4);
        const scale = 300 * Math.hypot(world.vel[3], world.vel[5]);
        for (const axis of [0, 2]) {
            const total = world.mass[0] * world.vel[axis] + world.mass[1] * world.vel[3 + axis];
            expect(Math.abs(total) / scale).toBeLessThan(1e-9);
        }
    });
});

describe('SolarSystem', () => {
    const system = new SolarSystem();

    it('predicts exactly where the probe will go', () => {
        system.reset();
        const probe = system.launchState(1.2, 1.15);
        const prediction = system.predict(probe, { seconds: 6, sampleEvery: 1 });
        for (let i = 0; i < 360; i++) {
            system.stepProbe(probe, 0, 0, 0);
            system.advance();
        }
        expect(prediction.end.x).toBeCloseTo(probe.x, 6);
        expect(prediction.end.z).toBeCloseTo(probe.z, 6);
        expect(prediction.end.vx).toBeCloseTo(probe.vx, 6);
    });

    it('pulls inside the zone, pushes near the surface, and stops at the edge', () => {
        for (let i = 1; i < system.bodyCount; i++) {
            expect(system.pullAt(i, system.reach[i])).toBeCloseTo(0, 9);
            expect(system.pullAt(i, system.radius[i] * 2)).toBeGreaterThan(0);
            expect(system.pullAt(i, system.radius[i] * 1.02)).toBeLessThan(0);
        }
    });

    it('has an escape speed that matches the work done against the pull', () => {
        for (let i = 1; i < system.bodyCount; i++) {
            const from = system.radius[i] * 1.6;
            const slices = 20000;
            const h = (system.reach[i] - from) / slices;
            let work = 0;
            for (let k = 0; k < slices; k++) work += system.pullAt(i, from + (k + 0.5) * h) * h;
            expect(system.escapeSpeed(i, from) / Math.sqrt(2 * work)).toBeCloseTo(1, 5);
        }
    });

    it('speeds the probe up when it passes behind a planet and slows it down in front', () => {
        // "Behind" is where the planet has just been. This is the effect the whole game is about.
        const change = (side: number): number => {
            system.reset();
            const i = 5;
            const r = Math.hypot(system.x(i) - system.x(SUN), system.z(i) - system.z(SUN));
            const ox = (system.x(i) - system.x(SUN)) / r;
            const oz = (system.z(i) - system.z(SUN)) / r;
            const vx = system.vx(i);
            const vz = system.vz(i);
            const v = Math.hypot(vx, vz);
            // Coming from the Sun's side, moving outwards, beside the planet's path
            const reach = system.reach[i];
            const time = reach / 50;
            const along = (v * time + side * system.radius[i] * 2.4) / v;
            const probe = {
                x: system.x(i) - ox * reach + vx * along, z: system.z(i) - oz * reach + vz * along, vx: ox * 50, vz: oz * 50,
            };
            const before = Math.hypot(probe.vx, probe.vz);
            const { end } = system.predict(probe, { seconds: time * 2.4, sampleEvery: 60 });
            return Math.hypot(end.vx, end.vz) - before;
        };
        expect(change(-1)).toBeGreaterThan(3);
        expect(change(-1)).toBeGreaterThan(change(1) + 3);
    });
});
