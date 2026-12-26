import React, { useEffect, useRef } from 'react';
import { tr } from '../lib/i18n';

interface DialogProps {
    title: string;
    /** Shown at the right of the title, e.g. the credit balance */
    aside?: React.ReactNode;
    onClose: () => void;
    children: React.ReactNode;
    className?: string;
}

/** Full-height panel over whatever is on screen. Closes with Esc or a click outside. */
const Dialog: React.FC<DialogProps> = ({ title, aside, onClose, children, className = '' }) => {
    const boxRef = useRef<HTMLDivElement>(null);
    const closeRef = useRef(onClose);
    useEffect(() => { closeRef.current = onClose; }, [onClose]);

    useEffect(() => {
        const before = document.activeElement as HTMLElement | null;
        boxRef.current?.focus();
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.stopPropagation();
                closeRef.current();
            }
        };
        // Capture phase: the engine must not see the key that closes a dialog
        window.addEventListener('keydown', onKey, true);
        return () => {
            window.removeEventListener('keydown', onKey, true);
            before?.focus?.();
        };
    }, []);

    return (
        <div className="dialog-backdrop" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
            <div className={`dialog ${className}`} role="dialog" aria-modal="true" aria-label={title} ref={boxRef} tabIndex={-1}>
                <header className="dialog-head">
                    <h2>{title}</h2>
                    {aside}
                    <button className="icon-button" onClick={onClose} aria-label={tr('閉じる', 'Close')}>
                        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" /></svg>
                    </button>
                </header>
                <div className="dialog-body">{children}</div>
            </div>
        </div>
    );
};

export default Dialog;
