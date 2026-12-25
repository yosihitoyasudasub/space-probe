// The solar system, computed ahead of time.
//
// The probe weighs nothing compared to a planet, so the planets never react to it. That lets us run
// the planets HORIZON seconds into the future once, keep the result in a ring buffer, and
//   - read the live planet positions from the front of the buffer, and
//   - integrate the probe alone through the rest of it to predict its path.
// One prediction then costs ~10 force evaluations per step instead of ~100, cheap enough to redo it
// every frame. Prediction and live flight share `accelerateProbe` and the step size, so the drawn
// line is where the probe will really go (until someone touches the thrusters).

import { FIXED_DT, GRAVITY_SOFTENING, PHYSICS_SCALE, SUN_RADIUS } from './constants';
import { Body, World, centerOnMass, computeAccelerations, createWorld, stepWorld } from './physics';
import { PLANETS } from '../game/planets';

/** Index of the Sun in every per-body array. Planet i of PLANETS is body i + 1. */
export const SUN = 0;

const EPS2 = GRAVITY_SOFTENING * GRAVITY_SOFTENING;

/** Height (in planet radii, from the centre) where the game-tuned pull turns into a push */
const CUSHION = 1.2;

export interface PhysicsParams {
    G: number;
    starMass: number;
    /** Strength of the game-tuned planet pull. 1 = default, 0 = realistic (planets barely matter). */
    assist: number;
}

export const DEFAULT_PHYSICS: Readonly<PhysicsParams> = {
    G: PHYSICS_SCALE.G,
    starMass: PHYSICS_SCALE.SUN_MASS,
    assist: 1,
};

export interface ProbeKinematics {
    x: number;
    z: number;
    vx: number;
    vz: number;
}

export interface ClosestApproach {
    /** Body index */
    body: number;
    /** Centre-to-centre distance */
    distance: number;
    /** Simulation steps from now */
    step: number;
    x: number;
    z: number;
}

export interface Prediction {
    /** Number of valid points */
    count: number;
    /** x,z pairs, `sampleEvery` steps apart, starting at the current position */
    points: Float32Array;
    /** Seconds between two points */
    interval: number;
    /** The first body whose slingshot zone the path enters, with the closest approach to it */
    encounter: ClosestApproach | null;
    /** Closest approach to `options.watch` */
    watched: ClosestApproach | null;
    /** Set when the path hits the Sun or a planet */
    impact: { body: number; step: number } | null;
    /** Kinematic state at the end of the path */
    end: ProbeKinematics;
}

/** Thruster use assumed while predicting. */
export interface PredictControls {
    /** Turn rate in rad/s, positive = left */
    turn: number;
    turnSeconds: number;
    /** Forward acceleration */
    thrust: number;
    thrustSeconds: number;
}

export interface PredictOptions {
    seconds: number;
    /** Keep one point every this many integration steps */
    sampleEvery: number;
    /** Fixed steps per integration step. 1 matches the live simulation exactly; more is faster. */
    stride?: number;
    controls?: PredictControls;
    /** Always report the closest approach to this body, even if the path never enters its zone */
    watch?: number;
}

export class SolarSystem {
    readonly bodyCount = PLANETS.length + 1;
    readonly horizon: number;
    readonly radius: Float64Array;
    readonly pull: Float64Array;
    readonly reach: Float64Array;
    readonly gm: Float64Array;
    /** Distance from the probe to each body, as of the last accelerateProbe call */
    readonly distance: Float64Array;
    params: PhysicsParams;
    /** Steps simulated since the last reset */
    stepIndex = 0;

    private readonly stride: number;
    private readonly slots: number;
    private readonly buffer: Float64Array;
    private head = 0;
    private future!: World;
    private acc: [number, number] = [0, 0];

    constructor(params: PhysicsParams = { ...DEFAULT_PHYSICS }, horizonSeconds = 32) {
        this.params = { ...params };
        this.horizon = Math.round(horizonSeconds / FIXED_DT);
        this.stride = this.bodyCount * 2;
        this.slots = this.horizon + 1;
        this.buffer = new Float64Array(this.slots * this.stride);
        this.radius = new Float64Array(this.bodyCount);
        this.pull = new Float64Array(this.bodyCount);
        this.reach = new Float64Array(this.bodyCount);
        this.gm = new Float64Array(this.bodyCount);
        this.distance = new Float64Array(this.bodyCount);
        this.radius[SUN] = SUN_RADIUS;
        PLANETS.forEach((p, i) => {
            this.radius[i + 1] = p.radius;
            this.reach[i + 1] = p.radius * p.reach;
        });
        this.reset();
    }

    /** Put every planet back on its starting position and rebuild the look-ahead buffer. */
    reset(params?: PhysicsParams): void {
        if (params) this.params = { ...params };
        const { G, starMass, assist } = this.params;
        const bodies: Body[] = [{ id: 'star', mass: starMass, position: [0, 0, 0], velocity: [0, 0, 0] }];
        for (const p of PLANETS) {
            const r = p.rAU * PHYSICS_SCALE.AU;
            const v = Math.sqrt((G * starMass) / r);
            bodies.push({
                id: p.id,
                mass: p.mass,
                position: [Math.sin(p.phase) * r, 0, Math.cos(p.phase) * r],
                velocity: [v * Math.cos(p.phase), 0, -v * Math.sin(p.phase)],
            });
        }
        centerOnMass(bodies);
        this.gm[SUN] = G * starMass;
        PLANETS.forEach((p, i) => {
            this.gm[i + 1] = G * p.mass;
            this.pull[i + 1] = p.pull * assist;
        });
        this.future = createWorld(bodies);
        computeAccelerations(this.future, G);
        this.head = 0;
        this.stepIndex = 0;
        this.store(0);
        for (let s = 1; s < this.slots; s++) {
            stepWorld(this.future, FIXED_DT, G);
            this.store(s);
        }
    }

    /** Move every planet one fixed step forward. */
    advance(): void {
        this.head = (this.head + 1) % this.slots;
        stepWorld(this.future, FIXED_DT, this.params.G);
        this.store((this.head + this.horizon) % this.slots);
        this.stepIndex++;
    }

    private store(slot: number): void {
        const at = slot * this.stride;
        const { pos } = this.future;
        for (let i = 0; i < this.bodyCount; i++) {
            this.buffer[at + i * 2] = pos[i * 3];
            this.buffer[at + i * 2 + 1] = pos[i * 3 + 2];
        }
    }

    /** Offset of step `k` (0 = now) in the ring buffer. */
    private slot(k: number): number {
        return ((this.head + k) % this.slots) * this.stride;
    }

    x(body: number, step = 0): number {
        return this.buffer[this.slot(step) + body * 2];
    }

    z(body: number, step = 0): number {
        return this.buffer[this.slot(step) + body * 2 + 1];
    }

    vx(body: number, step = 0): number {
        return (this.x(body, step + 1) - this.x(body, step)) / FIXED_DT;
    }

    vz(body: number, step = 0): number {
        return (this.z(body, step + 1) - this.z(body, step)) / FIXED_DT;
    }

    /**
     * Game-tuned pull towards planet `i` at distance `d` (see PlanetDef.pull). It fades to zero at the
     * edge of the zone and turns into a push just above the surface, so skimming a planet is
     * thrilling rather than fatal. It only depends on distance, so it is still conservative.
     */
    pullAt(i: number, d: number): number {
        const reach = this.reach[i];
        const c4 = (this.radius[i] * CUSHION) ** 4;
        const shape = (r: number) => (1 - c4 / r ** 4) / (r * r);
        return this.pull[i] * (shape(d) - shape(reach));
    }

    /** Speed (relative to planet `i`) needed at distance `d` to climb out of its zone. */
    escapeSpeed(i: number, d: number): number {
        const R = this.reach[i];
        const c4 = (this.radius[i] * CUSHION) ** 4;
        const edge = (1 - c4 / R ** 4) / (R * R);
        const work = 1 / d - 1 / R - (c4 / 5) * (d ** -5 - R ** -5) - edge * (R - d);
        return Math.sqrt(Math.max(0, 2 * this.pull[i] * work));
    }

    /**
     * Acceleration of a massless probe at (x, z) with the planets where they are at step `k`.
     * Also leaves the distance to every body in `distance`.
     */
    accelerateProbe(x: number, z: number, k: number, out: [number, number]): void {
        const at = this.slot(k);
        let ax = 0;
        let az = 0;
        for (let i = 0; i < this.bodyCount; i++) {
            const dx = this.buffer[at + i * 2] - x;
            const dz = this.buffer[at + i * 2 + 1] - z;
            const d2 = dx * dx + dz * dz + EPS2;
            const d = Math.sqrt(d2);
            this.distance[i] = d;
            const a = this.gm[i] / d2 + (d < this.reach[i] ? this.pullAt(i, d) : 0);
            ax += (dx / d) * a;
            az += (dz / d) * a;
        }
        out[0] = ax;
        out[1] = az;
    }

    /**
     * Kick-drift-kick step of the probe from step `k` to `k + 1` of the buffer.
     * (tx, tz) is the thruster acceleration, held constant over the step.
     */
    stepProbe(p: ProbeKinematics, k: number, tx: number, tz: number): void {
        const half = FIXED_DT * 0.5;
        const acc = this.acc;
        this.accelerateProbe(p.x, p.z, k, acc);
        p.vx += (acc[0] + tx) * half;
        p.vz += (acc[1] + tz) * half;
        p.x += p.vx * FIXED_DT;
        p.z += p.vz * FIXED_DT;
        this.accelerateProbe(p.x, p.z, k + 1, acc);
        p.vx += (acc[0] + tx) * half;
        p.vz += (acc[1] + tz) * half;
    }

    /**
     * Fly a copy of the probe through the look-ahead buffer.
     * @param into reused output, to avoid allocating every frame
     */
    predict(start: ProbeKinematics, options: PredictOptions, into?: Prediction): Prediction {
        const { sampleEvery, controls, watch = -1 } = options;
        const stride = options.stride ?? 1;
        const h = FIXED_DT * stride;
        const steps = Math.floor(Math.min(Math.round(options.seconds / FIXED_DT), this.horizon - 1) / stride);
        const capacity = Math.floor(steps / sampleEvery) + 2;
        const out: Prediction = into && into.points.length >= capacity * 2 ? into : {
            count: 0, points: new Float32Array(capacity * 2), interval: 0,
            encounter: null, watched: null, impact: null, end: { x: 0, z: 0, vx: 0, vz: 0 },
        };
        out.interval = h * sampleEvery;
        out.impact = null;

        const { points } = out;
        const acc = this.acc;
        const dist = this.distance;
        let { x, z, vx, vz } = start;
        points[0] = x;
        points[1] = z;
        let count = 1;
        // Closest approach to the first zone entered [0] and to the watched body [1]
        const body = [-1, watch];
        const best = [Infinity, Infinity];
        const when = [0, 0];
        const bx = [0, 0];
        const bz = [0, 0];

        this.accelerateProbe(x, z, 0, acc);
        for (let k = 0; k < steps; k++) {
            let tx = 0;
            let tz = 0;
            if (controls) {
                const t = k * h;
                const v = Math.hypot(vx, vz) || 1;
                if (t < controls.turnSeconds) {
                    tx += vz * controls.turn;
                    tz -= vx * controls.turn;
                }
                if (t < controls.thrustSeconds) {
                    tx += (vx / v) * controls.thrust;
                    tz += (vz / v) * controls.thrust;
                }
            }
            vx += (acc[0] + tx) * h * 0.5;
            vz += (acc[1] + tz) * h * 0.5;
            x += vx * h;
            z += vz * h;
            this.accelerateProbe(x, z, (k + 1) * stride, acc);
            vx += (acc[0] + tx) * h * 0.5;
            vz += (acc[1] + tz) * h * 0.5;

            for (let i = 0; i < this.bodyCount; i++) {
                if (dist[i] <= this.radius[i]) out.impact = { body: i, step: (k + 1) * stride };
                else if (i !== SUN && body[0] < 0 && dist[i] < this.reach[i]) body[0] = i;
            }
            for (let c = 0; c < 2; c++) {
                if (body[c] >= 0 && dist[body[c]] < best[c]) {
                    best[c] = dist[body[c]];
                    when[c] = (k + 1) * stride;
                    bx[c] = x;
                    bz[c] = z;
                }
            }
            if ((k + 1) % sampleEvery === 0 || out.impact) {
                points[count * 2] = x;
                points[count * 2 + 1] = z;
                count++;
                if (out.impact) break;
            }
        }
        const report = (c: 0 | 1): ClosestApproach | null =>
            body[c] >= 0 && best[c] < Infinity ? { body: body[c], distance: best[c], step: when[c], x: bx[c], z: bz[c] } : null;
        out.encounter = report(0);
        out.watched = report(1);
        out.count = count;
        out.end.x = x; out.end.z = z; out.end.vx = vx; out.end.vz = vz;
        return out;
    }

    /** Starting state of the probe: a circular orbit, scaled by `speedMultiplier`. */
    launchState(radiusAU: number, speedMultiplier: number): ProbeKinematics {
        const r = radiusAU * PHYSICS_SCALE.AU;
        const v = Math.sqrt(this.gm[SUN] / r) * speedMultiplier;
        return { x: this.x(SUN), z: this.z(SUN) + r, vx: v + this.vx(SUN), vz: this.vz(SUN) };
    }
}
