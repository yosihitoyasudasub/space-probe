// Background music, streamed from public/audio/bgm.

export interface MusicTrack {
    name: string;
    path: string;
}

export const MUSIC_TRACKS: readonly MusicTrack[] = [
    { name: 'Cinematic', path: '/audio/bgm/Cinematic.mp3' },
    { name: 'Study Buddy', path: '/audio/bgm/Study Buddy.mp3' },
];

const TICK = 50;

export class Music {
    private audio: HTMLAudioElement | null = null;
    private track = MUSIC_TRACKS[0].path;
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
        // Settings may name a file that no longer exists
        const path = MUSIC_TRACKS.some((t) => t.path === track) ? track : MUSIC_TRACKS[0].path;
        if (path !== this.track) {
            this.track = path;
            if (this.audio) this.audio.src = path;
        }
        this.sync();
    }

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
                this.audio = new Audio(this.track);
                this.audio.loop = true;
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
