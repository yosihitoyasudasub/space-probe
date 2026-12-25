// The asteroid belt between Mars and Jupiter.
//
// All rocks share one rotation, so the whole belt is a single rotating mesh on screen and a static
// grid lookup for collisions: a handful of distance checks per step instead of hundreds.

import { PHYSICS_SCALE } from '../lib/constants';
import { Rng, range } from '../lib/rng';
import { BELT } from './tuning';

const CELL = 24;

export class AsteroidBelt {
    /** Positions in the rotating frame */
    readonly x: Float32Array;
    readonly z: Float32Array;
    readonly r: Float32Array;
    readonly alive: Uint8Array;
    /** Set once a rock has paid out its near-miss bonus */
    readonly grazed: Uint8Array;
    angle = 0;
    /** Goes up whenever `alive` changes, so the renderer knows to refresh */
    version = 0;

    /** rad/s */
    readonly spin: number;
    private readonly grid = new Map<number, number[]>();

    constructor(rng: Rng, readonly count: number = BELT.count) {
        this.x = new Float32Array(count);
        this.z = new Float32Array(count);
        this.r = new Float32Array(count);
        this.alive = new Uint8Array(count).fill(1);
        this.grazed = new Uint8Array(count);
        const mid = (BELT.inner + BELT.outer) / 2;
        this.spin = Math.sqrt((PHYSICS_SCALE.G * PHYSICS_SCALE.SUN_MASS) / mid ** 3);
        for (let i = 0; i < count; i++) {
            const phi = rng() * Math.PI * 2;
            // sqrt keeps the density even over the ring's area
            const d = Math.sqrt(range(rng, BELT.inner ** 2, BELT.outer ** 2));
            this.x[i] = Math.sin(phi) * d;
            this.z[i] = Math.cos(phi) * d;
            this.r[i] = BELT.minRadius + (BELT.maxRadius - BELT.minRadius) * rng() ** 2;
            const key = this.key(this.x[i], this.z[i]);
            const cell = this.grid.get(key);
            if (cell) cell.push(i);
            else this.grid.set(key, [i]);
        }
    }

    reset(): void {
        this.angle = 0;
        this.alive.fill(1);
        this.grazed.fill(0);
        this.version++;
    }

    advance(dt: number): void {
        this.angle += this.spin * dt;
    }

    destroy(i: number): void {
        this.alive[i] = 0;
        this.version++;
    }

    /** World position and velocity of rock `i`. */
    locate(i: number, out: { x: number; z: number; vx: number; vz: number }): void {
        const c = Math.cos(this.angle);
        const s = Math.sin(this.angle);
        out.x = this.x[i] * c + this.z[i] * s;
        out.z = -this.x[i] * s + this.z[i] * c;
        out.vx = out.z * this.spin;
        out.vz = -out.x * this.spin;
    }

    /** Visit the living rocks in the grid cells around a world position. */
    near(wx: number, wz: number, visit: (index: number) => void): void {
        const d2 = wx * wx + wz * wz;
        if (d2 < (BELT.inner - CELL) ** 2 || d2 > (BELT.outer + CELL) ** 2) return;
        const c = Math.cos(this.angle);
        const s = Math.sin(this.angle);
        const lx = wx * c - wz * s;
        const lz = wx * s + wz * c;
        for (let ox = -1; ox <= 1; ox++) {
            for (let oz = -1; oz <= 1; oz++) {
                const cell = this.grid.get(this.key(lx + ox * CELL, lz + oz * CELL));
                if (cell) for (const i of cell) if (this.alive[i]) visit(i);
            }
        }
    }

    private key(x: number, z: number): number {
        return (Math.floor(x / CELL) + 512) * 1024 + Math.floor(z / CELL) + 512;
    }
}
