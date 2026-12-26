// Planet data: orbit, look, and the game-tuned gravity well used for slingshots.

import { Text, tr } from '../lib/i18n';

export type PlanetName =
    | 'Mercury' | 'Venus' | 'Earth' | 'Mars'
    | 'Jupiter' | 'Saturn' | 'Uranus' | 'Neptune';

export interface PlanetDef {
    id: PlanetName;
    nameJa: string;
    /** Orbit radius in AU */
    rAU: number;
    /** Visual and collision radius in scene units (NOT to scale) */
    radius: number;
    /** Mass in Earth masses. This is what the N-body simulation uses. */
    mass: number;
    /** Starting angle on the orbit in radians. Chosen so a prograde launch can chain the planets. */
    phase: number;
    /** Axial tilt in degrees */
    tiltDeg: number;
    /** Spin in radians per second (negative = retrograde) */
    spin: number;
    color: number;
    /** Rim glow of the atmosphere. null = no atmosphere worth drawing. */
    atmosphere: number | null;
    /**
     * Extra pull that acts on the probe only.
     *
     * With realistic masses and these deliberately oversized planets, a fly-by bends the path by
     * less than 2 degrees, so a slingshot is impossible to see or use. This adds a central force
     *     a(r) = pull * (1/r^2 - 1/reach^2)   for r < reach
     * It is conservative, so in the planet's own frame the probe leaves as fast as it arrived and
     * every km/s gained really comes from the planet's motion, exactly like a real gravity assist.
     */
    pull: number;
    /** Distance at which that extra pull fades to zero, in planet radii */
    reach: number;
    /** One-line fact shown on the first visit */
    fact: Text;
}

export const PLANETS: readonly PlanetDef[] = [
    {
        id: 'Mercury', nameJa: '水星', rAU: 0.39, radius: 3, mass: 0.055, phase: 0.6, tiltDeg: 0.034, spin: 0.6,
        color: 0xb8aea2, atmosphere: null, pull: 4200, reach: 6,
        fact: ['昼は約430℃、夜は約−180℃。太陽系で最も温度差の激しい惑星。', 'About 430 °C by day, −180 °C by night: the widest swing of any planet.'],
    },
    {
        id: 'Venus', nameJa: '金星', rAU: 0.72, radius: 5, mass: 0.815, phase: 5.2, tiltDeg: 177.4, spin: -0.36,
        color: 0xf2d5a0, atmosphere: 0xffd9a0, pull: 4600, reach: 6,
        fact: ['厚い二酸化炭素の大気に覆われ、表面は約465℃。太陽系で最も熱い惑星。', 'Thick carbon dioxide air keeps the surface near 465 °C. The hottest planet.'],
    },
    {
        id: 'Earth', nameJa: '地球', rAU: 1.0, radius: 5.5, mass: 1.0, phase: -0.45, tiltDeg: 23.5, spin: 1.2,
        color: 0x5fa0ff, atmosphere: 0x6fb4ff, pull: 4200, reach: 6,
        fact: ['生命が見つかっている、いまのところ唯一の星。', 'The only world where life has been found, so far.'],
    },
    {
        id: 'Mars', nameJa: '火星', rAU: 1.52, radius: 4, mass: 0.107, phase: 1.6, tiltDeg: 25.2, spin: 1.2,
        color: 0xff7f50, atmosphere: 0xff9a70, pull: 5600, reach: 7,
        fact: ['太陽系最大の火山オリンポス山は高さ約22km。エベレストの約2.5倍。', 'Olympus Mons, the tallest volcano, rises about 22 km: 2.5 Everests.'],
    },
    {
        id: 'Jupiter', nameJa: '木星', rAU: 5.2, radius: 14, mass: 317.8, phase: 2.2, tiltDeg: 3.1, spin: 2.4,
        color: 0xf0c08a, atmosphere: 0xffd2a0, pull: 24000, reach: 6,
        fact: ['大赤斑は、地球がまるごと入ってしまう大きさの嵐。', 'The Great Red Spot is a storm big enough to swallow the Earth.'],
    },
    {
        id: 'Saturn', nameJa: '土星', rAU: 9.58, radius: 12, mass: 95.16, phase: 3.0, tiltDeg: 26.7, spin: 2.16,
        color: 0xf3dc9c, atmosphere: 0xffeebb, pull: 30000, reach: 6,
        fact: ['環の幅は数十万km。でも厚さは、多くの場所でわずか10mほど。', 'The rings span hundreds of thousands of km, yet are mostly about 10 m thick.'],
    },
    {
        id: 'Uranus', nameJa: '天王星', rAU: 19.2, radius: 9, mass: 14.5, phase: 4.0, tiltDeg: 97.8, spin: 1.44,
        color: 0x9fe6ea, atmosphere: 0xb0f4ff, pull: 32000, reach: 7,
        fact: ['自転軸が約98°傾き、ほぼ横倒しのまま太陽を回っている。', 'Tilted by about 98°, it circles the Sun lying on its side.'],
    },
    {
        id: 'Neptune', nameJa: '海王星', rAU: 30.05, radius: 9, mass: 17.1, phase: 5.0, tiltDeg: 28.3, spin: 1.56,
        color: 0x5b8cff, atmosphere: 0x7fa8ff, pull: 36000, reach: 7,
        fact: ['時速2,000kmを超える風が吹き荒れる、太陽系で最も風の強い惑星。', 'The windiest planet, with gusts above 2,000 km/h.'],
    },
];

export const PLANET_BY_ID: Readonly<Record<PlanetName, PlanetDef>> =
    Object.fromEntries(PLANETS.map((p) => [p.id, p])) as Record<PlanetName, PlanetDef>;

export const planetName = (planet: PlanetDef): string => tr(planet.nameJa, planet.id);

/** Voyager 2's route. Visiting these four in one flight is the "Grand Tour". */
export const GIANTS: readonly PlanetName[] = ['Jupiter', 'Saturn', 'Uranus', 'Neptune'];
