// Flies the demo on the title screen, and the balance and smoke tests.

import type { PredictControls } from '../lib/ephemeris';
import type { GameSim } from '../game/sim';

/** Follows the director's own course to each planet. Good, not perfect: it ignores rocks. */
export class Autopilot {
    private plan: PredictControls = { turn: 0, turnSeconds: 0, thrust: 0, thrustSeconds: 0 };
    private age = Infinity;

    /** @param interval simulated seconds between two decisions */
    constructor(private readonly interval = 0.5) {}

    /** Set the controls for the next simulation step. Call before `sim.step()`. */
    steer(sim: GameSim, dt: number): void {
        const { input } = sim;
        this.age += dt;
        if (sim.countdown > 0) return;
        if (this.age >= this.interval) {
            this.age = 0;
            this.plan = sim.director.solveCourse();
        }
        const turning = this.age < this.plan.turnSeconds;
        input.left = turning && this.plan.turn > 0;
        input.right = turning && this.plan.turn < 0;
        input.up = this.age < this.plan.thrustSeconds && sim.fuel > 25;
        input.boost = input.up && sim.fuel > 70 && sim.zoneBody < 0;
        input.down = false;
    }
}
