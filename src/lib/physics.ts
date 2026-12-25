// N-body integrator (velocity Verlet / kick-drift-kick).
//
// Pure number crunching: no three.js, no allocation while stepping, so the same code drives the live
// simulation, the look-ahead used by the predicted trajectory, and the unit tests.

import { GRAVITY_SOFTENING } from './constants';

export type Vec3 = [number, number, number];

export interface Body {
    id: string;
    mass: number;
    position: Vec3;
    velocity: Vec3;
}

/** Struct-of-arrays state. `pos`, `vel` and `acc` hold x,y,z triplets. */
export interface World {
    readonly n: number;
    readonly ids: readonly string[];
    readonly mass: Float64Array;
    readonly pos: Float64Array;
    readonly vel: Float64Array;
    readonly acc: Float64Array;
}

export function createWorld(bodies: readonly Body[]): World {
    const n = bodies.length;
    const world: World = {
        n,
        ids: bodies.map((b) => b.id),
        mass: new Float64Array(n),
        pos: new Float64Array(n * 3),
        vel: new Float64Array(n * 3),
        acc: new Float64Array(n * 3),
    };
    bodies.forEach((b, i) => {
        world.mass[i] = b.mass;
        world.pos.set(b.position, i * 3);
        world.vel.set(b.velocity, i * 3);
    });
    return world;
}

/** Fill `acc` with the gravitational acceleration of every body. */
export function computeAccelerations(w: World, G: number, softening = GRAVITY_SOFTENING): void {
    const { n, mass, pos, acc } = w;
    const eps2 = softening * softening;
    acc.fill(0);
    for (let i = 0; i < n; i++) {
        const i3 = i * 3;
        for (let j = i + 1; j < n; j++) {
            const j3 = j * 3;
            const dx = pos[j3] - pos[i3];
            const dy = pos[j3 + 1] - pos[i3 + 1];
            const dz = pos[j3 + 2] - pos[i3 + 2];
            const d2 = dx * dx + dy * dy + dz * dz + eps2;
            const inv3 = G / (d2 * Math.sqrt(d2));
            // Equal and opposite forces, so total momentum is conserved to rounding error
            const fi = inv3 * mass[j];
            const fj = inv3 * mass[i];
            acc[i3] += dx * fi; acc[i3 + 1] += dy * fi; acc[i3 + 2] += dz * fi;
            acc[j3] -= dx * fj; acc[j3 + 1] -= dy * fj; acc[j3 + 2] -= dz * fj;
        }
    }
}

/**
 * Advance the world by `dt` in place.
 * `world.acc` must hold the accelerations of the current positions; call
 * `computeAccelerations` once after creating or editing a world.
 */
export function stepWorld(w: World, dt: number, G: number, softening = GRAVITY_SOFTENING): void {
    const { pos, vel, acc } = w;
    const half = dt * 0.5;
    for (let k = 0; k < pos.length; k++) {
        vel[k] += acc[k] * half;
        pos[k] += vel[k] * dt;
    }
    computeAccelerations(w, G, softening);
    for (let k = 0; k < vel.length; k++) vel[k] += acc[k] * half;
}

/** Shift positions and velocities so the centre of mass sits still at the origin. */
export function centerOnMass(bodies: Body[]): void {
    let m = 0;
    const p: Vec3 = [0, 0, 0];
    const v: Vec3 = [0, 0, 0];
    for (const b of bodies) {
        m += b.mass;
        for (let k = 0; k < 3; k++) {
            p[k] += b.mass * b.position[k];
            v[k] += b.mass * b.velocity[k];
        }
    }
    if (m <= 0) return;
    for (const b of bodies) {
        for (let k = 0; k < 3; k++) {
            b.position[k] -= p[k] / m;
            b.velocity[k] -= v[k] / m;
        }
    }
}

/** Total kinetic + potential energy (for tests). */
export function totalEnergy(w: World, G: number, softening = GRAVITY_SOFTENING): number {
    let e = 0;
    for (let i = 0; i < w.n; i++) {
        const i3 = i * 3;
        e += 0.5 * w.mass[i] * (w.vel[i3] ** 2 + w.vel[i3 + 1] ** 2 + w.vel[i3 + 2] ** 2);
        for (let j = i + 1; j < w.n; j++) {
            const j3 = j * 3;
            const d2 = (w.pos[j3] - w.pos[i3]) ** 2 + (w.pos[j3 + 1] - w.pos[i3 + 1]) ** 2 + (w.pos[j3 + 2] - w.pos[i3 + 2]) ** 2;
            e -= (G * w.mass[i] * w.mass[j]) / Math.sqrt(d2 + softening * softening);
        }
    }
    return e;
}
