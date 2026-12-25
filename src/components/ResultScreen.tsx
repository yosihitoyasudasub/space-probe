import React, { useEffect, useRef, useState } from 'react';
import { sound } from '../audio';
import type { RunResult } from '../engine/hud';
import { profile } from '../engine/profile';
import { UPGRADES, nextCost } from '../game/upgrades';
import { createPoster } from '../lib/orbitArt';
import { useStore } from '../lib/store';

const HEADLINE: Record<RunResult['reason'], string> = {
    interstellar: '太陽圏を脱出した',
    crash: '探査機を失った',
    burned: '太陽に近づきすぎた',
    signal: '通信が途絶えた',
    abort: '飛行を終えた',
};

const MISSION_LINES = 3;

/** One thing to try next time, picked from how this flight went. */
function advice(result: RunResult): string {
    const { stats, reason } = result;
    if (reason === 'burned') return '太陽の近くでは船体温度が上がる。赤くなったら外へ逃げよう。';
    if (reason === 'crash') return 'ブースト中は小惑星を砕ける。避けきれないときは突っ込もう。';
    if (reason === 'signal') return '初めての惑星に着くたび、通信が30秒延びる。寄り道は短めに。';
    if (stats.ratings.perfect === 0) return '輪のいちばん内側を通るとPERFECT。得点も加速も段違いになる。';
    if (stats.bestMultiplier < 6) return '光の粒を途切れず拾い続けると、コンボは×8まで伸びる。';
    if (stats.sunDives === 0) return '腕に自信があるなら、太陽をかすめる「太陽ダイブ」に挑戦を。';
    return '寄り道して全惑星を回ると、さらに上のスコアが狙える。';
}

/** Counts up to `target` once; jumps straight there when motion is unwelcome. */
function useCountUp(target: number, seconds: number): number {
    const [value, setValue] = useState(0);
    useEffect(() => {
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || target === 0) {
            setValue(target);
            return;
        }
        let raf = 0;
        let ticks = 0;
        const start = performance.now();
        const frame = (now: number) => {
            const t = Math.min(1, (now - start) / 1000 / seconds);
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
            const canvas = await createPoster(result.track, { headline: HEADLINE[result.reason], rank: result.rank, stats, date: new Date() });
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
        ['飛行時間', `${stats.time.toFixed(1)}秒`, records.fastest],
        ['最高速度', `${stats.topSpeed.toFixed(1)} km/s`, records.topSpeed],
        ['最遠到達', `${stats.maxDistance.toFixed(1)} AU`, records.maxDistance],
        ['スイングバイ', `${stats.slingshots}回(PERFECT ${stats.ratings.perfect})`, false],
        ['訪れた惑星', `${stats.visited.length}/8`, false],
        ['最大コンボ', `×${stats.bestMultiplier}`, false],
    ];

    // A great first flight completes a dozen missions; the list must not push the buttons off the screen
    const byReward = [...result.missions].sort((a, b) => b.reward - a.reward);
    const listed = byReward.length > MISSION_LINES ? byReward.slice(0, MISSION_LINES - 1) : byReward;
    const others = byReward.slice(listed.length);

    return (
        <aside className={`result ${settled ? 'settled' : ''}`} aria-label="飛行結果">
            <h2>{HEADLINE[result.reason]}</h2>
            <div className="result-score">
                <p className={`rank rank-${result.rank.toLowerCase()}`} aria-label={`ランク ${result.rank}`}>{result.rank}</p>
                <div>
                    <p className="result-points">{score.toLocaleString('en-US')}</p>
                    <p className="result-title">
                        {records.score ? <b>自己ベスト更新</b> : `自己ベスト ${result.previousBest.toLocaleString('en-US')}`}
                    </p>
                </div>
            </div>
            <p className="result-next">
                {result.rankTitle}
                {result.nextRank && <>。{result.nextRank.rank}ランクまで、あと{result.nextRank.missing.toLocaleString('en-US')}</>}
            </p>
            <dl className="result-rows">
                {rows.map(([name, value, record]) => (
                    <div key={name}><dt>{name}</dt><dd>{record && <b>新記録</b>}{value}</dd></div>
                ))}
            </dl>
            {result.missions.length > 0 && (
                <ul className="result-missions">
                    {listed.map((m) => <li key={m.id}><span>{m.title}</span><b>+{m.reward} CR</b></li>)}
                    {others.length > 0 && (
                        <li><span>ほか{others.length}件のミッション</span><b>+{others.reduce((sum, m) => sum + m.reward, 0)} CR</b></li>
                    )}
                </ul>
            )}
            <p className="result-credits">報酬 <strong>+{result.credits.toLocaleString('en-US')} CR</strong><span>所持金 {credits.toLocaleString('en-US')} CR</span></p>
            <p className="result-advice">{advice(result)}</p>
            <div className="result-actions">
                <button ref={againRef} className="button primary" onClick={onAgain}><strong>もう一度飛ぶ</strong><kbd>R</kbd></button>
                <button className={`button ${affordable ? 'attention' : ''}`} onClick={onHangar}>
                    <strong>ハンガー</strong>{affordable && <span>強化できます</span>}
                </button>
                <div className="title-links">
                    <button onClick={savePoster} disabled={saving === 'busy'}>
                        {saving === 'failed' ? '保存できませんでした。もう一度試す' : '航跡を画像で保存'}
                    </button>
                    <button onClick={onTitle}>タイトルへ戻る</button>
                </div>
            </div>
        </aside>
    );
};

export default ResultScreen;
