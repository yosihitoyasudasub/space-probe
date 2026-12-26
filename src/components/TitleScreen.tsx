import React, { useEffect, useRef } from 'react';
import { ALL_MISSIONS } from '../data/missions';
import { Autopilot } from '../engine/autopilot';
import { changeSettings, profile } from '../engine/profile';
import { PLANETS } from '../game/planets';
import { GameMode, GameSim } from '../game/sim';
import { getShipStats, NO_UPGRADES } from '../game/upgrades';
import { FIXED_DT } from '../lib/constants';
import { SolarSystem } from '../lib/ephemeris';
import { tr, useLanguage } from '../lib/i18n';
import { drawOrbits, drawTrack, squeezed } from '../lib/orbitArt';
import { useStore } from '../lib/store';
import type { PanelName } from './Game';

/** The demo runs faster than the game, so the drawing visibly grows */
const DEMO_SPEED = 2.4;
const HOLD_SECONDS = 4;

/**
 * An autopilot flies real tours and the canvas draws them as lines. No WebGL here on purpose:
 * mobile Safari used to crash when it started before the first tap.
 */
const LiveOrbits: React.FC<{ running: boolean }> = ({ running }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx || !running) return;
        const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const system = new SolarSystem();
        let sim: GameSim;
        let pilot: Autopilot;
        let accumulator = 0;
        let last = performance.now();
        let hold = 0;
        let raf = 0;
        // Finished lines go to a second canvas, so each frame only draws what is new
        const layer = document.createElement('canvas');
        const layerCtx = layer.getContext('2d');
        let drawn = 1;
        let view = { width: 0, height: 0, ratio: 1 };

        const begin = () => {
            sim = new GameSim({ mode: 'tour', ship: getShipStats({ ...NO_UPGRADES, hull: 3 }), seed: Math.floor(Math.random() * 1e9) }, system);
            pilot = new Autopilot(0.6);
            hold = 0;
            drawn = 1;
            layerCtx?.clearRect(0, 0, layer.width, layer.height);
        };
        const resize = () => {
            const ratio = Math.min(window.devicePixelRatio || 1, 2);
            view = { width: window.innerWidth, height: window.innerHeight, ratio };
            canvas.width = layer.width = Math.round(view.width * ratio);
            canvas.height = layer.height = Math.round(view.height * ratio);
            drawn = 1;
        };
        const projection = () => {
            const { width, height } = view;
            const wide = width > height;
            const radius = wide ? height * 0.62 : width * 0.72;
            return squeezed(wide ? width * 0.68 : width * 0.62, wide ? height * 0.5 : height * 0.36, radius);
        };
        const advance = () => {
            pilot.steer(sim, FIXED_DT);
            sim.step();
            sim.drainEvents();
        };
        const draw = (alpha: number) => {
            const { width, height, ratio } = view;
            const project = projection();
            ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
            ctx.clearRect(0, 0, width, height);
            drawOrbits(ctx, project, 0.16, 1);

            const [sx, sy] = project(0, 0);
            const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, 46);
            glow.addColorStop(0, 'rgba(255, 214, 140, 0.95)');
            glow.addColorStop(0.1, 'rgba(255, 190, 90, 0.5)');
            glow.addColorStop(1, 'rgba(255, 150, 50, 0)');
            ctx.fillStyle = glow;
            ctx.fillRect(sx - 46, sy - 46, 92, 92);

            const count = sim.track.length / 3;
            if (layerCtx && count > drawn) {
                layerCtx.setTransform(ratio, 0, 0, ratio, 0, 0);
                drawTrack(layerCtx, project, sim.track, 1.7, true, drawn, count);
                drawn = count;
            }
            ctx.globalAlpha = alpha;
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.drawImage(layer, 0, 0);
            ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
            ctx.globalAlpha = 1;

            PLANETS.forEach((planet, i) => {
                const [x, y] = project(system.x(i + 1), system.z(i + 1));
                ctx.beginPath();
                ctx.arc(x, y, i >= 4 ? 4.2 : 3, 0, Math.PI * 2);
                ctx.fillStyle = `#${planet.color.toString(16).padStart(6, '0')}`;
                ctx.fill();
                if (planet.id === 'Saturn') {
                    ctx.beginPath();
                    ctx.ellipse(x, y, 9, 3, -0.4, 0, Math.PI * 2);
                    ctx.strokeStyle = 'rgba(243, 220, 156, 0.8)';
                    ctx.lineWidth = 1;
                    ctx.stroke();
                }
            });
            if (!sim.over) {
                const [x, y] = project(sim.probe.x, sim.probe.z);
                ctx.beginPath();
                ctx.arc(x, y, 2.6, 0, Math.PI * 2);
                ctx.fillStyle = '#fff';
                ctx.fill();
            }
        };
        const frame = (now: number) => {
            raf = requestAnimationFrame(frame);
            const dt = Math.min((now - last) / 1000, 0.05);
            last = now;
            if (sim.over) {
                hold += dt;
                if (hold > HOLD_SECONDS) begin();
            } else {
                accumulator += dt * DEMO_SPEED;
                while (accumulator >= FIXED_DT && !sim.over) {
                    accumulator -= FIXED_DT;
                    advance();
                }
            }
            draw(Math.min(1, Math.max(0, (HOLD_SECONDS - hold) / 1.2)));
        };

        begin();
        resize();
        window.addEventListener('resize', resize);
        if (still) {
            // One finished flight as a still picture
            for (let i = 0; i < 60 * 150 && !sim!.over; i++) advance();
            draw(1);
        } else {
            raf = requestAnimationFrame(frame);
        }
        return () => {
            cancelAnimationFrame(raf);
            window.removeEventListener('resize', resize);
        };
    }, [running]);

    return <canvas ref={canvasRef} className="title-orbits" aria-hidden="true" />;
};

interface TitleScreenProps {
    onPlay: (mode: GameMode) => void;
    onPanel: (name: PanelName) => void;
    /** False while a panel covers the title */
    active: boolean;
}

const TitleScreen: React.FC<TitleScreenProps> = ({ onPlay, onPanel, active }) => {
    const { language } = useLanguage();
    const other = language === 'ja' ? 'en' : 'ja';
    const credits = useStore(profile, (s) => s.credits);
    const records = useStore(profile, (s) => s.records);
    const missions = useStore(profile, (s) => s.missions.length);
    const startRef = useRef<HTMLButtonElement>(null);

    // Enter starts the game straight away. With a finger there is no Enter, only a stray focus ring.
    useEffect(() => {
        if (window.matchMedia('(pointer: fine)').matches) startRef.current?.focus({ preventScroll: true });
    }, []);

    return (
        <section className="title" aria-label={tr('タイトル画面', 'Title screen')}>
            <LiveOrbits running={active} />
            <div className="title-text">
                <h1>ORBITAL<br />LINES</h1>
                <p className="title-lead">{tr('惑星の重力で加速し、太陽系の外へ。', 'Ride the planets out of the solar system.')}</p>
                <nav className="title-menu" aria-label={tr('メニュー', 'Menu')}>
                    <button ref={startRef} className="button primary" onClick={() => onPlay('tour')}>
                        <strong>{tr('グランドツアー', 'Grand Tour')}</strong>
                        <span>{tr('星間空間を目指す', 'Reach interstellar space')}</span>
                    </button>
                    <button className="button" onClick={() => onPlay('free')}>
                        <strong>{tr('自由飛行', 'Free flight')}</strong>
                        <span>{tr('燃料も時間も無制限', 'No limits on fuel or time')}</span>
                    </button>
                    <div className="title-links">
                        <button onClick={() => onPanel('hangar')}>{tr('ハンガー', 'Hangar')}</button>
                        <button onClick={() => onPanel('missions')}>{tr('ミッション', 'Missions')}</button>
                        <button onClick={() => onPanel('howto')}>{tr('遊び方', 'How to play')}</button>
                        <button onClick={() => onPanel('settings')}>{tr('設定', 'Settings')}</button>
                        <button onClick={() => onPanel('about')}>{tr('クレジット表記', 'Credits')}</button>
                        <button lang={other} onClick={() => changeSettings({ language: other })}>{other === 'en' ? 'English' : '日本語'}</button>
                    </div>
                </nav>
            </div>
            <dl className="title-records">
                <div><dt>{tr('自己ベスト', 'Personal best')}</dt><dd>{records.score.toLocaleString('en-US')}</dd></div>
                <div><dt>{tr('最速脱出', 'Fastest escape')}</dt><dd>{records.fastest === null ? '—' : `${records.fastest.toFixed(1)}${tr('秒', ' s')}`}</dd></div>
                <div><dt>{tr('ミッション', 'Missions')}</dt><dd>{missions}/{ALL_MISSIONS.length}</dd></div>
                <div><dt>{tr('所持金', 'Balance')}</dt><dd>{credits.toLocaleString('en-US')} CR</dd></div>
            </dl>
        </section>
    );
};

export default TitleScreen;
