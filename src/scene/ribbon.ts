// A line with real thickness that always faces the camera. Used for the plasma trail, the predicted
// course, and the finished flight path on the result screen. All paths lie in the plane y = 0.

import * as THREE from 'three';
import { FALLOFF } from './glsl';

const VERTEX = /* glsl */ `
    attribute vec2 aDir;
    attribute float aSide;
    /** Position along the path in world units */
    attribute float aAlong;
    /** Free per-point value: brightness, speed ... */
    attribute float aTone;
    uniform float uWidth;
    /** Smallest width as a fraction of the distance, so far parts never vanish */
    uniform float uMinWidth;
    /** Largest one, so parts right in front of the camera do not turn into a wall of light */
    uniform float uMaxWidth;
    /** Distances from the camera at which the line is invisible and fully visible */
    uniform vec2 uNear;
    varying float vSide;
    varying float vAlong;
    varying float vTone;
    varying float vFog;
    void main() {
        vec3 world = position;
        vec3 toCamera = cameraPosition - world;
        float dist = length(toCamera);
        vec3 side = cross(vec3(aDir.x, 0.0, aDir.y), toCamera);
        side /= max(length(side), 1e-4);
        world += side * aSide * clamp(uWidth, dist * uMinWidth, dist * uMaxWidth);
        vSide = aSide;
        vAlong = aAlong;
        vTone = aTone;
        // Points the camera is about to fly through would fill the screen
        vFog = smoothstep(uNear.x, uNear.y, dist);
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
    }
`;

export interface RibbonStyle {
    capacity: number;
    width: number;
    /** Limits of the width as fractions of the distance to the camera */
    minWidth: number;
    maxWidth?: number;
    /** The line fades in between these two distances from the camera */
    near?: readonly [number, number];
    uniforms?: Record<string, THREE.IUniform>;
    /** GLSL body. Has across (0 centre .. 1 edge), vAlong, vTone, vFog, falloff(); must set `color.rgb` (additive). */
    fragment: string;
    declarations?: string;
}

export class Ribbon {
    readonly mesh: THREE.Mesh;
    readonly material: THREE.ShaderMaterial;
    readonly capacity: number;
    private readonly position: THREE.BufferAttribute;
    private readonly dir: THREE.BufferAttribute;
    private readonly along: THREE.BufferAttribute;
    private readonly tone: THREE.BufferAttribute;

    constructor(style: RibbonStyle) {
        const n = style.capacity;
        this.capacity = n;
        const side = new Float32Array(n * 2);
        const index = new Uint32Array((n - 1) * 6);
        for (let i = 0; i < n; i++) {
            side[i * 2] = -1;
            side[i * 2 + 1] = 1;
            if (i < n - 1) index.set([i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2], i * 6);
        }
        const dynamic = (size: number) => {
            const attribute = new THREE.BufferAttribute(new Float32Array(n * 2 * size), size);
            attribute.setUsage(THREE.DynamicDrawUsage);
            return attribute;
        };
        this.position = dynamic(3);
        this.dir = dynamic(2);
        this.along = dynamic(1);
        this.tone = dynamic(1);
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', this.position);
        geometry.setAttribute('aDir', this.dir);
        geometry.setAttribute('aAlong', this.along);
        geometry.setAttribute('aTone', this.tone);
        geometry.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
        geometry.setIndex(new THREE.BufferAttribute(index, 1));
        geometry.setDrawRange(0, 0);
        this.material = new THREE.ShaderMaterial({
            uniforms: {
                uWidth: { value: style.width },
                uMinWidth: { value: style.minWidth },
                uMaxWidth: { value: style.maxWidth ?? 0.05 },
                uNear: { value: new THREE.Vector2(...(style.near ?? [2, 12])) },
                uTime: { value: 0 },
                uOpacity: { value: 1 },
                ...style.uniforms,
            },
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
            vertexShader: VERTEX,
            fragmentShader: /* glsl */ `
                uniform float uTime;
                uniform float uOpacity;
                varying float vSide;
                varying float vAlong;
                varying float vTone;
                varying float vFog;
                ${FALLOFF}
                ${style.declarations ?? ''}
                void main() {
                    // Multisampling evaluates varyings slightly outside the ribbon as well
                    float across = min(abs(vSide), 1.0);
                    vec4 color = vec4(0.0);
                    ${style.fragment}
                    gl_FragColor = vec4(color.rgb * uOpacity, 1.0);
                }`,
        });
        this.mesh = new THREE.Mesh(geometry, this.material);
        this.mesh.frustumCulled = false;
        this.mesh.renderOrder = 3;
    }

    /**
     * Replace the whole path.
     * @param xz x,z pairs
     * @param tone one value per point
     * @param offset path length before the first point, to keep dashes from sliding
     */
    write(xz: ArrayLike<number>, tone: ArrayLike<number> | null, count: number, offset = 0): void {
        const n = Math.min(count, this.capacity);
        const p = this.position.array as Float32Array;
        const d = this.dir.array as Float32Array;
        const a = this.along.array as Float32Array;
        const t = this.tone.array as Float32Array;
        let walked = offset;
        for (let i = 0; i < n; i++) {
            const x = xz[i * 2];
            const z = xz[i * 2 + 1];
            const before = Math.max(i - 1, 0);
            const after = Math.min(i + 1, n - 1);
            let dx = xz[after * 2] - xz[before * 2];
            let dz = xz[after * 2 + 1] - xz[before * 2 + 1];
            const length = Math.hypot(dx, dz) || 1;
            dx /= length;
            dz /= length;
            if (i > 0) walked += Math.hypot(x - xz[i * 2 - 2], z - xz[i * 2 - 1]);
            for (let v = i * 2; v <= i * 2 + 1; v++) {
                p[v * 3] = x;
                p[v * 3 + 1] = 0;
                p[v * 3 + 2] = z;
                d[v * 2] = dx;
                d[v * 2 + 1] = dz;
                a[v] = walked;
                t[v] = tone ? tone[i] : 1;
            }
        }
        this.position.needsUpdate = this.dir.needsUpdate = this.along.needsUpdate = this.tone.needsUpdate = true;
        this.mesh.geometry.setDrawRange(0, Math.max(0, n - 1) * 6);
        this.mesh.visible = n > 1;
    }
}

/** Speed to colour, shared by the 3D flight path and the 2D result card (keep in step with orbitArt.ts). */
export const SPEED_COLOR = /* glsl */ `
vec3 speedColor(float kms) {
    vec3 slow = vec3(0.20, 0.42, 0.90);
    vec3 cruise = vec3(0.62, 0.86, 1.00);
    vec3 fast = vec3(1.00, 0.74, 0.32);
    vec3 insane = vec3(1.00, 0.34, 0.18);
    vec3 c = mix(slow, cruise, smoothstep(15.0, 50.0, kms));
    c = mix(c, fast, smoothstep(50.0, 110.0, kms));
    return mix(c, insane, smoothstep(120.0, 220.0, kms));
}
`;
