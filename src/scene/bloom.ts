// Glow around bright things. The picture is halved again and again, then added back up from the
// smallest size, which gives a tight halo and a wide haze for the price of a few tiny passes.
// Filters after Jimenez, "Next Generation Post Processing in Call of Duty: Advanced Warfare" (2014).

import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

const LEVELS = 6;

export const SCREEN_VERTEX = /* glsl */ `
    varying vec2 vUv;
    void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
    }`;

/** `first` also picks out what is bright enough to glow. */
const shrinkShader = (first: boolean): string => /* glsl */ `
    uniform sampler2D tSource;
    /** One pixel of the source */
    uniform vec2 uTexel;
    varying vec2 vUv;
    // The limit stops broken pixels (NaN, infinity) here: blurred, one of them would blacken the screen
    vec3 tap(float x, float y) { return clamp(texture2D(tSource, vUv + vec2(x, y) * uTexel).rgb, 0.0, 12.0); }
    ${first ? /* glsl */ `
    vec3 sum = vec3(0.0);
    float total = 0.0;
    /** Bright spots count less than their neighbours, or stars and thin lines would flicker while moving */
    void box(vec3 c, float share) {
        float v = max(c.r, max(c.g, c.b));
        float w = share / (1.0 + v);
        sum += c * smoothstep(0.75, 1.5, v) * w;
        total += w;
    }` : ''}
    void main() {
        vec3 a = tap(-2.0, 2.0);
        vec3 b = tap(0.0, 2.0);
        vec3 c = tap(2.0, 2.0);
        vec3 d = tap(-2.0, 0.0);
        vec3 e = tap(0.0, 0.0);
        vec3 f = tap(2.0, 0.0);
        vec3 g = tap(-2.0, -2.0);
        vec3 h = tap(0.0, -2.0);
        vec3 i = tap(2.0, -2.0);
        vec3 inner = tap(-1.0, 1.0) + tap(1.0, 1.0) + tap(-1.0, -1.0) + tap(1.0, -1.0);
        ${first ? /* glsl */ `
        box(inner * 0.25, 0.5);
        box((a + b + d + e) * 0.25, 0.125);
        box((b + c + e + f) * 0.25, 0.125);
        box((d + e + g + h) * 0.25, 0.125);
        box((e + f + h + i) * 0.25, 0.125);
        gl_FragColor = vec4(sum / total, 1.0);` : /* glsl */ `
        gl_FragColor = vec4(inner * 0.125 + e * 0.125 + (b + d + f + h) * 0.0625 + (a + c + g + i) * 0.03125, 1.0);`}
    }`;

const GROW_SHADER = /* glsl */ `
    uniform sampler2D tSource;
    uniform vec2 uTexel;
    /** How much of the wider glow to keep */
    uniform float uSpread;
    varying vec2 vUv;
    vec3 tap(float x, float y) { return texture2D(tSource, vUv + vec2(x, y) * uTexel).rgb; }
    void main() {
        vec3 c = tap(0.0, 0.0) * 4.0
            + (tap(-1.0, 0.0) + tap(1.0, 0.0) + tap(0.0, -1.0) + tap(0.0, 1.0)) * 2.0
            + tap(-1.0, -1.0) + tap(1.0, -1.0) + tap(-1.0, 1.0) + tap(1.0, 1.0);
        gl_FragColor = vec4(c / 16.0 * uSpread, 1.0);
    }`;

export class Bloom {
    private readonly levels: THREE.WebGLRenderTarget[];
    private readonly first = this.material(shrinkShader(true));
    private readonly shrink = this.material(shrinkShader(false));
    private readonly grow = this.material(GROW_SHADER, THREE.AdditiveBlending);
    private readonly quad = new FullScreenQuad();

    constructor(spread: number) {
        this.levels = Array.from({ length: LEVELS }, () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false }));
        this.grow.uniforms.uSpread.value = spread;
    }

    private material(fragmentShader: string, blending: THREE.Blending = THREE.NoBlending): THREE.ShaderMaterial {
        return new THREE.ShaderMaterial({
            uniforms: { tSource: { value: null }, uTexel: { value: new THREE.Vector2() }, uSpread: { value: 1 } },
            vertexShader: SCREEN_VERTEX,
            fragmentShader,
            blending,
            depthTest: false,
            depthWrite: false,
        });
    }

    /** The glow, half the size of the picture. */
    get texture(): THREE.Texture {
        return this.levels[0].texture;
    }

    setSize(width: number, height: number): void {
        this.levels.forEach((level, i) => {
            const scale = 2 ** (i + 1);
            level.setSize(Math.max(1, Math.round(width / scale)), Math.max(1, Math.round(height / scale)));
        });
    }

    /** Leaves the last render target bound. */
    render(renderer: THREE.WebGLRenderer, source: THREE.WebGLRenderTarget): void {
        const pass = (material: THREE.ShaderMaterial, from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget) => {
            material.uniforms.tSource.value = from.texture;
            material.uniforms.uTexel.value.set(1 / from.width, 1 / from.height);
            this.quad.material = material;
            renderer.setRenderTarget(to);
            this.quad.render(renderer);
        };
        const { autoClear } = renderer;
        renderer.autoClear = false;
        this.levels.forEach((level, i) => pass(i === 0 ? this.first : this.shrink, i === 0 ? source : this.levels[i - 1], level));
        for (let i = this.levels.length - 1; i > 0; i--) pass(this.grow, this.levels[i], this.levels[i - 1]);
        renderer.autoClear = autoClear;
    }

    dispose(): void {
        for (const level of this.levels) level.dispose();
        for (const material of [this.first, this.shrink, this.grow]) material.dispose();
        this.quad.dispose();
    }
}
