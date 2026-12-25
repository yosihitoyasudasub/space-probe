// Keyboard and on-screen buttons, merged into one set of controls.

import type { ControlInput } from '../game/sim';

export type ControlKey = keyof ControlInput;

export type Command = 'pause' | 'restart' | 'camera' | 'target' | 'mute' | 'warp';

const HELD: Record<string, ControlKey> = {
    ArrowLeft: 'left', KeyA: 'left',
    ArrowRight: 'right', KeyD: 'right',
    ArrowUp: 'up', KeyW: 'up',
    ArrowDown: 'down', KeyS: 'down',
    ShiftLeft: 'boost', ShiftRight: 'boost', KeyZ: 'boost', KeyX: 'boost',
};

const COMMANDS: Record<string, Command> = {
    Space: 'pause', Escape: 'pause', KeyP: 'pause', KeyR: 'restart', KeyC: 'camera', KeyT: 'target', Tab: 'target', KeyM: 'mute', KeyF: 'warp',
};

const isFormField = (target: EventTarget | null): boolean =>
    target instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName);

export class Input {
    private readonly keys = new Map<string, ControlKey>();
    private readonly touch: ControlInput = { left: false, right: false, up: false, down: false, boost: false };
    /** Keys are left to the browser (Tab, Space, arrows in menus) while this is false */
    active = false;

    constructor(private readonly onCommand: (command: Command) => void) {
        window.addEventListener('keydown', this.down, { passive: false });
        window.addEventListener('keyup', this.up);
        window.addEventListener('blur', this.release);
    }

    private readonly down = (e: KeyboardEvent): void => {
        if (!this.active || e.ctrlKey || e.metaKey || e.altKey || isFormField(e.target)) return;
        const control = HELD[e.code];
        if (control) {
            e.preventDefault();
            this.keys.set(e.code, control);
            return;
        }
        const command = COMMANDS[e.code];
        if (!command) return;
        e.preventDefault();
        if (!e.repeat) this.onCommand(command);
    };

    private readonly up = (e: KeyboardEvent): void => {
        this.keys.delete(e.code);
    };

    /** Let go of everything: a key released while another window had focus never sends keyup. */
    readonly release = (): void => {
        this.keys.clear();
        this.touch.left = this.touch.right = this.touch.up = this.touch.down = this.touch.boost = false;
    };

    press(control: ControlKey, held: boolean): void {
        this.touch[control] = held;
    }

    write(out: ControlInput): void {
        out.left = this.touch.left;
        out.right = this.touch.right;
        out.up = this.touch.up;
        out.down = this.touch.down;
        out.boost = this.touch.boost;
        this.keys.forEach((control) => {
            out[control] = true;
        });
    }

    dispose(): void {
        window.removeEventListener('keydown', this.down);
        window.removeEventListener('keyup', this.up);
        window.removeEventListener('blur', this.release);
    }
}
