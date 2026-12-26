import React from 'react';
import { tr } from '../lib/i18n';
import Dialog from './Dialog';

const link = (href: string, text: string) => <a href={href} target="_blank" rel="noreferrer">{text}</a>;

/** Attribution required by the licences of the models, textures and fonts. */
const AboutPanel: React.FC<{ onClose: () => void }> = ({ onClose }) => {
    const comma = tr('、', ', ');
    const made = tr('このゲームのために制作', 'made for this game');
    return (
        <Dialog title={tr('クレジット表記', 'Credits')} onClose={onClose}>
            <section className="about">
                <h3>{tr('3Dモデル', '3D models')}</h3>
                <ul>
                    <li>PATHFINDER: {made} (tools/blender)</li>
                    <li>
                        {link('https://sketchfab.com/3d-models/space-fighter-e766136d4871441289d37d44a4bbcd3b', 'Space Fighter')} by Comrade1280{comma}
                        {link('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0')}
                    </li>
                </ul>
                <h3>{tr('惑星のテクスチャ', 'Planet textures')}</h3>
                <ul><li>{link('https://www.solarsystemscope.com/textures/', 'Solar System Scope')}{comma}CC BY 4.0</li></ul>
                <h3>{tr('音楽と音', 'Music and sound')}</h3>
                <ul>
                    <li>Cinematic{comma}Study Buddy: yosihitoyasuda</li>
                    <li>
                        {link('https://freemusicarchive.org/music/holiznacc0/only-in-the-milky-way-part-1', 'Only In The Milky Way')} by HoliznaCC0
                        {tr('(8曲)、', ' (8 tracks), ')}
                        {link('https://creativecommons.org/publicdomain/zero/1.0/', 'CC0 1.0')}
                    </li>
                    <li>
                        {tr('エンジン音', 'Engine sound')}: Satellite Approaching An Unknown Planet 02 by Mattias &quot;MATTIX&quot; Lahoud{comma}
                        {tr('CC BY(再生時に加工)', 'CC BY (altered during playback)')}
                    </li>
                    <li>{tr('そのほかの効果音', 'All other sound effects')}: {made} (tools/audio)</li>
                </ul>
                <h3>{tr('書体', 'Typefaces')}</h3>
                <ul><li>Space Mono{comma}IBM Plex Sans JP (SIL Open Font License 1.1)</li></ul>
                <h3>{tr('ソフトウェア', 'Software')}</h3>
                <ul><li>three.js{comma}React{comma}Next.js (MIT License)</li></ul>
                <h3>{tr('縮尺について', 'About the scale')}</h3>
                <p>
                    {tr(
                        '惑星の軌道半径と質量比は実際の値に合わせています。見やすさと遊びやすさのため、惑星の大きさとスイングバイの重力は誇張しています。',
                        'The planets have their real orbit sizes and mass ratios. Their diameters and their pull during a slingshot are exaggerated, so that you can see and play with them.',
                    )}
                </p>
            </section>
        </Dialog>
    );
};

export default AboutPanel;
