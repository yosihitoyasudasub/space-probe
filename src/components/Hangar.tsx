import React, { useState } from 'react';
import { sound } from '../audio';
import { changeSettings, profile, purchase } from '../engine/profile';
import { UPGRADES, UpgradeId, nextCost } from '../game/upgrades';
import { useStore } from '../lib/store';
import { SHIP_MODELS } from '../scene/ship';
import Dialog from './Dialog';

const Hangar: React.FC<{ onClose: () => void }> = ({ onClose }) => {
    const credits = useStore(profile, (s) => s.credits);
    const levels = useStore(profile, (s) => s.upgrades);
    const model = useStore(profile, (s) => s.settings.model);
    const [bought, setBought] = useState<UpgradeId | null>(null);

    const buy = (id: UpgradeId) => {
        if (purchase(id)) {
            sound.bought();
            setBought(id);
        } else {
            sound.denied();
        }
    };

    return (
        <Dialog title="ハンガー" aside={<p className="balance">{credits.toLocaleString('en-US')}<span> CR</span></p>} onClose={onClose} className="wide">
            <h3>機体</h3>
            <div className="ships" role="radiogroup" aria-label="機体">
                {SHIP_MODELS.map((ship) => (
                    <button
                        key={ship.id}
                        role="radio"
                        aria-checked={ship.id === model}
                        className={`ship-card ${ship.id === model ? 'chosen' : ''}`}
                        onClick={() => { sound.click(); changeSettings({ model: ship.id }); }}
                    >
                        {/* eslint-disable-next-line @next/next/no-img-element -- small local thumbnail, nothing to optimise */}
                        <img src={ship.path.replace(/\.glb$/, '.webp')} alt="" width={240} height={135} loading="lazy" />
                        <strong>{ship.label}</strong>
                    </button>
                ))}
            </div>
            <p className="note">見た目だけが変わり、性能は同じです。</p>
            <h3>強化</h3>
            <ul className="upgrades">
                {UPGRADES.map((upgrade) => {
                    const level = levels[upgrade.id];
                    const cost = nextCost(upgrade.id, level);
                    const short = cost === null ? 0 : cost - credits;
                    return (
                        <li key={upgrade.id} className={bought === upgrade.id ? 'just-bought' : ''} onAnimationEnd={() => setBought(null)}>
                            <div className="upgrade-name">
                                <strong>{upgrade.name}</strong>
                                <span>{upgrade.description}</span>
                            </div>
                            <div className="upgrade-level">
                                <span className="pips" aria-label={`レベル ${level}/${upgrade.costs.length}`}>
                                    {upgrade.costs.map((_, i) => <i key={i} className={i < level ? 'on' : ''} />)}
                                </span>
                                <span>{upgrade.value(level)}{cost !== null && <> → <b>{upgrade.value(level + 1)}</b></>}</span>
                            </div>
                            {cost === null ? (
                                <span className="maxed">最大</span>
                            ) : (
                                <button className="button buy" onClick={() => buy(upgrade.id)} disabled={short > 0}>
                                    <strong>{cost.toLocaleString('en-US')} CR</strong>
                                    {short > 0 && <span>あと{short.toLocaleString('en-US')}</span>}
                                </button>
                            )}
                        </li>
                    );
                })}
            </ul>
        </Dialog>
    );
};

export default Hangar;
