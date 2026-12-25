import React, { useEffect, useRef, useState } from 'react';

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
        <section className="briefing" role="dialog" aria-modal="true" aria-label="遊び方">
            <div className="briefing-box">
                <h2>通信が途切れる前に、太陽系を抜け出そう。</h2>
                <ol className="briefing-steps">
                    <li>
                        <svg viewBox="0 0 200 120" aria-hidden="true">
                            <path className="course" d="M14 104C60 92 96 70 112 34" />
                            <path className="course dim" d="M112 34C120 16 146 12 168 26" />
                            {[[44, 95], [66, 85], [86, 70], [101, 53]].map(([x, y]) => <circle key={x} className="orb" cx={x} cy={y} r="4" />)}
                            <path className="ship" d="M10 98l12 6-12 6 3-6z" />
                        </svg>
                        <h3>光の線が、これから進む道</h3>
                        <p>{touch ? '◀ ▶ で曲げる。' : '← → で曲げる。'}途中の光の粒は、燃料とコンボになる。</p>
                    </li>
                    <li>
                        <svg viewBox="0 0 200 120" aria-hidden="true">
                            <circle className="ring" cx="104" cy="60" r="50" />
                            <circle className="ring gold" cx="104" cy="60" r="36" />
                            <circle className="ring white" cx="104" cy="60" r="25" />
                            <circle className="planet" cx="104" cy="60" r="15" />
                            <path className="course hot" d="M10 88C50 96 74 90 82 66C90 34 128 30 188 58" />
                        </svg>
                        <h3>惑星をかすめて加速する</h3>
                        <p>輪の内側を通るほど速くなる。いちばん内側なら PERFECT。</p>
                    </li>
                    <li>
                        <svg viewBox="0 0 200 120" aria-hidden="true">
                            <path className="wall" d="M160 8C178 40 178 80 160 112" />
                            <circle className="sun" cx="24" cy="60" r="9" />
                            <path className="course hot" d="M34 60C70 60 74 34 100 36S136 74 186 60" />
                            <circle className="planet small" cx="98" cy="50" r="6" />
                            <circle className="planet small" cx="134" cy="56" r="5" />
                        </svg>
                        <h3>36 AU の境界を越えればゴール</h3>
                        <p>通信の残り時間は、初めての惑星を訪れるたびに増える。</p>
                    </li>
                </ol>
                {touch ? (
                    <p className="briefing-keys">ボタン操作: ◀ ▶ 旋回、BOOST 加速、▼ 減速</p>
                ) : (
                    <dl className="keys">
                        <div><dt><kbd>←</kbd><kbd>→</kbd></dt><dd>旋回</dd></div>
                        <div><dt><kbd>↑</kbd><kbd>↓</kbd></dt><dd>加速・減速</dd></div>
                        <div><dt><kbd>Shift</kbd></dt><dd>ブースト</dd></div>
                        <div><dt><kbd>C</kbd></dt><dd>視点</dd></div>
                        <div><dt><kbd>T</kbd></dt><dd>目標の切替</dd></div>
                        <div><dt><kbd>Space</kbd></dt><dd>一時停止</dd></div>
                        <div><dt><kbd>R</kbd></dt><dd>やり直し</dd></div>
                    </dl>
                )}
                <button ref={buttonRef} className="button primary" onClick={onClose}><strong>{action}</strong></button>
            </div>
        </section>
    );
};

export default Briefing;
