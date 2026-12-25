// Mission control. Short lines, so they can be read without looking away for long.

import { PLANETS } from './planets';
import type { GameEvent } from './sim';

export interface RadioLine {
    text: string;
    /** Higher interrupts lower; equal or lower is dropped while another line is on screen */
    priority: 1 | 2 | 3;
    /** Seconds on screen */
    hold: number;
    /** About the place the probe has just reached, so it also replaces a line of equal priority about the last one */
    here?: boolean;
}

const say = (text: string, priority: RadioLine['priority'] = 1, hold = 3.6): RadioLine => ({ text, priority, hold });

const LINES = {
    launch: ['エンジン点火。いい旅を。', '点火確認。太陽系を頼んだよ。', '発射。光る線を追っていこう。'],
    perfect: ['完璧。教科書に載せたい軌道だ。', '管制室が総立ちだよ!', '紙一重だ。もう一度見せてくれ。'],
    great: ['いい弧を描いたね。', 'きれいな軌道だ。もっと寄れる。'],
    good: ['加速を確認。次はもっと近くへ。', 'スイングバイ成功。'],
    hit: ['被弾! 船体を確認して。', 'シールド低下。落ち着いて。'],
    lastShield: ['シールド残り1。次はない。'],
    lowFuel: ['燃料が少ない。エネルギーを拾って。'],
    emptyFuel: ['燃料切れ。重力に任せよう。'],
    lowSignal: ['通信が途切れそうだ。次の惑星へ急いで!'],
    heat: ['船体温度が上昇中! 太陽から離れて!'],
    comet: ['彗星だ。尾の金色を追って!'],
    lap: ['周回軌道に入った。'],
    sunDive: ['太陽をかすめて戻ってきた…信じられない。'],
    heliopause: ['次は太陽圏の境界。その先は星の海だ。'],
} as const;

export class Radio {
    private last: Partial<Record<keyof typeof LINES, number>> = {};

    /** Pick a line that differs from the previous one of its kind. */
    private pick(kind: keyof typeof LINES): string {
        const options = LINES[kind];
        let i = Math.floor(Math.random() * options.length);
        if (options.length > 1 && i === this.last[kind]) i = (i + 1) % options.length;
        this.last[kind] = i;
        return options[i];
    }

    react(event: GameEvent): RadioLine | null {
        switch (event.type) {
            case 'launch': return say(this.pick('launch'), 2);
            case 'discovery': {
                const planet = PLANETS[event.body - 1];
                return { ...say(planet.fact, 2, 5.5), here: true };
            }
            case 'slingshot':
                return event.repeat < 0.5 ? null : say(this.pick(event.rating), event.rating === 'perfect' ? 2 : 1, 2.8);
            case 'hit':
                if (event.shield <= 0) return null;
                return event.shield === 1 ? say(this.pick('lastShield'), 3) : say(this.pick('hit'), 2);
            case 'lowFuel': return say(this.pick('lowFuel'), 2);
            case 'emptyFuel': return say(this.pick('emptyFuel'), 3);
            case 'lowSignal': return say(this.pick('lowSignal'), 3);
            case 'heat': return say(this.pick('heat'), 3);
            case 'comet': return say(this.pick('comet'), 2);
            case 'lap': return event.laps === 1 ? say(this.pick('lap')) : null;
            case 'sunDive': return say(this.pick('sunDive'), 2);
            case 'target': return event.target === 'Heliopause' ? say(this.pick('heliopause'), 2) : null;
            default: return null;
        }
    }
}
