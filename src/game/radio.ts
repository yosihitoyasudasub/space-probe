// Mission control. Short lines, so they can be read without looking away for long.

import { Text, tr } from '../lib/i18n';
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
    launch: [['エンジン点火。いい旅を。', 'Ignition. Have a good trip.'], ['点火確認。太陽系を頼んだよ。', 'Ignition confirmed. The solar system is yours.'], ['発射。光る線を追っていこう。', 'Lift-off. Follow the line of light.']],
    perfect: [['完璧。教科書に載せたい軌道だ。', 'Perfect. That one belongs in a textbook.'], ['管制室が総立ちだよ!', 'The whole control room is on its feet!'], ['紙一重だ。もう一度見せてくれ。', 'By a hair. Show us that again.']],
    great: [['いい弧を描いたね。', 'A lovely arc.'], ['きれいな軌道だ。もっと寄れる。', 'Clean flying. You can go closer.']],
    good: [['加速を確認。次はもっと近くへ。', 'Speed gain confirmed. Closer next time.'], ['スイングバイ成功。', 'Slingshot complete.']],
    hit: [['被弾! 船体を確認して。', "We're hit! Check the hull."], ['シールド低下。落ち着いて。', 'Shield down. Stay calm.']],
    lastShield: [['シールド残り1。次はない。', 'One shield left. No more mistakes.']],
    lowFuel: [['燃料が少ない。エネルギーを拾って。', 'Fuel is low. Collect some energy.']],
    emptyFuel: [['燃料切れ。重力に任せよう。', 'Out of fuel. Let gravity do the work.']],
    lowSignal: [['通信が途切れそうだ。次の惑星へ急いで!', 'We are losing you. Hurry to the next planet!']],
    heat: [['船体温度が上昇中! 太陽から離れて!', 'Hull heating up! Get away from the Sun!']],
    comet: [['彗星だ。尾の金色を追って!', 'A comet. Follow the gold in its tail!']],
    lap: [['周回軌道に入った。', 'You are in orbit.']],
    sunDive: [['太陽をかすめて戻ってきた…信じられない。', 'You skimmed the Sun and came back… unbelievable.']],
    heliopause: [['次は太陽圏の境界。その先は星の海だ。', 'Next, the edge of the heliosphere. Beyond it, the stars.']],
} satisfies Record<string, readonly Text[]>;

export class Radio {
    private last: Partial<Record<keyof typeof LINES, number>> = {};

    /** Pick a line that differs from the previous one of its kind. */
    private pick(kind: keyof typeof LINES): string {
        const options: readonly Text[] = LINES[kind];
        let i = Math.floor(Math.random() * options.length);
        if (options.length > 1 && i === this.last[kind]) i = (i + 1) % options.length;
        this.last[kind] = i;
        return tr(...options[i]);
    }

    react(event: GameEvent): RadioLine | null {
        switch (event.type) {
            case 'launch': return say(this.pick('launch'), 2);
            case 'discovery': {
                const planet = PLANETS[event.body - 1];
                return { ...say(tr(...planet.fact), 2, 5.5), here: true };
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
