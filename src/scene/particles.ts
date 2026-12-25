// Sparks and shock waves. The CPU only writes a particle when it is born; the shader does the rest.

import * as THREE from 'three';

const DRAG = 1.6;

export class Particles {
    readonly points: THREE.Points;
    private readonly origin: THREE.BufferAttribute;
    private readonly velocity: THREE.BufferAttribute;
    private readonly color: THREE.BufferAttribute;
    /** birth time, lifetime, size */
    private readonly info: THREE.BufferAttribute;
    private readonly material: THREE.ShaderMaterial;
    private next = 0;
    private time = 0;
    private readonly tint = new THREE.Color();

    constructor(private readonly capacity: number, pixelRatio: number) {
        const attribute = (size: number) => {
            const a = new THREE.BufferAttribute(new Float32Array(capacity * size), size);
            a.setUsage(THREE.DynamicDrawUsage);
            return a;
        };
        this.origin = attribute(3);
        this.velocity = attribute(3);
        this.color = attribute(3);
        this.info = attribute(3);
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', this.origin);
        geometry.setAttribute('aVelocity', this.velocity);
        geometry.setAttribute('aColor', this.color);
        geometry.setAttribute('aInfo', this.info);
        this.material = new THREE.ShaderMaterial({
            uniforms: { uTime: { value: 0 }, uScale: { value: pixelRatio } },
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            vertexShader: /* glsl */ `
                attribute vec3 aVelocity;
                attribute vec3 aColor;
                attribute vec3 aInfo;
                uniform float uTime;
                uniform float uScale;
                varying vec3 vColor;
                void main() {
                    float t = uTime - aInfo.x;
                    float age = t / max(aInfo.y, 1e-3);
                    if (age < 0.0 || age >= 1.0) {
                        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
                        gl_PointSize = 0.0;
                        return;
                    }
                    vec3 p = position + aVelocity * (1.0 - exp(-${DRAG.toFixed(1)} * t)) / ${DRAG.toFixed(1)};
                    vec4 view = viewMatrix * vec4(p, 1.0);
                    float fade = 1.0 - age;
                    // They all start in one place: let them spread before they reach full brightness
                    vColor = aColor * fade * fade * smoothstep(0.0, 0.09, t);
                    gl_Position = projectionMatrix * view;
                    gl_PointSize = clamp(aInfo.z * (0.35 + 0.65 * fade) * 900.0 / max(-view.z, 1.0), 1.0, 52.0) * uScale;
                }`,
            fragmentShader: /* glsl */ `
                varying vec3 vColor;
                void main() {
                    float d = length(gl_PointCoord - 0.5) * 2.0;
                    float glow = smoothstep(1.0, 0.0, d);
                    gl_FragColor = vec4(vColor * glow * glow, 1.0);
                }`,
        });
        this.points = new THREE.Points(geometry, this.material);
        this.points.frustumCulled = false;
        this.points.renderOrder = 6;
    }

    emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, color: THREE.ColorRepresentation, gain = 1): void {
        const i = this.next;
        this.next = (i + 1) % this.capacity;
        this.origin.setXYZ(i, x, y, z);
        // The shader slows particles down by DRAG; scale up so `v` is what they start with
        this.velocity.setXYZ(i, vx, vy, vz);
        this.tint.set(color).multiplyScalar(gain);
        this.color.setXYZ(i, this.tint.r, this.tint.g, this.tint.b);
        this.info.setXYZ(i, this.time, life, size);
    }

    /** Sparks in every direction on top of a common velocity. */
    burst(x: number, z: number, vx: number, vz: number, options: {
        count: number; speed: number; life: number; size: number; color: THREE.ColorRepresentation; gain?: number; flat?: number;
    }): void {
        const { count, speed, life, size, color, gain = 1, flat = 0.7 } = options;
        for (let i = 0; i < count; i++) {
            const a = Math.random() * Math.PI * 2;
            const up = (Math.random() * 2 - 1) * flat;
            const out = Math.sqrt(1 - up * up);
            const s = speed * (0.25 + Math.random() * 0.9);
            this.emit(
                x, 0, z, vx + Math.sin(a) * out * s, up * s, vz + Math.cos(a) * out * s,
                life * (0.5 + Math.random() * 0.7), size * (0.5 + Math.random()), color, gain,
            );
        }
    }

    setPixelRatio(ratio: number): void {
        this.material.uniforms.uScale.value = ratio;
    }

    update(time: number): void {
        this.time = time;
        this.material.uniforms.uTime.value = time;
        this.origin.needsUpdate = this.velocity.needsUpdate = this.color.needsUpdate = this.info.needsUpdate = true;
    }

    clear(): void {
        (this.info.array as Float32Array).fill(0);
        this.info.needsUpdate = true;
    }
}

interface Wave {
    mesh: THREE.Mesh;
    material: THREE.ShaderMaterial;
    age: number;
    life: number;
    radius: number;
    vx: number;
    vz: number;
    billboard: boolean;
}

/** Expanding rings: flat ones ripple through the flight plane, billboards face the camera. */
export class ShockWaves {
    readonly group = new THREE.Group();
    private readonly waves: Wave[] = [];

    constructor(count = 10) {
        const geometry = new THREE.PlaneGeometry(2, 2);
        for (let i = 0; i < count; i++) {
            const material = new THREE.ShaderMaterial({
                uniforms: { uAge: { value: 0 }, uColor: { value: new THREE.Color() }, uThin: { value: 1 } },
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
                    uniform float uAge;
                    uniform vec3 uColor;
                    uniform float uThin;
                    varying vec2 vUv;
                    void main() {
                        float r = length(vUv);
                        float edge = smoothstep(1.0, 0.97, r) * smoothstep(0.80 * uThin, 0.97, r);
                        float wash = smoothstep(1.0, 0.3, r) * 0.10 * (1.0 - uAge);
                        float fade = pow(1.0 - uAge, 1.6);
                        gl_FragColor = vec4(uColor * (edge + wash) * fade, 1.0);
                    }`,
            });
            const mesh = new THREE.Mesh(geometry, material);
            mesh.visible = false;
            mesh.frustumCulled = false;
            mesh.renderOrder = 4;
            this.group.add(mesh);
            this.waves.push({ mesh, material, age: 1, life: 1, radius: 1, vx: 0, vz: 0, billboard: false });
        }
    }

    fire(x: number, z: number, options: {
        radius: number; life: number; color: THREE.ColorRepresentation; gain?: number; vx?: number; vz?: number; billboard?: boolean; thin?: number;
    }): void {
        const wave = this.waves.find((w) => !w.mesh.visible) ?? this.waves.reduce((a, b) => (b.age / b.life > a.age / a.life ? b : a));
        wave.age = 0;
        wave.life = options.life;
        wave.radius = options.radius;
        wave.vx = options.vx ?? 0;
        wave.vz = options.vz ?? 0;
        wave.billboard = options.billboard ?? false;
        wave.material.uniforms.uColor.value.set(options.color).multiplyScalar(options.gain ?? 1);
        wave.material.uniforms.uThin.value = options.thin ?? 1;
        wave.mesh.position.set(x, 0, z);
        wave.mesh.visible = true;
        if (!wave.billboard) wave.mesh.rotation.set(-Math.PI / 2, 0, 0);
    }

    update(dt: number, camera: THREE.Camera): void {
        for (const wave of this.waves) {
            if (!wave.mesh.visible) continue;
            wave.age += dt;
            const t = wave.age / wave.life;
            if (t >= 1) {
                wave.mesh.visible = false;
                continue;
            }
            const grow = 1 - (1 - t) ** 3;
            wave.mesh.scale.setScalar(Math.max(0.01, wave.radius * grow));
            wave.mesh.position.x += wave.vx * dt;
            wave.mesh.position.z += wave.vz * dt;
            if (wave.billboard) wave.mesh.quaternion.copy(camera.quaternion);
            wave.material.uniforms.uAge.value = t;
        }
    }

    clear(): void {
        for (const wave of this.waves) wave.mesh.visible = false;
    }
}
