// The probe itself: model loading, engine flames, shield bubble, banking.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { damp } from '../lib/rng';
import { FALLOFF, NOISE } from './glsl';

export type ShipModelId = 'pathfinder' | 'space_fighter' | 'lego_scooter';

export interface ShipModel {
    id: ShipModelId;
    label: string;
    /** The hangar picture has the same name with .webp (made by tools/blender/render_thumbnails.py) */
    path: string;
    /** The file's nose points along -forward after aligning its longest axis */
    flip: boolean;
    /** Brightness of glowing parts */
    glow: number;
    credit: string | null;
}

/** Length of the probe in scene units, whatever the source file uses */
const SHIP_LENGTH = 6;

export const SHIP_MODELS: readonly ShipModel[] = [
    { id: 'pathfinder', label: 'PATHFINDER', path: '/models/pathfinder.glb', flip: false, glow: 2.2, credit: null },
    { id: 'space_fighter', label: 'Space Fighter', path: '/models/space_fighter.glb', flip: false, glow: 3, credit: 'Comrade1280 / CC BY 4.0' },
    { id: 'lego_scooter', label: 'Space Scooter', path: '/models/lego_885_-_space_scooter.glb', flip: false, glow: 3, credit: 'HansWurschd / CC BY-NC 4.0' },
];

/** Used while a model loads and when it cannot be loaded. */
function fallbackModel(): THREE.Group {
    const group = new THREE.Group();
    const hull = new THREE.MeshStandardMaterial({ color: 0xd8d2c4, metalness: 0.6, roughness: 0.4 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xf0b64e, metalness: 0.9, roughness: 0.3 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.7, 2.4, 10), gold);
    body.rotation.x = Math.PI / 2;
    const dish = new THREE.Mesh(new THREE.SphereGeometry(1.5, 28, 8, 0, Math.PI * 2, 0, Math.PI * 0.34), hull);
    dish.rotation.x = -Math.PI / 2;
    dish.position.z = 2.5;
    (dish.material as THREE.Material).side = THREE.DoubleSide;
    const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 5, 6), hull);
    boom.rotation.z = Math.PI / 2;
    group.add(body, dish, boom);
    return group;
}

interface Prepared {
    object: THREE.Group;
    nozzles: THREE.Vector3[];
}

/** Scale to SHIP_LENGTH, centre, and turn the nose towards +Z. */
function prepare(source: THREE.Object3D, model: ShipModel | null): Prepared {
    const box = new THREE.Box3().setFromObject(source);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const object = new THREE.Group();
    const turned = new THREE.Group();
    source.position.sub(center);
    turned.add(source);
    if (size.x > size.y && size.x > size.z) turned.rotation.y = Math.PI / 2;
    else if (size.y > size.x && size.y > size.z) turned.rotation.x = Math.PI / 2;
    const flipped = new THREE.Group();
    if (model?.flip) flipped.rotation.y = Math.PI;
    flipped.add(turned);
    object.add(flipped);
    object.scale.setScalar(SHIP_LENGTH / Math.max(size.x, size.y, size.z));
    object.updateMatrixWorld(true);

    const nozzles: THREE.Vector3[] = [];
    source.traverse((child) => {
        if (/^nozzle/i.test(child.name)) nozzles.push(child.getWorldPosition(new THREE.Vector3()));
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
            const standard = material as THREE.MeshStandardMaterial;
            if (standard.emissive && standard.emissive.getHex() !== 0) standard.emissiveIntensity = model?.glow ?? 1;
            // Space is dark: without help, polished metal would mirror nothing but black
            if (standard.metalness > 0.8 && !standard.metalnessMap) standard.envMapIntensity = 3;
        }
    });
    if (nozzles.length === 0) {
        const after = new THREE.Box3().setFromObject(object);
        nozzles.push(new THREE.Vector3(0, 0, after.min.z + 0.2));
    }
    return { object, nozzles };
}

function flameMaterial(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uLength: { value: 0 }, uWidth: { value: 0.5 }, uPower: { value: 0 }, uSeed: { value: Math.random() * 10 } },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
            uniform float uLength;
            uniform float uWidth;
            varying vec2 vUv;
            void main() {
                vUv = uv;
                vec3 base = modelMatrix[3].xyz;
                vec3 back = -normalize(mat3(modelMatrix) * vec3(0.0, 0.0, 1.0));
                vec3 toCamera = normalize(cameraPosition - base);
                vec3 side = cross(back, toCamera);
                float edgeOn = length(side);
                side = edgeOn > 1e-3 ? side / edgeOn : vec3(1.0, 0.0, 0.0);
                // Seen straight from behind, the flame turns into a disc instead of a line
                vec3 along = back * uLength * uv.y + cross(toCamera, side) * (uv.y - 0.5) * uWidth * 2.2 * (1.0 - edgeOn);
                vec3 world = base + along + side * (uv.x - 0.5) * 2.0 * uWidth;
                gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
            }`,
        fragmentShader: /* glsl */ `
            uniform float uTime;
            uniform float uPower;
            uniform float uSeed;
            varying vec2 vUv;
            ${FALLOFF}
            ${NOISE}
            void main() {
                float x = abs(vUv.x - 0.5) * 2.0;
                float y = vUv.y;
                float flick = noise3(vec3(vUv.x * 5.0, y * 5.0 - uTime * 22.0, uSeed));
                float taper = mix(0.85, 0.12, y);
                float body = smoothstep(taper, taper * 0.15, x) * falloff(y, 1.3) * smoothstep(0.0, 0.03, y);
                float shocks = 0.75 + 0.5 * falloff(0.5 - 0.5 * cos(y * 38.0), 4.0) * (1.0 - y);
                float core = smoothstep(taper * 0.4, 0.0, x) * falloff(y, 3.0);
                vec3 col = vec3(0.28, 0.58, 1.0) * body * (0.6 + flick * 0.8) * shocks * 1.6 + vec3(0.9, 0.97, 1.0) * core * 2.6;
                gl_FragColor = vec4(col * uPower, 1.0);
            }`,
    });
}

/** A geodesic dome. Every triangle knows its corners, so that the shader can draw the struts. */
function shieldGeometry(radius: number): THREE.BufferGeometry {
    // Polyhedron geometries come without an index: three vertices in a row are one triangle
    const geometry = new THREE.IcosahedronGeometry(radius, 3);
    const n = geometry.attributes.position.count;
    const corner = new Float32Array(n * 3);
    const cell = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        corner[i * 3 + (i % 3)] = 1;
        cell[i] = (Math.floor(i / 3) * 0.61803) % 1;
    }
    geometry.setAttribute('aCorner', new THREE.BufferAttribute(corner, 3));
    geometry.setAttribute('aCell', new THREE.BufferAttribute(cell, 1));
    return geometry;
}

export class ShipView {
    /** Sits at the probe's position */
    readonly group = new THREE.Group();
    /** Turned and banked; holds the model */
    private readonly body = new THREE.Group();
    private readonly flames: { mesh: THREE.Mesh; material: THREE.ShaderMaterial }[] = [];
    private readonly shield: THREE.ShaderMaterial;
    private readonly shieldMesh: THREE.Mesh;
    private model: THREE.Object3D;
    private bank = 0;
    private power = 0;
    private shieldGlow = 0;
    private loading: ShipModelId | null = null;
    private readonly flamePlane = new THREE.PlaneGeometry(1, 1, 1, 8);

    constructor() {
        const { object, nozzles } = prepare(fallbackModel(), null);
        this.model = object;
        this.body.add(object);
        this.setNozzles(nozzles);

        this.shield = new THREE.ShaderMaterial({
            uniforms: { uTime: { value: 0 }, uShow: { value: 0 }, uColor: { value: new THREE.Color(0x7fd0ff) } },
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            vertexShader: /* glsl */ `
                attribute vec3 aCorner;
                attribute float aCell;
                varying vec3 vNormal;
                varying vec3 vWorld;
                varying vec3 vCorner;
                varying float vCell;
                void main() {
                    vCorner = aCorner;
                    vCell = aCell;
                    vNormal = normalize(mat3(modelMatrix) * normal);
                    vec4 world = modelMatrix * vec4(position, 1.0);
                    vWorld = world.xyz;
                    gl_Position = projectionMatrix * viewMatrix * world;
                }`,
            fragmentShader: /* glsl */ `
                uniform float uTime;
                uniform float uShow;
                uniform vec3 uColor;
                varying vec3 vNormal;
                varying vec3 vWorld;
                varying vec3 vCorner;
                varying float vCell;
                ${FALLOFF}
                void main() {
                    float rim = falloff(abs(dot(normalize(vNormal), normalize(cameraPosition - vWorld))), 2.4);
                    float edge = min(vCorner.x, min(vCorner.y, vCorner.z));
                    float wire = smoothstep(fwidth(edge) * 1.6, 0.0, edge);
                    // Single panes light up here and there
                    float pane = smoothstep(0.86, 1.0, sin(vCell * 80.0 + uTime * (5.0 + vCell * 9.0)));
                    gl_FragColor = vec4(uColor * (rim * 0.8 + wire * (0.10 + rim * 0.9) + pane * 0.16) * uShow, 1.0);
                }`,
        });
        this.shieldMesh = new THREE.Mesh(shieldGeometry(4.6), this.shield);
        this.shieldMesh.renderOrder = 7;
        this.group.add(this.body, this.shieldMesh);
    }

    private setNozzles(nozzles: THREE.Vector3[]): void {
        for (const flame of this.flames) {
            this.body.remove(flame.mesh);
            flame.material.dispose();
        }
        this.flames.length = 0;
        for (const position of nozzles) {
            const material = flameMaterial();
            const mesh = new THREE.Mesh(this.flamePlane, material);
            mesh.position.copy(position);
            mesh.frustumCulled = false;
            mesh.renderOrder = 6;
            this.body.add(mesh);
            this.flames.push({ mesh, material });
        }
    }

    /** Swap the model in when it has arrived. The old one keeps flying until then. */
    async load(id: ShipModelId, onProgress?: (fraction: number) => void): Promise<void> {
        const model = SHIP_MODELS.find((m) => m.id === id) ?? SHIP_MODELS[0];
        this.loading = model.id;
        try {
            const gltf = await new GLTFLoader().loadAsync(model.path, (e) => {
                if (e.total > 0) onProgress?.(e.loaded / e.total);
            });
            if (this.loading !== model.id) return;
            const { object, nozzles } = prepare(gltf.scene, model);
            this.body.remove(this.model);
            disposeObject(this.model);
            this.model = object;
            this.body.add(object);
            this.setNozzles(nozzles);
        } catch (error) {
            console.warn(`Ship model ${model.path} could not be loaded; keeping the current one.`, error);
        }
        onProgress?.(1);
    }

    flashShield(strength = 1.6): void {
        this.shieldGlow = strength;
    }

    /**
     * @param heading direction of travel, radians (0 = +Z, increasing towards +X)
     * @param curve how hard the path is bending, rad/s, positive = left
     * @param power 0 coasting, ~0.6 thrusting, 1 boosting
     */
    update(dt: number, time: number, heading: number, curve: number, power: number, protectedFor: number): void {
        const bankWanted = THREE.MathUtils.clamp(-curve * 0.85, -1.05, 1.05);
        this.bank += (bankWanted - this.bank) * damp(5, dt);
        this.power += (power - this.power) * damp(power > this.power ? 14 : 7, dt);
        this.body.rotation.set(0, heading, 0);
        this.body.rotateZ(this.bank);
        this.body.rotateX(Math.sin(time * 1.3) * 0.02 - this.power * 0.05);
        this.body.position.y = Math.sin(time * 1.7) * 0.08;

        const flicker = 0.92 + Math.random() * 0.16;
        for (const { material } of this.flames) {
            material.uniforms.uTime.value = time;
            material.uniforms.uLength.value = (0.9 + this.power * this.power * 9) * flicker;
            material.uniforms.uWidth.value = (0.34 + this.power * 0.38) / Math.sqrt(this.flames.length);
            material.uniforms.uPower.value = 0.35 + this.power * 1.25;
        }

        this.shieldGlow = Math.max(this.shieldGlow * Math.exp(-3.2 * dt), protectedFor > 0 ? 0.3 + 0.12 * Math.sin(time * 22) : 0);
        this.shieldMesh.visible = this.shieldGlow > 0.02;
        this.shield.uniforms.uTime.value = time;
        this.shield.uniforms.uShow.value = this.shieldGlow;
    }

    /** From the cockpit only the shield remains; the hull would fill the view. */
    setHullVisible(visible: boolean): void {
        this.body.visible = visible;
    }

    setVisible(visible: boolean): void {
        this.group.visible = visible;
    }
}

export function disposeObject(root: THREE.Object3D): void {
    root.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        if (!mesh.material) return;
        for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
            for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose();
            material.dispose();
        }
    });
}
