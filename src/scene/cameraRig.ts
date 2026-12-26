// Decides where the camera is. Chase and cockpit views lag slightly behind the ship, lean into
// turns, widen with speed and keep the planet in frame during a fly-by.

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CAMERA } from '../lib/constants';
import type { Text } from '../lib/i18n';
import { clamp, damp, lerp } from '../lib/rng';

export type CameraView = 'free' | 'top' | 'probe' | 'cockpit';

export const CAMERA_VIEWS: readonly { id: CameraView; label: Text }[] = [
    { id: 'probe', label: ['追跡', 'Chase'] },
    { id: 'cockpit', label: ['船内', 'Cockpit'] },
    { id: 'top', label: ['俯瞰', 'Top'] },
    { id: 'free', label: ['自由', 'Free'] },
];

export interface CameraSubject {
    position: THREE.Vector3;
    heading: number;
    speed: number;
    /** rad/s, positive = left */
    curve: number;
    boost: number;
    /** 1 = normal speed, below 1 = slow motion */
    timeScale: number;
    /** Planet to keep in view during a fly-by */
    planet: { position: THREE.Vector3; radius: number; closeness: number } | null;
    /** Where the player wants to go, for the top view */
    interest: THREE.Vector3 | null;
    /** Counting down: the planet being orbited, and 0 (countdown starts) .. 1 (ignition) */
    launch: { planet: THREE.Vector3; progress: number } | null;
}

/** Fractions of the screen covered by the result card: on the right, and at the bottom */
export interface CoveredArea {
    right: number;
    bottom: number;
}

const up = new THREE.Vector3(0, 1, 0);

/** Shortest way from angle a to b */
const angleTo = (a: number, b: number): number => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/** Eases in and out with no jolt at either end */
const glide = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);

export class CameraRig {
    readonly camera: THREE.PerspectiveCamera;
    readonly controls: OrbitControls;
    view: CameraView = 'probe';
    /** 0 = still, 1 = violent. Decays by itself. */
    private trauma = 0;
    private heading = 0;
    private roll = 0;
    private fov: number = CAMERA.FOV;
    private distance = 15;
    private height = 5;
    private side = 0;
    private topHeight = 220;
    private readonly focus = new THREE.Vector3();
    private readonly eye = new THREE.Vector3();
    private readonly look = new THREE.Vector3();
    private readonly lastProbe = new THREE.Vector3();
    private jump = true;
    private epilogue: { box: THREE.Box2; from: THREE.Vector3; look: THREE.Vector3; age: number; covered: CoveredArea } | null = null;

    constructor(aspect: number, element: HTMLElement) {
        this.camera = new THREE.PerspectiveCamera(CAMERA.FOV, aspect, CAMERA.NEAR, CAMERA.FAR);
        this.controls = new OrbitControls(this.camera, element);
        this.controls.enableDamping = true;
        this.controls.dampingFactor = 0.08;
        this.controls.minDistance = 8;
        this.controls.maxDistance = 9000;
        this.controls.enabled = false;
    }

    shake(amount: number): void {
        this.trauma = Math.min(1, Math.max(this.trauma, amount));
    }

    /** A new flight begins: leave the epilogue and go straight to the new probe. */
    begin(x: number, z: number): void {
        this.epilogue = null;
        this.trauma = 0;
        this.jump = true;
        this.controls.enabled = this.view === 'free';
        if (this.view === 'free') this.orbitAround(x, z);
    }

    private orbitAround(x: number, z: number): void {
        this.camera.up.copy(up);
        this.camera.position.set(x - 26, 20, z - 26);
        this.controls.target.set(x, 0, z);
        this.lastProbe.set(x, 0, z);
    }

    setView(view: CameraView, probe: THREE.Vector3): void {
        if (view === this.view) return;
        this.view = view;
        this.jump = true;
        if (this.epilogue) return;
        this.controls.enabled = view === 'free';
        if (view === 'free') this.orbitAround(probe.x, probe.z);
    }

    /** The flight is over: rise until the whole path fits the part of the screen that is still free. */
    startEpilogue(box: THREE.Box2, covered: CoveredArea): void {
        this.epilogue = { box, from: this.camera.position.clone(), look: this.focus.clone(), age: 0, covered };
        this.controls.enabled = false;
    }

    get inEpilogue(): boolean {
        return this.epilogue !== null;
    }

    update(dt: number, time: number, s: CameraSubject): void {
        const { camera } = this;
        const riding = this.view === 'probe' || this.view === 'cockpit';
        if (this.epilogue) this.updateEpilogue(dt);
        else if (this.view === 'free') this.updateFree(s);
        else if (this.view === 'top') this.updateTop(dt, s);
        else if (s.launch && this.view === 'probe') this.updateLaunch(s, s.launch);
        else this.updateChase(dt, s);

        const kick = riding && !this.epilogue ? 1 : 0;
        const wide = clamp((s.speed - 20) / 130, 0, 1);
        const portrait = camera.aspect < 0.8 ? 12 : 0;
        const close = s.launch && this.view === 'probe' && !this.epilogue ? (1 - glide(s.launch.progress)) * 14 : 0;
        const slowed = 1 - Math.min(1, s.timeScale);
        const fovWanted = CAMERA.FOV + portrait - close + kick * (wide * 20 + s.boost * 9 - slowed * 9);
        this.fov = this.jump ? fovWanted : lerp(this.fov, fovWanted, damp(4, dt));
        if (Math.abs(camera.fov - this.fov) > 0.01) {
            camera.fov = this.fov;
            camera.updateProjectionMatrix();
        }

        // Trauma squared: small knocks stay subtle, big ones rattle
        this.trauma = Math.max(0, this.trauma - dt * 1.3);
        const rumble = kick * (s.boost * 0.05 + wide * 0.015);
        const power = this.trauma * this.trauma + rumble;
        if (power > 0.0005 && this.view !== 'free') {
            const n = (seed: number) => Math.sin(time * 41 + seed * 17.3) * 0.6 + Math.sin(time * 67 + seed * 9.1) * 0.4;
            camera.rotateX(n(1) * power * 0.05);
            camera.rotateY(n(2) * power * 0.05);
            camera.rotateZ(n(3) * power * 0.07);
        }
        this.jump = false;
    }

    /** Countdown: start in front of the probe with its home planet behind it, swing round to the chase position. */
    private updateLaunch(s: CameraSubject, launch: NonNullable<CameraSubject['launch']>): void {
        const { camera } = this;
        const fx = Math.sin(s.heading);
        const fz = Math.cos(s.heading);
        const px = launch.planet.x - s.position.x;
        const pz = launch.planet.z - s.position.z;
        // 1 = the planet is on the left of the probe; the camera starts on the other side
        const planetSide = Math.sign(px * fz - pz * fx) || 1;
        const t = glide(clamp(launch.progress, 0, 1));
        const angle = lerp(0.95, Math.PI, t);
        const narrow = camera.aspect < 0.8 ? 1.25 : 1;
        this.distance = 13 + clamp(s.speed / 150, 0, 1) * 5;
        this.height = 4.6 + clamp(s.speed / 150, 0, 1) * 1.6;
        const radius = lerp(9 * narrow, this.distance, t);
        const along = Math.cos(angle) * radius;
        const aside = -Math.sin(angle) * radius * planetSide;
        this.eye.set(s.position.x + fx * along + fz * aside, lerp(-0.9, this.height, t), s.position.z + fz * along - fx * aside);
        // Look ahead only once the camera is behind the probe; from the side that would push it out of the picture
        const ahead = (26 + s.speed * 0.16) * Math.max(0, -Math.cos(angle)) ** 4;
        const toPlanet = 0.12 * (1 - t);
        this.look.set(s.position.x + fx * ahead + px * toPlanet, lerp(0.2, -1.4, t), s.position.z + fz * ahead + pz * toPlanet);
        camera.position.copy(this.eye);
        camera.up.copy(up);
        camera.lookAt(this.look);
        // The chase camera takes over from exactly here
        this.focus.copy(this.look);
        this.heading = s.heading;
        this.side = this.roll = 0;
    }

    private updateChase(dt: number, s: CameraSubject): void {
        const { camera } = this;
        const cockpit = this.view === 'cockpit';
        // Turn with the ship, a little late
        const follow = this.jump ? 1 : damp(cockpit ? 12 : 4.6, dt);
        this.heading += angleTo(this.heading, s.heading) * follow;
        const fx = Math.sin(this.heading);
        const fz = Math.cos(this.heading);

        const near = s.planet ? s.planet.closeness : 0;
        const settle = this.jump ? 1 : damp(2.6, dt);
        const distanceWanted = cockpit ? -1.2 : 13 + clamp(s.speed / 150, 0, 1) * 5 + near * (s.planet?.radius ?? 0) * 0.75 + s.boost * 3 - (1 - Math.min(1, s.timeScale)) * 3;
        const heightWanted = cockpit ? 0.75 : 4.6 + clamp(s.speed / 150, 0, 1) * 1.6 + near * (s.planet?.radius ?? 0) * 0.5;
        this.distance = lerp(this.distance, distanceWanted, settle);
        this.height = lerp(this.height, heightWanted, settle);

        // Swing to the far side of the ship so that ship and planet share the frame
        let sideWanted = 0;
        if (s.planet && !cockpit) {
            const dx = s.planet.position.x - s.position.x;
            const dz = s.planet.position.z - s.position.z;
            const leftness = (dx * fz - dz * fx) / (Math.hypot(dx, dz) || 1);
            sideWanted = -Math.sign(leftness) * near * Math.min(9, s.planet.radius * 0.7);
        }
        this.side = lerp(this.side, sideWanted, this.jump ? 1 : damp(2, dt));

        this.eye.set(
            s.position.x - fx * this.distance + fz * this.side,
            this.height,
            s.position.z - fz * this.distance - fx * this.side,
        );
        const ahead = cockpit ? 80 : 26 + s.speed * 0.16;
        // Aiming a little below the flight plane lifts the ship clear of the messages at the bottom
        this.look.set(s.position.x + fx * ahead, cockpit ? 0.4 : -1.4, s.position.z + fz * ahead);
        if (s.planet && !cockpit) this.look.lerp(s.planet.position, near * 0.3);

        // Never let the camera dive into a planet
        if (s.planet) {
            const from = this.eye.clone().sub(s.planet.position);
            const clear = s.planet.radius * 1.3;
            if (from.length() < clear) this.eye.copy(s.planet.position).add(from.setLength(clear));
        }

        camera.position.copy(this.eye);
        this.focus.copy(this.look);
        camera.up.copy(up);
        camera.lookAt(this.look);
        const rollWanted = clamp(-s.curve * (cockpit ? 0.26 : 0.16), -0.3, 0.3);
        this.roll = lerp(this.roll, rollWanted, this.jump ? 1 : damp(3.2, dt));
        camera.rotateZ(this.roll);
    }

    private updateTop(dt: number, s: CameraSubject): void {
        const { camera } = this;
        // High enough to see the ship and where it is going
        let reach = 90 + s.speed * 1.6;
        const center = this.look.copy(s.position);
        if (s.interest) {
            const away = Math.min(s.interest.distanceTo(s.position), 620);
            reach = Math.max(reach, away * 0.62);
            center.lerp(s.interest, clamp((away * 0.5) / Math.max(1, s.interest.distanceTo(s.position)), 0, 0.5));
        }
        const settle = this.jump ? 1 : damp(1.8, dt);
        this.topHeight = lerp(this.topHeight, reach / Math.tan((camera.fov * Math.PI) / 360) / Math.min(1, camera.aspect), settle);
        this.focus.lerp(center, this.jump ? 1 : damp(3.5, dt));
        camera.position.set(this.focus.x, this.topHeight, this.focus.z + 0.01);
        camera.up.set(0, 0, 1);
        camera.lookAt(this.focus.x, 0, this.focus.z);
    }

    private updateFree(s: CameraSubject): void {
        // Orbit around the probe: carry camera and pivot along with it
        const dx = s.position.x - this.lastProbe.x;
        const dz = s.position.z - this.lastProbe.z;
        this.camera.position.x += dx;
        this.camera.position.z += dz;
        this.controls.target.x += dx;
        this.controls.target.z += dz;
        this.lastProbe.copy(s.position);
        this.focus.copy(this.controls.target);
        this.controls.update();
    }

    private updateEpilogue(dt: number): void {
        const e = this.epilogue;
        if (!e) return;
        const { camera } = this;
        e.age += dt;
        const ease = glide(clamp((e.age - 0.5) / 5.5, 0, 1));
        const size = e.box.getSize(new THREE.Vector2());
        const center = e.box.getCenter(new THREE.Vector2());
        const tan = Math.tan((camera.fov * Math.PI) / 360);
        const freeWidth = Math.max(0.35, 1 - e.covered.right);
        const freeHeight = Math.max(0.35, 1 - e.covered.bottom);
        const height = Math.max((size.y * 0.62) / (tan * freeHeight), (size.x * 0.62) / (tan * camera.aspect * freeWidth), 120);
        // Seen from above, up is +Z and right is -X: aim past the path so that it lands in the free area
        const goalX = center.x - height * tan * camera.aspect * e.covered.right;
        const goalZ = center.y - height * tan * e.covered.bottom;
        const slow = e.age * 0.012;
        const eye = new THREE.Vector3(goalX + Math.sin(slow) * height * 0.12, height, goalZ - height * 0.16);
        const look = new THREE.Vector3(goalX, 0, goalZ);
        camera.position.lerpVectors(e.from, eye, ease);
        this.look.lerpVectors(e.look, look, Math.min(1, ease * 1.6));
        camera.up.set(0, 1 - ease, ease).normalize();
        camera.lookAt(this.look);
    }

    resize(aspect: number): void {
        this.camera.aspect = aspect;
        this.camera.updateProjectionMatrix();
    }

    dispose(): void {
        this.controls.dispose();
    }
}
