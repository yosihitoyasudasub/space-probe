// Every sound effect is synthesised here, except the engine loop (public/sounds/engine/thrust-loop.mp3).
//
// Browsers only allow audio after a tap or key press: call `unlock()` from inside such a handler.
// iOS suspends the audio context whenever the page goes to the background, so `unlock()` is also safe
// to call again at any time.

import type { Rating } from '../game/scoring';

const ENGINE_LOOP = '/sounds/engine/thrust-loop.mp3';

/** D minor pentatonic: any of its notes sound fine together, in whatever order pickups arrive */
const SCALE = [0, 3, 5, 7, 10];
const ROOT = 293.66;

/** Frequency of step `i` of the scale */
export function scaleNote(i: number): number {
    const octave = Math.floor(i / SCALE.length);
    return ROOT * 2 ** (octave + SCALE[((i % SCALE.length) + SCALE.length) % SCALE.length] / 12);
}

interface Tone {
    type?: OscillatorType;
    from: number;
    to?: number;
    at?: number;
    length: number;
    gain: number;
    attack?: number;
    pan?: number;
    /** 0..1 share sent to the reverb */
    space?: number;
}

interface Noise {
    at?: number;
    length: number;
    gain: number;
    attack?: number;
    filter?: BiquadFilterType;
    from: number;
    to?: number;
    q?: number;
    pan?: number;
    space?: number;
}

export class Sound {
    private ctx: AudioContext | null = null;
    private master!: GainNode;
    private reverb!: ConvolverNode;
    private noiseBuffer!: AudioBuffer;
    private engineGain: GainNode | null = null;
    private engineFilter: BiquadFilterNode | null = null;
    private engineSource: AudioBufferSourceNode | null = null;
    private boostGain: GainNode | null = null;
    private windGain: GainNode | null = null;
    private windFilter: BiquadFilterNode | null = null;
    private volume = 0.7;
    private enabled = true;
    private loading: Promise<void> | null = null;
    private lastOrb = 0;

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
        const limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -14;
        limiter.ratio.value = 6;
        limiter.attack.value = 0.004;
        limiter.release.value = 0.18;
        this.master.connect(limiter).connect(ctx.destination);
        this.applyVolume();

        this.noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        const noise = this.noiseBuffer.getChannelData(0);
        for (let i = 0; i < noise.length; i++) noise[i] = Math.random() * 2 - 1;

        // A decaying burst of noise is all a convolver needs to sound like a large hall
        const tail = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 2.4), ctx.sampleRate);
        for (let c = 0; c < 2; c++) {
            const data = tail.getChannelData(c);
            for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3.2;
        }
        this.reverb = ctx.createConvolver();
        this.reverb.buffer = tail;
        const wet = ctx.createGain();
        wet.gain.value = 0.32;
        this.reverb.connect(wet).connect(this.master);
    }

    /** Fetch the engine loop. The game does not wait for it. */
    load(): Promise<void> {
        this.loading ??= (async () => {
            const { ctx } = this;
            if (!ctx) return;
            try {
                const response = await fetch(ENGINE_LOOP);
                const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
                this.startEngine(ctx, buffer);
            } catch (error) {
                console.warn('Engine sound could not be loaded; continuing without it.', error);
            }
        })();
        return this.loading;
    }

    /** The loops run all the time and only their volume changes, so nothing clicks or lags. */
    private startEngine(ctx: AudioContext, buffer: AudioBuffer): void {
        const loop = (source: AudioBuffer): AudioBufferSourceNode => {
            const node = ctx.createBufferSource();
            node.buffer = source;
            node.loop = true;
            node.start();
            return node;
        };
        const silent = (): GainNode => {
            const gain = ctx.createGain();
            gain.gain.value = 0;
            gain.connect(this.master);
            return gain;
        };
        this.engineGain = silent();
        this.engineFilter = ctx.createBiquadFilter();
        this.engineFilter.type = 'lowpass';
        this.engineFilter.frequency.value = 900;
        this.engineSource = loop(buffer);
        this.engineSource.connect(this.engineFilter).connect(this.engineGain);

        this.boostGain = silent();
        const roar = ctx.createBiquadFilter();
        roar.type = 'bandpass';
        roar.frequency.value = 340;
        roar.Q.value = 0.6;
        loop(this.noiseBuffer).connect(roar).connect(this.boostGain);

        this.windGain = silent();
        this.windFilter = ctx.createBiquadFilter();
        this.windFilter.type = 'bandpass';
        this.windFilter.Q.value = 1.1;
        loop(this.noiseBuffer).connect(this.windFilter).connect(this.windGain);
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
        const { ctx, engineGain, engineFilter, engineSource, boostGain, windGain, windFilter } = this;
        if (!ctx || !engineGain || !engineFilter || !engineSource || !boostGain || !windGain || !windFilter) return;
        const t = ctx.currentTime;
        const pace = Math.min(speed / 160, 1);
        engineGain.gain.setTargetAtTime(0.05 + thrust * 0.32 + boost * 0.2, t, 0.07);
        engineFilter.frequency.setTargetAtTime((380 + thrust * 1500 + boost * 3200) * (0.35 + slow * 0.65), t, 0.08);
        engineSource.playbackRate.setTargetAtTime((0.8 + pace * 0.35 + boost * 0.3) * (0.45 + slow * 0.55), t, 0.1);
        boostGain.gain.setTargetAtTime(boost * 0.34, t, 0.06);
        windGain.gain.setTargetAtTime(pace * pace * 0.16, t, 0.2);
        windFilter.frequency.setTargetAtTime((500 + pace * 1700) * (0.4 + slow * 0.6), t, 0.15);
    }

    /** Silence the loops (paused, or back at the title). */
    hush(): void {
        if (!this.ctx) return;
        for (const node of [this.engineGain, this.boostGain, this.windGain]) {
            node?.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
        }
    }

    // ---------------------------------------------------------------- building blocks

    private output(gain: GainNode, pan: number, space: number): void {
        const { ctx } = this;
        if (!ctx) return;
        let last: AudioNode = gain;
        if (pan !== 0 && ctx.createStereoPanner) {
            const panner = ctx.createStereoPanner();
            panner.pan.value = pan;
            gain.connect(panner);
            last = panner;
        }
        last.connect(this.master);
        if (space > 0) {
            const send = ctx.createGain();
            send.gain.value = space;
            last.connect(send).connect(this.reverb);
        }
    }

    private envelope(ctx: AudioContext, start: number, length: number, gain: number, attack: number): GainNode {
        const node = ctx.createGain();
        node.gain.setValueAtTime(0.0001, start);
        node.gain.exponentialRampToValueAtTime(Math.max(gain, 0.0002), start + attack);
        node.gain.exponentialRampToValueAtTime(0.0001, start + length);
        return node;
    }

    private tone(tone: Tone): void {
        const { ctx } = this;
        if (!ctx || !this.enabled || ctx.state !== 'running') return;
        const start = ctx.currentTime + (tone.at ?? 0);
        const osc = ctx.createOscillator();
        osc.type = tone.type ?? 'sine';
        osc.frequency.setValueAtTime(tone.from, start);
        if (tone.to) osc.frequency.exponentialRampToValueAtTime(tone.to, start + tone.length);
        const gain = this.envelope(ctx, start, tone.length, tone.gain, tone.attack ?? 0.005);
        osc.connect(gain);
        this.output(gain, tone.pan ?? 0, tone.space ?? 0);
        osc.start(start);
        osc.stop(start + tone.length + 0.05);
    }

    private noise(noise: Noise): void {
        const { ctx } = this;
        if (!ctx || !this.enabled || ctx.state !== 'running') return;
        const start = ctx.currentTime + (noise.at ?? 0);
        const source = ctx.createBufferSource();
        source.buffer = this.noiseBuffer;
        source.loop = true;
        const filter = ctx.createBiquadFilter();
        filter.type = noise.filter ?? 'lowpass';
        filter.Q.value = noise.q ?? 0.7;
        filter.frequency.setValueAtTime(noise.from, start);
        if (noise.to) filter.frequency.exponentialRampToValueAtTime(noise.to, start + noise.length);
        const gain = this.envelope(ctx, start, noise.length, noise.gain, noise.attack ?? 0.005);
        source.connect(filter).connect(gain);
        this.output(gain, noise.pan ?? 0, noise.space ?? 0);
        source.start(start, Math.random());
        source.stop(start + noise.length + 0.05);
    }

    private chord(steps: number[], at: number, spacing: number, length: number, gain: number, type: OscillatorType = 'triangle'): void {
        steps.forEach((step, i) => this.tone({ type, from: scaleNote(step), at: at + i * spacing, length, gain, attack: 0.01, space: 0.7 }));
    }

    // ---------------------------------------------------------------- interface

    click(): void {
        this.tone({ type: 'triangle', from: 880, to: 1320, length: 0.07, gain: 0.12 });
    }

    back(): void {
        this.tone({ type: 'triangle', from: 660, to: 420, length: 0.09, gain: 0.1 });
    }

    bought(): void {
        this.chord([0, 2, 4, 5, 7], 0, 0.06, 0.5, 0.13);
        this.noise({ filter: 'highpass', from: 5000, length: 0.35, gain: 0.05, space: 0.5 });
    }

    denied(): void {
        this.tone({ type: 'square', from: 170, to: 120, length: 0.16, gain: 0.08 });
    }

    // ---------------------------------------------------------------- flight

    countdown(last: boolean): void {
        this.tone({ type: 'sine', from: last ? 1174 : 587, length: last ? 0.5 : 0.16, gain: 0.2, space: 0.5 });
    }

    ignition(): void {
        this.noise({ from: 160, to: 1800, length: 1.9, gain: 0.55, attack: 0.05, space: 0.3 });
        this.tone({ type: 'sawtooth', from: 42, to: 96, length: 1.5, gain: 0.22, attack: 0.04 });
        this.tone({ type: 'sine', from: 70, to: 32, length: 1.1, gain: 0.5 });
    }

    /** Collecting in a row climbs the scale; dropping the chain starts again at the bottom. */
    orb(chain: number, gold: boolean): void {
        const { ctx } = this;
        if (!ctx) return;
        // Two cells can be reached within the same frame
        const wait = Math.max(0, this.lastOrb + 0.035 - ctx.currentTime);
        this.lastOrb = ctx.currentTime + wait;
        const step = 2 + (chain % 15);
        const from = scaleNote(step);
        this.tone({ type: 'triangle', from, at: wait, length: 0.22, gain: 0.13, space: 0.35 });
        this.tone({ type: 'sine', from: from * 2, at: wait, length: 0.12, gain: 0.05 });
        if (gold) {
            this.tone({ type: 'triangle', from: scaleNote(step + 2), at: wait + 0.05, length: 0.3, gain: 0.12, space: 0.5 });
            this.tone({ type: 'triangle', from: scaleNote(step + 4), at: wait + 0.1, length: 0.4, gain: 0.1, space: 0.5 });
        }
    }

    gate(): void {
        this.noise({ filter: 'bandpass', from: 400, to: 3600, length: 0.42, gain: 0.3, q: 1.2, space: 0.4 });
        this.tone({ type: 'sawtooth', from: 110, to: 330, length: 0.3, gain: 0.08 });
        this.chord([0, 2, 5], 0.02, 0.04, 0.5, 0.08);
    }

    discovery(): void {
        this.chord([0, 3, 5, 7, 10], 0, 0.11, 1.5, 0.11, 'sine');
        this.tone({ type: 'sine', from: 73.4, length: 2, gain: 0.25, attack: 0.2, space: 0.6 });
    }

    /** Time slows down at the closest point: breath in, one heartbeat. */
    periapsis(): void {
        this.noise({ filter: 'bandpass', from: 2400, to: 180, length: 0.9, gain: 0.26, q: 2, space: 0.7 });
        this.tone({ type: 'sine', from: 62, to: 40, length: 0.22, gain: 0.55 });
        this.tone({ type: 'sine', from: 58, to: 38, at: 0.26, length: 0.26, gain: 0.42 });
    }

    slingshot(rating: Rating, streak: number): void {
        const weight = { good: 0.55, great: 0.8, perfect: 1 }[rating];
        const base = Math.min(streak, 5);
        this.tone({ type: 'sine', from: 120, to: 34, length: 0.7, gain: 0.6 * weight });
        this.noise({ from: 5200, to: 240, length: 1.1, gain: 0.4 * weight, space: 0.6 });
        this.tone({ type: 'sawtooth', from: 98, to: 588, length: 0.55, gain: 0.09 * weight, space: 0.4 });
        const chords: Record<Rating, number[]> = { good: [0, 2, 3], great: [0, 2, 3, 5], perfect: [0, 2, 3, 5, 7, 10] };
        this.chord(chords[rating].map((s) => s + base), 0.05, 0.055, 0.9 + weight * 0.6, 0.11);
        if (rating === 'perfect') this.noise({ filter: 'highpass', from: 6000, at: 0.1, length: 1.2, gain: 0.07, attack: 0.2, space: 0.8 });
    }

    lap(): void {
        this.chord([0, 5, 10], 0, 0.09, 0.6, 0.09);
    }

    sunDive(): void {
        this.slingshot('perfect', 3);
        this.noise({ from: 900, to: 90, length: 1.8, gain: 0.5, space: 0.5 });
    }

    hit(): void {
        this.noise({ from: 2600, to: 120, length: 0.55, gain: 0.75, space: 0.3 });
        this.tone({ type: 'square', from: 150, to: 38, length: 0.4, gain: 0.3 });
        this.tone({ type: 'square', from: 740, at: 0.12, length: 0.1, gain: 0.07 });
        this.tone({ type: 'square', from: 740, at: 0.3, length: 0.1, gain: 0.07 });
    }

    smash(): void {
        this.noise({ from: 3400, to: 200, length: 0.4, gain: 0.5, space: 0.3 });
        this.tone({ type: 'triangle', from: 190, to: 50, length: 0.28, gain: 0.35 });
    }

    /** @param side -1 = left, 1 = right */
    nearMiss(side: number): void {
        this.noise({ filter: 'bandpass', from: 2600, to: 500, length: 0.34, gain: 0.42, q: 2.5, pan: side * 0.8 });
    }

    comboUp(multiplier: number): void {
        this.chord([multiplier, multiplier + 2, multiplier + 5], 0, 0.05, 0.4, 0.1);
    }

    comboDrop(): void {
        this.tone({ type: 'triangle', from: 440, to: 196, length: 0.3, gain: 0.09 });
    }

    speedMark(): void {
        this.tone({ type: 'sawtooth', from: 330, to: 1320, length: 0.4, gain: 0.06, space: 0.6 });
        this.chord([5, 7], 0.08, 0.07, 0.5, 0.08);
    }

    comet(): void {
        this.noise({ filter: 'highpass', from: 1500, to: 7000, length: 1.6, gain: 0.12, attack: 0.5, space: 0.8 });
        this.chord([10, 12, 15], 0.1, 0.12, 1.1, 0.06, 'sine');
    }

    alarm(urgent: boolean): void {
        const n = urgent ? 3 : 2;
        for (let i = 0; i < n; i++) this.tone({ type: 'square', from: urgent ? 880 : 622, at: i * 0.17, length: 0.1, gain: 0.07 });
    }

    /** One beep per second while the signal runs out, faster-sounding towards the end. */
    lastSeconds(left: number): void {
        this.tone({ type: 'sine', from: left <= 5 ? 1046 : 784, length: 0.09, gain: 0.12 });
    }

    message(): void {
        this.tone({ type: 'square', from: 1180, length: 0.035, gain: 0.03 });
        this.tone({ type: 'square', from: 1480, at: 0.06, length: 0.035, gain: 0.03 });
    }

    mission(): void {
        this.chord([5, 7, 10, 12], 0, 0.08, 0.7, 0.12);
        this.noise({ filter: 'highpass', from: 6500, length: 0.6, gain: 0.05, space: 0.8 });
    }

    explosion(): void {
        this.noise({ from: 4200, to: 60, length: 2.4, gain: 1, space: 0.6 });
        this.noise({ filter: 'bandpass', from: 900, to: 120, at: 0.05, length: 1.2, gain: 0.5, q: 0.8 });
        this.tone({ type: 'sine', from: 110, to: 24, length: 1.6, gain: 0.8 });
    }

    lostSignal(): void {
        this.noise({ filter: 'bandpass', from: 3000, to: 900, length: 1.6, gain: 0.3, q: 0.4, attack: 0.02 });
        this.tone({ type: 'sine', from: 587, to: 110, length: 1.4, gain: 0.16, space: 0.7 });
    }

    /** Crossing into interstellar space. */
    finale(): void {
        const chords = [[0, 3, 5, 10], [2, 5, 7, 12], [3, 7, 10, 15]];
        chords.forEach((steps, i) => this.chord(steps, i * 0.42, 0.05, 2.6 - i * 0.3, 0.1));
        this.tone({ type: 'sine', from: 73.4, length: 3.2, gain: 0.35, attack: 0.05, space: 0.6 });
        this.noise({ filter: 'highpass', from: 3000, to: 9000, length: 2.8, gain: 0.07, attack: 0.8, space: 1 });
    }

    /** Score counting up on the result card. */
    count(fraction: number): void {
        this.tone({ type: 'triangle', from: 500 + fraction * 900, length: 0.03, gain: 0.05 });
    }

    rank(good: boolean): void {
        this.tone({ type: 'sine', from: good ? 98 : 82, to: 40, length: 0.5, gain: 0.5 });
        this.chord(good ? [0, 3, 5, 7, 10] : [0, 2, 3], 0.03, 0.05, 1.4, 0.11);
    }

    dispose(): void {
        void this.ctx?.close().catch(() => undefined);
        this.ctx = null;
    }
}
