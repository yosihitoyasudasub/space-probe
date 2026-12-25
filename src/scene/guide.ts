// Navigation aids drawn into the world: the predicted course, a hologram of the planet where it will
// be when the probe gets there, the slingshot rating rings, and the gravity sheet.

import * as THREE from 'three';
import { SUN_RADIUS } from '../lib/constants';
import { ClosestApproach, Prediction, SolarSystem, SUN } from '../lib/ephemeris';
import { PLANETS } from '../game/planets';
import type { Rating } from '../game/scoring';
import { SLINGSHOT } from '../game/tuning';
import { FALLOFF, NOISE } from './glsl';
import { Ribbon } from './ribbon';

export type Forecast = Rating | 'impact' | null;

export const FORECAST_COLOR: Record<Rating | 'impact' | 'none', number> = {
    none: 0xb9d4e8,
    good: 0x58c8ff,
    great: 0xffb03a,
    perfect: 0xfff0b8,
    impact: 0xff4526,
};

/** Longest prediction (28 s) at one point every 4 steps, with room to spare */
const MAX_POINTS = 460;

export class Guide {
    readonly group = new THREE.Group();
    readonly course: Ribbon;
    private readonly ghost = new THREE.Group();
    private readonly ghostMaterial: THREE.ShaderMaterial;
    private readonly rings: THREE.ShaderMaterial;
    private readonly pin: THREE.Mesh;
    private readonly color = new THREE.Color(FORECAST_COLOR.none);
    private readonly wanted = new THREE.Color();
    private readonly tone = new Float32Array(MAX_POINTS);
    private shown = 0;

    constructor() {
        this.course = new Ribbon({
            capacity: MAX_POINTS,
            width: 0.42,
            minWidth: 0.0021,
            uniforms: { uColor: { value: this.color }, uPulse: { value: 0 } },
            declarations: 'uniform vec3 uColor; uniform float uPulse;',
            fragment: /* glsl */ `
                float edge = smoothstep(1.0, 0.35, across);
                float c = fract(vAlong / 13.0 + across * 0.22 - uTime * 1.5);
                float chevron = smoothstep(0.0, 0.08, c) * smoothstep(0.62, 0.42, c);
                float fade = smoothstep(4.0, 22.0, vAlong) * falloff(vTone, 0.7) * vFog;
                color.rgb = uColor * edge * fade * (0.26 + 0.85 * chevron) * (1.0 + uPulse);`,
        });

        this.ghostMaterial = new THREE.ShaderMaterial({
            uniforms: { uColor: { value: new THREE.Color() }, uTime: { value: 0 }, uShow: { value: 0 } },
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            vertexShader: /* glsl */ `
                varying vec3 vNormal;
                varying vec3 vWorld;
                varying vec3 vLocal;
                void main() {
                    vLocal = position;
                    vNormal = normalize(mat3(modelMatrix) * normal);
                    vec4 world = modelMatrix * vec4(position, 1.0);
                    vWorld = world.xyz;
                    gl_Position = projectionMatrix * viewMatrix * world;
                }`,
            fragmentShader: /* glsl */ `
                uniform vec3 uColor;
                uniform float uTime;
                uniform float uShow;
                varying vec3 vNormal;
                varying vec3 vWorld;
                varying vec3 vLocal;
                ${FALLOFF}
                void main() {
                    float facing = max(dot(normalize(vNormal), normalize(cameraPosition - vWorld)), 0.0);
                    float rim = falloff(facing, 2.0);
                    float lat = smoothstep(0.06, 0.0, abs(fract(vLocal.y * 5.0) - 0.5));
                    float turn = atan(vLocal.x, vLocal.z) / 6.2831853 * 14.0 + uTime * 0.25;
                    float lon = smoothstep(0.045, 0.0, abs(fract(turn) - 0.5));
                    float scan = 0.7 + 0.3 * sin(vLocal.y * 70.0 - uTime * 6.0);
                    gl_FragColor = vec4(uColor * (rim * 0.9 + (lat + lon) * 0.22) * scan * uShow, 1.0);
                }`,
        });
        const globe = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), this.ghostMaterial);
        globe.renderOrder = 3;

        const outer = SLINGSHOT.good * 1.06;
        this.rings = new THREE.ShaderMaterial({
            uniforms: {
                uColor: { value: this.color }, uTime: { value: 0 }, uShow: { value: 0 }, uHit: { value: 9 },
            },
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            blending: THREE.AdditiveBlending,
            vertexShader: /* glsl */ `
                varying vec2 vPos;
                void main() {
                    vPos = position.xy;
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                }`,
            fragmentShader: /* glsl */ `
                uniform vec3 uColor;
                uniform float uTime;
                uniform float uShow;
                /** Predicted closest approach in planet radii */
                uniform float uHit;
                varying vec2 vPos;
                float line(float r, float at, float px) { return smoothstep(px * 1.6, px * 0.4, abs(r - at)); }
                void main() {
                    float r = length(vPos);
                    float px = fwidth(r);
                    float turn = atan(vPos.y, vPos.x) / 6.2831853;
                    float dash = smoothstep(0.42, 0.5, abs(fract(turn * 36.0 + uTime * 0.12) - 0.5) + 0.12);
                    vec3 ion = vec3(0.30, 0.70, 1.0);
                    vec3 gold = vec3(1.0, 0.62, 0.18);
                    vec3 white = vec3(1.0, 0.90, 0.66);
                    vec3 col = ion * line(r, ${SLINGSHOT.good.toFixed(2)}, px) * dash * 0.7;
                    col += gold * line(r, ${SLINGSHOT.great.toFixed(2)}, px) * 0.9;
                    col += white * line(r, ${SLINGSHOT.perfect.toFixed(2)}, px) * 1.3;
                    float band = step(r, ${SLINGSHOT.perfect.toFixed(2)}) * smoothstep(1.0, ${SLINGSHOT.perfect.toFixed(2)}, r);
                    col += white * band * (0.10 + 0.05 * sin(uTime * 4.0));
                    // Where the current course will pass
                    col += uColor * line(r, uHit, px * 1.4) * 0.8;
                    gl_FragColor = vec4(col * uShow, 1.0);
                }`,
        });
        const disc = new THREE.Mesh(new THREE.RingGeometry(1.02, outer, 128, 1), this.rings);
        disc.rotation.x = -Math.PI / 2;
        disc.renderOrder = 2;
        this.ghost.add(globe, disc);

        const pinMaterial = new THREE.ShaderMaterial({
            uniforms: { uColor: { value: this.color }, uShow: { value: 0 } },
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            vertexShader: /* glsl */ `
                varying vec2 vUv;
                void main() {
                    vUv = position.xy;
                    vec4 center = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
                    center.xy += position.xy * max(1.6, -center.z * 0.014);
                    gl_Position = projectionMatrix * center;
                }`,
            fragmentShader: /* glsl */ `
                uniform vec3 uColor;
                uniform float uShow;
                varying vec2 vUv;
                void main() {
                    float d = abs(vUv.x) + abs(vUv.y);
                    float frame = smoothstep(0.1, 0.0, abs(d - 0.82));
                    float core = smoothstep(0.34, 0.22, d);
                    gl_FragColor = vec4(uColor * (frame * 1.4 + core * 1.8) * uShow, 1.0);
                }`,
        });
        this.pin = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), pinMaterial);
        this.pin.frustumCulled = false;
        this.pin.renderOrder = 5;

        this.group.add(this.course.mesh, this.ghost, this.pin);
    }

    /**
     * @param approach closest approach to the planet the player is heading for, or null
     * @param enabled the "show predicted course" setting
     */
    update(system: SolarSystem, prediction: Prediction, approach: ClosestApproach | null, forecast: Forecast, time: number, dt: number, enabled: boolean): void {
        this.wanted.setHex(FORECAST_COLOR[forecast ?? 'none']);
        this.color.lerp(this.wanted, 1 - Math.exp(-9 * dt));
        const { uniforms } = this.course.material;
        uniforms.uTime.value = time;
        uniforms.uPulse.value = forecast === 'perfect' ? 0.5 + 0.5 * Math.sin(time * 9) : 0;
        this.course.mesh.visible = enabled;
        if (enabled) {
            const n = Math.min(prediction.count, MAX_POINTS);
            for (let i = 0; i < n; i++) this.tone[i] = i / n;
            this.course.write(prediction.points, this.tone, n);
        }

        const target = enabled && approach && approach.step > 0 ? 1 : 0;
        this.shown += (target - this.shown) * (1 - Math.exp(-6 * dt));
        const visible = this.shown > 0.01 && approach !== null;
        this.ghost.visible = visible;
        this.pin.visible = visible && approach !== null && approach.distance < system.reach[approach.body];
        if (!visible || !approach) return;

        const { body, step } = approach;
        const gx = system.x(body, step);
        const gz = system.z(body, step);
        const radius = system.radius[body];
        this.ghost.position.set(gx, 0, gz);
        this.ghost.scale.setScalar(radius);
        // The hologram melts into the real planet on arrival; the rating rings stay
        const apart = Math.hypot(gx - system.x(body), gz - system.z(body)) / radius;
        const solo = Math.min(1, Math.max(0, (apart - 0.25) / 1.2));
        this.ghostMaterial.uniforms.uColor.value.setHex(PLANETS[body - 1].color);
        this.ghostMaterial.uniforms.uTime.value = time;
        this.ghostMaterial.uniforms.uShow.value = this.shown * solo;
        this.rings.uniforms.uTime.value = time;
        this.rings.uniforms.uShow.value = this.shown;
        this.rings.uniforms.uHit.value = approach.distance / radius;
        this.pin.position.set(approach.x, 0, approach.z);
        (this.pin.material as THREE.ShaderMaterial).uniforms.uShow.value = this.shown;
    }

    hide(): void {
        this.shown = 0;
        this.course.mesh.visible = this.ghost.visible = this.pin.visible = false;
    }
}

const SHEET_SIZE = 1000;
const SHEET_SEGMENTS = 200;
const CELL = SHEET_SIZE / SHEET_SEGMENTS;

/** Space as a rubber sheet: a grid under the flight plane that sags around everything with gravity. */
export class GravitySheet {
    readonly mesh: THREE.Mesh;
    private readonly material: THREE.ShaderMaterial;
    private readonly wells: THREE.Vector4[];

    constructor(mobile: boolean) {
        this.wells = Array.from({ length: PLANETS.length + 1 }, () => new THREE.Vector4());
        this.material = new THREE.ShaderMaterial({
            uniforms: {
                uWells: { value: this.wells },
                uProbe: { value: new THREE.Vector2() },
                uTime: { value: 0 },
                uOpacity: { value: 1 },
            },
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            blending: THREE.AdditiveBlending,
            vertexShader: /* glsl */ `
                /** x, z, radius, depth */
                uniform vec4 uWells[${PLANETS.length + 1}];
                varying vec2 vGrid;
                varying float vSag;
                void main() {
                    vec3 world = (modelMatrix * vec4(position, 1.0)).xyz;
                    float sag = 0.0;
                    for (int i = 0; i < ${PLANETS.length + 1}; i++) {
                        vec2 d = world.xz - uWells[i].xy;
                        float r2 = uWells[i].z * uWells[i].z;
                        sag += uWells[i].w * r2 / (dot(d, d) + r2);
                    }
                    vGrid = world.xz;
                    vSag = sag;
                    world.y -= sag;
                    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
                }`,
            fragmentShader: /* glsl */ `
                uniform vec2 uProbe;
                uniform float uOpacity;
                varying vec2 vGrid;
                varying float vSag;
                float grid(vec2 p, float cell) {
                    vec2 q = p / cell;
                    vec2 w = max(fwidth(q), 1e-5);
                    vec2 g = abs(fract(q - 0.5) - 0.5) / w;
                    // Lines closer together than a pixel would turn into noise: fade them instead
                    vec2 l = (1.0 - min(g, 1.0)) * (1.0 - smoothstep(0.25, 0.9, w));
                    return max(l.x, l.y);
                }
                void main() {
                    float d = distance(vGrid, uProbe);
                    float fade = smoothstep(${(SHEET_SIZE * 0.48).toFixed(1)}, 40.0, d);
                    float a = grid(vGrid, 20.0) * 0.30 + grid(vGrid, 100.0) * 0.55;
                    float deep = smoothstep(1.0, 16.0, vSag);
                    vec3 col = mix(vec3(0.08, 0.17, 0.28), vec3(0.85, 0.50, 0.16), deep);
                    gl_FragColor = vec4(col * a * fade * fade * uOpacity, 1.0);
                }`,
        });
        const segments = mobile ? SHEET_SEGMENTS / 2 : SHEET_SEGMENTS;
        const geometry = new THREE.PlaneGeometry(SHEET_SIZE, SHEET_SIZE, segments, segments);
        geometry.rotateX(-Math.PI / 2);
        this.mesh = new THREE.Mesh(geometry, this.material);
        this.mesh.frustumCulled = false;
        this.mesh.renderOrder = -1;
    }

    update(system: SolarSystem, position: (body: number, out: THREE.Vector3) => void, probe: THREE.Vector3): void {
        if (!this.mesh.visible) return;
        const p = new THREE.Vector3();
        for (let i = 0; i < this.wells.length; i++) {
            position(i, p);
            const radius = i === SUN ? SUN_RADIUS * 2.4 : system.radius[i] * 1.9;
            this.wells[i].set(p.x, p.z, radius, i === SUN ? 60 : system.radius[i] * 2.6);
        }
        // Snap to the vertex spacing so the sheet does not swim under the lines
        this.mesh.position.set(Math.round(probe.x / (CELL * 2)) * CELL * 2, -10, Math.round(probe.z / (CELL * 2)) * CELL * 2);
        this.material.uniforms.uProbe.value.set(probe.x, probe.z);
    }
}

/** The finish line: a shimmering wall where the solar wind gives way to interstellar space. */
export function createHeliopause(radius: number): { mesh: THREE.Mesh; update: (time: number, probe: THREE.Vector3) => void } {
    const material = new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uProbe: { value: new THREE.Vector3() } },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
            varying vec3 vWorld;
            void main() {
                vec4 world = modelMatrix * vec4(position, 1.0);
                vWorld = world.xyz;
                gl_Position = projectionMatrix * viewMatrix * world;
            }`,
        fragmentShader: /* glsl */ `
            uniform float uTime;
            uniform vec3 uProbe;
            varying vec3 vWorld;
            ${FALLOFF}
            ${NOISE}
            void main() {
                float d = distance(vWorld.xz, uProbe.xz);
                float near = smoothstep(1500.0, 120.0, d);
                float h = abs(vWorld.y) / 170.0;
                vec3 q = vec3(vWorld.x * 0.012, vWorld.y * 0.02 - uTime * 0.25, vWorld.z * 0.012);
                float curtain = noise3(q) * 0.6 + noise3(q * 3.1) * 0.4;
                float folds = falloff(0.5 - 0.5 * sin(atan(vWorld.x, vWorld.z) * 420.0 + curtain * 7.0), 3.0);
                float a = (curtain * 0.35 + folds * 0.45) * falloff(h, 2.0) * near;
                float sea = smoothstep(0.02, 0.0, h) * near;
                gl_FragColor = vec4(mix(vec3(0.30, 0.55, 1.0), vec3(1.0, 0.66, 0.30), curtain) * a * 0.55 + vec3(1.0, 0.9, 0.7) * sea * 0.5, 1.0);
            }`,
    });
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 340, 256, 1, true), material);
    mesh.frustumCulled = false;
    return {
        mesh,
        update: (time, probe) => {
            // Nothing to see until the outer solar system; skip the draw call
            mesh.visible = Math.hypot(probe.x, probe.z) > radius - 1500;
            material.uniforms.uTime.value = time;
            material.uniforms.uProbe.value.copy(probe);
        },
    };
}
