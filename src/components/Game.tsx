"use client";

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { followSettings, sound, unlockAudio } from '../audio';
import { GameEngine } from '../engine/engine';
import { flightHud } from '../engine/hud';
import { openProfile, profile } from '../engine/profile';
import type { GameMode } from '../game/sim';
import { tr, useLanguage } from '../lib/i18n';
import { useStore } from '../lib/store';
import AboutPanel from './AboutPanel';
import Briefing from './Briefing';
import Hangar from './Hangar';
import FlightHud from './FlightHud';
import MissionsPanel from './MissionsPanel';
import PauseMenu from './PauseMenu';
import ResultScreen from './ResultScreen';
import SettingsPanel from './SettingsPanel';
import TitleScreen from './TitleScreen';

type Screen = 'title' | 'loading' | 'briefing' | 'flight' | 'failed';

export type PanelName = 'hangar' | 'missions' | 'settings' | 'howto' | 'about';

/** Let the browser paint once before a long task. */
const nextPaint = () => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

const Game: React.FC = () => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const overlayRef = useRef<HTMLDivElement>(null);
    // The ref is for event handlers and clean-up, the state for rendering
    const engineRef = useRef<GameEngine | null>(null);
    const [engine, setEngine] = useState<GameEngine | null>(null);
    const [screen, setScreen] = useState<Screen>('title');
    const [panel, setPanel] = useState<PanelName | null>(null);
    const [progress, setProgress] = useState(0);
    const { known } = useLanguage();
    const paused = useStore(flightHud, (s) => s.paused);
    const result = useStore(flightHud, (s) => s.result);

    useEffect(() => {
        openProfile();
        const unfollow = followSettings();
        return () => {
            unfollow();
            engineRef.current?.dispose();
            engineRef.current = null;
        };
    }, []);

    const begin = useCallback((mode: GameMode) => {
        setScreen('flight');
        setPanel(null);
        engineRef.current?.start(mode);
    }, []);

    const play = useCallback(async (mode: GameMode) => {
        // First thing in the click handler, or iOS keeps the sound locked
        unlockAudio();
        sound.click();
        const open = () => {
            if (mode === 'tour' && !profile.get().briefed) setScreen('briefing');
            else begin(mode);
        };
        if (engineRef.current) {
            open();
            return;
        }
        setProgress(0);
        setScreen('loading');
        await nextPaint();
        const canvas = canvasRef.current;
        const overlay = overlayRef.current;
        if (!canvas || !overlay) return;
        try {
            // WebGL starts only now, never on page load: mobile Safari depends on it
            const engine = new GameEngine(canvas, overlay);
            engineRef.current = engine;
            setEngine(engine);
            if (process.env.NODE_ENV !== 'production') (window as unknown as { __engine?: GameEngine }).__engine = engine;
            await engine.load(setProgress);
            if (engineRef.current === engine) open();
        } catch (error) {
            console.error('The 3D view could not be started:', error);
            setScreen('failed');
        }
    }, [begin]);

    const toTitle = useCallback(() => {
        sound.back();
        engineRef.current?.stop();
        setPanel(null);
        setScreen('title');
    }, []);

    const openPanel = useCallback((name: PanelName) => {
        unlockAudio();
        sound.click();
        setPanel(name);
    }, []);

    const closePanel = useCallback(() => {
        sound.back();
        setPanel(null);
    }, []);

    const setRadar = useCallback((canvas: HTMLCanvasElement | null) => engineRef.current?.setRadar(canvas), []);

    const inFlight = screen === 'flight';

    return (
        <main className={`game screen-${screen} ${known ? '' : 'untranslated'}`}>
            <canvas ref={canvasRef} className="view" aria-label={tr('太陽系を飛ぶ探査機の3D画面', '3D view of the probe flying through the solar system')} />
            <div ref={overlayRef} className="overlay" />

            {inFlight && !result && <FlightHud engine={engine} setRadar={setRadar} />}
            {inFlight && paused && !panel && (
                <PauseMenu
                    onResume={() => engineRef.current?.setPaused(false)}
                    onRestart={() => engineRef.current?.restart()}
                    onRetire={() => engineRef.current?.retire()}
                    onTitle={toTitle}
                    onPanel={openPanel}
                />
            )}
            {inFlight && result && !panel && (
                <ResultScreen
                    key={result.key}
                    result={result}
                    onAgain={() => { sound.click(); engineRef.current?.restart(); }}
                    onHangar={() => openPanel('hangar')}
                    onTitle={toTitle}
                />
            )}

            {screen === 'title' && <TitleScreen onPlay={play} onPanel={openPanel} active={panel === null} />}
            {screen === 'briefing' && (
                <Briefing
                    action={tr('飛行を開始', 'Start the flight')}
                    onClose={() => {
                        profile.set({ briefed: true });
                        sound.click();
                        begin('tour');
                    }}
                />
            )}
            {screen === 'loading' && (
                <div className="loading" role="status">
                    <p className="loading-title">{tr('発射準備中', 'Preparing for launch')}</p>
                    <div className="meter loading-meter"><span style={{ transform: `scaleX(${progress})` }} /></div>
                    <p className="loading-note">{tr('惑星と探査機を読み込んでいます', 'Loading the planets and the probe')}</p>
                </div>
            )}
            {screen === 'failed' && (
                <div className="loading" role="alert">
                    <p className="loading-title">{tr('3D画面を開始できませんでした', 'The 3D view could not be started')}</p>
                    <p className="loading-note">
                        {tr(
                            'ブラウザのハードウェアアクセラレーション(WebGL)が有効か確認し、ほかのタブを閉じてからページを再読み込みしてください。',
                            'Check that hardware acceleration (WebGL) is turned on in your browser, close other tabs and reload the page.',
                        )}
                    </p>
                    <button className="button primary" onClick={() => window.location.reload()}>{tr('再読み込み', 'Reload')}</button>
                </div>
            )}

            {panel === 'hangar' && <Hangar onClose={closePanel} />}
            {panel === 'missions' && <MissionsPanel onClose={closePanel} />}
            {panel === 'settings' && <SettingsPanel onClose={closePanel} />}
            {panel === 'about' && <AboutPanel onClose={closePanel} />}
            {panel === 'howto' && <Briefing action={tr('閉じる', 'Close')} onClose={closePanel} />}
        </main>
    );
};

export default Game;
