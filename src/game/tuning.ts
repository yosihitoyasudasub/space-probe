// Every number that shapes how the game feels, in one place.
// Speeds are scene units/s (x1.43 = km/s), distances are scene units (100 = 1 AU).

export const ENGINE = {
    /** Main thrust (units/s^2) and what it burns (% of a base tank per second) */
    thrust: 3,
    thrustFuel: 3.2,
    boost: 10,
    boostFuel: 11,
    brake: 6,
    brakeFuel: 2,
    /** Steering turns the velocity vector at a constant rate, so it feels the same at any speed */
    turnRate: 0.55,
    turnFuel: 0.8,
    /** Thrust fades as the probe gets faster: factor = 1 / (1 + (v / fadeSpeed)^2) */
    fadeSpeed: 72,
    /** The brake never takes the probe below this speed */
    minSpeed: 3,
    /** Reactor trickle charge when nearly empty and coasting, so nobody is ever stuck */
    trickleBelow: 14,
    trickleRate: 1.4,
} as const;

/** The tour starts on a parking orbit around Earth. */
export const LAUNCH = {
    /** Parking orbit radius in Earth radii, and seconds from countdown to ignition */
    altitude: 1.9,
    countdown: 3.4,
    /** Where on the parking orbit the engine fires, relative to "directly away from the Sun" (radians) */
    angle: -0.65,
    /**
     * Speed left over after climbing out of Earth's gravity. Below about 11 the Sun bends the path back
     * into Earth for a player who does not touch the controls.
     */
    excess: 12,
} as const;

export const SLINGSHOT = {
    /** Closest approach in planet radii needed for each rating */
    perfect: 1.9,
    great: 2.8,
    good: 4.2,
    /** Extra push at release (units/s). Small numbers go far: deep in a gravity well they multiply. */
    kick: { good: 0.8, great: 1.6, perfect: 2.6 },
    fuel: { good: 8, great: 16, perfect: 30 },
    points: { good: 800, great: 2000, perfect: 5000 },
    /** Points for flying the same planet again in one run */
    repeat: [1, 0.5, 0.25, 0.1],
    /** The kick shrinks at high speed so late planets do not turn into cannons */
    kickFadeSpeed: 120,
} as const;

export const SIGNAL = {
    /** Seconds of radio contact at launch, and the most that can be stored */
    start: 60,
    max: 90,
    /** Seconds gained on the first visit to each planet, and for any later slingshot */
    planet: 30,
    slingshot: 5,
    gate: 1.5,
    lowAt: 15,
} as const;

export const SCORE = {
    orb: 50,
    goldOrb: 200,
    gate: 250,
    nearMiss: 200,
    smash: 150,
    discovery: 2000,
    orbitLap: 1500,
    sunDive: 3000,
    /** Bonus for the first time a run passes each of these speeds (km/s). Ignition alone gives about 61. */
    speedMarks: [80, 100, 125, 150, 175, 200, 250],
    speedMark: 500,
    /** At the finish line */
    finish: 20000,
    perSignalSecond: 100,
    perFuelPercent: 50,
    perShield: 1500,
} as const;

export const COMBO = {
    /** Chain length needed for each multiplier: x1, x2, ... x8 */
    levels: [0, 8, 20, 36, 56, 80, 110, 145],
    window: 7,
    /** After the window closes the multiplier drops one level at a time */
    decay: 2.5,
    chain: { orb: 1, gate: 3, nearMiss: 2, smash: 2, slingshot: { good: 6, great: 10, perfect: 16 } },
} as const;

export const HULL = {
    shield: 3,
    invulnerable: 1.6,
    /** Fraction of speed kept after hitting a rock, and after skipping off a planet */
    rockKeepsSpeed: 0.8,
    bounce: 0.65,
    probeRadius: 1.2,
    nearMissMargin: 3.5,
} as const;

export const HEAT = {
    /** Distance from the Sun (centre) where the hull starts to heat up */
    from: 48,
    /** Seconds to overheat when skimming the surface */
    fastest: 2.2,
    coolPerSecond: 0.3,
} as const;

export const SUN_DIVE = {
    /** Closest approach to the Sun's centre for each rating (its radius is 14) */
    perfect: 22,
    great: 30,
    good: 40,
    /** Leaving this circle completes the dive */
    exit: 52,
} as const;

export const ITEMS = {
    orbFuel: 1.5,
    goldFuel: 4,
    gateFuel: 5,
    gateKick: 1.5,
    gateRadius: 10,
    collectRadius: 3.5,
    maxOrbs: 120,
    maxGates: 8,
    maxRocks: 72,
} as const;

export const BELT = {
    inner: 215,
    outer: 335,
    /** Rocks in the flight plane. Everything else in the belt is scenery. */
    count: 240,
    minRadius: 1.0,
    maxRadius: 2.8,
} as const;
