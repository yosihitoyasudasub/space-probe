// Things to fly through or around: energy, gates, rocks, the asteroid belt, the comet.

import * as THREE from 'three';
import type { GameSim } from '../game/sim';
import { BELT, ITEMS } from '../game/tuning';
import { createRng, range } from '../lib/rng';
import { FALLOFF, NOISE } from './glsl';
import type { Quality } from './quality';

const smooth = (a: number, b: number, v: number): number => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
};

/** Glowing energy cells, one instanced billboard each. */
class Orbs {
    readonly mesh: THREE.Mesh;
    private readonly geometry = new THREE.InstancedBufferGeometry();
    /** x, z, size, gold */
    private readonly data: THREE.InstancedBufferAttribute;
    private readonly material: THREE.ShaderMaterial;

    constructor() {
        this.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
        this.geometry.setIndex([0, 1, 2, 0, 2, 3]);
        this.data = new THREE.InstancedBufferAttribute(new Float32Array(ITEMS.maxOrbs * 4), 4);
        this.data.setUsage(THREE.DynamicDrawUsage);
        this.geometry.setAttribute('aData', this.data);
        this.geometry.instanceCount = 0;
        this.material = new THREE.ShaderMaterial({
            uniforms: { uTime: { value: 0 } },
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            vertexShader: /* glsl */ `
                attribute vec4 aData;
                uniform float uTime;
                varying vec2 vUv;
                varying float vGold;
                varying float vPhase;
                void main() {
                    vUv = position.xy;
                    vGold = aData.w;
                    vPhase = aData.x * 0.21 + aData.y * 0.17;
                    vec4 view = viewMatrix * vec4(aData.x, 0.0, aData.y, 1.0);
                    float dist = -view.z;
                    float size = aData.z * (1.0 + 0.12 * sin(uTime * 5.0 + vPhase));
                    view.xy += position.xy * max(size, dist * 0.0075 * step(0.01, aData.z));
                    gl_Position = projectionMatrix * view;
                }`,
            fragmentShader: /* glsl */ `
                uniform float uTime;
                varying vec2 vUv;
                varying float vGold;
                varying float vPhase;
                void main() {
                    float r = length(vUv);
                    if (r > 1.0) discard;
                    float a = atan(vUv.y, vUv.x);
                    float core = smoothstep(0.24, 0.10, r);
                    float ring = smoothstep(0.05, 0.0, abs(r - 0.46)) * (0.45 + 0.55 * step(0.0, sin(a * 3.0 + uTime * 3.0 + vPhase)));
                    float glow = pow(1.0 - r, 3.0) * 0.55;
                    vec3 ion = vec3(0.42, 0.82, 1.0);
                    vec3 gold = vec3(1.0, 0.66, 0.22);
                    vec3 tint = mix(ion, gold, vGold);
                    vec3 col = tint * (glow + ring * 0.9) + mix(vec3(1.0), tint, 0.25) * core * 2.2;
                    gl_FragColor = vec4(col, 1.0);
                }`,
        });
        this.mesh = new THREE.Mesh(this.geometry, this.material);
        this.mesh.frustumCulled = false;
        this.mesh.renderOrder = 4;
    }

    update(sim: GameSim, time: number): void {
        let n = 0;
        for (const orb of sim.orbs) {
            if (!orb.active) continue;
            const size = smooth(0, 0.35, orb.age) * (orb.gold ? 3.1 : 2.2) * (orb.pulled ? 0.7 : 1);
            this.data.setXYZW(n++, orb.x, orb.z, size, orb.gold ? 1 : 0);
        }
        this.geometry.instanceCount = n;
        this.data.needsUpdate = true;
        this.material.uniforms.uTime.value = time;
    }
}

class Gates {
    readonly group = new THREE.Group();
    private readonly meshes: { mesh: THREE.Mesh; material: THREE.ShaderMaterial }[] = [];

    constructor() {
        const geometry = new THREE.PlaneGeometry(2, 2);
        for (let i = 0; i < ITEMS.maxGates; i++) {
            const material = new THREE.ShaderMaterial({
                uniforms: { uTime: { value: 0 }, uShow: { value: 0 } },
                transparent: true,
                depthWrite: false,
                side: THREE.DoubleSide,
                blending: THREE.AdditiveBlending,
                vertexShader: /* glsl */ `
                    varying vec2 vUv;
                    void main() {
                        vUv = position.xy;
                        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                    }`,
                fragmentShader: /* glsl */ `
                    uniform float uTime;
                    uniform float uShow;
                    varying vec2 vUv;
                    void main() {
                        float r = length(vUv);
                        if (r > 1.0) discard;
                        float turn = atan(vUv.y, vUv.x) / 6.2831853;
                        float px = fwidth(r);
                        float inner = smoothstep(0.012 + px, 0.0, abs(r - 0.80));
                        // Long and short strokes, like the binary numbers engraved around the Golden Record
                        float slot = turn * 60.0 + uTime * 0.6;
                        float bit = step(0.55, fract(sin(mod(floor(slot), 60.0) * 12.9898 + 1.7) * 43758.5453));
                        float stroke = smoothstep(0.20, 0.14, abs(fract(slot) - 0.5));
                        float marks = stroke * smoothstep(0.855 - px, 0.855, r) * smoothstep(mix(0.892, 0.965, bit) + px, mix(0.892, 0.965, bit), r);
                        float chase = pow(fract(turn + uTime * 0.7), 5.0) * smoothstep(0.035 + px, 0.0, abs(r - 0.80));
                        float veil = smoothstep(0.60, 0.80, r) * step(r, 0.80) * 0.07;
                        vec3 col = vec3(1.0, 0.72, 0.30) * (inner * 1.4 + marks * 0.75 + veil) + vec3(1.0, 0.92, 0.75) * chase * 2.0;
                        gl_FragColor = vec4(col * uShow, 1.0);
                    }`,
            });
            const mesh = new THREE.Mesh(geometry, material);
            mesh.visible = false;
            mesh.renderOrder = 4;
            // The engraved ring sits at 0.8 of the quad
            mesh.scale.setScalar(ITEMS.gateRadius / 0.8);
            this.group.add(mesh);
            this.meshes.push({ mesh, material });
        }
    }

    update(sim: GameSim, time: number): void {
        this.meshes.forEach(({ mesh, material }, i) => {
            const gate = sim.gates[i];
            mesh.visible = !!gate?.active;
            if (!mesh.visible) return;
            mesh.position.set(gate.x, 0, gate.z);
            mesh.rotation.y = Math.atan2(gate.dx, gate.dz);
            material.uniforms.uTime.value = time;
            material.uniforms.uShow.value = smooth(0, 0.5, gate.age);
        });
    }
}

/** Lumpy boulders. `seed` picks the shape. */
function rockGeometry(seed: number, detail: number): THREE.BufferGeometry {
    const geometry = new THREE.IcosahedronGeometry(1, detail);
    const rng = createRng(seed);
    const bumps = Array.from({ length: 9 }, () => ({
        dir: new THREE.Vector3(range(rng, -1, 1), range(rng, -1, 1), range(rng, -1, 1)).normalize(),
        depth: range(rng, -0.34, 0.22),
        width: range(rng, 2, 7),
    }));
    const position = geometry.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
        v.fromBufferAttribute(position, i).normalize();
        let r = 1;
        for (const b of bumps) r += b.depth * Math.exp(-b.width * (1 - v.dot(b.dir)));
        v.multiplyScalar(r).multiply(new THREE.Vector3(1, 0.82, 0.92));
        position.setXYZ(i, v.x, v.y, v.z);
    }
    geometry.computeVertexNormals();
    return geometry;
}

/** Lit by the Sun, with a warning rim that heats up as the probe gets close. */
function rockMaterial(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
        uniforms: {
            uSun: { value: new THREE.Vector3() }, uProbe: { value: new THREE.Vector3() }, uDanger: { value: 1 },
            /** Rocks further from the probe than this are not shown */
            uReach: { value: 300 },
        },
        vertexShader: /* glsl */ `
            varying vec3 vNormal;
            varying vec3 vWorld;
            varying vec3 vLocal;
            varying float vNear;
            uniform vec3 uProbe;
            uniform float uDanger;
            uniform float uReach;
            void main() {
                mat4 m = modelMatrix * instanceMatrix;
                vec3 center = m[3].xyz;
                float away = distance(center, uProbe);
                // Rocks grow out of the dark on approach: hundreds of distant dots would only be clutter
                float grown = smoothstep(uReach, uReach * 0.6, away);
                vNormal = normalize(mat3(m) * normal);
                vec4 world = vec4(center + mat3(m) * position * grown, 1.0);
                vWorld = world.xyz;
                // A different piece of the noise for every rock, and one that does not slide when it moves
                vLocal = position + float(gl_InstanceID % 97) * 5.17;
                vNear = uDanger * smoothstep(75.0, 12.0, away);
                gl_Position = projectionMatrix * viewMatrix * world;
            }`,
        fragmentShader: /* glsl */ `
            uniform vec3 uSun;
            varying vec3 vNormal;
            varying vec3 vWorld;
            varying vec3 vLocal;
            varying float vNear;
            ${FALLOFF}
            ${NOISE}
            void main() {
                vec3 n = normalize(vNormal + (vec3(noise3(vLocal * 6.0), noise3(vLocal * 6.0 + 7.0), noise3(vLocal * 6.0 + 13.0)) - 0.5) * 0.7);
                vec3 l = normalize(uSun - vWorld);
                vec3 v = normalize(cameraPosition - vWorld);
                float grit = noise3(vLocal * 3.0) * 0.5 + noise3(vLocal * 11.0) * 0.5;
                vec3 albedo = mix(vec3(0.10, 0.078, 0.062), vec3(0.34, 0.275, 0.215), grit);
                vec3 col = albedo * (max(dot(n, l), 0.0) * 1.35 + 0.04);
                float rim = falloff(max(dot(normalize(vNormal), v), 0.0), 2.4);
                col += vec3(1.0, 0.30, 0.12) * rim * vNear * 1.5;
                col += vec3(0.30, 0.36, 0.44) * rim * 0.10;
                gl_FragColor = vec4(col, 1.0);
            }`,
    });
}

const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

/** Loose debris laid out by the director. */
class Rocks {
    readonly mesh: THREE.InstancedMesh;
    readonly material = rockMaterial();
    private readonly dummy = new THREE.Object3D();

    constructor(detail: number) {
        this.mesh = new THREE.InstancedMesh(rockGeometry(11, detail), this.material, ITEMS.maxRocks);
        this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.mesh.frustumCulled = false;
        this.mesh.count = 0;
    }

    update(sim: GameSim, time: number, lead: number): void {
        let n = 0;
        sim.rocks.forEach((rock, i) => {
            if (!rock.active) return;
            this.dummy.position.set(rock.x + rock.vx * lead, 0, rock.z + rock.vz * lead);
            this.dummy.rotation.set(time * 0.7 + i, time * 0.5 + i * 2, i);
            this.dummy.scale.setScalar(rock.r * smooth(0, 0.6, rock.age));
            this.dummy.updateMatrix();
            this.mesh.setMatrixAt(n++, this.dummy.matrix);
        });
        this.mesh.count = n;
        this.mesh.instanceMatrix.needsUpdate = true;
    }
}

/** The belt: rocks you can hit in the flight plane, plus scenery above and below it. */
class Belt {
    readonly group = new THREE.Group();
    readonly material = rockMaterial();
    private readonly scenery = rockMaterial();
    private readonly solid: THREE.InstancedMesh;
    private version = -1;
    private readonly dummy = new THREE.Object3D();

    constructor(count: number, sceneryCount: number, detail: number) {
        this.solid = new THREE.InstancedMesh(rockGeometry(3, detail), this.material, count);
        this.solid.frustumCulled = false;
        this.scenery.uniforms.uDanger.value = 0;
        const far = new THREE.InstancedMesh(rockGeometry(7, 1), this.scenery, sceneryCount);
        far.frustumCulled = false;
        const rng = createRng(951);
        for (let i = 0; i < sceneryCount; i++) {
            const a = rng() * Math.PI * 2;
            const r = Math.sqrt(range(rng, (BELT.inner - 25) ** 2, (BELT.outer + 35) ** 2));
            // Never close to the flight plane, so scenery cannot be mistaken for an obstacle
            const y = (rng() < 0.5 ? -1 : 1) * (7 + rng() ** 1.6 * 34);
            this.dummy.position.set(Math.sin(a) * r, y, Math.cos(a) * r);
            this.dummy.rotation.set(rng() * 6, rng() * 6, rng() * 6);
            this.dummy.scale.setScalar(range(rng, 0.35, 2.4));
            this.dummy.updateMatrix();
            far.setMatrixAt(i, this.dummy.matrix);
        }
        this.group.add(this.solid, far);
    }

    update(sim: GameSim, angle: number): void {
        const { belt } = sim;
        this.group.rotation.y = angle;
        if (belt.version === this.version && this.solid.userData.belt === belt) return;
        this.version = belt.version;
        this.solid.userData.belt = belt;
        for (let i = 0; i < belt.count; i++) {
            if (!belt.alive[i]) {
                this.solid.setMatrixAt(i, HIDDEN);
                continue;
            }
            this.dummy.position.set(belt.x[i], 0, belt.z[i]);
            this.dummy.rotation.set(i * 1.3, i * 2.1, i * 0.7);
            this.dummy.scale.setScalar(belt.r[i] * 1.06);
            this.dummy.updateMatrix();
            this.solid.setMatrixAt(i, this.dummy.matrix);
        }
        this.solid.instanceMatrix.needsUpdate = true;
    }

    light(sunX: number, sunZ: number, probe: THREE.Vector3, reach: number): void {
        for (const m of [this.material, this.scenery]) {
            m.uniforms.uSun.value.set(sunX, 0, sunZ);
            m.uniforms.uProbe.value.copy(probe);
        }
        this.scenery.uniforms.uReach.value = reach;
        // What you can hit shows up earlier than what you cannot
        this.material.uniforms.uReach.value = reach * 1.4;
    }
}

class CometView {
    readonly group = new THREE.Group();
    private readonly material: THREE.ShaderMaterial;
    private readonly tail: THREE.Mesh;

    constructor() {
        this.material = new THREE.ShaderMaterial({
            uniforms: { uTime: { value: 0 }, uShow: { value: 0 }, uBack: { value: new THREE.Vector3(0, 0, -1) } },
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            blending: THREE.AdditiveBlending,
            vertexShader: /* glsl */ `
                uniform vec3 uBack;
                varying vec2 vUv;
                void main() {
                    vUv = uv;
                    vec3 center = modelMatrix[3].xyz;
                    vec3 side = normalize(cross(uBack, cameraPosition - center));
                    float widen = mix(3.0, 17.0, uv.y);
                    vec3 world = center - uBack * 4.0 + uBack * uv.y * 125.0 + side * (uv.x - 0.5) * widen;
                    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
                }`,
            fragmentShader: /* glsl */ `
                uniform float uTime;
                uniform float uShow;
                varying vec2 vUv;
                ${FALLOFF}
                ${NOISE}
                void main() {
                    float x = abs(vUv.x - 0.5) * 2.0;
                    float body = falloff(x, 2.0);
                    float streaks = noise3(vec3(vUv.x * 14.0, vUv.y * 5.0 - uTime * 2.6, 1.0));
                    float a = body * falloff(vUv.y, 1.8) * (0.35 + streaks);
                    float head = smoothstep(0.075, 0.0, length(vec2((vUv.x - 0.5) * 0.10, vUv.y - 0.032)));
                    vec3 col = mix(vec3(0.55, 0.85, 1.0), vec3(1.0, 0.86, 0.58), vUv.x) * a * 1.5 + vec3(1.0, 0.97, 0.9) * head * 3.0;
                    gl_FragColor = vec4(col * uShow, 1.0);
                }`,
        });
        this.tail = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 1, 24), this.material);
        this.tail.frustumCulled = false;
        this.tail.renderOrder = 4;
        this.group.add(this.tail);
        this.group.visible = false;
    }

    update(sim: GameSim, time: number, lead: number): void {
        const { comet } = sim;
        this.group.visible = comet.life > 0;
        if (!this.group.visible) return;
        this.group.position.set(comet.x + comet.vx * lead, 0, comet.z + comet.vz * lead);
        this.group.updateMatrixWorld();
        const v = Math.hypot(comet.vx, comet.vz) || 1;
        this.material.uniforms.uBack.value.set(-comet.vx / v, 0, -comet.vz / v);
        this.material.uniforms.uTime.value = time;
        this.material.uniforms.uShow.value = smooth(0, 0.6, comet.life) * smooth(0, 0.5, 6 - comet.life);
    }
}

export class ItemViews {
    readonly group = new THREE.Group();
    private readonly orbs = new Orbs();
    private readonly gates = new Gates();
    private readonly rocks: Rocks;
    private readonly belt: Belt;
    private readonly comet = new CometView();

    constructor(quality: Quality) {
        const detail = quality.mobile ? 1 : 2;
        this.rocks = new Rocks(detail);
        this.belt = new Belt(BELT.count, quality.beltScenery, detail);
        this.group.add(this.orbs.mesh, this.gates.group, this.rocks.mesh, this.belt.group, this.comet.group);
    }

    /**
     * @param lead seconds between the last simulation step and this frame
     * @param reach how far around the probe the asteroid belt is drawn
     */
    update(sim: GameSim, time: number, lead: number, beltAngle: number, sunX: number, sunZ: number, probe: THREE.Vector3, reach: number): void {
        this.orbs.update(sim, time);
        this.gates.update(sim, time);
        this.rocks.update(sim, time, lead);
        this.belt.update(sim, beltAngle);
        this.belt.light(sunX, sunZ, probe, reach);
        this.rocks.material.uniforms.uSun.value.set(sunX, 0, sunZ);
        this.rocks.material.uniforms.uProbe.value.copy(probe);
        this.comet.update(sim, time, lead);
    }
}
