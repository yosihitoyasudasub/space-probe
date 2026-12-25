import React, { useState } from 'react';
import { sound, unlockAudio } from '../audio';
import { ALL_TRACKS, MUSIC_TRACKS } from '../audio/music';
import { changeSettings, eraseProgress, profile } from '../engine/profile';
import { DEFAULT_SETTINGS, PHYSICS_RANGE, Settings } from '../game/progress';
import { useStore } from '../lib/store';
import { CAMERA_VIEWS } from '../scene/cameraRig';
import Dialog from './Dialog';

type Flag = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

const DISPLAY: readonly { key: Flag; label: string }[] = [
    { key: 'showCourse', label: '予測軌道と惑星の輪' },
    { key: 'showOrbits', label: '惑星の公転軌道' },
    { key: 'showGravity', label: '重力の井戸' },
    { key: 'showGrid', label: '平面グリッド' },
    { key: 'showGhost', label: '自己ベストのゴースト' },
    { key: 'effects', label: '画面の揺れ・閃光・スローモーション' },
];

const SettingsPanel: React.FC<{ onClose: () => void }> = ({ onClose }) => {
    const settings = useStore(profile, (s) => s.settings);
    const [erasing, setErasing] = useState<'idle' | 'asking' | 'done'>('idle');

    const toggle = (key: Flag, label: string) => (
        <label className="switch" key={key}>
            <span>{label}</span>
            <input
                type="checkbox"
                role="switch"
                checked={settings[key]}
                onChange={(e) => {
                    unlockAudio();
                    changeSettings({ [key]: e.target.checked });
                }}
            />
        </label>
    );
    const slider = (key: keyof typeof PHYSICS_RANGE, label: string, text: string) => (
        <label className="slider">
            <span>{label}<output>{text}</output></span>
            <input type="range" {...PHYSICS_RANGE[key]} value={settings[key]} onChange={(e) => changeSettings({ [key]: Number(e.target.value) })} />
        </label>
    );

    return (
        <Dialog title="設定" onClose={onClose}>
            <section>
                <h3>音</h3>
                {toggle('sound', '効果音')}
                <label className="slider">
                    <span>効果音の音量<output>{Math.round(settings.soundVolume * 100)}%</output></span>
                    <input
                        type="range" min={0} max={1} step={0.05} value={settings.soundVolume} disabled={!settings.sound}
                        onChange={(e) => changeSettings({ soundVolume: Number(e.target.value) })}
                        onPointerUp={() => sound.orb(3, false)}
                    />
                </label>
                {toggle('music', '音楽')}
                <label className="slider">
                    <span>音楽の音量<output>{Math.round(settings.musicVolume * 100)}%</output></span>
                    <input
                        type="range" min={0} max={1} step={0.05} value={settings.musicVolume} disabled={!settings.music}
                        onChange={(e) => changeSettings({ musicVolume: Number(e.target.value) })}
                    />
                </label>
                <label className="choice">
                    <span>曲</span>
                    <select value={settings.musicTrack} disabled={!settings.music} onChange={(e) => changeSettings({ musicTrack: e.target.value })}>
                        <option value={ALL_TRACKS}>全曲を順番に</option>
                        {MUSIC_TRACKS.map((track) => <option key={track.path} value={track.path}>{track.name}</option>)}
                    </select>
                </label>
            </section>
            <section>
                <h3>表示</h3>
                <fieldset className="segments">
                    <legend>視点</legend>
                    {CAMERA_VIEWS.map((view) => (
                        <label key={view.id}>
                            <input type="radio" name="view" checked={settings.view === view.id} onChange={() => changeSettings({ view: view.id })} />
                            <span>{view.label}</span>
                        </label>
                    ))}
                </fieldset>
                {DISPLAY.map(({ key, label }) => toggle(key, label))}
            </section>
            <section>
                <h3>自由飛行の物理</h3>
                <p className="note">次に自由飛行を始めたとき(またはRキーでやり直したとき)に反映されます。</p>
                {slider('launchSpeed', '初速の倍率', `${settings.launchSpeed.toFixed(2)}倍`)}
                {slider('gravityG', '重力定数 G', settings.gravityG.toFixed(3))}
                {slider('starMass', '太陽の質量(地球=1)', Math.round(settings.starMass).toLocaleString('en-US'))}
                <button
                    className="button small"
                    onClick={() => changeSettings({
                        launchSpeed: DEFAULT_SETTINGS.launchSpeed, gravityG: DEFAULT_SETTINGS.gravityG, starMass: DEFAULT_SETTINGS.starMass,
                    })}
                >
                    物理を標準に戻す
                </button>
            </section>
            <section>
                <h3>記録</h3>
                {erasing === 'idle' && <button className="button small" onClick={() => setErasing('asking')}>記録を消去…</button>}
                {erasing === 'asking' && (
                    <div className="confirm">
                        <p>所持金、強化、ミッション、自己ベストをすべて消去します。元には戻せません。</p>
                        <button className="button small danger" onClick={() => { eraseProgress(); setErasing('done'); }}>消去する</button>
                        <button className="button small" onClick={() => setErasing('idle')}>やめる</button>
                    </div>
                )}
                {erasing === 'done' && <p className="note">記録を消去しました。</p>}
            </section>
        </Dialog>
    );
};

export default SettingsPanel;
