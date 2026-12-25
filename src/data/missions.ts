// Mission definitions. Every mission is judged on a single flight in GRAND TOUR mode and pays once.

import { GIANTS, PLANETS, PlanetName } from '../game/planets';
import type { RunStats } from '../game/sim';
import type { Mission, MissionCategory } from '../types/mission';

const REWARDS: Record<MissionCategory, number> = { beginner: 100, intermediate: 300, advanced: 600 };

/** Mission that is done as soon as a number reaches its target. */
function reach(
    category: MissionCategory,
    id: string,
    title: string,
    description: string,
    target: number,
    unit: string,
    value: (stats: RunStats) => number,
    reward = REWARDS[category],
): Mission {
    return {
        id, title, description, category, reward,
        progress: (stats) => ({ value: Math.min(value(stats), target), target, unit }),
        completed: (stats) => value(stats) >= target,
    };
}

const visited = (stats: RunStats, planets: readonly PlanetName[]): number =>
    planets.filter((p) => stats.visited.includes(p)).length;

export const ALL_MISSIONS: readonly Mission[] = [
    // ------------------------------------------------------------ beginner
    reach('beginner', 'reach-mars-orbit', '旅のはじまり', '1.5 AU(火星の軌道)に到達する', 1.5, 'AU', (s) => s.maxDistance),
    reach('beginner', 'slingshot-1', 'はじめてのスイングバイ', '惑星をかすめて加速する', 1, '回', (s) => s.slingshots),
    reach('beginner', 'orbs-30', 'エネルギー回収', 'エネルギーを30個集める', 30, '個', (s) => s.orbs),
    reach('beginner', 'gates-5', 'ゲートランナー', 'ゲートを5つ通過する', 5, '個', (s) => s.gates),
    reach('beginner', 'combo-3', 'つながる軌道', 'コンボを×3にする', 3, '倍', (s) => s.bestMultiplier),
    reach('beginner', 'speed-80', '高速飛行', '80 km/sに達する', 80, 'km/s', (s) => s.topSpeed),

    // ------------------------------------------------------------ intermediate
    reach('intermediate', 'reach-5au', '5 AU到達', '木星の軌道に到達する', 5, 'AU', (s) => s.maxDistance),
    {
        id: 'fuel-efficient', title: '燃料節約', description: '燃料を50%以上残して5 AUに到達する',
        category: 'intermediate', reward: REWARDS.intermediate,
        progress: (s) => ({ value: Math.min(s.maxDistance, 5), target: 5, unit: 'AU' }),
        completed: (s) => s.distanceFromSun >= 5 && s.fuel >= 50,
    },
    reach('intermediate', 'slingshot-3', 'スイングバイマスター', '1回の飛行で3回スイングバイする', 3, '回', (s) => s.slingshots),
    reach('intermediate', 'perfect-1', '紙一重', 'PERFECTのスイングバイを決める', 1, '回', (s) => s.ratings.perfect),
    reach('intermediate', 'near-miss-5', '命知らず', '小惑星と5回すれすれですれ違う', 5, '回', (s) => s.nearMisses),
    reach('intermediate', 'orbit-jupiter', '木星軌道投入', '木星のまわりを1周する', 1, '周', (s) => (s.lapped.includes('Jupiter') ? 1 : 0)),
    reach('intermediate', 'speed-120', '太陽系最速へ', '120 km/sに達する', 120, 'km/s', (s) => s.topSpeed),
    reach('intermediate', 'jupiter-saturn', 'パイオニア航路', '木星と土星の両方を訪れる', 2, '惑星', (s) => visited(s, ['Jupiter', 'Saturn'])),

    // ------------------------------------------------------------ advanced
    reach('advanced', 'interstellar', '星間空間へ', '太陽圏の境界を越える', 36, 'AU', (s) => s.maxDistance),
    reach('advanced', 'sun-dive', '太陽ダイブ', '太陽をかすめて生還する', 1, '回', (s) => s.sunDives),
    reach('advanced', 'combo-8', '途切れない線', 'コンボを最大の×8にする', 8, '倍', (s) => s.bestMultiplier),
    reach('advanced', 'speed-200', '光を追う者', '200 km/sに達する', 200, 'km/s', (s) => s.topSpeed),
    reach('advanced', 'perfect-5', '重力の名手', '1回の飛行でPERFECTを5回決める', 5, '回', (s) => s.ratings.perfect, 800),
    reach('advanced', 'grand-tour', 'グランドツアー', '木星・土星・天王星・海王星をすべて訪れる', GIANTS.length, '惑星', (s) => visited(s, GIANTS), 1000),
    {
        id: 'untouched', title: '無傷の旅人', description: '一度も被弾せずに太陽圏の境界を越える',
        category: 'advanced', reward: 1000,
        progress: (s) => ({ value: s.hits === 0 ? Math.min(s.maxDistance, 36) : 0, target: 36, unit: 'AU' }),
        completed: (s) => s.finished && s.hits === 0,
    },
    reach('advanced', 'all-planets', '8惑星制覇', '1回の飛行で太陽系の全惑星を訪れる', PLANETS.length, '惑星', (s) => s.visited.length, 1500),
];

export const MISSION_CATEGORIES: readonly { id: MissionCategory; label: string }[] = [
    { id: 'beginner', label: '初級' },
    { id: 'intermediate', label: '中級' },
    { id: 'advanced', label: '上級' },
];

export function getMissionById(id: string): Mission | undefined {
    return ALL_MISSIONS.find((mission) => mission.id === id);
}

/** Missions the current flight has just finished. */
export function newlyCompleted(stats: RunStats, done: readonly string[]): Mission[] {
    return ALL_MISSIONS.filter((mission) => !done.includes(mission.id) && mission.completed(stats));
}

/** The next goal to show during a flight: the first open one, easiest category first. */
export function nextMission(done: readonly string[]): Mission | null {
    return ALL_MISSIONS.find((mission) => !done.includes(mission.id)) ?? null;
}
