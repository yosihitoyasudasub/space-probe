// Background music, streamed from public/audio/bgm.

import { asset } from '../lib/asset';

export interface MusicTrack {
    name: string;
    path: string;
}

export const MUSIC_TRACKS: readonly MusicTrack[] = [
    { name: 'Cinematic', path: '/audio/bgm/Cinematic.mp3' },
    { name: 'Study Buddy', path: '/audio/bgm/Study Buddy.mp3' },
    // HoliznaCC0, "Only In The Milky Way" parts 1 and 2 (CC0)
    ...['Deja Vu', 'Dreams', 'Love', 'Old Age', 'Boredom', 'Childhood', 'Street Names', 'Anxiety']
        .map((name) => ({ name, path: `/audio/bgm/${name}.mp3` })),
];

/** Setting that plays every track in turn */
export const ALL_TRACKS = 'all';

const TICK = 50;

export class Music {
    private audio: HTMLAudioElement | null = null;
    private track = MUSIC_TRACKS[0].path;
    private all = false;
    private volume = 0.35;
    private enabled = true;
    private allowed = false;
    /** Turned down while something important is happening */
    private duck = 1;
    private current = 0;
    private timer: ReturnType<typeof setInterval> | null = null;

    /** Call from a user gesture; browsers block playback before that. */
    unlock(): void {
        this.allowed = true;
        this.sync();
    }

    configure(enabled: boolean, volume: number, track: string): void {
        this.enabled = enabled;
        this.volume = volume;
        const all = track === ALL_TRACKS;
        // Settings may name a file that no longer exists
        let path = MUSIC_TRACKS.some((t) => t.path === track) ? track : MUSIC_TRACKS[0].path;
        // Start anywhere, but never cut off what is playing already
        if (all) path = this.all || this.audio ? this.track : MUSIC_TRACKS[Math.floor(Math.random() * MUSIC_TRACKS.length)].path;
        this.all = all;
        if (this.audio) this.audio.loop = !all;
        if (path !== this.track) {
            this.track = path;
            if (this.audio) this.audio.src = asset(path);
        }
        this.sync();
    }

    private readonly next = (): void => {
        const i = MUSIC_TRACKS.findIndex((t) => t.path === this.track);
        this.track = MUSIC_TRACKS[(i + 1) % MUSIC_TRACKS.length].path;
        if (this.audio) this.audio.src = asset(this.track);
        this.sync();
    };

    /** @param level 1 = full volume */
    setDuck(level: number): void {
        if (level === this.duck) return;
        this.duck = level;
        this.glide();
    }

    private sync(): void {
        if (!this.allowed) return;
        if (this.enabled) {
            if (!this.audio) {
                // Created on first use only: an <audio> element at page load upsets mobile Safari
                this.audio = new Audio(asset(this.track));
                this.audio.loop = !this.all;
                this.audio.addEventListener('ended', this.next);
                this.audio.volume = 0;
            }
            if (this.audio.paused && !document.hidden) {
                this.audio.play().catch((error) => {
                    // AbortError only means it was paused again before it had begun
                    if (error?.name !== 'AbortError') console.warn('Music could not be started:', error);
                });
            }
        }
        this.glide();
    }

    /** Move towards the wanted volume, then stop the timer. */
    private glide(): void {
        if (this.timer || !this.audio) return;
        this.timer = setInterval(() => {
            const { audio } = this;
            const wanted = this.enabled ? this.volume * this.duck : 0;
            this.current += (wanted - this.current) * 0.17;
            const arrived = Math.abs(wanted - this.current) < 0.004;
            if (arrived) this.current = wanted;
            if (audio) audio.volume = Math.min(1, Math.max(0, this.current));
            if (!arrived) return;
            if (!this.enabled) audio?.pause();
            if (this.timer) clearInterval(this.timer);
            this.timer = null;
        }, TICK);
    }

    /** Tab hidden or shown again. */
    setHidden(hidden: boolean): void {
        if (hidden) this.audio?.pause();
        else this.sync();
    }
}
