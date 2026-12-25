// What the engine tells the user interface.

import type { GhostDelta } from './engine';
import type { EndReason, GameMode, RunStats } from '../game/sim';
import type { Rank } from '../game/scoring';
import type { Forecast } from '../scene/guide';
import type { CameraView } from '../scene/cameraRig';
import type { Mission } from '../types/mission';
import { createStore } from '../lib/store';

export type Tone = 'ivory' | 'ion' | 'gold' | 'perfect' | 'flare';

export interface Banner {
    key: number;
    title: string;
    sub: string;
    points: string;
    tone: Tone;
    big: boolean;
}

export interface Toast {
    key: number;
    title: string;
    reward: number;
}

export interface ScoreLine {
    label: string;
    value: string;
}

export interface RunResult {
    key: number;
    mode: GameMode;
    reason: EndReason;
    stats: RunStats;
    /** x, z, speed triplets */
    track: readonly number[];
    rank: Rank;
    rankTitle: string;
    /** Score needed for the next rank, or null at the top */
    nextRank: { rank: Rank; missing: number } | null;
    credits: number;
    missions: Mission[];
    records: { score: boolean; fastest: boolean; topSpeed: boolean; maxDistance: boolean };
    previousBest: number;
}

export interface FlightHud {
    mode: GameMode;
    active: boolean;
    paused: boolean;
    /** 3, 2, 1 before ignition, then 0 */
    countdown: number;
    /** km/s */
    speed: number;
    sunDistance: number;
    fuel: number;
    signal: number;
    shield: number;
    shieldMax: number;
    /** 0..1 */
    heat: number;
    score: number;
    ghostDelta: GhostDelta;
    multiplier: number;
    chain: number;
    chainTime: number;
    /** Name of the planet that distance, eta and forecast are about */
    target: string;
    /** It is the one being passed right now, not the one to aim for next */
    passing: boolean;
    targetDistance: number;
    /** Seconds to the closest approach, or null when the course misses */
    eta: number | null;
    forecast: Forecast;
    view: CameraView;
    warp: number;
    banner: Banner | null;
    radio: { key: number; text: string } | null;
    toasts: readonly Toast[];
    hint: string | null;
    result: RunResult | null;
}

export const flightHud = createStore<FlightHud>({
    mode: 'tour', active: false, paused: false, countdown: 0, speed: 0, sunDistance: 1, fuel: 100, signal: 60, shield: 3,
    shieldMax: 3, heat: 0, score: 0, ghostDelta: null, multiplier: 1, chain: 0, chainTime: 0, target: '火星', passing: false, targetDistance: 0,
    eta: null, forecast: null, view: 'probe', warp: 1, banner: null, radio: null, toasts: [], hint: null, result: null,
});
