// Hangar upgrades. Categories follow REWARD_SYSTEM_DESIGN.md (4-A performance upgrades, 1-C navigation).

import { ENGINE, HULL, ITEMS } from './tuning';

export type UpgradeId = 'engine' | 'tank' | 'handling' | 'hull' | 'gyro' | 'assist' | 'magnet';

export type UpgradeLevels = Record<UpgradeId, number>;

export interface UpgradeDef {
    id: UpgradeId;
    name: string;
    description: string;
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
        id: 'engine', name: 'イオンエンジン', description: '加速とブーストが強くなる',
        costs: [200, 450, 800, 1300, 2000],
        value: (l) => `推力 ${Math.round((at('engine', l).thrust / ENGINE.thrust) * 100)}%`,
    },
    {
        id: 'tank', name: '拡張タンク', description: '積める燃料が増える',
        costs: [200, 450, 800, 1300, 2000],
        value: (l) => `容量 ${Math.round(at('tank', l).fuelMax)}%`,
    },
    {
        id: 'handling', name: '姿勢制御', description: '左右に曲がりやすくなる',
        costs: [150, 350, 650, 1100, 1700],
        value: (l) => `旋回 ${Math.round((at('handling', l).turnRate / ENGINE.turnRate) * 100)}%`,
    },
    {
        id: 'assist', name: '重力アンプ', description: 'スイングバイの加速が伸びる',
        costs: [250, 500, 900, 1500, 2300],
        value: (l) => `増幅 ${Math.round(at('assist', l).assist * 100)}%`,
    },
    {
        id: 'hull', name: 'シールド', description: '衝突に耐えられる回数が増える',
        costs: [400, 1000, 2200],
        value: (l) => `${at('hull', l).shield}回まで`,
    },
    {
        id: 'gyro', name: '高精度ジャイロ', description: '予測軌道をより先まで表示する',
        costs: [200, 600, 1400],
        value: (l) => `${at('gyro', l).predictSeconds}秒先`,
    },
    {
        id: 'magnet', name: 'トラクター', description: 'エネルギーを遠くから引き寄せる',
        costs: [200, 600, 1400],
        value: (l) => `範囲 ${Math.round((at('magnet', l).magnet / ITEMS.collectRadius) * 10) / 10}倍`,
    },
];

export const UPGRADE_BY_ID = Object.fromEntries(UPGRADES.map((u) => [u.id, u])) as Record<UpgradeId, UpgradeDef>;

/** Price of the next level, or null when maxed out. */
export function nextCost(id: UpgradeId, level: number): number | null {
    return UPGRADE_BY_ID[id].costs[level] ?? null;
}
