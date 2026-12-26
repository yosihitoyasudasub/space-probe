import { afterEach, describe, expect, it, vi } from 'vitest';
import { ALL_MISSIONS, MISSION_CATEGORIES } from '../../data/missions';
import { PLANETS, planetName } from '../../game/planets';
import { parseProgress } from '../../game/progress';
import { RANKS } from '../../game/scoring';
import { NO_UPGRADES, UPGRADES } from '../../game/upgrades';
import { setLanguage, tr } from '../i18n';

const JAPANESE = /[\u3040-\u30ff\u4e00-\u9fff]/;

afterEach(() => vi.unstubAllGlobals());

const browser = (language: string) => {
    vi.stubGlobal('navigator', { language });
    vi.stubGlobal('document', { documentElement: { lang: '' } });
};

describe('language', () => {
    it('follows the browser unless the player has chosen', () => {
        browser('ja-JP');
        setLanguage('auto');
        expect(tr('はい', 'yes')).toBe('はい');
        setLanguage('en');
        expect(tr('はい', 'yes')).toBe('yes');
        browser('fr-FR');
        setLanguage('auto');
        expect(tr('はい', 'yes')).toBe('yes');
        expect(document.documentElement.lang).toBe('en');
    });

    it('has English for every text in the tables', () => {
        browser('en-US');
        setLanguage('en');
        const english = [
            ...ALL_MISSIONS.flatMap((m) => [tr(...m.title), tr(...m.description)]),
            ...MISSION_CATEGORIES.map((c) => tr(...c.label)),
            ...PLANETS.flatMap((p) => [planetName(p), tr(...p.fact)]),
            ...RANKS.map((r) => tr(...r.title)),
            ...UPGRADES.flatMap((u) => [tr(...u.name), tr(...u.description), u.value(NO_UPGRADES[u.id])]),
        ];
        expect(english.filter((text) => !text || JAPANESE.test(text))).toEqual([]);
    });

    it('repairs saved settings from before', () => {
        const read = (settings: object) => parseProgress(JSON.stringify({ version: 1, settings })).settings;
        expect(read({ language: 'xx' }).language).toBe('auto');
        expect(read({ language: 'en' }).language).toBe('en');
        expect(read({ model: 'lego_scooter' }).model).toBe('pathfinder');
        expect(read({ model: 'space_fighter' }).model).toBe('space_fighter');
    });
});
