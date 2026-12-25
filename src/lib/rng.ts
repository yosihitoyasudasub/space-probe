// Small seeded random generator (mulberry32) so spawns can be replayed in tests.

export type Rng = () => number;

export function createRng(seed: number): Rng {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export const range = (rng: Rng, min: number, max: number): number => min + rng() * (max - min);

export const pick = <T,>(rng: Rng, items: readonly T[]): T => items[Math.min(items.length - 1, Math.floor(rng() * items.length))];

export const clamp = (v: number, min: number, max: number): number => (v < min ? min : v > max ? max : v);

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Frame-rate independent smoothing factor: move `rate` of the way per second (exponentially). */
export const damp = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);
