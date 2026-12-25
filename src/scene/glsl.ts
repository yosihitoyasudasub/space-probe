// Shader snippets shared by the scene modules.

/**
 * `falloff(x, p)` is pow(1 - x, p) that can never return NaN.
 *
 * pow() of a negative number is NaN, and bloom smears one NaN pixel over the whole screen until it is
 * black. The base does go negative in practice: interpolated values overshoot a little at multisampled
 * edges, and the dot product of two unit vectors can exceed 1 by a rounding error.
 */
export const FALLOFF = /* glsl */ `
float falloff(float x, float power) { return pow(clamp(1.0 - x, 0.0, 1.0), power); }
`;

export const NOISE = /* glsl */ `
float hash13(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
}
float noise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), f.x), mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), f.x), f.y),
        mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), f.x), mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), f.x), f.y),
        f.z);
}
`;

export const fbm = (octaves: number): string => /* glsl */ `
float fbm(vec3 p) {
    float sum = 0.0;
    float amp = 0.5;
    for (int i = 0; i < ${octaves}; i++) {
        sum += amp * noise3(p);
        p = p * 2.03 + 17.1;
        amp *= 0.5;
    }
    return sum;
}
`;
