// Runs the game: fixed simulation steps, slow motion, and passing every event on to picture, sound
// and interface.

import { music, sound } from '../audio';
import { newlyCompleted } from '../data/missions';
import { PLANETS, planetName } from '../game/planets';
import { GHOST_INTERVAL, Ghost, Settings, loadGhost, saveGhost } from '../game/progress';
import { Radio, RadioLine } from '../game/radio';
import { RANKS, creditsFor, rankFor } from '../game/scoring';
import { EndReason, GameEvent, GameMode, GameSim } from '../game/sim';
import { COMBO, SIGNAL } from '../game/tuning';
import { getShipStats } from '../game/upgrades';
import { FIXED_DT } from '../lib/constants';
import { ClosestApproach, DEFAULT_PHYSICS, Prediction, SolarSystem } from '../lib/ephemeris';
import { onLanguageChange, tr } from '../lib/i18n';
import { clamp, damp } from '../lib/rng';
import { CAMERA_VIEWS } from '../scene/cameraRig';
import type { Forecast } from '../scene/guide';
import { detectQuality } from '../scene/quality';
import type { ShipModelId } from '../scene/ship';
import { FrameInfo, Stage } from '../scene/stage';
import type { Mission } from '../types/mission';
import { Coach } from './coach';
import { Banner, RunResult, Toast, flightHud } from './hud';
import { Command, ControlKey, Input } from './input';
import { Markers } from './markers';
import { changeSettings, profile } from './profile';
import { Radar } from './radar';

/** Lead over the best run at the same moment, or null without one */
export type GhostDelta = number | null;

const HUD_INTERVAL = 1 / 15;
const MAX_FRAME = 0.1;
const WARPS = [1, 2, 4];

/**
 * Milliseconds one picture may take while calibrating. Close to the 16.7 of 60 Hz, because waiting for
 * the graphics chip after every picture makes it look slower than it is in flight.
 */
const FRAME_BUDGET = 14;
/** Average seconds per frame above which the resolution goes down, and frames per average */
const LATE_FRAME = 0.0195;
const WATCH_FRAMES = 70;

/** Seconds between the end of a flight and the result card */
const EPILOGUE_DELAY: Record<EndReason, number> = { crash: 2.1, burned: 2.1, signal: 1.9, interstellar: 2.4, abort: 0 };

const points = (n: number): string => `+${n.toLocaleString('en-US')}`;

export class GameEngine {
    private readonly stage: Stage;
    private readonly markers: Markers;
    private readonly input: Input;
    private radar: Radar | null = null;
    private readonly system = new SolarSystem({ ...DEFAULT_PHYSICS });
    private sim: GameSim | null = null;
    private radio = new Radio();
    private coach: Coach | null = null;

    private raf = 0;
    private last = 0;
    private accumulator = 0;
    private paused = false;
    private warp = 1;
    private timeScale = 1;
    private slowTo = 1;
    private slowFor = 0;
    private hudClock = 0;
    private key = 1;

    private prediction: Prediction;
    private farLook: Prediction | undefined;
    private approach: ClosestApproach | null = null;
    private forecast: Forecast = null;
    private lead = 0;

    private endClock = -1;
    private finished = false;
    private missionsDone: Mission[] = [];
    private slingshotStreak = 0;
    private radioUntil = 0;
    private radioPriority = 0;
    private staticLevel = 0;
    private lastBeep = 0;
    private clock = 0;

    private ghost: Ghost | null = null;
    private trace: Ghost = { score: 0, path: [], scores: [] };

    /** Automatic resolution: see calibrate() and watchFrameRate() */
    private pixelRatio: number;
    private calibrated = false;
    private watched = 0;
    private watchedFrames = 0;
    private watchPause = 0;
    /** Resolution and frame time before the latest cut, until it has proved useful */
    private cut: { ratio: number; average: number } | null = null;
    private model: string;
    private readonly unsubscribe: () => void;
    private readonly unsubscribeLanguage: () => void;

    constructor(canvas: HTMLCanvasElement, overlay: HTMLElement) {
        const quality = detectQuality();
        this.stage = new Stage(canvas, quality);
        this.pixelRatio = quality.pixelRatio;
        this.markers = new Markers(overlay);
        this.markers.setVisible(false);
        this.input = new Input(this.command);
        this.prediction = this.system.predict(this.system.launchState(1, 1), { seconds: 0.1, sampleEvery: 4 });
        const { settings } = profile.get();
        this.model = settings.model;
        this.applySettings(settings);
        this.unsubscribe = profile.subscribe(() => this.applySettings(profile.get().settings));
        this.unsubscribeLanguage = onLanguageChange(() => this.markers.translate());
        this.ghost = loadGhost();
        window.addEventListener('resize', this.resize);
        document.addEventListener('visibilitychange', this.visibility);
    }

    async load(onProgress: (fraction: number) => void): Promise<void> {
        await this.stage.load(this.model as ShipModelId, onProgress);
    }

    setRadar(canvas: HTMLCanvasElement | null): void {
        this.radar = canvas ? new Radar(canvas) : null;
    }

    press(control: ControlKey, held: boolean): void {
        this.input.press(control, held);
    }

    // ---------------------------------------------------------------- run control

    start(mode: GameMode): void {
        const { settings, upgrades, records } = profile.get();
        const physics = mode === 'free'
            ? { ...DEFAULT_PHYSICS, G: settings.gravityG, starMass: settings.starMass }
            : { ...DEFAULT_PHYSICS };
        this.sim = new GameSim({
            mode, physics,
            ship: getShipStats(upgrades),
            seed: Math.floor(Math.random() * 2 ** 31),
            launchSpeed: mode === 'free' ? settings.launchSpeed : 1,
        }, this.system);
        this.radio = new Radio();
        this.coach = mode === 'tour' && records.runs < 2 ? new Coach(this.stage.quality.mobile) : null;
        this.accumulator = this.lead = 0;
        this.warp = this.timeScale = this.slowTo = 1;
        this.slowFor = 0;
        this.endClock = -1;
        this.finished = false;
        this.missionsDone = [];
        this.slingshotStreak = 0;
        this.radioUntil = this.radioPriority = 0;
        this.staticLevel = 0;
        this.lastBeep = 99;
        this.trace = { score: 0, path: [], scores: [] };
        this.approach = null;
        this.forecast = null;
        this.stage.begin(this.sim, mode === 'tour' ? this.ghost : null);
        this.markers.clear();
        this.markers.setVisible(true);
        this.input.release();
        this.input.active = true;
        flightHud.set({
            mode, active: true, banner: null, radio: null, toasts: [], hint: null, result: null, warp: 1, view: this.stage.rig.view,
        });
        this.setPaused(false);
        if (!this.calibrated) this.calibrate(this.sim);
        if (!this.raf) {
            this.last = performance.now();
            this.raf = requestAnimationFrame(this.frame);
        }
        this.publish();
    }

    restart(): void {
        if (this.sim) this.start(this.sim.mode);
    }

    /** End the flight early; what has been earned so far still counts. */
    retire(): void {
        this.setPaused(false);
        this.sim?.abort();
    }

    /** Stop everything and go quiet (back to the title). */
    stop(): void {
        cancelAnimationFrame(this.raf);
        this.raf = 0;
        this.sim = null;
        this.input.active = false;
        this.input.release();
        this.markers.setVisible(false);
        sound.hush();
        music.setDuck(1);
        flightHud.set({ active: false, paused: false, result: null, banner: null, radio: null, toasts: [], hint: null });
    }

    setPaused(paused: boolean): void {
        if (paused && (!this.sim || this.sim.over)) return;
        this.paused = paused;
        if (paused) {
            sound.hush();
            this.input.release();
        }
        music.setDuck(paused ? 0.45 : 1);
        flightHud.set({ paused });
    }

    cycleView(): void {
        const i = CAMERA_VIEWS.findIndex((v) => v.id === this.stage.rig.view);
        changeSettings({ view: CAMERA_VIEWS[(i + 1) % CAMERA_VIEWS.length].id });
        sound.click();
    }

    cycleWarp(): void {
        if (this.sim?.mode !== 'free') return;
        this.warp = WARPS[(WARPS.indexOf(this.warp) + 1) % WARPS.length];
        sound.click();
        flightHud.set({ warp: this.warp });
    }

    cycleTarget(): void {
        if (!this.sim || this.sim.over || this.sim.countdown > 0) return;
        this.sim.cycleTarget();
        sound.click();
    }

    /** One switch for everything audible. */
    toggleMute(): void {
        const { settings } = profile.get();
        const on = !(settings.sound || settings.music);
        changeSettings({ sound: on, music: on });
    }

    private readonly command = (command: Command): void => {
        if (!this.sim) return;
        if (this.sim.over) {
            if (command === 'restart' && this.finished) this.restart();
            return;
        }
        switch (command) {
            case 'pause': this.setPaused(!this.paused); break;
            case 'restart': this.restart(); break;
            case 'camera': this.cycleView(); break;
            case 'target': this.cycleTarget(); break;
            case 'warp': this.cycleWarp(); break;
            case 'mute': this.toggleMute(); break;
        }
    };

    private applySettings(settings: Settings): void {
        const { stage } = this;
        stage.options = {
            showCourse: settings.showCourse, showOrbits: settings.showOrbits, showGravity: settings.showGravity,
            showGrid: settings.showGrid, showGhost: settings.showGhost, effects: settings.effects,
        };
        if (settings.view !== stage.rig.view) {
            stage.rig.setView(settings.view, stage.probePosition);
            flightHud.set({ view: settings.view });
        }
        if (settings.model !== this.model) {
            this.model = settings.model;
            void stage.ship.load(settings.model as ShipModelId);
        }
    }

    // ---------------------------------------------------------------- frame

    private readonly frame = (now: number): void => {
        this.raf = requestAnimationFrame(this.frame);
        const elapsed = (now - this.last) / 1000;
        const dt = clamp(elapsed, 0, MAX_FRAME);
        this.last = now;
        const { sim } = this;
        if (!sim) return;
        this.clock += dt;

        let simDt = 0;
        if (!this.paused) {
            this.slowFor -= dt;
            const wanted = this.slowFor > 0 ? this.slowTo : 1;
            this.timeScale += (wanted - this.timeScale) * damp(wanted < this.timeScale ? 16 : 7, dt);
            simDt = dt * this.timeScale * (sim.mode === 'free' ? this.warp : 1);
            if (sim.over) this.afterEnd(sim, dt, simDt);
            else this.advance(sim, simDt);
        }

        this.look(sim);
        const info = this.frameInfo(sim, dt, simDt);
        this.stage.update(info);
        this.stage.render();
        this.markers.update(this.stage, info);

        if (!this.paused) {
            const thrust = sim.boosting ? 1 : sim.thrusting ? 0.75 : 0;
            if (!sim.over) sound.flight(thrust, sim.boosting ? 1 : 0, sim.stats.velocity, this.timeScale);
            this.watchFrameRate(elapsed);
        }

        this.hudClock += dt;
        if (this.hudClock >= HUD_INTERVAL) {
            this.hudClock = 0;
            if (!sim.over) this.publish();
            if (!this.stage.rig.inEpilogue) this.radar?.draw(info);
        }
    };

    private frameInfo(sim: GameSim, dt: number, simDt: number): FrameInfo {
        return {
            sim, lead: this.lead, dt, simDt, prediction: this.prediction, approach: this.approach, forecast: this.forecast,
            timeScale: this.timeScale, static: this.staticFor(sim, dt),
        };
    }

    private advance(sim: GameSim, simDt: number): void {
        this.input.write(sim.input);
        const before = Math.ceil(sim.countdown);
        this.accumulator += simDt;
        while (this.accumulator >= FIXED_DT && !sim.over) {
            this.accumulator -= FIXED_DT;
            sim.step();
            this.record(sim);
        }
        this.lead = sim.over ? 0 : this.accumulator;
        for (const event of sim.drainEvents()) this.react(event, sim);
        const count = Math.ceil(sim.countdown);
        if (count !== before && count <= 3 && count > 0) sound.countdown(false);
        if (sim.over) return;

        this.checkMissions(sim);
        if (this.coach) flightHud.set({ hint: this.coach.update(sim, this.eta, simDt) });
        const left = Math.ceil(sim.signal);
        if (sim.mode === 'tour' && sim.signal < 10 && left < this.lastBeep) sound.lastSeconds(left);
        this.lastBeep = left;
        if (this.clock > this.radioUntil && this.radioPriority > 0) {
            this.radioPriority = 0;
            flightHud.set({ radio: null });
        }
    }

    /** The simulation stands still, but the picture keeps moving for a moment. */
    private afterEnd(sim: GameSim, dt: number, simDt: number): void {
        if (this.finished) return;
        this.endClock += dt;
        const wrecked = sim.over === 'crash' || sim.over === 'burned';
        this.lead += simDt * (wrecked ? Math.exp(-1.6 * this.endClock) : 1);
        if (sim.over && this.endClock >= EPILOGUE_DELAY[sim.over]) this.finish(sim);
    }

    /** Look ahead: the drawn course, and where and when it meets the next planet. */
    private look(sim: GameSim): void {
        if (sim.over || sim.countdown > 0) {
            this.approach = null;
            this.forecast = null;
            return;
        }
        const target = sim.targetBody;
        this.prediction = sim.system.predict(sim.probe, { seconds: sim.ship.predictSeconds, sampleEvery: 4, watch: target }, this.prediction);
        const { encounter } = this.prediction;
        // A planet we are already leaving is no longer an approach
        const coming = encounter && encounter.step > 3 ? encounter : null;
        if (coming) {
            this.approach = coming;
        } else if (target > 0 && target !== sim.zoneBody) {
            this.farLook = sim.system.predict(sim.probe, { seconds: 31, sampleEvery: 1000, stride: 3, watch: target }, this.farLook);
            const { watched } = this.farLook;
            const atEnd = watched && watched.step > 31 * 60 - 8;
            // Closest "right now" means flying away from it. A real encounter this near is `coming` already.
            this.approach = watched && watched.step > 30 && !atEnd ? watched : null;
        } else {
            this.approach = null;
        }
        const forecast = GameSim.forecast(this.prediction, sim.system);
        this.forecast = forecast === 'impact' || coming ? forecast : null;
    }

    /** Seconds until a real encounter, or null if the course misses the planet's zone. */
    private get eta(): number | null {
        const { approach, sim } = this;
        if (!approach || !sim || approach.distance > sim.system.reach[approach.body]) return null;
        return approach.step * FIXED_DT;
    }

    private staticFor(sim: GameSim, dt: number): number {
        let wanted = 0;
        if (sim.mode === 'tour' && !this.finished) {
            if (sim.over === 'signal') wanted = 1;
            else if (!sim.over && sim.signal < SIGNAL.lowAt) wanted = 0.55 * (1 - sim.signal / SIGNAL.lowAt);
        }
        this.staticLevel += (wanted - this.staticLevel) * damp(wanted > this.staticLevel ? 5 : 3, dt);
        const pulse = 0.75 + 0.25 * Math.sin(this.clock * 9) * Math.sin(this.clock * 23);
        return this.staticLevel * pulse;
    }

    private slow(scale: number, seconds: number): void {
        if (!profile.get().settings.effects) return;
        this.slowTo = scale;
        this.slowFor = seconds;
    }

    // ---------------------------------------------------------------- events

    private react(event: GameEvent, sim: GameSim): void {
        const { stage, markers } = this;
        stage.react(event, sim);
        const line = sim.mode === 'tour' ? this.radio.react(event) : null;
        if (line) this.say(line);

        switch (event.type) {
            case 'launch':
                sound.countdown(true);
                sound.ignition();
                this.banner('IGNITION', tr('太陽圏の外を目指せ', 'Out of the heliosphere'), '', 'ion', false);
                break;
            case 'orb':
                sound.orb(event.chain, event.gold);
                if (event.gold) markers.popup('+200', 'gold', stage);
                break;
            case 'gate':
                sound.gate();
                markers.popup(points(event.points), 'gold', stage);
                break;
            case 'discovery': {
                const planet = PLANETS[event.body - 1];
                sound.discovery();
                const extras = [tr(`通信 +${Math.round(event.signal)}秒`, `Signal +${Math.round(event.signal)} s`), ...(event.shield ? [tr('シールド回復', 'Shield restored')] : [])];
                this.banner(planet.id.toUpperCase(), [tr(`${planet.nameJa}に到達`, `Reached ${planet.id}`), ...extras].join('\u2003'), points(event.points), 'ivory', false);
                break;
            }
            case 'periapsis':
                if (event.rating !== 'good') {
                    this.slow(0.26, 1.15);
                    music.setDuck(0.35);
                    sound.periapsis();
                }
                break;
            case 'slingshot': {
                this.slowFor = Math.min(this.slowFor, 0.1);
                music.setDuck(1);
                sound.slingshot(event.rating, this.slingshotStreak);
                this.slingshotStreak++;
                const planet = PLANETS[event.body - 1];
                const gain = event.gain >= 0.05 ? `+${event.gain.toFixed(1)} km/s` : `${event.gain.toFixed(1)} km/s`;
                const tone = event.rating === 'perfect' ? 'perfect' : event.rating === 'great' ? 'gold' : 'ion';
                this.banner(
                    event.rating.toUpperCase(),
                    `${tr(`${planet.nameJa}スイングバイ`, `${planet.id} slingshot`)}\u2003${gain}\u2003${tr('旋回', 'turned ')}${Math.round(event.turn)}°`,
                    sim.mode === 'tour' ? points(event.points) : '', tone, event.rating !== 'good',
                );
                break;
            }
            case 'lap': {
                const planet = PLANETS[event.body - 1];
                sound.lap();
                this.banner('ORBIT', tr(`${planet.nameJa}を${event.laps}周`, `Laps around ${planet.id}: ${event.laps}`), sim.mode === 'tour' ? points(event.points) : '', 'ion', false);
                break;
            }
            case 'sunDive':
                sound.sunDive();
                this.banner('SUN DIVE', `${tr(`太陽まで${event.closest.toFixed(2)} AU`, `${event.closest.toFixed(2)} AU from the Sun`)}\u2003${tr('燃料全回復', 'Fuel refilled')}`, points(event.points), 'perfect', true);
                break;
            case 'hit':
                sound.hit();
                this.slingshotStreak = 0;
                navigator.vibrate?.(70);
                if (event.shield > 0) markers.popup(tr(`シールド残り${event.shield}`, `Shield: ${event.shield}`), 'flare', stage);
                break;
            case 'bounce':
                if (sim.mode === 'free') sound.hit();
                break;
            case 'smash':
                sound.smash();
                markers.popup(points(event.points), 'ion', stage);
                break;
            case 'nearMiss':
                // `side` is +1 when the rock passed on the left
                sound.nearMiss(-event.side);
                markers.popup(`${tr('ニアミス', 'Near miss')} ${points(event.points)}`, 'ion', stage, -event.side);
                break;
            case 'comet':
                sound.comet();
                this.banner('COMET', tr('尾の金色を追え', 'Follow the gold in its tail'), '', 'gold', false);
                break;
            case 'comboUp':
                sound.comboUp(event.multiplier);
                markers.popup(`${tr('コンボ', 'Combo')} ×${event.multiplier}`, 'gold', stage);
                break;
            case 'comboDrop':
                sound.comboDrop();
                break;
            case 'speedMark':
                sound.speedMark();
                if (!sim.countdown) markers.popup(tr(`${event.kmh} km/s 突破`, `${event.kmh} km/s!`), 'ivory', stage);
                break;
            case 'lowFuel':
            case 'emptyFuel':
                sound.alarm(event.type === 'emptyFuel');
                break;
            case 'lowSignal':
            case 'heat':
                sound.alarm(true);
                break;
            case 'end':
                this.onEnd(event.reason, sim);
                break;
        }
    }

    private onEnd(reason: EndReason, sim: GameSim): void {
        this.endClock = 0;
        this.input.release();
        sound.hush();
        this.checkMissions(sim);
        flightHud.set({ hint: null, radio: null });
        this.radioPriority = 0;
        switch (reason) {
            case 'crash':
            case 'burned':
                this.slow(0.22, 1.1);
                music.setDuck(0.2);
                sound.explosion();
                navigator.vibrate?.([120, 60, 200]);
                break;
            case 'signal':
                music.setDuck(0.2);
                sound.lostSignal();
                this.banner('SIGNAL LOST', tr('通信が途絶えた', 'Contact with the probe is gone'), '', 'flare', true);
                break;
            case 'interstellar':
                this.slow(0.4, 1.4);
                sound.finale();
                this.banner('INTERSTELLAR', tr('太陽圏を抜けた。ここから先は星の海', 'You left the heliosphere. Ahead, only stars'), '', 'perfect', true);
                break;
        }
        this.publish();
    }

    private say(line: RadioLine): void {
        const outranked = line.here ? line.priority < this.radioPriority : line.priority <= this.radioPriority;
        if (this.clock < this.radioUntil && outranked) return;
        this.radioPriority = line.priority;
        this.radioUntil = this.clock + line.hold;
        sound.message();
        flightHud.set({ radio: { key: this.key++, text: line.text } });
    }

    private banner(title: string, sub: string, score: string, tone: Banner['tone'], big: boolean): void {
        flightHud.set({ banner: { key: this.key++, title, sub, points: score, tone, big } });
    }

    private checkMissions(sim: GameSim): void {
        if (sim.mode !== 'tour') return;
        const done = newlyCompleted(sim.stats, profile.get().missions);
        if (done.length === 0) return;
        const { credits, missions } = profile.get();
        profile.set({
            credits: credits + done.reduce((sum, m) => sum + m.reward, 0),
            missions: [...missions, ...done.map((m) => m.id)],
        });
        this.missionsDone.push(...done);
        sound.mission();
        const toasts: Toast[] = done.map((m) => ({ key: this.key++, title: tr(...m.title), reward: m.reward }));
        flightHud.set({ toasts: [...flightHud.get().toasts, ...toasts].slice(-3) });
        setTimeout(() => {
            flightHud.set({ toasts: flightHud.get().toasts.filter((t) => !toasts.includes(t)) });
        }, 4200);
    }

    // ---------------------------------------------------------------- recording and results

    private record(sim: GameSim): void {
        const { trace } = this;
        if (sim.mode !== 'tour' || sim.countdown > 0) return;
        if (sim.stats.time >= (trace.path.length / 2) * GHOST_INTERVAL) trace.path.push(sim.probe.x, sim.probe.z);
        if (sim.stats.time >= trace.scores.length) trace.scores.push(sim.score);
    }

    private finish(sim: GameSim): void {
        this.finished = true;
        const reason = sim.over ?? 'abort';
        const { stats } = sim;
        const { records, credits } = profile.get();
        const tour = sim.mode === 'tour';
        const rank = rankFor(stats.score);
        const above = RANKS[RANKS.indexOf(rank) - 1];
        const payout = tour ? creditsFor(stats.score) : 0;
        const fastest = stats.finished && (records.fastest === null || stats.time < records.fastest);
        const result: RunResult = {
            key: this.key++, mode: sim.mode, reason, stats, track: sim.track,
            rank: rank.rank, rankTitle: tr(...rank.title),
            nextRank: above ? { rank: above.rank, missing: above.from - stats.score } : null,
            credits: payout, missions: this.missionsDone, previousBest: records.score,
            records: {
                score: stats.score > records.score,
                fastest,
                topSpeed: stats.topSpeed > records.topSpeed && records.runs > 0,
                maxDistance: stats.maxDistance > records.maxDistance && records.runs > 0,
            },
        };
        if (tour) {
            profile.set({
                credits: credits + payout,
                records: {
                    runs: records.runs + 1,
                    score: Math.max(records.score, stats.score),
                    fastest: fastest ? stats.time : records.fastest,
                    topSpeed: Math.max(records.topSpeed, stats.topSpeed),
                    maxDistance: Math.max(records.maxDistance, stats.maxDistance),
                    totalDistance: records.totalDistance + stats.distance,
                },
            });
            if (stats.score > (this.ghost?.score ?? 0) && this.trace.path.length > 20) {
                this.ghost = { ...this.trace, score: stats.score };
                saveGhost(this.ghost);
            }
        }
        this.lead = 0;
        this.slowFor = 0;
        music.setDuck(0.9);
        // Where .result sits (globals.css): below the path on upright phones, to its right everywhere else
        const upright = window.matchMedia('(max-width: 760px) and (orientation: portrait)').matches;
        this.stage.showFlightPath(sim, upright ? { right: 0, bottom: 0.6 } : { right: Math.min(0.5, 460 / window.innerWidth), bottom: 0 });
        flightHud.set({ result, banner: null, toasts: [], hint: null });
    }

    /** Hand the current numbers to the interface, rounded so that nothing re-renders for noise. */
    private publish(): void {
        const { sim } = this;
        if (!sim) return;
        const { stats, combo } = sim;
        const { eta } = this;
        // The next planet becomes the target as soon as this one is reached, but the forecast is still about this one
        const target = eta !== null && this.approach ? this.approach.body : sim.targetBody;
        const away = target > 0
            ? Math.hypot(sim.system.x(target) - sim.probe.x, sim.system.z(target) - sim.probe.z) / 100
            : Math.max(0, 36 - stats.distanceFromSun);
        const past = this.ghost?.scores;
        const ghostScore = sim.mode === 'tour' && past && stats.time > 1 ? past[Math.floor(stats.time)] : undefined;
        flightHud.set({
            countdown: Math.ceil(sim.countdown),
            speed: Math.round((sim.countdown > 0 ? sim.speed * 1.43 : stats.velocity) * 10) / 10,
            sunDistance: Math.round(stats.distanceFromSun * 100) / 100,
            fuel: Math.round(stats.fuel),
            signal: Math.ceil(sim.signal),
            shield: sim.shield,
            shieldMax: sim.ship.shield,
            heat: Math.round(sim.heat * 20) / 20,
            score: stats.score,
            ghostDelta: ghostScore === undefined ? null : Math.round((stats.score - ghostScore) / 100) * 100,
            multiplier: combo.multiplier,
            chain: Math.round(combo.progress * 50) / 50,
            chainTime: Math.round(clamp(combo.timer / COMBO.window, 0, 1) * 25) / 25,
            target: target > 0 ? planetName(PLANETS[target - 1]) : tr('太陽圏の境界', 'Heliopause'),
            passing: target !== sim.targetBody,
            targetDistance: Math.round(away * 100) / 100,
            eta: eta === null ? null : Math.ceil(eta),
            forecast: this.forecast,
        });
    }

    // ---------------------------------------------------------------- window

    private get lowestRatio(): number {
        return Math.max(0.6, this.stage.quality.pixelRatio * 0.5);
    }

    private setPixelRatio(ratio: number): void {
        this.pixelRatio = clamp(ratio, this.lowestRatio, this.stage.quality.pixelRatio);
        this.stage.setPixelRatio(this.pixelRatio);
    }

    /**
     * Pick a resolution this graphics chip can keep up with, by timing the first view of the flight.
     * Runs once, while the picture is still black.
     */
    private calibrate(sim: GameSim): void {
        this.calibrated = true;
        const times: number[] = [];
        for (let i = 0; i < 7; i++) {
            const from = performance.now();
            this.look(sim);
            this.stage.update(this.frameInfo(sim, 0, 0));
            this.stage.render();
            this.stage.waitForGpu();
            times.push(performance.now() - from);
            // The first frames wake the chip up. A very slow one should not have to do all seven.
            if (i >= 3 && times[i] > 80) break;
        }
        const cost = Math.min(...times.slice(2));
        if (cost > FRAME_BUDGET) this.setPixelRatio(this.pixelRatio * Math.sqrt(FRAME_BUDGET / cost));
    }

    /** Give up resolution, never smoothness, when frames keep arriving late. */
    private watchFrameRate(elapsed: number): void {
        if (elapsed > 0.25) return;
        this.watched += elapsed;
        if (++this.watchedFrames < WATCH_FRAMES) return;
        const average = this.watched / this.watchedFrames;
        this.watched = this.watchedFrames = 0;
        const { cut } = this;
        this.cut = null;
        if (cut && average > cut.average * 0.96) {
            // Fewer pixels did not help, so something else sets the pace (a battery saver, a slow display)
            this.setPixelRatio(cut.ratio);
            this.watchPause = 12;
            return;
        }
        if (this.watchPause > 0) this.watchPause--;
        else if (average > LATE_FRAME && this.pixelRatio > this.lowestRatio) {
            this.cut = { ratio: this.pixelRatio, average };
            this.setPixelRatio(this.pixelRatio * clamp(Math.sqrt(0.0155 / average), 0.7, 0.92));
        }
    }

    private readonly resize = (): void => this.stage.resize();

    private readonly visibility = (): void => {
        if (document.hidden) {
            this.setPaused(true);
            sound.hush();
        } else {
            this.last = performance.now();
            sound.unlock();
        }
    };

    dispose(): void {
        cancelAnimationFrame(this.raf);
        this.raf = 0;
        this.unsubscribe();
        this.unsubscribeLanguage();
        window.removeEventListener('resize', this.resize);
        document.removeEventListener('visibilitychange', this.visibility);
        this.input.dispose();
        this.markers.dispose();
        sound.hush();
        this.stage.dispose();
        flightHud.set({ active: false, paused: false, result: null });
    }
}
