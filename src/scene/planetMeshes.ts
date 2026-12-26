// The eight planets: textured spheres with a soft terminator, atmosphere, rings, and their orbit lines.

import * as THREE from 'three';
import { asset } from '../lib/asset';
import { PHYSICS_SCALE } from '../lib/constants';
import { PLANETS, PlanetDef } from '../game/planets';
import { FALLOFF, NOISE } from './glsl';
import type { Quality } from './quality';

const DEG = Math.PI / 180;

interface RingStyle {
    /** Radii relative to the planet */
    inner: number;
    outer: number;
    color: number;
    opacity: number;
    /** 1 = Saturn's broad bands, 0 = a few thin threads */
    banded: number;
}

const RINGS: Partial<Record<PlanetDef['id'], RingStyle>> = {
    Saturn: { inner: 1.24, outer: 2.32, color: 0xe9d3a4, opacity: 0.95, banded: 1 },
    Uranus: { inner: 1.62, outer: 2.02, color: 0xbfeaf2, opacity: 0.4, banded: 0 },
};

/** Brightness and contrast for pale textures, which would otherwise burn out to white in sunlight */
const TONE: Partial<Record<PlanetDef['id'], readonly [number, number]>> = {
    Venus: [1.0, 1.2],
    Saturn: [0.95, 1.5],
};

function surfaceMaterial(def: PlanetDef): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
        uniforms: {
            uTone: { value: new THREE.Vector2(...(TONE[def.id] ?? [1.12, 1])) },
            uMap: { value: null },
            uHasMap: { value: 0 },
            uColor: { value: new THREE.Color(def.color) },
            uSun: { value: new THREE.Vector3() },
            uAir: { value: new THREE.Color(def.atmosphere ?? 0x000000) },
            uAirStrength: { value: def.atmosphere === null ? 0 : 1 },
            uOcean: { value: def.id === 'Earth' ? 1 : 0 },
        },
        vertexShader: /* glsl */ `
            varying vec2 vUv;
            varying vec3 vNormal;
            varying vec3 vWorld;
            void main() {
                vUv = uv;
                vNormal = normalize(mat3(modelMatrix) * normal);
                vec4 world = modelMatrix * vec4(position, 1.0);
                vWorld = world.xyz;
                gl_Position = projectionMatrix * viewMatrix * world;
            }`,
        fragmentShader: /* glsl */ `
            uniform vec2 uTone;
            uniform sampler2D uMap;
            uniform float uHasMap;
            uniform vec3 uColor;
            uniform vec3 uSun;
            uniform vec3 uAir;
            uniform float uAirStrength;
            uniform float uOcean;
            varying vec2 vUv;
            varying vec3 vNormal;
            varying vec3 vWorld;
            ${FALLOFF}
            ${NOISE}
            void main() {
                vec3 n = normalize(vNormal);
                vec3 l = normalize(uSun - vWorld);
                vec3 v = normalize(cameraPosition - vWorld);
                float ndl = dot(n, l);
                float day = smoothstep(-0.10, 0.75, ndl);
                vec3 albedo = mix(uColor * 0.55, pow(texture2D(uMap, vUv).rgb, vec3(uTone.y)), uHasMap);
                vec3 col = albedo * (day * uTone.x + 0.018);
                // The last light at the terminator is warm
                col *= mix(vec3(1.0), vec3(1.35, 0.82, 0.58), smoothstep(0.32, 0.0, ndl) * step(-0.12, ndl) * uAirStrength);

                float sea = uOcean * smoothstep(0.02, 0.14, albedo.b - albedo.r) * uHasMap;
                float glint = pow(max(dot(reflect(-l, n), v), 0.0), 48.0);
                col += vec3(1.0, 0.86, 0.66) * glint * sea * 1.1;
                // City lights on the night side of Earth
                float night = uOcean * uHasMap * smoothstep(0.05, -0.18, ndl) * (1.0 - smoothstep(0.0, 0.08, albedo.b - albedo.r));
                float city = pow(noise3(vec3(vUv * vec2(420.0, 210.0), 3.0)), 9.0) * smoothstep(0.42, 0.7, noise3(vec3(vUv * vec2(46.0, 23.0), 8.0)));
                col += vec3(1.0, 0.70, 0.34) * city * night * 5.0;

                float rim = falloff(max(dot(n, v), 0.0), 2.6);
                col += uAir * rim * uAirStrength * (smoothstep(-0.25, 0.5, ndl) * 0.7 + 0.05);
                // Everything keeps a faint outline so a planet never disappears against the dark
                col += uColor * rim * 0.07;
                gl_FragColor = vec4(col, 1.0);
            }`,
    });
}

function airMaterial(def: PlanetDef): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
        uniforms: { uAir: { value: new THREE.Color(def.atmosphere ?? 0) }, uSun: { value: new THREE.Vector3() } },
        side: THREE.BackSide,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
            varying vec3 vNormal;
            varying vec3 vWorld;
            void main() {
                vNormal = normalize(mat3(modelMatrix) * normal);
                vec4 world = modelMatrix * vec4(position, 1.0);
                vWorld = world.xyz;
                gl_Position = projectionMatrix * viewMatrix * world;
            }`,
        fragmentShader: /* glsl */ `
            uniform vec3 uAir;
            uniform vec3 uSun;
            varying vec3 vNormal;
            varying vec3 vWorld;
            void main() {
                vec3 n = normalize(vNormal);
                vec3 v = normalize(cameraPosition - vWorld);
                float depth = max(-dot(n, v), 0.0);
                float lit = smoothstep(-0.35, 0.6, dot(n, normalize(uSun - vWorld)));
                gl_FragColor = vec4(uAir * pow(depth, 2.4) * 2.4 * (lit + 0.04), 1.0);
            }`,
    });
}

function ringMaterial(def: PlanetDef, style: RingStyle): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
        uniforms: {
            uColor: { value: new THREE.Color(style.color) },
            uOpacity: { value: style.opacity },
            uInner: { value: style.inner * def.radius },
            uOuter: { value: style.outer * def.radius },
            uPlanet: { value: new THREE.Vector4(0, 0, 0, def.radius) },
            uSun: { value: new THREE.Vector3() },
            uBanded: { value: style.banded },
        },
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false,
        vertexShader: /* glsl */ `
            varying float vRadius;
            varying vec3 vWorld;
            void main() {
                vRadius = length(position.xy);
                vec4 world = modelMatrix * vec4(position, 1.0);
                vWorld = world.xyz;
                gl_Position = projectionMatrix * viewMatrix * world;
            }`,
        fragmentShader: /* glsl */ `
            uniform vec3 uColor;
            uniform float uOpacity;
            uniform float uInner;
            uniform float uOuter;
            uniform vec4 uPlanet;
            uniform vec3 uSun;
            uniform float uBanded;
            varying float vRadius;
            varying vec3 vWorld;
            ${NOISE}
            void main() {
                float t = (vRadius - uInner) / (uOuter - uInner);
                if (t < 0.0 || t > 1.0) discard;
                float fine = noise3(vec3(t * 90.0, 1.0, 1.0)) * 0.6 + noise3(vec3(t * 260.0, 4.0, 1.0)) * 0.4;
                float broad = noise3(vec3(t * 11.0, 7.0, 1.0));
                // C ring, B ring, Cassini division, A ring with the Encke gap
                float bands = mix(0.22, 0.95, smoothstep(0.20, 0.30, t));
                bands *= 1.0 - 0.94 * smoothstep(0.655, 0.67, t) * (1.0 - smoothstep(0.715, 0.73, t));
                bands *= mix(1.0, 0.66, smoothstep(0.72, 0.74, t));
                bands *= 1.0 - 0.8 * smoothstep(0.925, 0.93, t) * (1.0 - smoothstep(0.94, 0.945, t));
                bands *= 0.55 + 0.6 * fine + 0.2 * (broad - 0.5);
                float threads = smoothstep(0.86, 1.0, noise3(vec3(t * 16.0, 2.0, 5.0))) * 0.8
                    + smoothstep(0.90, 0.93, t) * (1.0 - smoothstep(0.95, 0.98, t));
                float density = mix(threads, bands, uBanded);
                density *= smoothstep(0.0, 0.02, t) * smoothstep(1.0, 0.985, t);

                // Shadow of the planet: distance from the ray towards the Sun to the planet's centre
                vec3 l = normalize(uSun - vWorld);
                vec3 c = uPlanet.xyz - vWorld;
                float along = dot(c, l);
                float miss = length(c - l * along);
                float shadow = along > 0.0 ? smoothstep(uPlanet.w * 0.97, uPlanet.w * 1.04, miss) : 1.0;
                vec3 col = uColor * mix(vec3(0.9, 0.8, 0.68), vec3(1.05), fine) * (0.04 + 0.86 * shadow);
                gl_FragColor = vec4(col, density * uOpacity);
            }`,
    });
}

/** Thin circle that glows where the planet has just been, so every orbit reads as motion. */
function orbitLine(def: PlanetDef): THREE.LineLoop {
    const segments = 512;
    const position = new Float32Array(segments * 3);
    const angle = new Float32Array(segments);
    const r = def.rAU * PHYSICS_SCALE.AU;
    for (let i = 0; i < segments; i++) {
        const a = (i / segments) * Math.PI * 2;
        position[i * 3] = Math.sin(a) * r;
        position[i * 3 + 2] = Math.cos(a) * r;
        angle[i] = a;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('aAngle', new THREE.BufferAttribute(angle, 1));
    const line = new THREE.LineLoop(geometry, new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color(def.color) }, uPhase: { value: 0 } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
            attribute float aAngle;
            uniform float uPhase;
            varying float vBehind;
            void main() {
                vBehind = fract((uPhase - aAngle) / 6.2831853);
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }`,
        fragmentShader: /* glsl */ `
            uniform vec3 uColor;
            varying float vBehind;
            void main() {
                float a = 0.10 + 0.55 * exp(-vBehind * 7.0);
                gl_FragColor = vec4(uColor * a, 1.0);
            }`,
    }));
    line.frustumCulled = false;
    return line;
}

export interface PlanetView {
    def: PlanetDef;
    /** Moves with the planet; not tilted, not spinning */
    root: THREE.Group;
    globe: THREE.Mesh;
    materials: THREE.ShaderMaterial[];
    ring: THREE.ShaderMaterial | null;
    orbit: THREE.LineLoop;
}

export class PlanetMeshes {
    readonly group = new THREE.Group();
    readonly orbits = new THREE.Group();
    readonly views: PlanetView[];

    constructor(quality: Quality) {
        const n = quality.sphereSegments;
        const unitSphere = new THREE.SphereGeometry(1, n, n / 2);
        this.views = PLANETS.map((def) => {
            const root = new THREE.Group();
            const tilted = new THREE.Group();
            tilted.rotation.z = def.tiltDeg * DEG;
            const surface = surfaceMaterial(def);
            const globe = new THREE.Mesh(unitSphere, surface);
            globe.scale.setScalar(def.radius);
            tilted.add(globe);
            const materials = [surface];
            if (def.atmosphere !== null) {
                const air = airMaterial(def);
                const shell = new THREE.Mesh(unitSphere, air);
                shell.scale.setScalar(def.radius * 1.16);
                shell.renderOrder = 1;
                root.add(shell);
                materials.push(air);
            }
            let ring: THREE.ShaderMaterial | null = null;
            const style = RINGS[def.id];
            if (style) {
                ring = ringMaterial(def, style);
                const mesh = new THREE.Mesh(
                    new THREE.RingGeometry(style.inner * def.radius, style.outer * def.radius, 160, 1), ring,
                );
                mesh.rotation.x = -Math.PI / 2;
                mesh.renderOrder = 1;
                tilted.add(mesh);
                materials.push(ring);
            }
            root.add(tilted);
            this.group.add(root);
            const orbit = orbitLine(def);
            this.orbits.add(orbit);
            return { def, root, globe, materials, ring, orbit };
        });
    }

    /**
     * Textures arrive in the background; planets are plain coloured until then.
     * On iPhone they are fetched one after another, because eight decodes at once exhaust its memory.
     */
    async loadTextures(quality: Quality, anisotropy: number, onProgress: (done: number) => void): Promise<void> {
        const loader = new THREE.TextureLoader();
        let done = 0;
        const load = async (view: PlanetView) => {
            try {
                const texture = await loader.loadAsync(asset(`/textures/${view.def.id.toLowerCase()}.jpg`));
                texture.colorSpace = THREE.SRGBColorSpace;
                texture.anisotropy = anisotropy;
                texture.wrapS = THREE.RepeatWrapping;
                const { uniforms } = view.globe.material as THREE.ShaderMaterial;
                uniforms.uMap.value = texture;
                uniforms.uHasMap.value = 1;
            } catch (error) {
                console.warn(`Texture for ${view.def.id} could not be loaded; using a plain colour.`, error);
            }
            onProgress(++done / this.views.length);
        };
        if (quality.safariMobile) {
            for (const view of this.views) {
                await load(view);
                await new Promise((resolve) => setTimeout(resolve, 120));
            }
        } else {
            await Promise.all(this.views.map(load));
        }
    }

    /** @param position fills in where planet `i` is now */
    update(time: number, sunX: number, sunZ: number, position: (i: number, out: THREE.Vector3) => void): void {
        this.views.forEach((view, i) => {
            position(i, view.root.position);
            view.globe.rotation.y = time * view.def.spin * 0.35;
            for (const material of view.materials) material.uniforms.uSun.value.set(sunX, 0, sunZ);
            if (view.ring) {
                const p = view.root.position;
                view.ring.uniforms.uPlanet.value.set(p.x, p.y, p.z, view.def.radius);
            }
            view.orbit.position.set(sunX, 0, sunZ);
            const phase = Math.atan2(view.root.position.x - sunX, view.root.position.z - sunZ);
            (view.orbit.material as THREE.ShaderMaterial).uniforms.uPhase.value = phase;
        });
    }
}
