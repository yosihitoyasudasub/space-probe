// Plays the sound effects. They are layered and mixed ahead of time by tools/audio/build_sounds.py, reverb
// and loudness included; this file decides when, how high and from where.
//
// Browsers only allow audio after a tap or key press: call `unlock()` from inside such a handler.
// iOS suspends the audio context whenever the page goes to the background, so `unlock()` is also safe
// to call again at any time.

import type { Rating } from '../game/scoring';
import { asset } from '../lib/asset';

const ENGINE_LOOP = '/sounds/engine/thrust-loop.mp3';
const FOLDER = '/sounds/fx/';

const EFFECTS = [
    'click', 'back', 'bought', 'denied', 'count', 'countdown', 'ignition', 'orb-low', 'orb-mid', 'orb-high', 'gold', 'gate',
    'discovery', 'periapsis', 'slingshot-good', 'slingshot-great', 'slingshot-perfect', 'lap', 'sun-dive', 'hit',
    'smash-1', 'smash-2', 'smash-3', 'near-miss-1', 'near-miss-2', 'combo-up', 'combo-drop', 'speed-mark', 'comet',
    'alarm', 'alarm-urgent', 'last-second', 'radio', 'mission', 'explosion', 'lost', 'finale', 'rank-good', 'rank-low',
] as const;
type Effect = (typeof EFFECTS)[number];

const LOOPS = ['loop-roar', 'loop-wind', 'loop-reactor'] as const;
/** The loop files repeat after this many seconds and hold a little more, so the padding of MP3 is never heard */
const LOOP_PERIOD = 4;
const LOOP_FROM = 0.2;

/** D minor pentatonic: any of its notes sound fine together, in whatever order pickups arrive */
const SCALE = [0, 3, 5, 7, 10];
const semitones = (step: number): number => Math.floor(step / SCALE.length) * 12 + SCALE[step % SCALE.length];

/** Orbs were recorded at these steps of the scale; the notes between are bent from the nearest one */
const ORBS: readonly [Effect, number][] = [['orb-low', 2], ['orb-mid', 7], ['orb-high', 12]];

interface PlayOptions {
    /** 1 = as recorded */
    gain?: number;
    semitones?: number;
    /** Random detuning in semitones, so that repeats do not sound like copies */
    vary?: number;
    /** -1 = left, 1 = right */
    pan?: number;
    /** Seconds from now */
    at?: number;
    /** Push the engine into the background for this many seconds */
    duck?: number;
}

export class Sound {
    private ctx: AudioContext | null = null;
    private master!: GainNode;
    /** Engine, wind and machinery */
    private flightBus!: GainNode;
    private readonly buffers: Partial<Record<string, { buffer: AudioBuffer; from: number }>> = {};
    private engineGain: GainNode | null = null;
    private engineFilter: BiquadFilterNode | null = null;
    private engineSource: AudioBufferSourceNode | null = null;
    private readonly loops: Partial<Record<(typeof LOOPS)[number], { gain: GainNode; source: AudioBufferSourceNode }>> = {};
    private volume = 0.7;
    private enabled = true;
    private loading: Promise<void> | null = null;
    private lastOrb = 0;
    private lastTake = 0;
    private lastGate = -9;
    private gateStep = 0;
    /** When each effect last began: the same one twice in the same instant is only louder, not better */
    private readonly begun: Partial<Record<Effect, number>> = {};

    /** Create or wake the audio context. Must be called from a user gesture the first time. */
    unlock(): void {
        if (!this.ctx) {
            const Context = window.AudioContext
                ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
            if (!Context) return;
            try {
                this.ctx = new Context({ latencyHint: 'interactive' });
            } catch {
                return;
            }
            this.build(this.ctx);
        }
        if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => undefined);
    }

    private build(ctx: AudioContext): void {
        this.master = ctx.createGain();
        // Only catches several loud things at once. Squeezing every sound is what makes a mix small.
        const limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -7;
        limiter.knee.value = 6;
        limiter.ratio.value = 10;
        limiter.attack.value = 0.003;
        limiter.release.value = 0.22;
        this.master.connect(limiter).connect(ctx.destination);
        this.flightBus = ctx.createGain();
        this.flightBus.connect(this.master);
        this.applyVolume();
    }

    /** Fetch everything. The game does not wait for it. */
    load(): Promise<void> {
        const { ctx } = this;
        if (!ctx) return Promise.resolve();
        this.loading ??= Promise.all([
            ...EFFECTS.map((name) => this.fetch(ctx, name, `${FOLDER}${name}.mp3`)),
            ...LOOPS.map((name) => this.fetch(ctx, name, `${FOLDER}${name}.mp3`)),
            this.fetch(ctx, 'engine', ENGINE_LOOP),
        ]).then(() => this.startLoops(ctx));
        return this.loading;
    }

    private async fetch(ctx: AudioContext, name: string, url: string): Promise<void> {
        try {
            const response = await fetch(asset(url));
            if (!response.ok) throw new Error(`${response.status}`);
            const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
            this.buffers[name] = { buffer, from: Sound.firstSound(buffer) };
        } catch (error) {
            console.warn(`Sound ${name} could not be loaded; continuing without it.`, error);
        }
    }

    /** Some browsers keep the few milliseconds of silence that MP3 puts in front. Skip it: hits must land on time. */
    private static firstSound(buffer: AudioBuffer): number {
        const data = buffer.getChannelData(0);
        const end = Math.min(data.length, Math.floor(buffer.sampleRate * 0.06));
        let i = 0;
        while (i < end && Math.abs(data[i]) < 0.0008) i++;
        return i < end ? Math.max(0, i / buffer.sampleRate - 0.001) : 0;
    }

    /** The loops run all the time and only their volume changes, so nothing clicks or lags. */
    private startLoops(ctx: AudioContext): void {
        if (this.ctx !== ctx) return;
        const silent = (): GainNode => {
            const gain = ctx.createGain();
            gain.gain.value = 0;
            gain.connect(this.flightBus);
            return gain;
        };
        const loop = (buffer: AudioBuffer): AudioBufferSourceNode => {
            const source = ctx.createBufferSource();
            source.buffer = buffer;
            source.loop = true;
            return source;
        };
        const engine = this.buffers.engine;
        if (engine) {
            this.engineGain = silent();
            this.engineFilter = ctx.createBiquadFilter();
            this.engineFilter.type = 'lowpass';
            this.engineFilter.frequency.value = 900;
            this.engineSource = loop(engine.buffer);
            this.engineSource.connect(this.engineFilter).connect(this.engineGain);
            this.engineSource.start();
        }
        for (const name of LOOPS) {
            const loaded = this.buffers[name];
            if (!loaded) continue;
            const source = loop(loaded.buffer);
            source.loopStart = LOOP_FROM;
            source.loopEnd = LOOP_FROM + LOOP_PERIOD;
            const gain = silent();
            source.connect(gain);
            source.start(0, LOOP_FROM);
            this.loops[name] = { gain, source };
        }
    }

    setVolume(volume: number, enabled: boolean): void {
        this.volume = volume;
        this.enabled = enabled;
        this.applyVolume();
    }

    private applyVolume(): void {
        if (!this.ctx) return;
        this.master.gain.setTargetAtTime(this.enabled ? this.volume : 0, this.ctx.currentTime, 0.03);
    }

    /**
     * Continuous sounds, called every frame.
     * @param thrust 0..1  @param boost 0..1  @param speed km/s  @param slow 1 = normal speed
     */
    flight(thrust: number, boost: number, speed: number, slow: number): void {
        const { ctx, engineGain, engineFilter, engineSource, loops } = this;
        if (!ctx) return;
        const t = ctx.currentTime;
        const pace = Math.min(speed / 160, 1);
        if (engineGain && engineFilter && engineSource) {
            engineGain.gain.setTargetAtTime(0.03 + thrust * 0.13 + boost * 0.08, t, 0.07);
            engineFilter.frequency.setTargetAtTime((380 + thrust * 1500 + boost * 3200) * (0.35 + slow * 0.65), t, 0.08);
            engineSource.playbackRate.setTargetAtTime((0.8 + pace * 0.35 + boost * 0.3) * (0.45 + slow * 0.55), t, 0.1);
        }
        const set = (name: (typeof LOOPS)[number], gain: number, rate: number, glide: number) => {
            loops[name]?.gain.gain.setTargetAtTime(gain, t, glide);
            loops[name]?.source.playbackRate.setTargetAtTime(rate * (0.5 + slow * 0.5), t, 0.12);
        };
        set('loop-roar', thrust * 0.14 + boost * 0.34, 0.85 + boost * 0.25 + pace * 0.1, 0.07);
        set('loop-wind', pace * pace * 0.32, 0.7 + pace * 0.7, 0.2);
        set('loop-reactor', 0.10 + thrust * 0.12 + boost * 0.10, 0.9 + pace * 0.45 + boost * 0.12, 0.15);
    }

    /** Silence the loops (paused, or back at the title). */
    hush(): void {
        if (!this.ctx) return;
        for (const gain of [this.engineGain, ...LOOPS.map((name) => this.loops[name]?.gain)]) {
            gain?.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
        }
    }

    private play(name: Effect, options: PlayOptions = {}): void {
        const { ctx } = this;
        if (!ctx || !this.enabled) return;
        const loaded = this.buffers[name];
        // The very first click starts the download it needs. Late is fine, much later would only confuse.
        if (!loaded || ctx.state !== 'running') {
            const asked = performance.now();
            if (!this.loading || options.at) return;
            void Promise.all([this.loading, ctx.resume()]).then(() => {
                if (this.buffers[name] && ctx.state === 'running' && performance.now() - asked < 250) this.play(name, options);
            }).catch(() => undefined);
            return;
        }
        const { gain = 1, vary = 0, pan = 0, at = 0, duck = 0 } = options;
        const start = ctx.currentTime + at;
        if (start - (this.begun[name] ?? -1) < 0.04) return;
        this.begun[name] = start;
        const source = ctx.createBufferSource();
        source.buffer = loaded.buffer;
        source.playbackRate.value = 2 ** (((options.semitones ?? 0) + (Math.random() * 2 - 1) * vary) / 12);
        const level = ctx.createGain();
        level.gain.value = gain;
        source.connect(level);
        let last: AudioNode = level;
        if (pan !== 0 && ctx.createStereoPanner) {
            const panner = ctx.createStereoPanner();
            panner.pan.value = pan;
            level.connect(panner);
            last = panner;
        }
        last.connect(this.master);
        source.start(start, loaded.from);
        if (duck > 0) {
            const bus = this.flightBus.gain;
            bus.cancelScheduledValues(start);
            bus.setTargetAtTime(0.3, start, 0.02);
            bus.setTargetAtTime(1, start + duck, 0.35);
        }
    }

    /** One of several recordings, never the same twice in a row when there are more than two. */
    private take(name: 'smash' | 'near-miss', count: number, options: PlayOptions): void {
        this.lastTake = (this.lastTake + 1 + Math.floor(Math.random() * Math.max(1, count - 1))) % count;
        this.play(`${name}-${this.lastTake + 1}` as Effect, options);
    }

    // ---------------------------------------------------------------- interface

    click(): void {
        this.play('click', { vary: 0.4 });
    }

    back(): void {
        this.play('back', { vary: 0.4 });
    }

    bought(): void {
        this.play('bought');
    }

    denied(): void {
        this.play('denied');
    }

    // ---------------------------------------------------------------- flight

    countdown(last: boolean): void {
        this.play('countdown', { semitones: last ? 12 : 0 });
    }

    ignition(): void {
        this.play('ignition');
    }

    /** Collecting in a row climbs the scale, then stays among the top notes; dropping the chain starts again. */
    orb(chain: number, gold: boolean): void {
        const { ctx } = this;
        if (!ctx) return;
        // Two cells can be reached within the same frame
        const wait = Math.max(0, this.lastOrb + 0.045 - ctx.currentTime);
        this.lastOrb = ctx.currentTime + wait;
        const step = chain < 10 ? chain : 7 + (chain % 5);
        const [name, recorded] = ORBS[Math.min(ORBS.length - 1, Math.floor(step / 5))];
        this.play(name, { semitones: semitones(step) - semitones(recorded), at: wait, vary: 0.04, gain: 0.85 + Math.random() * 0.15 });
        if (gold) this.play('gold', { at: wait });
    }

    /** Rings in a row climb the scale. */
    gate(): void {
        const now = this.ctx?.currentTime ?? 0;
        this.gateStep = now - this.lastGate < 3 ? Math.min(this.gateStep + 1, 4) : 0;
        this.lastGate = now;
        this.play('gate', { semitones: semitones(this.gateStep) });
    }

    discovery(): void {
        this.play('discovery');
    }

    /** Time slows down at the closest point: breath in, one heartbeat. */
    periapsis(): void {
        this.play('periapsis', { duck: 0.5 });
    }

    /** Each one in a row sounds a little higher. */
    slingshot(rating: Rating, streak: number): void {
        const effect: Record<Rating, Effect> = { good: 'slingshot-good', great: 'slingshot-great', perfect: 'slingshot-perfect' };
        this.play(effect[rating], { semitones: Math.min(streak, 5), duck: rating === 'good' ? 0.15 : 0.35 });
    }

    lap(): void {
        this.play('lap');
    }

    sunDive(): void {
        this.play('sun-dive', { duck: 0.8 });
    }

    hit(): void {
        this.play('hit', { vary: 0.8, duck: 0.25 });
    }

    smash(): void {
        this.take('smash', 3, { vary: 1.8, pan: Math.random() * 0.6 - 0.3 });
    }

    /** @param side -1 = left, 1 = right */
    nearMiss(side: number): void {
        this.take('near-miss', 2, { vary: 1.5, pan: side * 0.8 });
    }

    /** The higher the multiplier, the higher the chord. */
    comboUp(multiplier: number): void {
        this.play('combo-up', { semitones: Math.min(multiplier - 2, 6) });
    }

    comboDrop(): void {
        this.play('combo-drop');
    }

    speedMark(): void {
        this.play('speed-mark');
    }

    comet(): void {
        this.play('comet');
    }

    alarm(urgent: boolean): void {
        this.play(urgent ? 'alarm-urgent' : 'alarm');
    }

    /** One beat per second while the signal runs out, higher towards the end. */
    lastSeconds(left: number): void {
        this.play('last-second', { semitones: left <= 5 ? 5 : 0 });
    }

    message(): void {
        this.play('radio', { vary: 0.3 });
    }

    mission(): void {
        this.play('mission');
    }

    explosion(): void {
        this.play('explosion', { vary: 0.5 });
    }

    lostSignal(): void {
        this.play('lost');
    }

    /** Crossing into interstellar space. */
    finale(): void {
        this.play('finale', { duck: 3 });
    }

    /** Score counting up on the result card. */
    count(fraction: number): void {
        this.play('count', { semitones: fraction * 7 });
    }

    rank(good: boolean): void {
        this.play(good ? 'rank-good' : 'rank-low');
    }

    dispose(): void {
        void this.ctx?.close().catch(() => undefined);
        this.ctx = null;
    }
}
