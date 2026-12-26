// What survives a page reload: credits, upgrades, missions, records, settings and the ghost of the
// best run. Stored data may be old, damaged or edited by hand, so every field is checked on load.

import { PHYSICS_SCALE } from '../lib/constants';
import type { LanguageSetting } from '../lib/i18n';
import { clamp } from '../lib/rng';
import { NO_UPGRADES, UPGRADES, UpgradeId, UpgradeLevels, nextCost } from './upgrades';

const KEY = 'orbital-lines/progress';
const GHOST_KEY = 'orbital-lines/ghost';
const VERSION = 1;

export type ViewSetting = 'probe' | 'cockpit' | 'top' | 'free';

export interface Settings {
    language: LanguageSetting;
    model: string;
    view: ViewSetting;
    showCourse: boolean;
    showOrbits: boolean;
    showGravity: boolean;
    showGrid: boolean;
    showGhost: boolean;
    /** Camera shake, flashes and slow motion */
    effects: boolean;
    music: boolean;
    musicVolume: number;
    musicTrack: string;
    sound: boolean;
    soundVolume: number;
    /** Free flight only */
    launchSpeed: number;
    gravityG: number;
    starMass: number;
}

export interface Records {
    runs: number;
    score: number;
    /** Fastest escape from the heliosphere in seconds */
    fastest: number | null;
    topSpeed: number;
    maxDistance: number;
    totalDistance: number;
}

export interface Progress {
    credits: number;
    upgrades: UpgradeLevels;
    missions: string[];
    records: Records;
    settings: Settings;
    /** The how-to screen has been read */
    briefed: boolean;
}

/** The best run so far, flown again beside the player. */
export interface Ghost {
    score: number;
    /** x, z pairs, one every GHOST_INTERVAL seconds */
    path: number[];
    /** Score at each full second */
    scores: number[];
}

export const GHOST_INTERVAL = 0.1;

export const PHYSICS_RANGE = {
    launchSpeed: { min: 0.95, max: 1.5, step: 0.01 },
    gravityG: { min: 0.01, max: 1, step: 0.001 },
    starMass: { min: 50000, max: 500000, step: 1000 },
} as const;

export const DEFAULT_SETTINGS: Readonly<Settings> = {
    language: 'auto',
    model: 'pathfinder',
    view: 'probe',
    showCourse: true,
    showOrbits: true,
    showGravity: true,
    showGrid: false,
    showGhost: true,
    effects: true,
    music: true,
    musicVolume: 0.35,
    musicTrack: '/audio/bgm/Cinematic.mp3',
    sound: true,
    soundVolume: 0.7,
    launchSpeed: 1,
    gravityG: PHYSICS_SCALE.G,
    starMass: PHYSICS_SCALE.SUN_MASS,
};

export function newProgress(): Progress {
    return {
        credits: 0,
        upgrades: { ...NO_UPGRADES },
        missions: [],
        records: { runs: 0, score: 0, fastest: null, topSpeed: 0, maxDistance: 0, totalDistance: 0 },
        settings: { ...DEFAULT_SETTINGS },
        briefed: false,
    };
}

type Raw = Record<string, unknown>;

const asObject = (v: unknown): Raw => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Raw) : {});
const asNumber = (v: unknown, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER): number =>
    typeof v === 'number' && Number.isFinite(v) ? clamp(v, min, max) : fallback;

/** Copy every setting that has the right type and drop the rest. */
function readSettings(raw: Raw): Settings {
    const out: Settings = { ...DEFAULT_SETTINGS };
    for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
        if (typeof raw[key] === typeof DEFAULT_SETTINGS[key]) (out as unknown as Raw)[key] = raw[key];
    }
    if (!['auto', 'ja', 'en'].includes(out.language)) out.language = DEFAULT_SETTINGS.language;
    // This ship is no longer part of the game
    if (out.model === 'lego_scooter') out.model = DEFAULT_SETTINGS.model;
    if (!['probe', 'cockpit', 'top', 'free'].includes(out.view)) out.view = DEFAULT_SETTINGS.view;
    out.musicVolume = asNumber(out.musicVolume, DEFAULT_SETTINGS.musicVolume, 0, 1);
    out.soundVolume = asNumber(out.soundVolume, DEFAULT_SETTINGS.soundVolume, 0, 1);
    for (const key of Object.keys(PHYSICS_RANGE) as (keyof typeof PHYSICS_RANGE)[]) {
        out[key] = asNumber(out[key], DEFAULT_SETTINGS[key], PHYSICS_RANGE[key].min, PHYSICS_RANGE[key].max);
    }
    return out;
}

export function parseProgress(json: string | null): Progress {
    const fresh = newProgress();
    if (!json) return fresh;
    let raw: Raw;
    try {
        raw = asObject(JSON.parse(json));
    } catch {
        return fresh;
    }
    if (raw.version !== VERSION) return fresh;
    const upgrades = asObject(raw.upgrades);
    const records = asObject(raw.records);
    for (const { id, costs } of UPGRADES) {
        fresh.upgrades[id] = Math.floor(asNumber(upgrades[id], 0, 0, costs.length));
    }
    return {
        credits: Math.floor(asNumber(raw.credits, 0)),
        upgrades: fresh.upgrades,
        missions: Array.isArray(raw.missions) ? raw.missions.filter((m): m is string => typeof m === 'string') : [],
        records: {
            runs: Math.floor(asNumber(records.runs, 0)),
            score: Math.floor(asNumber(records.score, 0)),
            fastest: typeof records.fastest === 'number' ? asNumber(records.fastest, 0) || null : null,
            topSpeed: asNumber(records.topSpeed, 0),
            maxDistance: asNumber(records.maxDistance, 0),
            totalDistance: asNumber(records.totalDistance, 0),
        },
        settings: readSettings(asObject(raw.settings)),
        briefed: raw.briefed === true,
    };
}

export function parseGhost(json: string | null): Ghost | null {
    if (!json) return null;
    try {
        const raw = asObject(JSON.parse(json));
        const numbers = (v: unknown): number[] | null =>
            Array.isArray(v) && v.length > 1 && v.length < 20000 && v.every((n) => typeof n === 'number' && Number.isFinite(n)) ? v : null;
        const path = numbers(raw.path);
        const scores = numbers(raw.scores);
        return path && scores ? { score: asNumber(raw.score, 0), path, scores } : null;
    } catch {
        return null;
    }
}

/** localStorage throws in private windows and when full; the game must go on without it. */
function attempt<T>(action: () => T, fallback: T): T {
    try {
        return action();
    } catch {
        return fallback;
    }
}

export const loadProgress = (): Progress => parseProgress(attempt(() => localStorage.getItem(KEY), null));
export const loadGhost = (): Ghost | null => parseGhost(attempt(() => localStorage.getItem(GHOST_KEY), null));

export function saveProgress(progress: Progress): void {
    attempt(() => localStorage.setItem(KEY, JSON.stringify({ version: VERSION, ...progress })), undefined);
}

export function saveGhost(ghost: Ghost): void {
    const path = ghost.path.map((v) => Math.round(v * 10) / 10);
    attempt(() => localStorage.setItem(GHOST_KEY, JSON.stringify({ ...ghost, path })), undefined);
}

/** @returns the new progress, or null if it is maxed out or too expensive */
export function buyUpgrade(progress: Progress, id: UpgradeId): Progress | null {
    const cost = nextCost(id, progress.upgrades[id]);
    if (cost === null || cost > progress.credits) return null;
    return {
        ...progress,
        credits: progress.credits - cost,
        upgrades: { ...progress.upgrades, [id]: progress.upgrades[id] + 1 },
    };
}
