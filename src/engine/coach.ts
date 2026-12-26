// Hints for the first flights. Each one waits for its moment and leaves once the player has done it.

import type { GameSim } from '../game/sim';
import { Text, tr } from '../lib/i18n';

interface Step {
    keyboard: Text;
    touch: Text;
    when: (sim: GameSim, eta: number | null) => boolean;
    done: (sim: GameSim, used: Used) => boolean;
    /** Give up after this many seconds on screen */
    limit: number;
}

interface Used {
    steering: number;
    thrust: number;
    boost: number;
}

const STEPS: readonly Step[] = [
    {
        keyboard: ['← → で進路を変える', 'Steer with ← →'], touch: ['◀ ▶ で進路を変える', 'Steer with ◀ ▶'],
        when: (sim) => sim.stats.time > 0.8, done: (_, used) => used.steering > 0.7, limit: 9,
    },
    {
        keyboard: ['光の粒を集めると、燃料が増えてコンボがつながる', 'Sparks give you fuel and keep your combo going'], touch: ['光の粒を集めると、燃料が増えてコンボがつながる', 'Sparks give you fuel and keep your combo going'],
        when: (sim) => sim.stats.time > 2, done: (sim) => sim.stats.orbs >= 4, limit: 8,
    },
    {
        keyboard: ['惑星の輪の、内側を通るほど大きく加速する', 'The closer you pass a planet, the bigger the boost'], touch: ['惑星の輪の、内側を通るほど大きく加速する', 'The closer you pass a planet, the bigger the boost'],
        when: (_, eta) => eta !== null && eta < 5, done: (sim) => sim.stats.slingshots > 0, limit: 7,
    },
    {
        keyboard: ['↑ で加速、Shift でブースト。ブースト中は小惑星を砕ける', '↑ to speed up, Shift to boost. Boosting smashes asteroids'], touch: ['BOOST で加速。ブースト中は小惑星を砕ける', 'BOOST to speed up. Boosting smashes asteroids'],
        when: (sim) => sim.stats.time > 14 && sim.zoneBody < 0, done: (_, used) => used.boost > 0.6, limit: 9,
    },
];

export class Coach {
    private index = 0;
    private shown = 0;
    private readonly used: Used = { steering: 0, thrust: 0, boost: 0 };

    constructor(private readonly touch: boolean) {}

    /** @returns the hint to show now, or null */
    update(sim: GameSim, eta: number | null, dt: number): string | null {
        if (sim.steering !== 0) this.used.steering += dt;
        if (sim.thrusting) this.used.thrust += dt;
        if (sim.boosting) this.used.boost += dt;
        // Skip whatever has been learnt already
        while (this.index < STEPS.length && STEPS[this.index].done(sim, this.used)) this.next();
        const step = STEPS[this.index];
        if (!step) return null;
        if (this.shown === 0 && !step.when(sim, eta)) return null;
        this.shown += dt;
        if (this.shown > step.limit) {
            this.next();
            return null;
        }
        return tr(...(this.touch ? step.touch : step.keyboard));
    }

    private next(): void {
        this.index++;
        this.shown = 0;
    }
}
