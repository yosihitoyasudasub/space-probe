import React from 'react';
import { ALL_MISSIONS, MISSION_CATEGORIES } from '../data/missions';
import { profile } from '../engine/profile';
import { tr } from '../lib/i18n';
import { useStore } from '../lib/store';
import Dialog from './Dialog';

const MissionsPanel: React.FC<{ onClose: () => void }> = ({ onClose }) => {
    const done = useStore(profile, (s) => s.missions);
    return (
        <Dialog title={tr('ミッション', 'Missions')} aside={<p className="balance">{done.length}<span>/{ALL_MISSIONS.length} {tr('達成', 'done')}</span></p>} onClose={onClose}>
            <p className="note">{tr('1回のグランドツアーの中で条件を満たすと達成。報酬は1度だけ受け取れます。', 'Complete each one within a single Grand Tour. Every reward is paid once.')}</p>
            {MISSION_CATEGORIES.map(({ id, label }) => (
                <section key={id}>
                    <h3>{tr(...label)}</h3>
                    <ul className="missions">
                        {ALL_MISSIONS.filter((m) => m.category === id).map((mission) => {
                            const complete = done.includes(mission.id);
                            return (
                                <li key={mission.id} className={complete ? 'done' : ''}>
                                    <svg viewBox="0 0 24 24" role="img" aria-label={complete ? tr('達成済み', 'Done') : tr('未達成', 'Not done yet')}>
                                        <circle cx="12" cy="12" r="8.5" />
                                        {complete && <path d="M8 12.5l3 3 5.5-6.5" />}
                                    </svg>
                                    <div>
                                        <strong>{tr(...mission.title)}</strong>
                                        <span>{tr(...mission.description)}</span>
                                    </div>
                                    <b>{mission.reward} CR</b>
                                </li>
                            );
                        })}
                    </ul>
                </section>
            ))}
        </Dialog>
    );
};

export default MissionsPanel;
