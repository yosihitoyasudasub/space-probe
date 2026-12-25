// One sound board and one music player for the whole page, shared by the engine and the menus.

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
