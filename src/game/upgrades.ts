// Hangar upgrades. Categories follow REWARD_SYSTEM_DESIGN.md (4-A performance upgrades, 1-C navigation).

import { Text, tr } from '../lib/i18n';
import { ENGINE, HULL, ITEMS } from './tuning';

export type UpgradeId = 'engine' | 'tank' | 'handling' | 'hull' | 'gyro' | 'assist' | 'magnet';

export type UpgradeLevels = Record<UpgradeId, number>;

export interface UpgradeDef {
    id: UpgradeId;
    name: Text;
    description: Text;
    /** costs[i] buys level i + 1 */
    costs: readonly number[];
    /** Short text for the value at a level */
    value: (level: number) => string;
}

export interface ShipStats {
    thrust: number;
    boost: number;
    fuelMax: number;
    turnRate: number;
    shield: number;
    /** Length of the predicted trajectory in seconds */
    predictSeconds: number;
    /** Multiplier for the push at the end of a slingshot */
    assist: number;
    magnet: number;
}

const PREDICT_SECONDS = [8, 12, 18, 28] as const;
const MAGNET = [7, 10, 13.5, 18] as const;

export const NO_UPGRADES: Readonly<UpgradeLevels> = {
    engine: 0, tank: 0, handling: 0, hull: 0, gyro: 0, assist: 0, magnet: 0,
};

export function getShipStats(levels: UpgradeLevels): ShipStats {
    return {
        thrust: ENGINE.thrust * (1 + 0.12 * levels.engine),
        boost: ENGINE.boost * (1 + 0.12 * levels.engine),
        fuelMax: 100 * (1 + 0.15 * levels.tank),
        turnRate: ENGINE.turnRate * (1 + 0.1 * levels.handling),
        shield: HULL.shield + levels.hull,
        predictSeconds: PREDICT_SECONDS[levels.gyro],
        assist: 1 + 0.2 * levels.assist,
        magnet: MAGNET[levels.magnet],
    };
}

const at = (id: UpgradeId, level: number): ShipStats => getShipStats({ ...NO_UPGRADES, [id]: level });

export const UPGRADES: readonly UpgradeDef[] = [
    {
        id: 'engine', name: ['イオンエンジン', 'Ion engine'], description: ['加速とブーストが強くなる', 'Stronger thrust and boost'],
        costs: [200, 450, 800, 1300, 2000],
        value: (l) => `${tr('推力', 'Thrust')} ${Math.round((at('engine', l).thrust / ENGINE.thrust) * 100)}%`,
    },
    {
        id: 'tank', name: ['拡張タンク', 'Bigger tank'], description: ['積める燃料が増える', 'Carries more fuel'],
        costs: [200, 450, 800, 1300, 2000],
        value: (l) => `${tr('容量', 'Capacity')} ${Math.round(at('tank', l).fuelMax)}%`,
    },
    {
        id: 'handling', name: ['姿勢制御', 'Attitude control'], description: ['左右に曲がりやすくなる', 'Turns more sharply'],
        costs: [150, 350, 650, 1100, 1700],
        value: (l) => `${tr('旋回', 'Turning')} ${Math.round((at('handling', l).turnRate / ENGINE.turnRate) * 100)}%`,
    },
    {
        id: 'assist', name: ['重力アンプ', 'Gravity amp'], description: ['スイングバイの加速が伸びる', 'More speed from slingshots'],
        costs: [250, 500, 900, 1500, 2300],
        value: (l) => `${tr('増幅', 'Gain')} ${Math.round(at('assist', l).assist * 100)}%`,
    },
    {
        id: 'hull', name: ['シールド', 'Shield'], description: ['衝突に耐えられる回数が増える', 'Survives more collisions'],
        costs: [400, 1000, 2200],
        value: (l) => tr(`${at('hull', l).shield}回まで`, `${at('hull', l).shield} hits`),
    },
    {
        id: 'gyro', name: ['高精度ジャイロ', 'Precision gyro'], description: ['予測軌道をより先まで表示する', 'Shows your course further ahead'],
        costs: [200, 600, 1400],
        value: (l) => tr(`${at('gyro', l).predictSeconds}秒先`, `${at('gyro', l).predictSeconds} s ahead`),
    },
    {
        id: 'magnet', name: ['トラクター', 'Tractor beam'], description: ['エネルギーを遠くから引き寄せる', 'Pulls in energy from further away'],
        costs: [200, 600, 1400],
        value: (l) => `${tr('範囲', 'Range')} ${Math.round((at('magnet', l).magnet / ITEMS.collectRadius) * 10) / 10}${tr('倍', '×')}`,
    },
];

export const UPGRADE_BY_ID = Object.fromEntries(UPGRADES.map((u) => [u.id, u])) as Record<UpgradeId, UpgradeDef>;

/** Price of the next level, or null when maxed out. */
export function nextCost(id: UpgradeId, level: number): number | null {
    return UPGRADE_BY_ID[id].costs[level] ?? null;
}
