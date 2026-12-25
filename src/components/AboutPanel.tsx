import React from 'react';
import Dialog from './Dialog';

const link = (href: string, text: string) => <a href={href} target="_blank" rel="noreferrer">{text}</a>;

/** Attribution required by the licences of the models, textures and fonts. */
const AboutPanel: React.FC<{ onClose: () => void }> = ({ onClose }) => (
    <Dialog title="クレジット表記" onClose={onClose}>
        <section className="about">
            <h3>3Dモデル</h3>
            <ul>
                <li>PATHFINDER: このゲームのために制作(tools/blender)</li>
                <li>
                    {link('https://sketchfab.com/3d-models/space-fighter-e766136d4871441289d37d44a4bbcd3b', 'Space Fighter')} by Comrade1280、
                    {link('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0')}
                </li>
                <li>
                    {link('https://sketchfab.com/3d-models/lego-885-space-scooter-4c0cf8e15c414061ae7bb7747a3d4c36', 'LEGO 885 - Space Scooter')} by HansWurschd、
                    {link('https://creativecommons.org/licenses/by-nc/4.0/', 'CC BY-NC 4.0')}(非営利に限る)
                </li>
            </ul>
            <h3>惑星のテクスチャ</h3>
            <ul><li>{link('https://www.solarsystemscope.com/textures/', 'Solar System Scope')}、CC BY 4.0</li></ul>
            <h3>音楽と音</h3>
            <ul>
                <li>Cinematic、Study Buddy: yosihitoyasuda</li>
                <li>
                    {link('https://freemusicarchive.org/music/holiznacc0/only-in-the-milky-way-part-1', 'Only In The Milky Way')} by HoliznaCC0(8曲)、
                    {link('https://creativecommons.org/publicdomain/zero/1.0/', 'CC0 1.0')}
                </li>
                <li>エンジン音: Satellite Approaching An Unknown Planet 02 by Mattias &quot;MATTIX&quot; Lahoud、CC BY(再生時に加工)</li>
                <li>そのほかの効果音: このゲームのために制作(tools/audio)</li>
            </ul>
            <h3>書体</h3>
            <ul><li>Space Mono、IBM Plex Sans JP(SIL Open Font License 1.1)</li></ul>
            <h3>ソフトウェア</h3>
            <ul><li>three.js、React、Next.js(MIT License)</li></ul>
            <h3>縮尺について</h3>
            <p>惑星の軌道半径と質量比は実際の値に合わせています。見やすさと遊びやすさのため、惑星の大きさとスイングバイの重力は誇張しています。</p>
        </section>
    </Dialog>
);

export default AboutPanel;
