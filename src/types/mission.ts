// Mission type definitions

import type { RunStats } from '../game/sim';

export type MissionCategory = 'beginner' | 'intermediate' | 'advanced';

export interface MissionProgress {
    value: number;
    target: number;
    unit: string;
}

export interface Mission {
    id: string;
    title: string;
    description: string;
    category: MissionCategory;
    /** Credits paid once, on completion */
    reward: number;
    /** How far the current flight has come */
    progress: (stats: RunStats) => MissionProgress;
    completed: (stats: RunStats) => boolean;
}
