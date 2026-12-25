import React from 'react';
import { ALL_MISSIONS, MISSION_CATEGORIES } from '../data/missions';
import { profile } from '../engine/profile';
import { useStore } from '../lib/store';
import Dialog from './Dialog';

const MissionsPanel: React.FC<{ onClose: () => void }> = ({ onClose }) => {
    const done = useStore(profile, (s) => s.missions);
    return (
        <Dialog title="ミッション" aside={<p className="balance">{done.length}<span>/{ALL_MISSIONS.length} 達成</span></p>} onClose={onClose}>
            <p className="note">1回のグランドツアーの中で条件を満たすと達成。報酬は1度だけ受け取れます。</p>
            {MISSION_CATEGORIES.map(({ id, label }) => (
                <section key={id}>
                    <h3>{label}</h3>
                    <ul className="missions">
                        {ALL_MISSIONS.filter((m) => m.category === id).map((mission) => {
                            const complete = done.includes(mission.id);
                            return (
                                <li key={mission.id} className={complete ? 'done' : ''}>
                                    <svg viewBox="0 0 24 24" role="img" aria-label={complete ? '達成済み' : '未達成'}>
                                        <circle cx="12" cy="12" r="8.5" />
                                        {complete && <path d="M8 12.5l3 3 5.5-6.5" />}
                                    </svg>
                                    <div>
                                        <strong>{mission.title}</strong>
                                        <span>{mission.description}</span>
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
