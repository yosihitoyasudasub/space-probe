// One sound board and one music player for the whole page, shared by the engine and the menus.

import { profile } from '../engine/profile';
import { Music } from './music';
import { Sound } from './sound';

export const sound = new Sound();
export const music = new Music();

/** Call from inside a click or key handler: browsers keep audio locked until the first one. */
export function unlockAudio(): void {
    sound.unlock();
    void sound.load();
    music.unlock();
}

/** Follow the player's settings from the title screen on, before any flight. Returns the clean-up. */
export function followSettings(): () => void {
    const apply = () => {
        const { settings } = profile.get();
        sound.setVolume(settings.soundVolume, settings.sound);
        music.configure(settings.music, settings.musicVolume, settings.musicTrack);
    };
    const visibility = () => music.setHidden(document.hidden);
    apply();
    const unsubscribe = profile.subscribe(apply);
    document.addEventListener('visibilitychange', visibility);
    return () => {
        unsubscribe();
        document.removeEventListener('visibilitychange', visibility);
    };
}
