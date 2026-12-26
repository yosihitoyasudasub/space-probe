import React, { useEffect, useRef, useState } from 'react';
import { tr } from '../lib/i18n';

interface BriefingProps {
    /** Label of the closing button */
    action: string;
    onClose: () => void;
}

/** How to play, in three pictures. */
const Briefing: React.FC<BriefingProps> = ({ action, onClose }) => {
    const buttonRef = useRef<HTMLButtonElement>(null);
    // Only ever opened by a click, so there is always a window to ask
    const [touch] = useState(() => window.matchMedia('(pointer: coarse)').matches);
    const closeRef = useRef(onClose);
    useEffect(() => { closeRef.current = onClose; }, [onClose]);

    useEffect(() => {
        buttonRef.current?.focus();
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') closeRef.current();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    return (
        <section className="briefing" role="dialog" aria-modal="true" aria-label={tr('遊び方', 'How to play')}>
            <div className="briefing-box">
                <h2>{tr('通信が途切れる前に、太陽系を抜け出そう。', 'Leave the solar system before the signal is lost.')}</h2>
                <ol className="briefing-steps">
                    <li>
                        <svg viewBox="0 0 200 120" aria-hidden="true">
                            <path className="course" d="M14 104C60 92 96 70 112 34" />
                            <path className="course dim" d="M112 34C120 16 146 12 168 26" />
                            {[[44, 95], [66, 85], [86, 70], [101, 53]].map(([x, y]) => <circle key={x} className="orb" cx={x} cy={y} r="4" />)}
                            <path className="ship" d="M10 98l12 6-12 6 3-6z" />
                        </svg>
                        <h3>{tr('光の線が、これから進む道', 'The line of light is your course')}</h3>
                        <p>{touch ? tr('◀ ▶ で曲げる。', 'Bend it with ◀ ▶. ') : tr('← → で曲げる。', 'Bend it with ← →. ')}{tr('途中の光の粒は、燃料とコンボになる。', 'The sparks along it give you fuel and build your combo.')}</p>
                    </li>
                    <li>
                        <svg viewBox="0 0 200 120" aria-hidden="true">
                            <circle className="ring" cx="104" cy="60" r="50" />
                            <circle className="ring gold" cx="104" cy="60" r="36" />
                            <circle className="ring white" cx="104" cy="60" r="25" />
                            <circle className="planet" cx="104" cy="60" r="15" />
                            <path className="course hot" d="M10 88C50 96 74 90 82 66C90 34 128 30 188 58" />
                        </svg>
                        <h3>{tr('惑星をかすめて加速する', 'Skim a planet to speed up')}</h3>
                        <p>{tr('輪の内側を通るほど速くなる。いちばん内側なら PERFECT。', 'The closer to the planet, the bigger the boost. The innermost ring is PERFECT.')}</p>
                    </li>
                    <li>
                        <svg viewBox="0 0 200 120" aria-hidden="true">
                            <path className="wall" d="M160 8C178 40 178 80 160 112" />
                            <circle className="sun" cx="24" cy="60" r="9" />
                            <path className="course hot" d="M34 60C70 60 74 34 100 36S136 74 186 60" />
                            <circle className="planet small" cx="98" cy="50" r="6" />
                            <circle className="planet small" cx="134" cy="56" r="5" />
                        </svg>
                        <h3>{tr('36 AU の境界を越えればゴール', 'Cross the edge at 36 AU to win')}</h3>
                        <p>{tr('通信の残り時間は、初めての惑星を訪れるたびに増える。', 'Each planet you reach for the first time adds signal time.')}</p>
                    </li>
                </ol>
                {touch ? (
                    <p className="briefing-keys">{tr('ボタン操作: ◀ ▶ 旋回、BOOST 加速、▼ 減速', 'Buttons: ◀ ▶ turn, BOOST speed up, ▼ slow down')}</p>
                ) : (
                    <dl className="keys">
                        <div><dt><kbd>←</kbd><kbd>→</kbd></dt><dd>{tr('旋回', 'Turn')}</dd></div>
                        <div><dt><kbd>↑</kbd><kbd>↓</kbd></dt><dd>{tr('加速・減速', 'Speed up, slow down')}</dd></div>
                        <div><dt><kbd>Shift</kbd></dt><dd>{tr('ブースト', 'Boost')}</dd></div>
                        <div><dt><kbd>C</kbd></dt><dd>{tr('視点', 'Camera')}</dd></div>
                        <div><dt><kbd>T</kbd></dt><dd>{tr('目標の切替', 'Next target')}</dd></div>
                        <div><dt><kbd>Space</kbd></dt><dd>{tr('一時停止', 'Pause')}</dd></div>
                        <div><dt><kbd>R</kbd></dt><dd>{tr('やり直し', 'Restart')}</dd></div>
                    </dl>
                )}
                <button ref={buttonRef} className="button primary" onClick={onClose}><strong>{action}</strong></button>
            </div>
        </section>
    );
};

export default Briefing;
