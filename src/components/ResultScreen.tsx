import React, { useEffect, useRef, useState } from 'react';
import { sound } from '../audio';
import type { RunResult } from '../engine/hud';
import { profile } from '../engine/profile';
import { UPGRADES, nextCost } from '../game/upgrades';
import { createPoster } from '../lib/orbitArt';
import { Text, tr } from '../lib/i18n';
import { useStore } from '../lib/store';

const HEADLINE: Record<RunResult['reason'], Text> = {
    interstellar: ['太陽圏を脱出した', 'You left the heliosphere'],
    crash: ['探査機を失った', 'The probe was lost'],
    burned: ['太陽に近づきすぎた', 'Too close to the Sun'],
    signal: ['通信が途絶えた', 'Signal lost'],
    abort: ['飛行を終えた', 'Flight ended'],
};

const MISSION_LINES = 3;

/** One thing to try next time, picked from how this flight went. */
function advice(result: RunResult): string {
    const { stats, reason } = result;
    if (reason === 'burned') return tr('太陽の近くでは船体温度が上がる。赤くなったら外へ逃げよう。', 'The hull heats up near the Sun. Head outwards when it turns red.');
    if (reason === 'crash') return tr('ブースト中は小惑星を砕ける。避けきれないときは突っ込もう。', 'You smash asteroids while boosting. If you cannot dodge one, ram it.');
    if (reason === 'signal') return tr('初めての惑星に着くたび、通信が30秒延びる。寄り道は短めに。', 'Each new planet adds 30 seconds of signal. Keep detours short.');
    if (stats.ratings.perfect === 0) return tr('輪のいちばん内側を通るとPERFECT。得点も加速も段違いになる。', 'Fly through the innermost ring for a PERFECT: far more points and speed.');
    if (stats.bestMultiplier < 6) return tr('光の粒を途切れず拾い続けると、コンボは×8まで伸びる。', 'Keep collecting sparks without a break and the combo climbs to ×8.');
    if (stats.sunDives === 0) return tr('腕に自信があるなら、太陽をかすめる「太陽ダイブ」に挑戦を。', 'Feeling confident? Try a Sun Dive: skim the Sun and come back.');
    return tr('寄り道して全惑星を回ると、さらに上のスコアが狙える。', 'Visit all eight planets in one flight for an even higher score.');
}

/** Counts up to `target` once; jumps straight there when motion is unwelcome. */
function useCountUp(target: number, seconds: number): number {
    const [value, setValue] = useState(0);
    useEffect(() => {
        const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches || target === 0;
        let raf = 0;
        let ticks = 0;
        const start = performance.now();
        const frame = (now: number) => {
            const t = still ? 1 : Math.min(1, (now - start) / 1000 / seconds);
            setValue(Math.round(target * (1 - (1 - t) ** 3)));
            if (ticks++ % 4 === 0 && t < 1) sound.count(t);
            if (t < 1) raf = requestAnimationFrame(frame);
        };
        raf = requestAnimationFrame(frame);
        return () => cancelAnimationFrame(raf);
    }, [target, seconds]);
    return value;
}

interface ResultScreenProps {
    result: RunResult;
    onAgain: () => void;
    onHangar: () => void;
    onTitle: () => void;
}

const ResultScreen: React.FC<ResultScreenProps> = ({ result, onAgain, onHangar, onTitle }) => {
    const { stats, records } = result;
    const score = useCountUp(stats.score, 1.5);
    const settled = score === stats.score;
    const credits = useStore(profile, (s) => s.credits);
    const upgrades = useStore(profile, (s) => s.upgrades);
    const [saving, setSaving] = useState<'idle' | 'busy' | 'failed'>('idle');
    const againRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        againRef.current?.focus({ preventScroll: true });
    }, []);
    useEffect(() => {
        if (settled) sound.rank(['A', 'S', 'SS'].includes(result.rank));
    }, [settled, result.rank]);

    const affordable = UPGRADES.some(({ id }) => {
        const cost = nextCost(id, upgrades[id]);
        return cost !== null && cost <= credits;
    });

    const savePoster = async () => {
        setSaving('busy');
        try {
            const canvas = await createPoster(result.track, { headline: tr(...HEADLINE[result.reason]), rank: result.rank, stats, date: new Date() });
            const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
            if (!blob) throw new Error('The image could not be encoded');
            const link = document.createElement('a');
            link.href = URL.createObjectURL(blob);
            link.download = `orbital-lines-${stats.score}.png`;
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 10000);
            setSaving('idle');
        } catch (error) {
            console.error('The poster could not be saved:', error);
            setSaving('failed');
        }
    };

    const rows: [string, string, boolean][] = [
        [tr('飛行時間', 'Flight time'), `${stats.time.toFixed(1)}${tr('秒', ' s')}`, records.fastest],
        [tr('最高速度', 'Top speed'), `${stats.topSpeed.toFixed(1)} km/s`, records.topSpeed],
        [tr('最遠到達', 'Farthest point'), `${stats.maxDistance.toFixed(1)} AU`, records.maxDistance],
        [tr('スイングバイ', 'Slingshots'), tr(`${stats.slingshots}回(PERFECT ${stats.ratings.perfect})`, `${stats.slingshots} (PERFECT ${stats.ratings.perfect})`), false],
        [tr('訪れた惑星', 'Planets visited'), `${stats.visited.length}/8`, false],
        [tr('最大コンボ', 'Best combo'), `×${stats.bestMultiplier}`, false],
    ];

    // A great first flight completes a dozen missions; the list must not push the buttons off the screen
    const byReward = [...result.missions].sort((a, b) => b.reward - a.reward);
    const listed = byReward.length > MISSION_LINES ? byReward.slice(0, MISSION_LINES - 1) : byReward;
    const others = byReward.slice(listed.length);

    return (
        <aside className={`result ${settled ? 'settled' : ''}`} aria-label={tr('飛行結果', 'Flight result')}>
            <h2>{tr(...HEADLINE[result.reason])}</h2>
            <div className="result-score">
                <p className={`rank rank-${result.rank.toLowerCase()}`} aria-label={tr(`ランク ${result.rank}`, `Rank ${result.rank}`)}>{result.rank}</p>
                <div>
                    <p className="result-points">{score.toLocaleString('en-US')}</p>
                    <p className="result-title">
                        {records.score ? <b>{tr('自己ベスト更新', 'New personal best')}</b> : `${tr('自己ベスト', 'Personal best')} ${result.previousBest.toLocaleString('en-US')}`}
                    </p>
                </div>
            </div>
            <p className="result-next">
                {result.rankTitle}
                {result.nextRank && tr(
                    `。${result.nextRank.rank}ランクまで、あと${result.nextRank.missing.toLocaleString('en-US')}`,
                    `. ${result.nextRank.missing.toLocaleString('en-US')} more for rank ${result.nextRank.rank}`,
                )}
            </p>
            <dl className="result-rows">
                {rows.map(([name, value, record]) => (
                    <div key={name}><dt>{name}</dt><dd>{record && <b>{tr('新記録', 'Record')}</b>}{value}</dd></div>
                ))}
            </dl>
            {result.missions.length > 0 && (
                <ul className="result-missions">
                    {listed.map((m) => <li key={m.id}><span>{tr(...m.title)}</span><b>+{m.reward} CR</b></li>)}
                    {others.length > 0 && (
                        <li><span>{tr(`ほか${others.length}件のミッション`, `${others.length} more missions`)}</span><b>+{others.reduce((sum, m) => sum + m.reward, 0)} CR</b></li>
                    )}
                </ul>
            )}
            <p className="result-credits">{tr('報酬', 'Earned')} <strong>+{result.credits.toLocaleString('en-US')} CR</strong><span>{tr('所持金', 'Balance')} {credits.toLocaleString('en-US')} CR</span></p>
            <p className="result-advice">{advice(result)}</p>
            <div className="result-actions">
                <button ref={againRef} className="button primary" onClick={onAgain}><strong>{tr('もう一度飛ぶ', 'Fly again')}</strong><kbd>R</kbd></button>
                <button className={`button ${affordable ? 'attention' : ''}`} onClick={onHangar}>
                    <strong>{tr('ハンガー', 'Hangar')}</strong>{affordable && <span>{tr('強化できます', 'Upgrade available')}</span>}
                </button>
                <div className="title-links">
                    <button onClick={savePoster} disabled={saving === 'busy'}>
                        {saving === 'failed' ? tr('保存できませんでした。もう一度試す', 'Could not save. Try again') : tr('航跡を画像で保存', 'Save the path as a picture')}
                    </button>
                    <button onClick={onTitle}>{tr('タイトルへ戻る', 'Back to title')}</button>
                </div>
            </div>
        </aside>
    );
};

export default ResultScreen;
