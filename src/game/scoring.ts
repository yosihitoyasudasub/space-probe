// Combo chain, slingshot ratings and the final rank.

import type { Text } from '../lib/i18n';
import { COMBO, SLINGSHOT, SUN_DIVE } from './tuning';

export type Rating = 'good' | 'great' | 'perfect';

/** @param altitude closest approach divided by the planet's radius */
export function rateSlingshot(altitude: number): Rating | null {
    if (altitude <= SLINGSHOT.perfect) return 'perfect';
    if (altitude <= SLINGSHOT.great) return 'great';
    if (altitude <= SLINGSHOT.good) return 'good';
    return null;
}

export function rateSunDive(closest: number): Rating | null {
    if (closest <= SUN_DIVE.perfect) return 'perfect';
    if (closest <= SUN_DIVE.great) return 'great';
    if (closest <= SUN_DIVE.good) return 'good';
    return null;
}

/** Keeps the multiplier alive while things keep happening. */
export class Combo {
    chain = 0;
    /** Seconds left before the multiplier starts to drop */
    timer = 0;
    best = 1;

    get multiplier(): number {
        let m = 1;
        for (let i = 1; i < COMBO.levels.length; i++) if (this.chain >= COMBO.levels[i]) m = i + 1;
        return m;
    }

    /** 0..1 progress towards the next multiplier (1 at the maximum) */
    get progress(): number {
        const m = this.multiplier;
        if (m >= COMBO.levels.length) return 1;
        const from = COMBO.levels[m - 1];
        return (this.chain - from) / (COMBO.levels[m] - from);
    }

    /** @returns true when the multiplier went up */
    add(links: number): boolean {
        const before = this.multiplier;
        this.chain += links;
        this.timer = COMBO.window;
        const now = this.multiplier;
        this.best = Math.max(this.best, now);
        return now > before;
    }

    /** Drop one multiplier level (when hit, or when the timer runs out). @returns true if anything was lost */
    drop(): boolean {
        const m = this.multiplier;
        if (this.chain === 0) return false;
        this.chain = m > 1 ? COMBO.levels[m - 2] : 0;
        this.timer = this.chain > 0 ? COMBO.decay : 0;
        return m > 1;
    }

    /** @returns true when the multiplier dropped this tick */
    tick(dt: number): boolean {
        if (this.chain === 0) return false;
        this.timer -= dt;
        return this.timer <= 0 ? this.drop() : false;
    }
}

export type Rank = 'D' | 'C' | 'B' | 'A' | 'S' | 'SS';

export const RANKS: readonly { rank: Rank; from: number; title: Text }[] = [
    { rank: 'SS', from: 260000, title: ['伝説の航海士', 'Legendary Voyager'] },
    { rank: 'S', from: 160000, title: ['星間航海士', 'Interstellar Voyager'] },
    { rank: 'A', from: 90000, title: ['外惑星パイロット', 'Outer Planets Pilot'] },
    { rank: 'B', from: 45000, title: ['重力の乗り手', 'Gravity Rider'] },
    { rank: 'C', from: 15000, title: ['新米航法士', 'Junior Navigator'] },
    { rank: 'D', from: 0, title: ['見習い', 'Trainee'] },
];

export function rankFor(score: number): (typeof RANKS)[number] {
    return RANKS.find((r) => score >= r.from) ?? RANKS[RANKS.length - 1];
}

/** Credits paid out for a run, on top of mission rewards. */
export function creditsFor(score: number): number {
    return Math.floor(score / 100);
}
