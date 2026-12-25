// From scene to screen: draw into an HDR buffer, extract the glow, then one combined pass for tone
// mapping, speed streaks, film grain, vignette, damage tint and radio static.

import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { Bloom, SCREEN_VERTEX } from './bloom';
import type { Quality } from './quality';

const FINAL_SHADER = /* glsl */ `
    uniform sampler2D tScene;
    uniform sampler2D tBloom;
    uniform float uTime;
    uniform float uGlow;
    /** Length of the radial streaks */
    uniform float uBlur;
    /** 0 = white streaks, 1 = split into the colours of the spectrum */
    uniform float uFringe;
    uniform vec3 uFlash;
    uniform float uDamage;
    uniform float uHeat;
    uniform float uStatic;
    uniform float uFade;
    varying vec2 vUv;

    float hash(vec2 p) {
        vec3 q = fract(vec3(p.xyx) * 0.1031);
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
    }
    vec3 scene(vec2 uv) { return clamp(texture2D(tScene, uv).rgb, 0.0, 64.0); }
    // Narkowicz's fit of the ACES film curve
    vec3 film(vec3 x) {
        return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
    }
    void main() {
        vec2 uv = vUv;
        vec2 fromCenter = uv - 0.5;
        float r2 = dot(fromCenter, fromCenter);

        // A weak radio signal tears the picture into horizontal bands
        float row = floor(uv.y * 90.0);
        float tear = step(1.0 - uStatic * 0.30, hash(vec2(row, floor(uTime * 14.0))));
        uv.x += tear * (hash(vec2(row, floor(uTime * 22.0))) - 0.5) * 0.09 * uStatic;

        vec3 col;
        if (uBlur > 0.001) {
            vec3 sum = vec3(0.0);
            vec3 total = vec3(0.0);
            vec2 streak = fromCenter * r2 * uBlur;
            float jitter = hash(gl_FragCoord.xy + fract(uTime) * 61.0);
            for (int i = 0; i < 8; i++) {
                float s = (float(i) + jitter) / 8.0;
                // Like in a real lens, every colour ends up at a different place along the streak
                vec3 spectrum = clamp(1.5 - abs(4.0 * s - vec3(1.0, 2.0, 3.0)), 0.0, 1.0);
                vec3 weight = mix(vec3(1.0), spectrum, uFringe);
                sum += scene(uv - streak * s) * weight;
                total += weight;
            }
            col = sum / total;
        } else {
            col = scene(uv);
        }
        col += texture2D(tBloom, uv).rgb * uGlow;

        col += uFlash * (1.0 - r2 * 0.8);
        float edge = smoothstep(0.10, 0.62, r2 * 1.7);
        col += vec3(1.0, 0.13, 0.05) * edge * uDamage;
        col += vec3(1.0, 0.36, 0.06) * edge * uHeat * (0.7 + 0.3 * sin(uTime * 9.0 + uv.y * 14.0));
        col *= 1.0 - r2 * 0.85;

        col = film(col * 0.92);
        col = mix(12.92 * col, 1.055 * pow(max(col, 1e-5), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, col));

        float grain = hash(gl_FragCoord.xy + fract(uTime * 7.0) * 143.0) - 0.5;
        float dark = 1.0 - dot(col, vec3(0.3, 0.6, 0.1));
        col += grain * (0.018 + 0.022 * dark);
        col = mix(col, vec3(0.5 + grain * 0.9), uStatic * uStatic * 0.42 + tear * uStatic * 0.22);
        col *= 1.0 - uStatic * 0.16 * step(0.5, fract(gl_FragCoord.y * 0.25));
        col *= 1.0 - uFade;
        gl_FragColor = vec4(col, 1.0);
    }`;

export class PostProcessing {
    /** Holds the scene in HDR. It has the only depth buffer and the only multisampling of the page. */
    private readonly target: THREE.WebGLRenderTarget;
    private readonly bloom = new Bloom(0.78);
    readonly uniforms = {
        tScene: { value: null as THREE.Texture | null },
        tBloom: { value: null as THREE.Texture | null },
        uTime: { value: 0 },
        uGlow: { value: 0.3 },
        uBlur: { value: 0 },
        uFringe: { value: 0 },
        uFlash: { value: new THREE.Color(0, 0, 0) },
        uDamage: { value: 0 },
        uHeat: { value: 0 },
        uStatic: { value: 0 },
        uFade: { value: 0 },
    };
    private readonly quad = new FullScreenQuad(new THREE.ShaderMaterial({
        uniforms: this.uniforms, vertexShader: SCREEN_VERTEX, fragmentShader: FINAL_SHADER,
        blending: THREE.NoBlending, depthTest: false, depthWrite: false,
    }));

    constructor(private readonly renderer: THREE.WebGLRenderer, private readonly scene: THREE.Scene, private readonly camera: THREE.Camera, quality: Quality) {
        this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: quality.samples });
        this.uniforms.tScene.value = this.target.texture;
        this.uniforms.tBloom.value = this.bloom.texture;
        this.resize();
    }

    /** Follow the size of the canvas. */
    resize(): void {
        const { x, y } = this.renderer.getDrawingBufferSize(new THREE.Vector2());
        this.target.setSize(x, y);
        this.bloom.setSize(x, y);
    }

    render(): void {
        const { renderer } = this;
        renderer.setRenderTarget(this.target);
        renderer.render(this.scene, this.camera);
        this.bloom.render(renderer, this.target);
        renderer.setRenderTarget(null);
        this.quad.render(renderer);
    }

    dispose(): void {
        this.target.dispose();
        this.bloom.dispose();
        (this.quad.material as THREE.Material).dispose();
        this.quad.dispose();
    }
}
