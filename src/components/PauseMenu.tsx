import React from 'react';
import { flightHud } from '../engine/hud';
import { tr } from '../lib/i18n';
import { useStore } from '../lib/store';
import type { PanelName } from './Game';

interface PauseMenuProps {
    onResume: () => void;
    onRestart: () => void;
    onRetire: () => void;
    onTitle: () => void;
    onPanel: (name: PanelName) => void;
}

const PauseMenu: React.FC<PauseMenuProps> = ({ onResume, onRestart, onRetire, onTitle, onPanel }) => {
    const tour = useStore(flightHud, (s) => s.mode) === 'tour';
    return (
        <div className="pause" role="dialog" aria-modal="true" aria-label={tr('一時停止中', 'Paused')}>
            <div className="pause-box">
                <h2>{tr('一時停止中', 'Paused')}</h2>
                <button className="button primary" onClick={onResume} autoFocus><strong>{tr('飛行に戻る', 'Resume')}</strong></button>
                <button className="button" onClick={onRestart}><strong>{tr('最初からやり直す', 'Restart')}</strong></button>
                {tour && <button className="button" onClick={onRetire}><strong>{tr('ここで終えて結果を見る', 'End here and see the result')}</strong></button>}
                <div className="title-links">
                    <button onClick={() => onPanel('missions')}>{tr('ミッション', 'Missions')}</button>
                    <button onClick={() => onPanel('howto')}>{tr('遊び方', 'How to play')}</button>
                    <button onClick={() => onPanel('settings')}>{tr('設定', 'Settings')}</button>
                    <button onClick={onTitle}>{tr('タイトルへ戻る', 'Back to title')}</button>
                </div>
            </div>
        </div>
    );
};

export default PauseMenu;
