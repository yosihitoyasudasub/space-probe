import React, { useEffect, useRef } from 'react';
import { unlockAudio } from '../audio';
import type { GameEngine } from '../engine/engine';
import type { ControlKey } from '../engine/input';
import { tr } from '../lib/i18n';

interface HoldButtonProps {
    engine: GameEngine | null;
    control: ControlKey;
    label: string;
    className: string;
    children: React.ReactNode;
}

/** Pressed for as long as a finger rests on it, even if the finger slides off the edge. */
const HoldButton: React.FC<HoldButtonProps> = ({ engine, control, label, className, children }) => {
    const hold = (e: React.PointerEvent<HTMLButtonElement>) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        e.currentTarget.dataset.held = 'true';
        // Also wakes the sound up again after iOS has suspended it in the background
        unlockAudio();
        engine?.press(control, true);
    };
    const release = (e: React.PointerEvent<HTMLButtonElement>) => {
        delete e.currentTarget.dataset.held;
        engine?.press(control, false);
    };
    return (
        <button
            type="button"
            className={`touch-button ${className}`}
            aria-label={label}
            onPointerDown={hold}
            onPointerUp={release}
            onPointerCancel={release}
            onLostPointerCapture={release}
            onContextMenu={(e) => e.preventDefault()}
        >
            {children}
        </button>
    );
};

/** On-screen buttons. CSS shows them only on devices whose main pointer is a finger. */
const TouchControls: React.FC<{ engine: GameEngine | null }> = ({ engine }) => {
    const rootRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const root = rootRef.current;
        if (!root) return;
        // React attaches touch listeners as passive, which cannot stop double-tap zoom
        const block = (e: TouchEvent) => e.preventDefault();
        root.addEventListener('touchstart', block, { passive: false });
        return () => root.removeEventListener('touchstart', block);
    }, []);

    return (
        <div className="touch" ref={rootRef}>
            <div className="touch-steer">
                <HoldButton engine={engine} control="left" label={tr('左へ旋回', 'Turn left')} className="steer">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-8 7 8 7" /></svg>
                </HoldButton>
                <HoldButton engine={engine} control="right" label={tr('右へ旋回', 'Turn right')} className="steer">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l8 7-8 7" /></svg>
                </HoldButton>
            </div>
            <div className="touch-power">
                <HoldButton engine={engine} control="down" label={tr('減速', 'Slow down')} className="brake">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9l7 7 7-7" /></svg>
                </HoldButton>
                <HoldButton engine={engine} control="up" label={tr('加速', 'Speed up')} className="thrust">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 15l7-7 7 7" /></svg>
                </HoldButton>
                <HoldButton engine={engine} control="boost" label={tr('ブースト', 'Boost')} className="boost">BOOST</HoldButton>
            </div>
        </div>
    );
};

export default TouchControls;
