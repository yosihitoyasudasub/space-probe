// The player's saved progress as a live store. Every change is written to localStorage.

import { Progress, Settings, buyUpgrade, loadProgress, newProgress, saveProgress } from '../game/progress';
import type { UpgradeId } from '../game/upgrades';
import { setLanguage } from '../lib/i18n';
import { createStore } from '../lib/store';

export const profile = createStore<Progress>(newProgress());

let loaded = false;

/** Read the save file. Runs in the browser only, after the first render, so server and client HTML match. */
export function openProfile(): void {
    if (loaded) return;
    loaded = true;
    profile.set(loadProgress());
    const translate = () => setLanguage(profile.get().settings.language);
    translate();
    profile.subscribe(translate);
    profile.subscribe(() => saveProgress(profile.get()));
}

export function changeSettings(patch: Partial<Settings>): void {
    profile.set({ settings: { ...profile.get().settings, ...patch } });
}

export function purchase(id: UpgradeId): boolean {
    const next = buyUpgrade(profile.get(), id);
    if (next) profile.set(next);
    return next !== null;
}

/** Forget credits, upgrades, missions and records, but keep the settings. */
export function eraseProgress(): void {
    profile.set({ ...newProgress(), settings: profile.get().settings, briefed: true });
}
