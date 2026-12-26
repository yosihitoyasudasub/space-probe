// Mission definitions. Every mission is judged on a single flight in GRAND TOUR mode and pays once.

import { GIANTS, PLANETS, PlanetName } from '../game/planets';
import type { RunStats } from '../game/sim';
import type { Text } from '../lib/i18n';
import type { Mission, MissionCategory } from '../types/mission';

const REWARDS: Record<MissionCategory, number> = { beginner: 100, intermediate: 300, advanced: 600 };

/** Mission that is done as soon as a number reaches its target. */
function reach(
    category: MissionCategory,
    id: string,
    title: Text,
    description: Text,
    target: number,
    value: (stats: RunStats) => number,
    reward = REWARDS[category],
): Mission {
    return {
        id, title, description, category, reward,
        completed: (stats) => value(stats) >= target,
    };
}

const visited = (stats: RunStats, planets: readonly PlanetName[]): number =>
    planets.filter((p) => stats.visited.includes(p)).length;

export const ALL_MISSIONS: readonly Mission[] = [
    // ------------------------------------------------------------ beginner
    reach('beginner', 'reach-mars-orbit', ['旅のはじまり', 'First Steps'], ['1.5 AU(火星の軌道)に到達する', 'Reach 1.5 AU, the orbit of Mars'], 1.5, (s) => s.maxDistance),
    reach('beginner', 'slingshot-1', ['はじめてのスイングバイ', 'First Slingshot'], ['惑星をかすめて加速する', 'Skim a planet to gain speed'], 1, (s) => s.slingshots),
    reach('beginner', 'orbs-30', ['エネルギー回収', 'Energy Collector'], ['エネルギーを30個集める', 'Collect 30 sparks of energy'], 30, (s) => s.orbs),
    reach('beginner', 'gates-5', ['ゲートランナー', 'Gate Runner'], ['ゲートを5つ通過する', 'Fly through 5 gates'], 5, (s) => s.gates),
    reach('beginner', 'combo-3', ['つながる軌道', 'Unbroken Line'], ['コンボを×3にする', 'Reach a ×3 combo'], 3, (s) => s.bestMultiplier),
    reach('beginner', 'speed-80', ['高速飛行', 'High Speed'], ['80 km/sに達する', 'Reach 80 km/s'], 80, (s) => s.topSpeed),

    // ------------------------------------------------------------ intermediate
    reach('intermediate', 'reach-5au', ['5 AU到達', 'Five AU'], ['木星の軌道に到達する', 'Reach the orbit of Jupiter'], 5, (s) => s.maxDistance),
    {
        id: 'fuel-efficient', title: ['燃料節約', 'Fuel Saver'], description: ['燃料を50%以上残して5 AUに到達する', 'Reach 5 AU with at least 50% fuel left'],
        category: 'intermediate', reward: REWARDS.intermediate,
        completed: (s) => s.distanceFromSun >= 5 && s.fuel >= 50,
    },
    reach('intermediate', 'slingshot-3', ['スイングバイマスター', 'Slingshot Master'], ['1回の飛行で3回スイングバイする', 'Make 3 slingshots in one flight'], 3, (s) => s.slingshots),
    reach('intermediate', 'perfect-1', ['紙一重', 'By a Hair'], ['PERFECTのスイングバイを決める', 'Make a PERFECT slingshot'], 1, (s) => s.ratings.perfect),
    reach('intermediate', 'near-miss-5', ['命知らず', 'Daredevil'], ['小惑星と5回すれすれですれ違う', 'Narrowly miss 5 asteroids'], 5, (s) => s.nearMisses),
    reach('intermediate', 'orbit-jupiter', ['木星軌道投入', 'Jupiter Orbit'], ['木星のまわりを1周する', 'Fly one lap around Jupiter'], 1, (s) => (s.lapped.includes('Jupiter') ? 1 : 0)),
    reach('intermediate', 'speed-120', ['太陽系最速へ', 'Faster Still'], ['120 km/sに達する', 'Reach 120 km/s'], 120, (s) => s.topSpeed),
    reach('intermediate', 'jupiter-saturn', ['パイオニア航路', 'The Pioneer Route'], ['木星と土星の両方を訪れる', 'Visit both Jupiter and Saturn'], 2, (s) => visited(s, ['Jupiter', 'Saturn'])),

    // ------------------------------------------------------------ advanced
    reach('advanced', 'interstellar', ['星間空間へ', 'Interstellar'], ['太陽圏の境界を越える', 'Cross the edge of the heliosphere'], 36, (s) => s.maxDistance),
    reach('advanced', 'sun-dive', ['太陽ダイブ', 'Sun Dive'], ['太陽をかすめて生還する', 'Skim the Sun and survive'], 1, (s) => s.sunDives),
    reach('advanced', 'combo-8', ['途切れない線', 'The Endless Line'], ['コンボを最大の×8にする', 'Reach the maximum ×8 combo'], 8, (s) => s.bestMultiplier),
    reach('advanced', 'speed-200', ['光を追う者', 'Light Chaser'], ['200 km/sに達する', 'Reach 200 km/s'], 200, (s) => s.topSpeed),
    reach('advanced', 'perfect-5', ['重力の名手', 'Gravity Artist'], ['1回の飛行でPERFECTを5回決める', 'Make 5 PERFECT slingshots in one flight'], 5, (s) => s.ratings.perfect, 800),
    reach('advanced', 'grand-tour', ['グランドツアー', 'Grand Tour'], ['木星・土星・天王星・海王星をすべて訪れる', 'Visit Jupiter, Saturn, Uranus and Neptune'], GIANTS.length, (s) => visited(s, GIANTS), 1000),
    {
        id: 'untouched', title: ['無傷の旅人', 'Untouched'], description: ['一度も被弾せずに太陽圏の境界を越える', 'Leave the heliosphere without taking a hit'],
        category: 'advanced', reward: 1000,
        completed: (s) => s.finished && s.hits === 0,
    },
    reach('advanced', 'all-planets', ['8惑星制覇', 'All Eight'], ['1回の飛行で太陽系の全惑星を訪れる', 'Visit every planet in one flight'], PLANETS.length, (s) => s.visited.length, 1500),
];

export const MISSION_CATEGORIES: readonly { id: MissionCategory; label: Text }[] = [
    { id: 'beginner', label: ['初級', 'Beginner'] },
    { id: 'intermediate', label: ['中級', 'Intermediate'] },
    { id: 'advanced', label: ['上級', 'Advanced'] },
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
