// Mission type definitions

import type { RunStats } from '../game/sim';
import type { Text } from '../lib/i18n';

export type MissionCategory = 'beginner' | 'intermediate' | 'advanced';

export interface Mission {
    id: string;
    title: Text;
    description: Text;
    category: MissionCategory;
    /** Credits paid once, on completion */
    reward: number;
    completed: (stats: RunStats) => boolean;
}
