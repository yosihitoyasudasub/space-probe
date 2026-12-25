// Backdrop: a painted Milky Way (baked once into a cube map), crisp stars, and the space dust that
// streaks past the ship to make speed visible.

import * as THREE from 'three';
import { createRng, range } from '../lib/rng';
import { NOISE, fbm } from './glsl';
import type { Quality } from './quality';

/** Normal of the galactic plane: tilted, so the band crosses the flight plane at an angle. */
const GALAXY_POLE = new THREE.Vector3(0.42, 0.78, -0.46).normalize();

/** Paint the nebula into a cube map. Costs a few milliseconds at start and nothing afterwards. */
function bakeNebula(renderer: THREE.WebGLRenderer, size: number): THREE.WebGLCubeRenderTarget {
    const target = new THREE.WebGLCubeRenderTarget(size, { generateMipmaps: false, colorSpace: THREE.SRGBColorSpace });
    const material = new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: { uPole: { value: GALAXY_POLE } },
        vertexShader: /* glsl */ `
            varying vec3 vDir;
            void main() {
                vDir = position;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }`,
        fragmentShader: /* glsl */ `
            uniform vec3 uPole;
            varying vec3 vDir;
            ${NOISE}
            ${fbm(6)}
            /** exp(-x^2). Not written with pow(), which is undefined for negative numbers */
            float bell(float x) { return exp(-x * x); }
            void main() {
                vec3 d = normalize(vDir);
                float h = dot(d, uPole);
                vec3 warp = vec3(fbm(d * 2.1), fbm(d * 2.1 + 9.0), fbm(d * 2.1 + 21.0)) - 0.5;
                float cloud = fbm(d * 3.0 + warp * 2.2);
                float band = bell((h + warp.x * 0.22) * 4.2);
                float core = band * smoothstep(0.35, 0.9, dot(d, normalize(vec3(0.5, 0.15, 0.85))) * 0.5 + 0.5);
                // Dark lanes of dust down the middle of the band
                float lanes = smoothstep(0.42, 0.62, fbm(d * 7.0 + warp * 3.0)) * bell(h * 9.0);

                vec3 deep = vec3(0.0035, 0.0055, 0.012);
                vec3 blue = vec3(0.030, 0.062, 0.115);
                vec3 warm = vec3(0.150, 0.088, 0.040);
                vec3 rose = vec3(0.090, 0.024, 0.040);
                vec3 col = deep;
                col += blue * band * smoothstep(0.30, 0.75, cloud) * 1.1;
                col += warm * core * smoothstep(0.35, 0.80, cloud) * 1.0;
                col += rose * smoothstep(0.58, 0.85, fbm(d * 2.4 - warp)) * (0.25 + band) * 0.5;
                col += blue * 0.45 * smoothstep(0.55, 0.9, fbm(d * 1.6 + 40.0));
                col *= 1.0 - lanes * 0.75;
                // Unresolved stars: fine grain that follows the band
                float grain = pow(noise3(d * 420.0), 14.0);
                col += vec3(0.9, 0.86, 0.78) * grain * (0.06 + band * 0.55) * (1.0 - lanes);
                col += (hash13(d * 913.0) - 0.5) / 255.0;
                gl_FragColor = vec4(max(col, 0.0), 1.0);
            }`,
    });
    const scene = new THREE.Scene();
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), material);
    scene.add(sphere);
    const camera = new THREE.CubeCamera(0.1, 100, target);
    camera.update(renderer, scene);
    sphere.geometry.dispose();
    material.dispose();
    return target;
}

function createStars(count: number, pixelRatio: number): THREE.Points {
    const rng = createRng(1977);
    const position = new Float32Array(count * 3);
    const color = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const v = new THREE.Vector3();
    const c = new THREE.Color();
    for (let i = 0; i < count; i++) {
        const y = range(rng, -1, 1);
        const a = rng() * Math.PI * 2;
        const r = Math.sqrt(1 - y * y);
        v.set(Math.cos(a) * r, y, Math.sin(a) * r);
        // Pull a third of them towards the galactic plane
        if (rng() < 0.36) v.addScaledVector(GALAXY_POLE, -v.dot(GALAXY_POLE) * range(rng, 0.6, 0.97)).normalize();
        v.toArray(position, i * 3);
        const magnitude = rng() ** 5;
        size[i] = 1.1 + magnitude * 3.4;
        const temperature = rng();
        if (temperature < 0.18) c.setRGB(1, 0.72, 0.46);
        else if (temperature < 0.5) c.setRGB(1, 0.93, 0.82);
        else if (temperature < 0.85) c.setRGB(0.88, 0.94, 1);
        else c.setRGB(0.62, 0.78, 1);
        c.multiplyScalar(0.22 + magnitude * 2.6);
        c.toArray(color, i * 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    const material = new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uScale: { value: pixelRatio } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
            attribute vec3 color;
            attribute float aSize;
            uniform float uTime;
            uniform float uScale;
            varying vec3 vColor;
            void main() {
                float twinkle = 0.82 + 0.18 * sin(uTime * 1.7 + position.x * 91.0 + position.z * 57.0);
                vColor = color * twinkle;
                // Direction only: the star field always surrounds the camera
                vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position * 100.0, 1.0);
                gl_Position = p.xyww;
                gl_PointSize = aSize * uScale;
            }`,
        fragmentShader: /* glsl */ `
            varying vec3 vColor;
            void main() {
                float d = length(gl_PointCoord - 0.5) * 2.0;
                gl_FragColor = vec4(vColor * smoothstep(1.0, 0.0, d), 1.0);
            }`,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    points.renderOrder = -10;
    return points;
}

/** Edge length of the box of dust that travels with the camera */
const DUST_BOX = 150;

/** Specks that wrap around the camera and stretch into streaks with speed. All motion is in the shader. */
function createDust(count: number): THREE.Mesh {
    const rng = createRng(42);
    const quad = new THREE.InstancedBufferGeometry();
    quad.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
    quad.setIndex([0, 1, 2, 0, 2, 3]);
    const seed = new Float32Array(count * 4);
    for (let i = 0; i < count * 4; i++) seed[i] = rng();
    quad.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
    quad.instanceCount = count;
    const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
            uCenter: { value: new THREE.Vector3() },
            uVelocity: { value: new THREE.Vector3() },
            uStretch: { value: 0.02 },
            uStrength: { value: 1 },
        },
        vertexShader: /* glsl */ `
            attribute vec4 aSeed;
            uniform vec3 uCenter;
            uniform vec3 uVelocity;
            uniform float uStretch;
            uniform float uStrength;
            varying float vAlpha;
            varying vec2 vUv;
            void main() {
                const float box = ${DUST_BOX.toFixed(1)};
                vec3 p = (fract(aSeed.xyz - uCenter / box) - 0.5) * box;
                float d = length(p);
                vec3 world = uCenter + p;
                vec3 trail = -uVelocity * uStretch;
                vec3 side = normalize(cross(uVelocity + vec3(0.0, 0.0, 1e-3), p) + vec3(0.0, 1e-4, 0.0));
                float width = (0.025 + aSeed.w * 0.05) * (0.6 + d * 0.022);
                world += trail * position.y + side * position.x * width;
                float speed = length(uVelocity);
                vAlpha = smoothstep(box * 0.5, box * 0.28, d) * smoothstep(3.0, 14.0, d) * uStrength
                    * (0.10 + 0.55 * smoothstep(15.0, 110.0, speed));
                vUv = position.xy;
                gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
            }`,
        fragmentShader: /* glsl */ `
            varying float vAlpha;
            varying vec2 vUv;
            void main() {
                float a = (1.0 - vUv.x * vUv.x) * (1.0 - vUv.y) * vAlpha;
                gl_FragColor = vec4(vec3(0.72, 0.86, 1.0) * a, a);
            }`,
    });
    const mesh = new THREE.Mesh(quad, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;
    return mesh;
}

export class Sky {
    readonly group = new THREE.Group();
    readonly cube: THREE.WebGLCubeRenderTarget;
    private readonly stars: THREE.Points;
    private readonly dust: THREE.Mesh;

    constructor(renderer: THREE.WebGLRenderer, quality: Quality) {
        this.cube = bakeNebula(renderer, quality.skySize);
        this.stars = createStars(quality.stars, quality.pixelRatio);
        this.dust = createDust(quality.dust);
        this.group.add(this.stars, this.dust);
    }

    /** Stars are sized in pixels: keep their apparent size when the resolution changes. */
    setPixelRatio(ratio: number): void {
        (this.stars.material as THREE.ShaderMaterial).uniforms.uScale.value = ratio;
    }

    update(time: number, camera: THREE.Camera, vx: number, vz: number, strength: number): void {
        (this.stars.material as THREE.ShaderMaterial).uniforms.uTime.value = time;
        const u = (this.dust.material as THREE.ShaderMaterial).uniforms;
        u.uCenter.value.copy(camera.position);
        u.uVelocity.value.set(vx, 0, vz);
        u.uStretch.value = 0.028 + Math.hypot(vx, vz) * 0.0004;
        u.uStrength.value = strength;
        this.dust.visible = strength > 0.01;
    }

    dispose(): void {
        this.cube.dispose();
    }
}
