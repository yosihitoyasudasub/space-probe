// The 3D world. Owns every visible object and mirrors a GameSim each frame; it never changes the sim.

import * as THREE from 'three';
import { FIXED_DT, FLAT_GRID, HELIOPAUSE_AU, PHYSICS_SCALE } from '../lib/constants';
import { ClosestApproach, Prediction, SUN } from '../lib/ephemeris';
import { damp } from '../lib/rng';
import { PLANETS } from '../game/planets';
import { GHOST_INTERVAL, Ghost } from '../game/progress';
import type { GameEvent, GameSim } from '../game/sim';
import type { Rating } from '../game/scoring';
import { LAUNCH } from '../game/tuning';
import { CameraRig, CameraSubject, CoveredArea } from './cameraRig';
import { Forecast, Guide, GravitySheet, createHeliopause } from './guide';
import { ItemViews } from './items';
import { Particles, ShockWaves } from './particles';
import { PlanetMeshes } from './planetMeshes';
import { PostProcessing } from './post';
import type { Quality } from './quality';
import { Ribbon, SPEED_COLOR } from './ribbon';
import { ShipModelId, ShipView, disposeObject } from './ship';
import { Sky } from './sky';
import { Sun } from './sun';

export interface StageOptions {
    showCourse: boolean;
    showOrbits: boolean;
    showGravity: boolean;
    showGrid: boolean;
    showGhost: boolean;
    effects: boolean;
}

export interface FrameInfo {
    sim: GameSim;
    /** Seconds between the last simulation step and the moment being drawn */
    lead: number;
    /** Real seconds since the last frame */
    dt: number;
    /** Simulated seconds since the last frame */
    simDt: number;
    prediction: Prediction;
    approach: ClosestApproach | null;
    forecast: Forecast;
    timeScale: number;
    /** 0..1, radio noise on the picture */
    static: number;
}

const TRAIL_POINTS = 220;
const TRAIL_INTERVAL = 1 / 30;
/** One point per 0.1 s: enough for a five-minute flight */
const PATH_POINTS = 3000;
const GHOST_TAIL = 34;
const HOME = PLANETS.findIndex((p) => p.id === 'Earth') + 1;
/** Seconds after ignition until "forward" is measured against the Sun instead of Earth */
const LEAVE_HOME = 1.2;

const RATING_COLOR: Record<Rating, number> = { good: 0x58c8ff, great: 0xffb03a, perfect: 0xffe9a8 };

export class Stage {
    readonly renderer: THREE.WebGLRenderer;
    readonly rig: CameraRig;
    readonly ship = new ShipView();
    private readonly scene = new THREE.Scene();
    private readonly sky: Sky;
    private readonly sun: Sun;
    private readonly sunLight = new THREE.PointLight(0xfff1dc, 3.4, 0, 0);
    private readonly fill = new THREE.DirectionalLight(0xbcd4ff, 0.55);
    private readonly planets: PlanetMeshes;
    private readonly items: ItemViews;
    private readonly guide = new Guide();
    private readonly sheet: GravitySheet;
    private readonly grid: THREE.GridHelper;
    private readonly heliopause = createHeliopause(HELIOPAUSE_AU * PHYSICS_SCALE.AU);
    private readonly particles: Particles;
    private readonly waves = new ShockWaves();
    private readonly trail: Ribbon;
    private readonly path: Ribbon;
    private readonly ghostTrail: Ribbon;
    private readonly post: PostProcessing;

    /** Newest first: x, z and brightness of the plasma trail */
    private readonly trailXZ = new Float32Array(TRAIL_POINTS * 2);
    private readonly trailPower = new Float32Array(TRAIL_POINTS);
    private readonly trailTone = new Float32Array(TRAIL_POINTS);
    private trailCount = 0;
    private trailClock = 0;

    private readonly probe = new THREE.Vector3();
    private readonly scratch = new THREE.Vector3();
    private readonly planetPosition = new THREE.Vector3();
    private readonly interest = new THREE.Vector3();
    private heading = 0;
    private lastHeading = 0;
    private curve = 0;
    private boost = 0;
    private power = 0;
    private time = 0;
    private simTime = 0;
    private flash = 0;
    private readonly flashColor = new THREE.Color(1, 1, 1);
    private damage = 0;
    private fade = 0;
    private fadeWanted = 0;
    private exploded = false;
    private pathReveal = 0;
    private ghost: Ghost | null = null;
    private readonly ghostXZ = new Float32Array(GHOST_TAIL * 2);
    private readonly ghostTone = new Float32Array(GHOST_TAIL);
    /** Where the ghost is now, for its label; null when it is not flying */
    readonly ghostPosition = new THREE.Vector3();
    ghostVisible = false;
    options: StageOptions = { showCourse: true, showOrbits: true, showGravity: true, showGrid: false, showGhost: true, effects: true };

    constructor(canvas: HTMLCanvasElement, readonly quality: Quality) {
        this.renderer = new THREE.WebGLRenderer({
            canvas,
            // The scene is drawn into a multisampled buffer; the canvas itself only receives the final image
            antialias: false,
            alpha: false,
            depth: false,
            stencil: false,
            powerPreference: 'high-performance',
        });
        this.renderer.setPixelRatio(quality.pixelRatio);
        this.renderer.setSize(window.innerWidth, window.innerHeight, false);
        this.renderer.toneMapping = THREE.NoToneMapping;
        this.renderer.info.autoReset = false;

        this.rig = new CameraRig(window.innerWidth / window.innerHeight, canvas);
        this.sky = new Sky(this.renderer, quality);
        this.scene.background = this.sky.cube.texture;
        if (!quality.mobile) {
            // Gives metal something to reflect
            const pmrem = new THREE.PMREMGenerator(this.renderer);
            this.scene.environment = pmrem.fromCubemap(this.sky.cube.texture).texture;
            pmrem.dispose();
        }
        this.sun = new Sun(quality.sphereSegments);
        this.planets = new PlanetMeshes(quality);
        this.items = new ItemViews(quality);
        this.sheet = new GravitySheet(quality.mobile);
        this.particles = new Particles(quality.particles, quality.pixelRatio);
        this.grid = new THREE.GridHelper(FLAT_GRID.SIZE, FLAT_GRID.DIVISIONS, FLAT_GRID.COLOR_CENTER, FLAT_GRID.COLOR_GRID);
        this.grid.visible = false;

        this.trail = new Ribbon({
            capacity: TRAIL_POINTS,
            width: 0.8,
            minWidth: 0.0028,
            maxWidth: 0.028,
            // The chase camera flies along inside the trail: most of what is behind the ship is close to it
            near: [3, 17],
            fragment: /* glsl */ `
                float body = falloff(across, 2.0);
                float core = smoothstep(0.34, 0.0, across);
                float flow = 0.85 + 0.15 * sin(vAlong * 0.6 + uTime * 30.0);
                color.rgb = (vec3(0.20, 0.50, 1.0) * body * 0.9 + vec3(0.80, 0.93, 1.0) * core * 1.5) * vTone * vFog * flow;`,
        });
        this.path = new Ribbon({
            capacity: PATH_POINTS,
            width: 0.5,
            minWidth: 0.0026,
            uniforms: { uReveal: { value: 0 } },
            declarations: `uniform float uReveal; ${SPEED_COLOR}`,
            fragment: /* glsl */ `
                if (vAlong > uReveal) discard;
                float head = exp(-(uReveal - vAlong) * 0.02);
                color.rgb = speedColor(vTone) * (falloff(across, 1.6) * 0.75 + smoothstep(0.4, 0.0, across) * 0.7) + vec3(1.0) * head * (1.0 - across) * 1.5;`,
        });
        this.ghostTrail = new Ribbon({
            capacity: GHOST_TAIL,
            width: 0.5,
            minWidth: 0.0022,
            fragment: /* glsl */ `
                float dash = smoothstep(0.35, 0.5, abs(fract(vAlong * 0.08) - 0.5) + 0.12);
                color.rgb = vec3(0.86, 0.80, 0.66) * falloff(across, 1.5) * vTone * dash * vFog * 0.55;`,
        });
        this.path.mesh.visible = this.ghostTrail.mesh.visible = false;

        this.fill.position.set(0, 1, 0);
        this.scene.add(
            new THREE.HemisphereLight(0x9fb8e0, 0x2a2018, 0.35), this.sunLight, this.fill, this.fill.target,
            this.sky.group, this.sun.group, this.planets.group, this.planets.orbits, this.grid, this.sheet.mesh, this.heliopause.mesh,
            this.items.group, this.guide.group, this.trail.mesh, this.ghostTrail.mesh, this.path.mesh, this.ship.group,
            this.particles.points, this.waves.group,
        );
        this.post = new PostProcessing(this.renderer, this.scene, this.rig.camera, quality);
    }

    async load(model: ShipModelId, onProgress: (fraction: number) => void): Promise<void> {
        let textures = 0;
        let ship = 0;
        const report = () => onProgress(textures * 0.6 + ship * 0.4);
        const anisotropy = Math.min(this.quality.mobile ? 2 : 8, this.renderer.capabilities.getMaxAnisotropy());
        const loadPlanets = () => this.planets.loadTextures(this.quality, anisotropy, (f) => { textures = f; report(); });
        const loadShip = () => this.ship.load(model, (f) => { ship = f; report(); });
        if (this.quality.safariMobile) {
            await loadPlanets();
            await loadShip();
        } else {
            await Promise.all([loadPlanets(), loadShip()]);
        }
        this.warmUp();
    }

    /**
     * Draw everything once, in black, before the flight. The graphics driver builds shaders and uploads
     * textures on first use, which otherwise freezes the game when a planet first comes into view.
     * renderer.compile() is no substitute: it prepares shaders for the canvas, not for the HDR buffer.
     */
    private warmUp(): void {
        const before: [THREE.Object3D, boolean, boolean][] = [];
        this.scene.traverse((o) => {
            before.push([o, o.visible, o.frustumCulled]);
            o.visible = true;
            o.frustumCulled = false;
        });
        const { uFade } = this.post.uniforms;
        const fade = uFade.value;
        uFade.value = 1;
        this.post.render();
        uFade.value = fade;
        for (const [o, visible, culled] of before) {
            o.visible = visible;
            o.frustumCulled = culled;
        }
    }

    resize(): void {
        const width = window.innerWidth;
        const height = window.innerHeight;
        this.renderer.setSize(width, height, false);
        this.rig.resize(width / height);
        this.post.resize();
    }

    setPixelRatio(ratio: number): void {
        this.renderer.setPixelRatio(ratio);
        this.sky.setPixelRatio(ratio);
        this.particles.setPixelRatio(ratio);
        this.resize();
    }

    /** Block until everything drawn so far is really finished. For measuring only. */
    waitForGpu(): void {
        const gl = this.renderer.getContext();
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    }

    /** Clear everything left over from the last flight. */
    begin(sim: GameSim, ghost: Ghost | null): void {
        this.ghost = ghost;
        this.trailCount = 0;
        this.trailClock = 0;
        this.simTime = 0;
        this.damage = this.flash = this.boost = this.power = 0;
        this.exploded = false;
        this.fade = 1;
        this.fadeWanted = 0;
        this.path.mesh.visible = false;
        this.particles.clear();
        this.waves.clear();
        this.guide.hide();
        this.ship.setVisible(true);
        this.heading = this.lastHeading = this.headingOf(sim);
        this.curve = 0;
        this.rig.begin(sim.probe.x, sim.probe.z);
    }

    /**
     * Which way the nose points. On the parking orbit that is the direction of travel around Earth;
     * seen from the Sun the same path is a loop that would make the ship flip over during the countdown.
     */
    private headingOf(sim: GameSim): number {
        const { system, probe } = sim;
        const home = sim.mode !== 'tour' ? 0 : sim.countdown > 0 ? 1 : 1 - THREE.MathUtils.smoothstep(sim.stats.time, 0, LEAVE_HOME);
        return Math.atan2(probe.vx - system.vx(HOME) * home, probe.vz - system.vz(HOME) * home);
    }

    /** Current probe position as drawn. */
    get probePosition(): THREE.Vector3 {
        return this.probe;
    }

    /** Position of body `i` at the moment being drawn. */
    bodyPosition(sim: GameSim, i: number, lead: number, out: THREE.Vector3): THREE.Vector3 {
        const { system } = sim;
        const t = lead / FIXED_DT;
        const x = system.x(i);
        const z = system.z(i);
        return out.set(x + (system.x(i, 1) - x) * t, 0, z + (system.z(i, 1) - z) * t);
    }

    update(frame: FrameInfo): void {
        const { sim, lead, dt, simDt } = frame;
        const { system, probe: p } = sim;
        this.time += dt;
        this.simTime += simDt;
        const time = this.simTime;
        const ended = sim.over !== null;

        this.probe.set(p.x + p.vx * lead, 0, p.z + p.vz * lead);
        const speed = sim.speed;
        this.heading = this.headingOf(sim);
        if (simDt > 0) {
            const turned = Math.atan2(Math.sin(this.heading - this.lastHeading), Math.cos(this.heading - this.lastHeading));
            this.curve += (turned / simDt - this.curve) * damp(10, dt);
        }
        this.lastHeading = this.heading;
        const powerWanted = sim.boosting ? 1 : sim.thrusting ? 0.6 : 0;
        this.power += (powerWanted - this.power) * damp(8, dt);
        this.boost += ((sim.boosting ? 1 : 0) - this.boost) * damp(sim.boosting ? 7 : 3, dt);

        // --- bodies
        const sunPosition = this.bodyPosition(sim, SUN, lead, this.scratch);
        const sunX = sunPosition.x;
        const sunZ = sunPosition.z;
        this.sun.update(time, sunX, sunZ);
        this.sunLight.position.set(sunX, 0, sunZ);
        this.planets.orbits.visible = this.options.showOrbits;
        this.planets.update(time, sunX, sunZ, (i, out) => this.bodyPosition(sim, i + 1, lead, out));
        this.heliopause.update(time, this.probe);
        this.grid.visible = this.options.showGrid;
        this.sheet.mesh.visible = this.options.showGravity && !this.rig.inEpilogue;
        this.sheet.update(system, (i, out) => this.bodyPosition(sim, i, lead, out), this.probe);

        // --- ship and trail
        this.ship.group.position.copy(this.probe);
        this.ship.setHullVisible(this.rig.view !== 'cockpit' || this.rig.inEpilogue);
        this.ship.update(dt * frame.timeScale, time, this.heading, sim.countdown > 0 ? 0 : this.curve + sim.steering * 0.25, powerWanted, sim.invulnerable);
        this.updateTrail(simDt, sim.countdown > 0 ? 0 : 0.16 + Math.min(speed / 400, 0.25) + this.power * 0.95);
        this.updateGhost(sim, lead);

        // --- items and guidance
        // From above more of the belt fits the picture, so more of it is drawn
        const beltReach = 230 + Math.max(0, this.rig.camera.position.y - 10) * 1.6;
        this.items.update(sim, time, lead, sim.belt.angle + sim.belt.spin * lead, sunX, sunZ, this.probe, beltReach);
        if (ended) this.guide.hide();
        else this.guide.update(system, frame.prediction, frame.approach, frame.forecast, time, dt, this.options.showCourse && sim.countdown <= 0);

        // --- camera
        const subject = this.cameraSubject(frame);
        this.rig.update(dt, this.time, subject);
        const { camera } = this.rig;
        this.fill.position.copy(camera.position).add(this.scratch.set(0, 12, 0));
        this.fill.target.position.copy(this.probe);
        this.sky.update(this.time, camera, p.vx, p.vz, this.rig.inEpilogue || this.rig.view === 'top' ? 0 : 1);
        this.particles.update(time);
        this.waves.update(simDt, camera);
        if (this.rig.inEpilogue && this.path.mesh.visible) {
            const goal = this.pathLength;
            this.pathReveal = Math.min(goal, this.pathReveal + (goal / 4.2) * dt);
            this.path.material.uniforms.uReveal.value = this.pathReveal;
        }
        this.updatePost(frame);
    }

    private cameraSubject(frame: FrameInfo): CameraSubject {
        const { sim, lead, approach } = frame;
        let planet: CameraSubject['planet'] = null;
        const zone = sim.zoneBody;
        if (zone > 0) {
            const radius = sim.system.radius[zone];
            const position = this.bodyPosition(sim, zone, lead, this.planetPosition);
            const d = position.distanceTo(this.probe);
            const reach = sim.system.reach[zone];
            planet = { position, radius, closeness: THREE.MathUtils.smoothstep(reach - d, 0, reach - radius * 2) };
        }
        let interest: THREE.Vector3 | null = null;
        if (approach) interest = this.interest.set(approach.x, 0, approach.z);
        else if (sim.targetBody > 0) interest = this.bodyPosition(sim, sim.targetBody, lead, this.interest);
        return {
            position: this.probe,
            heading: this.heading,
            speed: sim.speed,
            curve: this.curve,
            boost: this.options.effects ? this.boost : 0,
            timeScale: frame.timeScale,
            planet,
            interest,
            launch: sim.countdown > 0
                ? { planet: this.bodyPosition(sim, HOME, lead, this.planetPosition), progress: 1 - sim.countdown / LAUNCH.countdown }
                : null,
        };
    }

    private updateTrail(simDt: number, brightness: number): void {
        const { trailXZ, trailPower, trailTone } = this;
        const behind = 2.7;
        const x = this.probe.x - Math.sin(this.heading) * behind;
        const z = this.probe.z - Math.cos(this.heading) * behind;
        this.trailClock += simDt;
        if (this.trailCount === 0 || this.trailClock >= TRAIL_INTERVAL) {
            this.trailClock = Math.min(this.trailClock - TRAIL_INTERVAL, TRAIL_INTERVAL);
            trailXZ.copyWithin(2, 0, (TRAIL_POINTS - 1) * 2);
            trailPower.copyWithin(1, 0, TRAIL_POINTS - 1);
            this.trailCount = Math.min(TRAIL_POINTS, this.trailCount + 1);
        }
        // The newest point is glued to the engine
        trailXZ[0] = x;
        trailXZ[1] = z;
        trailPower[0] = this.exploded ? 0 : brightness;
        for (let i = 0; i < this.trailCount; i++) trailTone[i] = trailPower[i] * (1 - i / TRAIL_POINTS) ** 1.6;
        this.trail.material.uniforms.uTime.value = this.simTime;
        this.trail.write(trailXZ, trailTone, this.trailCount);
    }

    private updateGhost(sim: GameSim, lead: number): void {
        const path = this.ghost?.path;
        const at = (sim.stats.time + lead) / GHOST_INTERVAL;
        this.ghostVisible = !!path && this.options.showGhost && !this.rig.inEpilogue && sim.mode === 'tour'
            && sim.stats.time > 0.5 && at < path.length / 2 - 1;
        this.ghostTrail.mesh.visible = this.ghostVisible;
        if (!path || !this.ghostVisible) return;
        const sample = (k: number, out: Float32Array, i: number) => {
            const a = Math.max(0, Math.floor(k));
            const t = Math.max(0, k - a);
            out[i * 2] = path[a * 2] + (path[a * 2 + 2] - path[a * 2]) * t;
            out[i * 2 + 1] = path[a * 2 + 1] + (path[a * 2 + 3] - path[a * 2 + 1]) * t;
        };
        const n = Math.min(GHOST_TAIL, Math.floor(at) + 1);
        for (let i = 0; i < n; i++) {
            sample(at - i, this.ghostXZ, i);
            this.ghostTone[i] = 1 - i / GHOST_TAIL;
        }
        this.ghostTrail.write(this.ghostXZ, this.ghostTone, n, (sim.stats.time * 60) % 1000);
        this.ghostPosition.set(this.ghostXZ[0], 0, this.ghostXZ[1]);
    }

    private updatePost(frame: FrameInfo): void {
        const { dt, sim } = frame;
        const u = this.post.uniforms;
        const strength = this.options.effects ? 1 : 0.25;
        const fast = THREE.MathUtils.smoothstep(sim.speed, 50, 160);
        const moving = this.rig.inEpilogue || this.rig.view === 'free' || this.rig.view === 'top' ? 0 : 1;
        this.flash *= Math.exp(-5.5 * dt);
        this.damage *= Math.exp(-2.4 * dt);
        this.fade += (this.fadeWanted - this.fade) * damp(3.5, dt);
        u.uTime.value = this.time % 600;
        const slowed = 1 - Math.min(1, frame.timeScale);
        u.uBlur.value = moving * strength * (this.boost * 0.34 + fast * 0.12 + slowed * 0.16 + this.damage * 0.4);
        u.uFringe.value = Math.min(1, 0.3 + slowed * 0.5 + this.damage);
        u.uFlash.value.copy(this.flashColor).multiplyScalar(this.flash * strength);
        u.uDamage.value = this.damage * (0.25 + 0.3 * strength);
        u.uHeat.value = this.rig.inEpilogue ? 0 : sim.heat * 0.9;
        u.uStatic.value = frame.static * (0.4 + 0.6 * strength);
        u.uFade.value = this.fade;
    }

    render(): void {
        this.renderer.info.reset();
        this.post.render();
    }

    // ---------------------------------------------------------------- reactions

    /** Light up the whole picture for a moment. Above about 0.4 nothing else can be made out any more. */
    private glow(color: number, strength: number): void {
        this.flashColor.set(color);
        this.flash = Math.max(this.flash, strength);
    }

    /** Make one game event visible. */
    react(event: GameEvent, sim: GameSim): void {
        const { x, z } = this.probe;
        const { vx, vz } = sim.probe;
        switch (event.type) {
            case 'launch':
                this.rig.shake(0.8);
                this.glow(0xbfe2ff, 0.16);
                this.particles.burst(x, z, vx * 0.4, vz * 0.4, { count: 90, speed: 16, life: 1.3, size: 1.5, color: 0x9fd4ff, gain: 1.6 });
                this.waves.fire(x, z, { radius: 26, life: 0.9, color: 0x8fc8ff, gain: 1.1, vx: vx * 0.3, vz: vz * 0.3 });
                break;
            case 'orb':
                this.particles.burst(event.x, event.z, vx * 0.92, vz * 0.92, {
                    count: event.gold ? 16 : 8, speed: 11, life: 0.5, size: event.gold ? 1.2 : 0.9, color: event.gold ? 0xffb84a : 0x74cdff, gain: 1.8,
                });
                break;
            case 'gate':
                this.rig.shake(0.22);
                this.glow(0xffc878, 0.05);
                this.waves.fire(event.x, event.z, { radius: 24, life: 0.55, color: 0xffb850, gain: 1.3, vx: vx * 0.75, vz: vz * 0.75, billboard: true });
                this.particles.burst(x, z, vx * 0.85, vz * 0.85, { count: 26, speed: 24, life: 0.6, size: 1.1, color: 0xffc66a, gain: 1.8 });
                break;
            case 'discovery': {
                const radius = sim.system.radius[event.body];
                const px = sim.system.x(event.body);
                const pz = sim.system.z(event.body);
                this.waves.fire(px, pz, {
                    radius: radius * 7, life: 1.8, color: PLANETS[event.body - 1].color, gain: 0.9,
                    vx: sim.system.vx(event.body), vz: sim.system.vz(event.body), thin: 1.1,
                });
                break;
            }
            case 'slingshot': {
                const color = RATING_COLOR[event.rating];
                const weight = { good: 0.45, great: 0.75, perfect: 1 }[event.rating];
                this.rig.shake(0.35 + weight * 0.4);
                this.glow(color, 0.05 + weight * 0.13);
                this.waves.fire(x, z, { radius: 30 + weight * 40, life: 0.9, color, gain: 0.8 + weight * 0.6, vx: vx * 0.5, vz: vz * 0.5 });
                if (weight > 0.5) this.waves.fire(x, z, { radius: 20 + weight * 26, life: 0.6, color: 0xffffff, gain: 0.5, vx: vx * 0.8, vz: vz * 0.8, billboard: true });
                this.particles.burst(x, z, vx * 0.7, vz * 0.7, { count: Math.round(30 + weight * 90), speed: 24 + weight * 20, life: 1.1, size: 1.2, color, gain: 1.3 });
                break;
            }
            case 'lap':
                this.waves.fire(x, z, { radius: 22, life: 0.7, color: 0x9fdcff, vx: vx * 0.6, vz: vz * 0.6 });
                break;
            case 'sunDive':
                this.rig.shake(0.8);
                this.glow(0xffa040, 0.2);
                this.waves.fire(x, z, { radius: 80, life: 1.2, color: 0xff9a40, gain: 1.8, vx: vx * 0.4, vz: vz * 0.4 });
                this.particles.burst(x, z, vx * 0.6, vz * 0.6, { count: 120, speed: 40, life: 1.3, size: 1.7, color: 0xffa850, gain: 2 });
                break;
            case 'hit':
                this.damage = 1;
                this.rig.shake(1);
                this.ship.flashShield();
                this.glow(0xff6040, 0.10);
                this.particles.burst(event.x, event.z, vx * 0.55, vz * 0.55, { count: 70, speed: 26, life: 0.9, size: 1.5, color: 0xff7a40, gain: 2 });
                break;
            case 'bounce':
                this.ship.flashShield(2.2);
                this.waves.fire(event.x, event.z, { radius: 20, life: 0.6, color: 0x8fd4ff, gain: 1.5 });
                break;
            case 'smash':
                this.rig.shake(0.4);
                this.particles.burst(event.x, event.z, vx * 0.5, vz * 0.5, { count: 34, speed: 22, life: 1, size: 1.3 + event.r * 0.35, color: 0xffa35c, gain: 1.6 });
                this.particles.burst(event.x, event.z, vx * 0.35, vz * 0.35, { count: 16, speed: 12, life: 1.6, size: 1.8, color: 0x9a8064, gain: 0.8 });
                break;
            case 'nearMiss':
                this.rig.shake(0.3);
                break;
            case 'end':
                if (event.reason === 'crash' || event.reason === 'burned') this.explode(sim);
                if (event.reason === 'interstellar') {
                    this.glow(0xfff0d0, 0.4);
                    this.waves.fire(x, z, { radius: 260, life: 2.4, color: 0xffd9a0, gain: 1.4, vx: vx * 0.3, vz: vz * 0.3 });
                    this.particles.burst(x, z, vx * 0.6, vz * 0.6, { count: 200, speed: 46, life: 2.2, size: 1.8, color: 0xffe2b0, gain: 1.8 });
                }
                break;
        }
    }

    private explode(sim: GameSim): void {
        const { x, z } = this.probe;
        const { vx, vz } = sim.probe;
        this.exploded = true;
        this.ship.setVisible(false);
        this.rig.shake(1);
        this.glow(0xffc890, 0.4);
        this.waves.fire(x, z, { radius: 70, life: 1.3, color: 0xff9050, gain: 2, vx: vx * 0.25, vz: vz * 0.25 });
        this.waves.fire(x, z, { radius: 44, life: 0.7, color: 0xffffff, gain: 1.6, vx: vx * 0.25, vz: vz * 0.25, billboard: true });
        const at = { vx: vx * 0.35, vz: vz * 0.35 };
        this.particles.burst(x, z, at.vx, at.vz, { count: 180, speed: 38, life: 1.7, size: 2.2, color: 0xff8a3c, gain: 2.4, flat: 1 });
        this.particles.burst(x, z, at.vx, at.vz, { count: 90, speed: 18, life: 2.4, size: 3, color: 0xffd9a0, gain: 1.6, flat: 1 });
        this.particles.burst(x, z, at.vx, at.vz, { count: 70, speed: 60, life: 1.1, size: 1.2, color: 0x9fd4ff, gain: 2.2, flat: 1 });
    }

    private pathLength = 0;

    /** Pull back until the whole flight is visible and draw it as one glowing line. */
    showFlightPath(sim: GameSim, covered: CoveredArea): void {
        const { track } = sim;
        const total = Math.floor(track.length / 3);
        const skip = Math.max(1, Math.ceil(total / PATH_POINTS));
        const count = Math.ceil(total / skip);
        const xz = new Float32Array(count * 2);
        const tone = new Float32Array(count);
        const box = new THREE.Box2();
        const v = new THREE.Vector2();
        this.pathLength = 0;
        for (let i = 0; i < count; i++) {
            const k = Math.min(i * skip, total - 1) * 3;
            xz[i * 2] = track[k];
            xz[i * 2 + 1] = track[k + 1];
            tone[i] = track[k + 2] * PHYSICS_SCALE.VELOCITY_TO_KM_PER_SEC;
            box.expandByPoint(v.set(track[k], track[k + 1]));
            if (i > 0) this.pathLength += Math.hypot(xz[i * 2] - xz[i * 2 - 2], xz[i * 2 + 1] - xz[i * 2 - 1]);
        }
        // Always keep the Sun in the picture: it gives the line its meaning
        box.expandByPoint(v.set(0, 0));
        this.path.write(xz, tone, count);
        this.path.mesh.visible = count > 1;
        this.pathReveal = 0;
        this.path.material.uniforms.uReveal.value = 0;
        this.rig.startEpilogue(box, covered);
    }

    dispose(): void {
        this.rig.dispose();
        disposeObject(this.scene);
        this.sky.dispose();
        this.scene.environment?.dispose();
        this.post.dispose();
        this.renderer.dispose();
    }
}
