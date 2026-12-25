import React from 'react';
import { flightHud } from '../engine/hud';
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
        <div className="pause" role="dialog" aria-modal="true" aria-label="一時停止中">
            <div className="pause-box">
                <h2>一時停止中</h2>
                <button className="button primary" onClick={onResume} autoFocus><strong>飛行に戻る</strong></button>
                <button className="button" onClick={onRestart}><strong>最初からやり直す</strong></button>
                {tour && <button className="button" onClick={onRetire}><strong>ここで終えて結果を見る</strong></button>}
                <div className="title-links">
                    <button onClick={() => onPanel('missions')}>ミッション</button>
                    <button onClick={() => onPanel('howto')}>遊び方</button>
                    <button onClick={() => onPanel('settings')}>設定</button>
                    <button onClick={onTitle}>タイトルへ戻る</button>
                </div>
            </div>
        </div>
    );
};

export default PauseMenu;
