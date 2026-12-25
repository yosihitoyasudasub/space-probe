// One flight, start to finish: probe, planets, items, hazards, score.
//
// No rendering, no timers, no DOM. The engine calls `step()` 60 times per simulated second and reacts
// to the events it produces; tests and balance scripts drive the very same class from Node.

import { FIXED_DT, HELIOPAUSE_AU, PHYSICS_SCALE, PROBE_START_RADIUS_AU, SUN_RADIUS } from '../lib/constants';
import { DEFAULT_PHYSICS, PhysicsParams, Prediction, ProbeKinematics, SolarSystem, SUN } from '../lib/ephemeris';
import { clamp, createRng } from '../lib/rng';
import { AsteroidBelt } from './belt';
import { Director } from './director';
import { PLANETS, PlanetName } from './planets';
import { Combo, Rating, rateSlingshot, rateSunDive } from './scoring';
import { BELT, COMBO, ENGINE, HEAT, HULL, ITEMS, LAUNCH, SCORE, SIGNAL, SLINGSHOT, SUN_DIVE } from './tuning';
import type { ShipStats } from './upgrades';

const KMS = PHYSICS_SCALE.VELOCITY_TO_KM_PER_SEC;
const AU = PHYSICS_SCALE.AU;
const EARTH = PLANETS.findIndex((p) => p.id === 'Earth') + 1;

/** tour = scored run with limits. free = sandbox: endless fuel, no damage, no clock. */
export type GameMode = 'tour' | 'free';

export type EndReason = 'crash' | 'burned' | 'signal' | 'interstellar' | 'abort';

export type Target = PlanetName | 'Heliopause';

export interface ControlInput {
    left: boolean;
    right: boolean;
    up: boolean;
    down: boolean;
    boost: boolean;
}

export interface Orb {
    x: number;
    z: number;
    gold: boolean;
    active: boolean;
    /** Seconds since it appeared, for the spawn animation */
    age: number;
    /** Being pulled in by the tractor beam */
    pulled: boolean;
}

export interface Gate {
    x: number;
    z: number;
    /** Unit direction of travel through the gate */
    dx: number;
    dz: number;
    active: boolean;
    age: number;
}

export interface Rock {
    x: number;
    z: number;
    vx: number;
    vz: number;
    r: number;
    active: boolean;
    grazed: boolean;
    age: number;
}

export interface Comet {
    x: number;
    z: number;
    vx: number;
    vz: number;
    /** Seconds until it is gone; 0 = no comet */
    life: number;
}

export interface RunStats {
    /** Seconds since launch */
    time: number;
    /** Current speed and position */
    velocity: number;
    distanceFromSun: number;
    /** Path length in AU */
    distance: number;
    topSpeed: number;
    maxDistance: number;
    minDistance: number;
    /** Percent of a full tank */
    fuel: number;
    slingshots: number;
    ratings: Record<Rating, number>;
    visited: PlanetName[];
    orbs: number;
    gates: number;
    nearMisses: number;
    smashed: number;
    hits: number;
    laps: number;
    /** Planets that were circled at least once */
    lapped: PlanetName[];
    sunDives: number;
    bestMultiplier: number;
    score: number;
    finished: boolean;
}

export type GameEvent =
    | { type: 'launch' }
    | { type: 'orb'; x: number; z: number; gold: boolean; chain: number }
    | { type: 'gate'; x: number; z: number; points: number }
    | { type: 'zone'; body: number }
    | { type: 'discovery'; body: number; points: number; signal: number; shield: boolean }
    | { type: 'periapsis'; body: number; rating: Rating; altitude: number }
    | { type: 'slingshot'; body: number; rating: Rating; points: number; gain: number; turn: number; fuel: number; repeat: number }
    | { type: 'lap'; body: number; laps: number; points: number }
    | { type: 'sunDive'; rating: Rating; points: number; closest: number }
    | { type: 'hit'; cause: 'rock' | 'planet' | 'heat'; shield: number; x: number; z: number; body?: number }
    | { type: 'bounce'; body: number; x: number; z: number }
    | { type: 'smash'; x: number; z: number; r: number; points: number }
    | { type: 'nearMiss'; points: number; side: -1 | 1 }
    | { type: 'comet' }
    | { type: 'comboUp'; multiplier: number }
    | { type: 'comboDrop'; multiplier: number }
    | { type: 'speedMark'; kmh: number; points: number }
    | { type: 'lowFuel' }
    | { type: 'emptyFuel' }
    | { type: 'lowSignal' }
    | { type: 'heat' }
    | { type: 'target'; target: Target }
    | { type: 'finishBonus'; signal: number; fuel: number; shield: number }
    | { type: 'end'; reason: EndReason };

interface Encounter {
    body: number;
    enterSpeed: number;
    enterAngle: number;
    minDistance: number;
    lastDistance: number;
    bearing: number;
    /** Signed angle swept around the body */
    swept: number;
    laps: number;
    /** Step at which the closest approach was passed, or -1 */
    periapsisStep: number;
    released: boolean;
}

export interface SimOptions {
    mode: GameMode;
    ship: ShipStats;
    seed?: number;
    physics?: PhysicsParams;
    /** Launch speed relative to a circular orbit */
    launchSpeed?: number;
    beltCount?: number;
}

export class GameSim {
    readonly mode: GameMode;
    readonly ship: ShipStats;
    readonly system: SolarSystem;
    readonly belt: AsteroidBelt;
    readonly director: Director;
    readonly combo = new Combo();
    readonly input: ControlInput = { left: false, right: false, up: false, down: false, boost: false };
    readonly probe: ProbeKinematics;

    readonly orbs: Orb[] = [];
    readonly gates: Gate[] = [];
    readonly rocks: Rock[] = [];
    readonly comet: Comet = { x: 0, z: 0, vx: 0, vz: 0, life: 0 };

    /** Produced since the last `drainEvents()` */
    private events: GameEvent[] = [];

    fuel: number;
    shield: number;
    signal: number = SIGNAL.start;
    heat = 0;
    invulnerable = 0;
    /** Seconds until ignition; the probe circles Earth until then */
    countdown = 0;
    over: EndReason | null = null;
    target: Target = 'Mars';

    /** What the thrusters did in the last step, for sound and visuals */
    thrusting = false;
    boosting = false;
    braking = false;
    /** -1 = right, 1 = left */
    steering: -1 | 0 | 1 = 0;

    readonly stats: RunStats;

    /** Everything flown so far: x, z, speed triplets, for the trail and the result card */
    readonly track: number[] = [];

    private encounter: Encounter | null = null;
    private visits = new Map<number, number>();
    private pinnedTarget: Target | null = null;
    private nextSpeedMark = 0;
    private lowFuelWarned = false;
    private emptyWarned = false;
    private lowSignalWarned = false;
    private heatWarned = false;
    private sunClosest = Infinity;
    private steps = 0;
    private readonly scratch = { x: 0, z: 0, vx: 0, vz: 0 };

    constructor(options: SimOptions, system?: SolarSystem) {
        this.mode = options.mode;
        this.ship = options.ship;
        const params = options.physics ?? { ...DEFAULT_PHYSICS };
        this.system = system ?? new SolarSystem(params);
        if (system) system.reset(params);
        const rng = createRng(options.seed ?? 1);
        this.belt = new AsteroidBelt(createRng(20770820), options.beltCount ?? BELT.count);
        this.probe = this.system.launchState(PROBE_START_RADIUS_AU, options.launchSpeed ?? 1);
        this.fuel = options.ship.fuelMax;
        this.shield = options.ship.shield;
        this.stats = {
            time: 0, velocity: this.speed * KMS, distanceFromSun: PROBE_START_RADIUS_AU, distance: 0, topSpeed: 0,
            maxDistance: PROBE_START_RADIUS_AU, minDistance: PROBE_START_RADIUS_AU, fuel: 100, slingshots: 0,
            ratings: { good: 0, great: 0, perfect: 0 }, visited: ['Earth'], orbs: 0, gates: 0, nearMisses: 0, smashed: 0,
            hits: 0, laps: 0, lapped: [], sunDives: 0, bestMultiplier: 1, score: 0, finished: false,
        };
        this.director = new Director(this, rng);
        if (this.mode === 'tour') {
            this.countdown = LAUNCH.countdown;
            this.holdOnParkingOrbit();
        }
        this.record();
    }

    // ---------------------------------------------------------------- queries

    get speed(): number {
        return Math.hypot(this.probe.vx, this.probe.vz);
    }

    get score(): number {
        return this.stats.score;
    }

    get sunDistance(): number {
        return Math.hypot(this.probe.x - this.system.x(SUN), this.probe.z - this.system.z(SUN));
    }

    /** Body index of the current target, or -1 for the heliopause. */
    get targetBody(): number {
        return bodyOf(this.target);
    }

    /** The planet whose gravity well we are in, or -1. */
    get zoneBody(): number {
        return this.encounter?.body ?? -1;
    }

    drainEvents(): GameEvent[] {
        if (this.events.length === 0) return this.events;
        const out = this.events;
        this.events = [];
        return out;
    }

    /** Rating the current course would earn, or 'impact'. Used by the HUD. */
    static forecast(prediction: Prediction, system: SolarSystem): Rating | 'impact' | null {
        if (prediction.impact) return 'impact';
        const e = prediction.encounter;
        return e ? rateSlingshot(e.distance / system.radius[e.body]) : null;
    }

    // ---------------------------------------------------------------- commands

    /** Aim the guidance at the next unvisited planet. */
    cycleTarget(): void {
        const options: Target[] = PLANETS.filter((p) => !this.stats.visited.includes(p.id)).map((p) => p.id);
        options.push('Heliopause');
        const i = options.indexOf(this.target);
        this.pinnedTarget = options[(i + 1) % options.length];
        this.setTarget(this.pinnedTarget);
    }

    abort(): void {
        if (!this.over) this.end('abort');
    }

    addScore(points: number): number {
        const p = Math.round(points);
        if (this.mode === 'tour') this.stats.score += p;
        return p;
    }

    emit(event: GameEvent): void {
        this.events.push(event);
    }

    // ---------------------------------------------------------------- simulation

    step(): void {
        if (this.over) return;
        const dt = FIXED_DT;
        const { probe, system, stats } = this;
        if (this.countdown > 0) {
            this.countdown = Math.max(0, this.countdown - dt);
            system.advance();
            this.belt.advance(dt);
            this.holdOnParkingOrbit();
            if (this.countdown === 0) this.launch();
            return;
        }
        const px = probe.x;
        const pz = probe.z;

        const [tx, tz] = this.thrusters(dt);
        system.stepProbe(probe, 0, tx, tz);
        system.advance();
        this.belt.advance(dt);
        this.steps++;
        stats.time += dt;
        this.invulnerable = Math.max(0, this.invulnerable - dt);

        this.touchBodies(dt);
        if (this.over) return;
        this.trackEncounter();
        this.trackSun();
        this.collect(px, pz, dt);
        this.dodge();
        if (this.over) return;

        const speed = this.speed;
        stats.velocity = speed * KMS;
        stats.topSpeed = Math.max(stats.topSpeed, stats.velocity);
        stats.distance += (speed * dt) / AU;
        stats.distanceFromSun = this.sunDistance / AU;
        stats.maxDistance = Math.max(stats.maxDistance, stats.distanceFromSun);
        stats.minDistance = Math.min(stats.minDistance, stats.distanceFromSun);
        stats.fuel = (this.fuel / this.ship.fuelMax) * 100;
        while (this.nextSpeedMark < SCORE.speedMarks.length && stats.topSpeed >= SCORE.speedMarks[this.nextSpeedMark]) {
            this.emit({ type: 'speedMark', kmh: SCORE.speedMarks[this.nextSpeedMark], points: this.addScore(SCORE.speedMark) });
            this.nextSpeedMark++;
        }
        if (this.combo.tick(dt)) this.emit({ type: 'comboDrop', multiplier: this.combo.multiplier });
        if (this.steps % 6 === 0) this.record();

        this.chooseTarget();
        if (this.mode === 'tour') {
            this.tickSignal(dt);
            if (this.over) return;
            this.director.tick(dt);
            if (stats.distanceFromSun >= HELIOPAUSE_AU) this.finish();
        }
    }

    /** Circle Earth so that the countdown ends exactly at the ignition point. */
    private holdOnParkingOrbit(): void {
        const { system, probe } = this;
        const r = system.radius[EARTH] * LAUNCH.altitude;
        const v = Math.sqrt(system.pullAt(EARTH, r) * r);
        const outward = Math.atan2(system.x(EARTH) - system.x(SUN), system.z(EARTH) - system.z(SUN));
        const bearing = outward + LAUNCH.angle - (v / r) * this.countdown;
        probe.x = system.x(EARTH) + Math.sin(bearing) * r;
        probe.z = system.z(EARTH) + Math.cos(bearing) * r;
        probe.vx = system.vx(EARTH) + Math.cos(bearing) * v;
        probe.vz = system.vz(EARTH) - Math.sin(bearing) * v;
    }

    /** Ignition: add just enough speed to leave Earth with `LAUNCH.excess` to spare. */
    private launch(): void {
        const { system, probe } = this;
        const vx = probe.vx - system.vx(EARTH);
        const vz = probe.vz - system.vz(EARTH);
        const v = Math.hypot(vx, vz);
        const r = system.radius[EARTH] * LAUNCH.altitude;
        const target = Math.hypot(system.escapeSpeed(EARTH, r), LAUNCH.excess);
        probe.vx += (vx / v) * (target - v);
        probe.vz += (vz / v) * (target - v);
        // Leaving home is not a slingshot
        this.encounter = this.newEncounter(EARTH);
        this.spend(this.encounter);
        this.emit({ type: 'launch' });
    }

    /** From now on this fly-by earns no rating and no kick. */
    private spend(e: Encounter): void {
        e.released = true;
        e.periapsisStep = this.steps;
    }

    private thrusters(dt: number): [number, number] {
        const { input, probe, ship } = this;
        const v = this.speed || 1e-6;
        const fx = probe.vx / v;
        const fz = probe.vz / v;
        const free = this.mode === 'free';
        const fade = 1 / (1 + (v / ENGINE.fadeSpeed) ** 2);
        const powered = free || this.fuel > 0;
        let forward = 0;
        let burn = 0;

        this.boosting = powered && input.boost;
        this.thrusting = powered && (input.up || this.boosting);
        this.braking = powered && input.down && !this.boosting && v > ENGINE.minSpeed;
        this.steering = input.left === input.right || !powered ? 0 : input.left ? 1 : -1;

        if (this.boosting) {
            forward += ship.boost * fade;
            burn += ENGINE.boostFuel;
        } else if (this.thrusting) {
            forward += ship.thrust * fade;
            burn += ENGINE.thrustFuel;
        }
        if (this.braking) {
            forward -= ENGINE.brake;
            burn += ENGINE.brakeFuel;
        }
        // Turning only changes direction, never speed, so it costs little
        const turn = this.steering * ship.turnRate;
        if (this.steering !== 0) burn += ENGINE.turnFuel;

        if (!free) {
            if (burn > 0) this.fuel = Math.max(0, this.fuel - burn * dt);
            if (!this.thrusting && !this.braking && this.fuel < ENGINE.trickleBelow) {
                this.fuel = Math.min(ENGINE.trickleBelow, this.fuel + ENGINE.trickleRate * dt);
            }
            const percent = (this.fuel / ship.fuelMax) * 100;
            if (percent > 30) this.lowFuelWarned = false;
            else if (percent < 20 && !this.lowFuelWarned) {
                this.lowFuelWarned = true;
                this.emit({ type: 'lowFuel' });
            }
            if (this.fuel > 5) this.emptyWarned = false;
            else if (this.fuel === 0 && !this.emptyWarned) {
                this.emptyWarned = true;
                this.emit({ type: 'emptyFuel' });
            }
        }
        return [fx * forward + fz * v * turn, fz * forward - fx * v * turn];
    }

    /** Planet and Sun surfaces. `system.distance` was just filled in by stepProbe. */
    private touchBodies(dt: number): void {
        const { system, probe } = this;
        const sun = system.distance[SUN];
        if (sun <= SUN_RADIUS + HULL.probeRadius * 0.5) {
            if (this.mode === 'free') this.bounce(SUN);
            else this.end('burned');
            return;
        }
        this.heatUp(sun, dt);
        if (this.over) return;
        for (let i = 1; i < system.bodyCount; i++) {
            if (system.distance[i] > system.radius[i] + HULL.probeRadius * 0.5) continue;
            this.bounce(i);
            // Hitting the planet is not a perfect fly-by, however close it was
            if (this.encounter?.body === i) this.spend(this.encounter);
            this.emit({ type: 'bounce', body: i, x: probe.x, z: probe.z });
            this.damage('planet', i);
            return;
        }
    }

    /** Skip off the atmosphere: reflect the motion relative to the body and push the probe outside. */
    private bounce(i: number): void {
        const { system, probe } = this;
        const bx = system.x(i);
        const bz = system.z(i);
        let nx = probe.x - bx;
        let nz = probe.z - bz;
        const d = Math.hypot(nx, nz) || 1;
        nx /= d;
        nz /= d;
        const vx = probe.vx - system.vx(i);
        const vz = probe.vz - system.vz(i);
        const into = vx * nx + vz * nz;
        const out = system.radius[i] + HULL.probeRadius;
        // The shield discharge throws the probe clear of the well, so one mistake costs one shield
        const away = Math.max(-into * HULL.bounce, i === SUN ? 60 : system.escapeSpeed(i, out) * 1.15);
        probe.vx += (away - into) * nx;
        probe.vz += (away - into) * nz;
        probe.x = bx + nx * out;
        probe.z = bz + nz * out;
    }

    private heatUp(sun: number, dt: number): void {
        if (this.mode === 'free' || sun > HEAT.from) {
            this.heat = Math.max(0, this.heat - HEAT.coolPerSecond * dt);
            if (this.heat === 0) this.heatWarned = false;
            return;
        }
        const depth = clamp((HEAT.from - sun) / (HEAT.from - SUN_RADIUS), 0, 1);
        this.heat += (depth ** 1.6 / HEAT.fastest) * dt;
        if (this.heat > 0.25 && !this.heatWarned) {
            this.heatWarned = true;
            this.emit({ type: 'heat' });
        }
        if (this.heat >= 1) {
            this.heat = 0.55;
            this.damage('heat');
        }
    }

    private damage(cause: 'rock' | 'planet' | 'heat', body?: number): void {
        if (this.invulnerable > 0 && cause !== 'heat') return;
        this.invulnerable = HULL.invulnerable;
        if (this.mode === 'free') return;
        this.shield--;
        this.stats.hits++;
        this.emit({ type: 'hit', cause, shield: this.shield, x: this.probe.x, z: this.probe.z, body });
        if (this.combo.drop()) this.emit({ type: 'comboDrop', multiplier: this.combo.multiplier });
        if (this.shield <= 0) this.end(cause === 'heat' ? 'burned' : 'crash');
    }

    // ---------------------------------------------------------------- slingshots

    private trackEncounter(): void {
        const { system, probe } = this;
        const e = this.encounter;
        if (!e) {
            for (let i = 1; i < system.bodyCount; i++) {
                if (system.distance[i] < system.reach[i]) {
                    this.enterZone(i);
                    return;
                }
            }
            return;
        }

        const d = system.distance[e.body];
        const dx = probe.x - system.x(e.body);
        const dz = probe.z - system.z(e.body);
        const bearing = Math.atan2(dx, dz);
        e.swept += wrapAngle(bearing - e.bearing);
        e.bearing = bearing;
        const altitude = e.minDistance / system.radius[e.body];

        if (d < e.minDistance) {
            e.minDistance = d;
        } else if (e.periapsisStep < 0 && d > e.lastDistance) {
            const rating = rateSlingshot(altitude);
            if (rating) {
                e.periapsisStep = this.steps;
                this.emit({ type: 'periapsis', body: e.body, rating, altitude });
            }
        } else if (e.periapsisStep >= 0 && !e.released && (d > e.minDistance * 1.25 || this.steps - e.periapsisStep > 18)) {
            e.released = true;
            this.release(e, altitude);
        }
        e.lastDistance = d;

        const laps = Math.floor(Math.abs(e.swept) / (Math.PI * 2));
        if (laps > e.laps) {
            e.laps = laps;
            this.stats.laps++;
            const id = PLANETS[e.body - 1].id;
            if (!this.stats.lapped.includes(id)) this.stats.lapped.push(id);
            const points = this.addScore((SCORE.orbitLap * this.combo.multiplier) / laps);
            this.link(4);
            this.emit({ type: 'lap', body: e.body, laps, points });
        }
        if (d > system.reach[e.body] * 1.02) this.encounter = null;
    }

    private newEncounter(body: number): Encounter {
        const { system, probe } = this;
        const dx = probe.x - system.x(body);
        const dz = probe.z - system.z(body);
        const d = Math.hypot(dx, dz);
        return {
            body,
            enterSpeed: this.speed,
            enterAngle: Math.atan2(probe.vx, probe.vz),
            minDistance: d,
            lastDistance: d,
            bearing: Math.atan2(dx, dz),
            swept: 0, laps: 0, periapsisStep: -1, released: false,
        };
    }

    private enterZone(body: number): void {
        const { stats, ship } = this;
        this.encounter = this.newEncounter(body);
        this.emit({ type: 'zone', body });
        const id = PLANETS[body - 1].id;
        if (stats.visited.includes(id)) return;
        stats.visited.push(id);
        // Every new planet gets a relay station: contact restored, one shield repaired
        const signal = this.gainSignal(SIGNAL.planet);
        const repaired = this.shield < ship.shield;
        if (repaired) this.shield++;
        const points = this.addScore(SCORE.discovery * this.combo.multiplier);
        this.emit({ type: 'discovery', body, points, signal, shield: repaired });
    }

    /** The probe has rounded the planet: rate the fly-by and fling it out. */
    private release(e: Encounter, altitude: number): void {
        const { probe, stats, ship } = this;
        const rating = rateSlingshot(altitude);
        if (!rating) return;
        const seen = this.visits.get(e.body) ?? 0;
        this.visits.set(e.body, seen + 1);
        const repeat = SLINGSHOT.repeat[Math.min(seen, SLINGSHOT.repeat.length - 1)];

        const v = this.speed || 1;
        const kick = (SLINGSHOT.kick[rating] * ship.assist * Math.sqrt(repeat)) / (1 + (v / SLINGSHOT.kickFadeSpeed) ** 2);
        probe.vx += (probe.vx / v) * kick;
        probe.vz += (probe.vz / v) * kick;

        const exit = this.coastOut(e.body);
        const gain = (Math.hypot(exit.vx, exit.vz) - e.enterSpeed) * KMS;
        const turn = Math.abs(wrapAngle(Math.atan2(exit.vx, exit.vz) - e.enterAngle)) * (180 / Math.PI);
        const fuel = this.gainFuel(SLINGSHOT.fuel[rating] * Math.sqrt(repeat));
        this.gainSignal(SIGNAL.slingshot);
        stats.slingshots++;
        stats.ratings[rating]++;
        const points = this.addScore((SLINGSHOT.points[rating] * repeat + Math.max(0, gain) * 40) * this.combo.multiplier);
        this.link(COMBO.chain.slingshot[rating]);
        this.emit({ type: 'slingshot', body: e.body, rating, points, gain, turn, fuel, repeat });
    }

    /** Where and how fast the probe will leave the current gravity well if left alone. */
    private coastOut(body: number): ProbeKinematics {
        const { system } = this;
        const p = { ...this.probe };
        for (let k = 0; k < 600; k++) {
            system.stepProbe(p, k, 0, 0);
            if (system.distance[body] > system.reach[body]) break;
        }
        return p;
    }

    private trackSun(): void {
        const d = this.system.distance[SUN];
        if (d < SUN_DIVE.exit) {
            this.sunClosest = Math.min(this.sunClosest, d);
            return;
        }
        if (this.sunClosest === Infinity) return;
        const rating = rateSunDive(this.sunClosest);
        const closest = this.sunClosest / AU;
        this.sunClosest = Infinity;
        if (!rating || this.mode === 'free') return;
        this.stats.sunDives++;
        const scale = { good: 1, great: 1.6, perfect: 2.5 }[rating] / this.stats.sunDives;
        const points = this.addScore(SCORE.sunDive * scale * this.combo.multiplier);
        this.gainFuel(this.ship.fuelMax);
        this.gainSignal(SIGNAL.slingshot * 2);
        this.link(COMBO.chain.slingshot[rating]);
        this.emit({ type: 'sunDive', rating, points, closest });
    }

    // ---------------------------------------------------------------- items and hazards

    addOrb(x: number, z: number, gold = false): void {
        const orb = this.orbs.find((o) => !o.active);
        if (orb) Object.assign(orb, { x, z, gold, active: true, age: 0, pulled: false });
        else if (this.orbs.length < ITEMS.maxOrbs) this.orbs.push({ x, z, gold, active: true, age: 0, pulled: false });
    }

    addGate(x: number, z: number, dx: number, dz: number): void {
        const gate = this.gates.find((g) => !g.active);
        if (gate) Object.assign(gate, { x, z, dx, dz, active: true, age: 0 });
        else if (this.gates.length < ITEMS.maxGates) this.gates.push({ x, z, dx, dz, active: true, age: 0 });
    }

    addRock(x: number, z: number, vx: number, vz: number, r: number): void {
        const rock = this.rocks.find((o) => !o.active);
        const values = { x, z, vx, vz, r, active: true, grazed: false, age: 0 };
        if (rock) Object.assign(rock, values);
        else if (this.rocks.length < ITEMS.maxRocks) this.rocks.push(values);
    }

    private collect(px: number, pz: number, dt: number): void {
        const { probe, stats, ship } = this;
        for (const orb of this.orbs) {
            if (!orb.active) continue;
            orb.age += dt;
            const dx = probe.x - orb.x;
            const dz = probe.z - orb.z;
            const d = Math.hypot(dx, dz);
            if (d < ship.magnet) orb.pulled = true;
            if (orb.pulled) {
                // Close most of the gap every tenth of a second, whatever the probe's speed
                const k = 1 - Math.exp(-14 * dt);
                orb.x += dx * k + probe.vx * dt * 0.7;
                orb.z += dz * k + probe.vz * dt * 0.7;
            }
            if (d < ITEMS.collectRadius) {
                orb.active = false;
                stats.orbs++;
                this.gainFuel(orb.gold ? ITEMS.goldFuel : ITEMS.orbFuel);
                this.addScore((orb.gold ? SCORE.goldOrb : SCORE.orb) * this.combo.multiplier);
                this.link(COMBO.chain.orb);
                this.emit({ type: 'orb', x: orb.x, z: orb.z, gold: orb.gold, chain: this.combo.chain });
            } else if (this.isBehind(orb.x, orb.z, 90) || orb.age > 40) {
                orb.active = false;
            }
        }

        for (const gate of this.gates) {
            if (!gate.active) continue;
            gate.age += dt;
            const before = (px - gate.x) * gate.dx + (pz - gate.z) * gate.dz;
            const after = (probe.x - gate.x) * gate.dx + (probe.z - gate.z) * gate.dz;
            const aside = Math.abs((probe.x - gate.x) * gate.dz - (probe.z - gate.z) * gate.dx);
            if (before <= 0 !== after <= 0 && aside < ITEMS.gateRadius) {
                gate.active = false;
                stats.gates++;
                const v = this.speed || 1;
                probe.vx += (probe.vx / v) * ITEMS.gateKick;
                probe.vz += (probe.vz / v) * ITEMS.gateKick;
                this.gainFuel(ITEMS.gateFuel);
                this.gainSignal(SIGNAL.gate);
                const points = this.addScore(SCORE.gate * this.combo.multiplier);
                this.link(COMBO.chain.gate);
                this.emit({ type: 'gate', x: gate.x, z: gate.z, points });
            } else if (this.isBehind(gate.x, gate.z, 90) || gate.age > 40) {
                gate.active = false;
            }
        }

        const { comet } = this;
        if (comet.life > 0) {
            comet.life = Math.max(0, comet.life - dt);
            comet.x += comet.vx * dt;
            comet.z += comet.vz * dt;
        }
    }

    private dodge(): void {
        const { probe, belt, scratch } = this;
        belt.near(probe.x, probe.z, (i) => {
            belt.locate(i, scratch);
            const result = this.meetRock(scratch.x, scratch.z, scratch.vx, scratch.vz, belt.r[i], belt.grazed[i] === 1);
            if (result === 'destroyed') belt.destroy(i);
            else if (result === 'grazed') belt.grazed[i] = 1;
        });
        for (const rock of this.rocks) {
            if (!rock.active) continue;
            rock.age += FIXED_DT;
            rock.x += rock.vx * FIXED_DT;
            rock.z += rock.vz * FIXED_DT;
            const result = this.meetRock(rock.x, rock.z, rock.vx, rock.vz, rock.r, rock.grazed);
            if (result === 'destroyed') rock.active = false;
            else if (result === 'grazed') rock.grazed = true;
            else if (this.isBehind(rock.x, rock.z, 120) || rock.age > 60) rock.active = false;
        }
    }

    private meetRock(x: number, z: number, vx: number, vz: number, r: number, grazed: boolean): 'destroyed' | 'grazed' | null {
        if (this.over) return null;
        const { probe } = this;
        const dx = x - probe.x;
        const dz = z - probe.z;
        const d = Math.hypot(dx, dz);
        const touch = r + HULL.probeRadius;
        if (d < touch) {
            if (this.boosting) {
                this.stats.smashed++;
                const points = this.addScore(SCORE.smash * this.combo.multiplier);
                this.link(COMBO.chain.smash);
                this.emit({ type: 'smash', x, z, r, points });
                return 'destroyed';
            }
            if (this.invulnerable > 0 || this.mode === 'free') return null;
            probe.vx *= HULL.rockKeepsSpeed;
            probe.vz *= HULL.rockKeepsSpeed;
            this.damage('rock');
            return 'destroyed';
        }
        if (grazed || this.mode === 'free' || this.invulnerable > 0 || d > touch + HULL.nearMissMargin) return null;
        // Pay out at the moment of passing, not while still approaching
        const receding = dx * (vx - probe.vx) + dz * (vz - probe.vz) > 0;
        if (!receding) return null;
        this.stats.nearMisses++;
        const points = this.addScore(SCORE.nearMiss * this.combo.multiplier);
        this.link(COMBO.chain.nearMiss);
        const side = dx * probe.vz - dz * probe.vx > 0 ? 1 : -1;
        this.emit({ type: 'nearMiss', points, side });
        return 'grazed';
    }

    private isBehind(x: number, z: number, distance: number): boolean {
        const { probe } = this;
        const v = this.speed || 1;
        return ((x - probe.x) * probe.vx + (z - probe.z) * probe.vz) / v < -distance;
    }

    // ---------------------------------------------------------------- resources

    private link(links: number): void {
        const up = this.combo.add(links);
        this.stats.bestMultiplier = this.combo.best;
        if (up) this.emit({ type: 'comboUp', multiplier: this.combo.multiplier });
    }

    private gainFuel(amount: number): number {
        const before = this.fuel;
        this.fuel = Math.min(this.ship.fuelMax, this.fuel + amount);
        return this.fuel - before;
    }

    private gainSignal(seconds: number): number {
        const before = this.signal;
        this.signal = Math.min(SIGNAL.max, this.signal + seconds);
        if (this.signal > SIGNAL.lowAt) this.lowSignalWarned = false;
        return this.signal - before;
    }

    private tickSignal(dt: number): void {
        this.signal -= dt;
        if (this.signal <= SIGNAL.lowAt && !this.lowSignalWarned) {
            this.lowSignalWarned = true;
            this.emit({ type: 'lowSignal' });
        }
        if (this.signal <= 0) {
            this.signal = 0;
            this.end('signal');
        }
    }

    // ---------------------------------------------------------------- progress

    private chooseTarget(): void {
        const { stats, probe, system } = this;
        if (this.pinnedTarget && (this.pinnedTarget === 'Heliopause' || !stats.visited.includes(this.pinnedTarget))) return;
        this.pinnedTarget = null;
        if (this.steps % 30 !== 0) return;
        const r = stats.distanceFromSun;
        const outward = probe.vx * (probe.x - system.x(SUN)) + probe.vz * (probe.z - system.z(SUN)) > 0;
        const open = PLANETS.filter((p) => p.id !== 'Earth' && !stats.visited.includes(p.id));
        let next: Target | undefined;
        if (r < 0.9 && !outward) next = [...open].reverse().find((p) => p.rAU < r + 0.05)?.id;
        // Skip planets we have already flown past
        next ??= open.find((p) => p.rAU > 1 && (p.rAU > r * 0.94 || !outward) && !(p.id === 'Mars' && r > 1.75))?.id;
        this.setTarget(next ?? 'Heliopause');
    }

    private setTarget(target: Target): void {
        if (target === this.target) return;
        this.target = target;
        this.emit({ type: 'target', target });
    }

    private finish(): void {
        const { stats } = this;
        stats.finished = true;
        const signal = Math.floor(this.signal) * SCORE.perSignalSecond;
        const fuel = Math.round(stats.fuel) * SCORE.perFuelPercent;
        const shield = this.shield * SCORE.perShield;
        this.addScore(SCORE.finish + signal + fuel + shield);
        this.emit({ type: 'finishBonus', signal, fuel, shield });
        this.end('interstellar');
    }

    private end(reason: EndReason): void {
        this.over = reason;
        this.thrusting = this.boosting = this.braking = false;
        this.steering = 0;
        this.record();
        this.emit({ type: 'end', reason });
    }

    private record(): void {
        this.track.push(this.probe.x, this.probe.z, this.speed);
    }
}

export function bodyOf(target: Target): number {
    return target === 'Heliopause' ? -1 : PLANETS.findIndex((p) => p.id === target) + 1;
}

function wrapAngle(a: number): number {
    return Math.atan2(Math.sin(a), Math.cos(a));
}
