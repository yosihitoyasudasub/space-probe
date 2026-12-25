// Shared constants. This file must stay free of three.js / DOM imports so that the
// game rules (src/game) can be unit-tested and simulated in plain Node.

// ====================================================================
// Physics scale
// ====================================================================
// - Mass:     Earth mass = 1.0, Sun mass = 333,000 (realistic ratio)
// - Distance: 1 AU = 100 scene units
// - Time:     1 real second ~ 11.6 simulated days (an Earth year takes ~30 s)

export const PHYSICS_SCALE = {
    EARTH_MASS: 1.0,
    SUN_MASS: 333000,
    AU: 100,
    TIME_SCALE: 1e6,
    // Gravity constant for this unit system (gives a ~30 s Earth year)
    G: 0.133,
    // Scene units/s -> km/s. Earth orbits at ~21 units/s here and 30 km/s in reality.
    VELOCITY_TO_KM_PER_SEC: 1.43,
} as const;

/** Fixed physics step (seconds). Prediction uses the same step, so the predicted line is exact. */
export const FIXED_DT = 1 / 60;

/** Smooths 1/r^2 at tiny distances so the integrator never divides by zero. */
export const GRAVITY_SOFTENING = 0.1;

// ====================================================================
// Bodies
// ====================================================================

export const SUN_RADIUS = 14;           // Visual and collision radius (scene units, not to scale)
export const PROBE_START_RADIUS_AU = 1.0;
export const HELIOPAUSE_AU = 36;        // Finish line of the Grand Tour (the real one is ~120 AU)

// ====================================================================
// Rendering
// ====================================================================

export const CAMERA = {
    FOV: 60,
    NEAR: 0.5,
    FAR: 40000,
    MAX_PIXEL_RATIO: 2,
    INITIAL_FREE_POSITION: { x: 0, y: 400, z: 900 },
} as const;

export const FLAT_GRID = { SIZE: 7000, DIVISIONS: 280, COLOR_CENTER: 0x444444, COLOR_GRID: 0x222222 } as const;

export const GRAVITY_GRID = {
    SIZE: 7000,
    DIVISIONS: 200,
    OPACITY: 0.05,
    DEPTH_SCALE: 50,
    UPDATE_INTERVAL_MS: 100,
} as const;

/** Colours shared by the 3D scene and the 2D canvases. The CSS tokens in globals.css mirror these. */
export const PALETTE = {
    ivory: 0xf4eddc,
    gold: 0xf0b64e,
    ion: 0x9fdcff,
    flare: 0xff5b38,
} as const;
