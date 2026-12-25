import React from 'react';
import type { GameEngine } from '../engine/engine';
import { flightHud } from '../engine/hud';
import { profile } from '../engine/profile';
import { nextMission } from '../data/missions';
import { CAMERA_VIEWS } from '../scene/cameraRig';
import { SIGNAL } from '../game/tuning';
import { useStore } from '../lib/store';
import TouchControls from './TouchControls';

const FORECAST_LABEL = { good: 'GOOD', great: 'GREAT', perfect: 'PERFECT', impact: '衝突コース' } as const;

const Score: React.FC = () => {
    const score = useStore(flightHud, (s) => s.score);
    const multiplier = useStore(flightHud, (s) => s.multiplier);
    const chain = useStore(flightHud, (s) => s.chain);
    const chainTime = useStore(flightHud, (s) => s.chainTime);
    const delta = useStore(flightHud, (s) => s.ghostDelta);
    return (
        <div className="hud-score">
            <p className="score-value" aria-label={`スコア ${score}`}>{score.toLocaleString('en-US')}</p>
            {delta !== null && (
                <p className={`score-delta ${delta >= 0 ? 'ahead' : 'behind'}`}>
                    自己ベスト比 {delta >= 0 ? '+' : '−'}{Math.abs(delta).toLocaleString('en-US')}
                </p>
            )}
            <div className={`combo ${multiplier > 1 ? 'on' : ''} ${multiplier >= 5 ? 'hot' : ''}`}>
                <span className="combo-value" key={multiplier}>×{multiplier}</span>
                <span className="combo-bars">
                    <span className="meter"><span style={{ transform: `scaleX(${chain})` }} /></span>
                    <span className="meter thin"><span style={{ transform: `scaleX(${chainTime})` }} /></span>
                </span>
            </div>
        </div>
    );
};

const Mission: React.FC = () => {
    const signal = useStore(flightHud, (s) => s.signal);
    const target = useStore(flightHud, (s) => s.target);
    const passing = useStore(flightHud, (s) => s.passing);
    const distance = useStore(flightHud, (s) => s.targetDistance);
    const eta = useStore(flightHud, (s) => s.eta);
    const forecast = useStore(flightHud, (s) => s.forecast);
    const mode = useStore(flightHud, (s) => s.mode);
    const warp = useStore(flightHud, (s) => s.warp);
    if (mode === 'free') {
        return <div className="hud-signal"><p className="signal-row"><span>自由飛行</span><strong>{warp}倍速</strong></p></div>;
    }
    const low = signal <= SIGNAL.lowAt;
    return (
        <div className={`hud-signal ${low ? 'low' : ''}`}>
            <p className="signal-row"><span>通信</span><strong>{signal}</strong><span>秒</span></p>
            <div className="meter signal-meter"><span style={{ transform: `scaleX(${signal / SIGNAL.max})` }} /></div>
            <p className="target-row">
                {passing ? '通過中' : '次は'}<b>{target}</b>{distance.toFixed(distance < 10 ? 2 : 1)} AU
                {eta !== null && forecast && <em data-forecast={forecast}>{eta}秒後 {FORECAST_LABEL[forecast]}</em>}
            </p>
        </div>
    );
};

const Ship: React.FC = () => {
    const speed = useStore(flightHud, (s) => s.speed);
    const fuel = useStore(flightHud, (s) => s.fuel);
    const shield = useStore(flightHud, (s) => s.shield);
    const shieldMax = useStore(flightHud, (s) => s.shieldMax);
    const heat = useStore(flightHud, (s) => s.heat);
    const mode = useStore(flightHud, (s) => s.mode);
    const distance = useStore(flightHud, (s) => s.sunDistance);
    return (
        <div className="hud-ship">
            <p className="speed"><strong>{speed.toFixed(1)}</strong><span>km/s</span></p>
            <p className="sun-distance">太陽から {distance.toFixed(2)} AU</p>
            {mode === 'tour' && (
                <>
                    <div className={`gauge ${fuel < 20 ? 'low' : ''}`}>
                        <span>燃料</span>
                        <span className="meter"><span style={{ transform: `scaleX(${fuel / 100})` }} /></span>
                    </div>
                    <div className={`gauge ${shield <= 1 ? 'low' : ''}`} aria-label={`シールド 残り${shield}`}>
                        <span>シールド</span>
                        <span className="pips">
                            {Array.from({ length: shieldMax }, (_, i) => <i key={i} className={i < shield ? 'on' : ''} />)}
                        </span>
                    </div>
                    {heat > 0.02 && (
                        <div className="gauge heat">
                            <span>船体温度</span>
                            <span className="meter"><span style={{ transform: `scaleX(${heat})` }} /></span>
                        </div>
                    )}
                </>
            )}
        </div>
    );
};

const Messages: React.FC = () => {
    const banner = useStore(flightHud, (s) => s.banner);
    const radio = useStore(flightHud, (s) => s.radio);
    const toasts = useStore(flightHud, (s) => s.toasts);
    const hint = useStore(flightHud, (s) => s.hint);
    const countdown = useStore(flightHud, (s) => s.countdown);
    return (
        <>
            {/* A new key restarts the entrance animation. These are siblings, so each kind has its own prefix. */}
            {countdown > 0 && countdown <= 3 && <p className="countdown" key={`count-${countdown}`}>{countdown}</p>}
            {banner && (
                <div key={`banner-${banner.key}`} className={`banner tone-${banner.tone} ${banner.big ? 'big' : ''}`} role="status">
                    <p className="banner-title">{banner.title}</p>
                    <p className="banner-sub">{banner.sub}</p>
                    {banner.points && <p className="banner-points">{banner.points}</p>}
                </div>
            )}
            <div className="toasts" role="status">
                {toasts.map((toast) => (
                    <p key={toast.key} className="toast">
                        <span>ミッション達成</span>
                        <strong>{toast.title}</strong>
                        <b>+{toast.reward} CR</b>
                    </p>
                ))}
            </div>
            {hint && <p className="hint" key={`hint-${hint}`}>{hint}</p>}
            {radio && <p className="radio" key={`radio-${radio.key}`}><span>管制室</span>{radio.text}</p>}
        </>
    );
};

const Objective: React.FC = () => {
    const done = useStore(profile, (s) => s.missions);
    const mode = useStore(flightHud, (s) => s.mode);
    const mission = nextMission(done);
    if (!mission || mode === 'free') return null;
    return (
        <div className="objective">
            <span>ミッション</span>
            <p>{mission.description}</p>
        </div>
    );
};

interface FlightHudProps {
    engine: GameEngine | null;
    setRadar: (canvas: HTMLCanvasElement | null) => void;
}

const FlightHud: React.FC<FlightHudProps> = ({ engine, setRadar }) => {
    const mode = useStore(flightHud, (s) => s.mode);
    const view = useStore(flightHud, (s) => s.view);
    const audible = useStore(profile, (s) => s.settings.sound || s.settings.music);
    const label = CAMERA_VIEWS.find((v) => v.id === view)?.label ?? '';
    return (
        <div className={`hud mode-${mode}`}>
            {/* The ship is out of sight in this view, so mark where the nose points */}
            {view === 'cockpit' && <div className="boresight" aria-hidden="true" />}
            {mode === 'tour' && <Score />}
            <Mission />
            <div className="hud-corner">
                <canvas ref={setRadar} className="radar" aria-hidden="true" />
                <div className="hud-buttons">
                    <button className="hud-button" onClick={() => engine?.setPaused(true)} aria-label="一時停止とメニュー">
                        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14" /></svg>
                        <kbd>Space</kbd>
                    </button>
                    <button className="hud-button" onClick={() => engine?.cycleView()} aria-label={`視点を切り替え(現在: ${label})`}>
                        <span>{label}</span>
                        <kbd>C</kbd>
                    </button>
                    {mode === 'free' && (
                        <button className="hud-button" onClick={() => engine?.cycleWarp()} aria-label="時間の速さを切り替え">
                            <span>早送り</span>
                            <kbd>F</kbd>
                        </button>
                    )}
                    <button className="hud-button" onClick={() => engine?.toggleMute()} aria-label={audible ? '音を消す' : '音を出す'} aria-pressed={!audible}>
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M4 9v6h4l5 4V5L8 9z" />
                            {audible ? <path d="M16.5 8.5a5 5 0 010 7M19 6a9 9 0 010 12" /> : <path d="M17 9l5 6M22 9l-5 6" />}
                        </svg>
                        <kbd>M</kbd>
                    </button>
                </div>
            </div>
            <Ship />
            <Objective />
            <Messages />
            <TouchControls engine={engine} />
        </div>
    );
};

export default FlightHud;
