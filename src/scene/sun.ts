import * as THREE from 'three';
import { SUN_RADIUS } from '../lib/constants';
import { FALLOFF, NOISE, fbm } from './glsl';

/** Boiling surface plus a corona that never shrinks below a bright star, however far away we are. */
export class Sun {
    readonly group = new THREE.Group();
    private readonly surface: THREE.ShaderMaterial;
    private readonly corona: THREE.ShaderMaterial;

    constructor(segments: number) {
        this.surface = new THREE.ShaderMaterial({
            uniforms: { uTime: { value: 0 } },
            vertexShader: /* glsl */ `
                varying vec3 vPos;
                varying vec3 vNormal;
                varying vec3 vView;
                void main() {
                    vPos = position;
                    vec4 world = modelMatrix * vec4(position, 1.0);
                    vNormal = normalize(mat3(modelMatrix) * normal);
                    vView = cameraPosition - world.xyz;
                    gl_Position = projectionMatrix * viewMatrix * world;
                }`,
            fragmentShader: /* glsl */ `
                uniform float uTime;
                varying vec3 vPos;
                varying vec3 vNormal;
                varying vec3 vView;
                ${FALLOFF}
                ${NOISE}
                ${fbm(4)}
                void main() {
                    float facing = max(dot(normalize(vNormal), normalize(vView)), 0.0);
                    vec3 p = vPos * 0.32;
                    float flow = fbm(p + vec3(0.0, uTime * 0.05, 0.0));
                    float cells = fbm(p * 2.6 + flow * 2.4 - vec3(uTime * 0.07, 0.0, uTime * 0.04));
                    float hot = smoothstep(0.28, 0.72, cells);
                    vec3 col = mix(vec3(1.9, 0.42, 0.06), vec3(3.6, 1.95, 0.62), hot);
                    col = mix(col, vec3(4.6, 3.3, 1.7), smoothstep(0.62, 0.82, cells));
                    // Limb darkening, then a hot rim where we look through the chromosphere
                    col *= 0.45 + 0.65 * pow(facing, 0.55);
                    col += vec3(2.6, 0.75, 0.16) * falloff(facing, 3.0);
                    gl_FragColor = vec4(col, 1.0);
                }`,
        });
        this.group.add(new THREE.Mesh(new THREE.SphereGeometry(SUN_RADIUS, segments, segments / 2), this.surface));

        this.corona = new THREE.ShaderMaterial({
            uniforms: { uTime: { value: 0 } },
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            vertexShader: /* glsl */ `
                varying vec2 vUv;
                varying float vFar;
                void main() {
                    vUv = position.xy;
                    vec4 center = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
                    float dist = length(center.xyz);
                    float size = max(${(SUN_RADIUS * 7).toFixed(1)}, dist * 0.045);
                    vFar = smoothstep(600.0, 2400.0, dist);
                    // Pulled in front of the sphere so the surface does not cut the glow in half
                    center.xyz *= 1.0 - min(${(SUN_RADIUS * 1.05).toFixed(1)} / dist, 0.5);
                    center.xy += position.xy * size;
                    gl_Position = projectionMatrix * center;
                }`,
            fragmentShader: /* glsl */ `
                uniform float uTime;
                varying vec2 vUv;
                varying float vFar;
                ${NOISE}
                void main() {
                    float r = length(vUv);
                    if (r > 1.0) discard;
                    float a = atan(vUv.y, vUv.x);
                    vec3 q = vec3(cos(a), sin(a), 0.0);
                    float rays = noise3(q * 3.2 + vec3(0.0, 0.0, uTime * 0.12)) * 0.6
                        + noise3(q * 9.0 + vec3(0.0, 0.0, -uTime * 0.2)) * 0.4;
                    float edge = pow(1.0 - r, 2.0);
                    float glow = edge * (0.05 + 0.028 / (r * r + 0.02));
                    glow *= 0.62 + rays * 0.75;
                    float star = edge * (0.004 / (r * r + 0.0012));
                    star += edge * 0.10 * (exp(-abs(vUv.x) * 90.0) + exp(-abs(vUv.y) * 90.0)) * (1.0 - r);
                    vec3 col = mix(vec3(1.0, 0.52, 0.20) * glow, vec3(1.0, 0.86, 0.66) * star * 1.4, vFar);
                    gl_FragColor = vec4(col, 1.0);
                }`,
        });
        const glow = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.corona);
        glow.frustumCulled = false;
        glow.renderOrder = 2;
        this.group.add(glow);
    }

    update(time: number, x: number, z: number): void {
        this.group.position.set(x, 0, z);
        this.surface.uniforms.uTime.value = time;
        this.corona.uniforms.uTime.value = time;
    }
}
