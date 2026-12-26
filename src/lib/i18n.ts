// Japanese and English. Both versions of a text stand side by side where it is used, so neither is forgotten.

import { createStore, useStore } from './store';

export type Language = 'ja' | 'en';

/** The player's choice; 'auto' follows the browser */
export type LanguageSetting = Language | 'auto';

/** One text in both languages, for tables that are built before the language is known. Read it with `tr(...text)`. */
export type Text = readonly [ja: string, en: string];

/** `known` turns true once the saved choice has been read; the server cannot know it. */
const state = createStore<{ language: Language; known: boolean }>({ language: 'ja', known: false });

/** The text in the current language. Call it while rendering, never when a module loads. */
export const tr = (...[ja, en]: Text): string => (state.get().language === 'en' ? en : ja);

export function setLanguage(setting: LanguageSetting): void {
    const language = setting === 'auto' ? (/^ja\b/i.test(navigator.language) ? 'ja' : 'en') : setting;
    document.documentElement.lang = language;
    state.set({ language, known: true });
}

export const onLanguageChange = state.subscribe;

/** Renders the caller, and with it everything below, again when the language changes. */
export function useLanguage(): { language: Language; known: boolean } {
    return useStore(state, (s) => s);
}
