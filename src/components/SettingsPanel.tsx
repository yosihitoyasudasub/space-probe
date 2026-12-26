import React, { useState } from 'react';
import { sound, unlockAudio } from '../audio';
import { ALL_TRACKS, MUSIC_TRACKS } from '../audio/music';
import { changeSettings, eraseProgress, profile } from '../engine/profile';
import { DEFAULT_SETTINGS, PHYSICS_RANGE, Settings } from '../game/progress';
import { LanguageSetting, Text, tr } from '../lib/i18n';
import { useStore } from '../lib/store';
import { CAMERA_VIEWS } from '../scene/cameraRig';
import Dialog from './Dialog';

type Flag = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

const DISPLAY: readonly { key: Flag; label: Text }[] = [
    { key: 'showCourse', label: ['予測軌道と惑星の輪', 'Predicted course and planet rings'] },
    { key: 'showOrbits', label: ['惑星の公転軌道', 'Orbits of the planets'] },
    { key: 'showGravity', label: ['重力の井戸', 'Gravity wells'] },
    { key: 'showGrid', label: ['平面グリッド', 'Grid'] },
    { key: 'showGhost', label: ['自己ベストのゴースト', 'Ghost of your best run'] },
    { key: 'effects', label: ['画面の揺れ・閃光・スローモーション', 'Screen shake, flashes and slow motion'] },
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
        <Dialog title={tr('設定', 'Settings')} onClose={onClose}>
            <section>
                <h3>{tr('言語', 'Language')}</h3>
                <label className="choice">
                    <span>{tr('表示する言語', 'Shown in')}</span>
                    <select value={settings.language} onChange={(e) => changeSettings({ language: e.target.value as LanguageSetting })}>
                        <option value="auto">{tr('ブラウザに合わせる', 'Same as browser')}</option>
                        <option value="ja" lang="ja">日本語</option>
                        <option value="en" lang="en">English</option>
                    </select>
                </label>
            </section>
            <section>
                <h3>{tr('音', 'Sound')}</h3>
                {toggle('sound', tr('効果音', 'Sound effects'))}
                <label className="slider">
                    <span>{tr('効果音の音量', 'Effects volume')}<output>{Math.round(settings.soundVolume * 100)}%</output></span>
                    <input
                        type="range" min={0} max={1} step={0.05} value={settings.soundVolume} disabled={!settings.sound}
                        onChange={(e) => changeSettings({ soundVolume: Number(e.target.value) })}
                        onPointerUp={() => sound.orb(3, false)}
                    />
                </label>
                {toggle('music', tr('音楽', 'Music'))}
                <label className="slider">
                    <span>{tr('音楽の音量', 'Music volume')}<output>{Math.round(settings.musicVolume * 100)}%</output></span>
                    <input
                        type="range" min={0} max={1} step={0.05} value={settings.musicVolume} disabled={!settings.music}
                        onChange={(e) => changeSettings({ musicVolume: Number(e.target.value) })}
                    />
                </label>
                <label className="choice">
                    <span>{tr('曲', 'Track')}</span>
                    <select value={settings.musicTrack} disabled={!settings.music} onChange={(e) => changeSettings({ musicTrack: e.target.value })}>
                        <option value={ALL_TRACKS}>{tr('全曲を順番に', 'All tracks in turn')}</option>
                        {MUSIC_TRACKS.map((track) => <option key={track.path} value={track.path}>{track.name}</option>)}
                    </select>
                </label>
            </section>
            <section>
                <h3>{tr('表示', 'Display')}</h3>
                <fieldset className="segments">
                    <legend>{tr('視点', 'Camera')}</legend>
                    {CAMERA_VIEWS.map((view) => (
                        <label key={view.id}>
                            <input type="radio" name="view" checked={settings.view === view.id} onChange={() => changeSettings({ view: view.id })} />
                            <span>{tr(...view.label)}</span>
                        </label>
                    ))}
                </fieldset>
                {DISPLAY.map(({ key, label }) => toggle(key, tr(...label)))}
            </section>
            <section>
                <h3>{tr('自由飛行の物理', 'Free flight physics')}</h3>
                <p className="note">{tr('次に自由飛行を始めたとき(またはRキーでやり直したとき)に反映されます。', 'Takes effect the next time you start a free flight, or restart one with R.')}</p>
                {slider('launchSpeed', tr('初速の倍率', 'Launch speed'), `${settings.launchSpeed.toFixed(2)}${tr('倍', '×')}`)}
                {slider('gravityG', tr('重力定数 G', 'Gravitational constant G'), settings.gravityG.toFixed(3))}
                {slider('starMass', tr('太陽の質量(地球=1)', 'Mass of the Sun (Earth = 1)'), Math.round(settings.starMass).toLocaleString('en-US'))}
                <button
                    className="button small"
                    onClick={() => changeSettings({
                        launchSpeed: DEFAULT_SETTINGS.launchSpeed, gravityG: DEFAULT_SETTINGS.gravityG, starMass: DEFAULT_SETTINGS.starMass,
                    })}
                >
                    {tr('物理を標準に戻す', 'Reset physics')}
                </button>
            </section>
            <section>
                <h3>{tr('記録', 'Progress')}</h3>
                {erasing === 'idle' && <button className="button small" onClick={() => setErasing('asking')}>{tr('記録を消去…', 'Erase progress…')}</button>}
                {erasing === 'asking' && (
                    <div className="confirm">
                        <p>{tr('所持金、強化、ミッション、自己ベストをすべて消去します。元には戻せません。', 'This erases all credits, upgrades, missions and records. It cannot be undone.')}</p>
                        <button className="button small danger" onClick={() => { eraseProgress(); setErasing('done'); }}>{tr('消去する', 'Erase')}</button>
                        <button className="button small" onClick={() => setErasing('idle')}>{tr('やめる', 'Cancel')}</button>
                    </div>
                )}
                {erasing === 'done' && <p className="note">{tr('記録を消去しました。', 'Progress erased.')}</p>}
            </section>
        </Dialog>
    );
};

export default SettingsPanel;
