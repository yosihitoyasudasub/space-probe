// Labels that stick to things in the 3D world: planet names, the target reticle, the edge arrow and
// floating points. Plain DOM nodes moved with transforms, so text stays sharp and React stays out of it.

import * as THREE from 'three';
import { PHYSICS_SCALE } from '../lib/constants';
import { SUN } from '../lib/ephemeris';
import { PLANETS, planetName } from '../game/planets';
import { tr } from '../lib/i18n';
import type { FrameInfo, Stage } from '../scene/stage';

const POPUPS = 14;

function element(className: string, parent: HTMLElement, text = ''): HTMLDivElement {
    const node = document.createElement('div');
    node.className = className;
    node.textContent = text;
    parent.appendChild(node);
    return node;
}

interface Label {
    root: HTMLDivElement;
    distance: HTMLDivElement;
    text: string;
    visible: boolean;
}

/** A label that would like to be shown this frame */
interface Wish {
    label: Label;
    x: number;
    y: number;
    depth: number;
    text: string;
}

/** Half the width of a label, and its height, in pixels */
const LABEL_HALF_WIDTH = 36;
const LABEL_HEIGHT = 34;

/** Parts of the flight display that labels must not run into (components/FlightHud.tsx) */
const RESERVED = '.hud-corner, .hud-signal, .hud-score, .hud-ship, .objective, .banner, .toast, .hint, .radio';
const RESERVED_REFRESH_MS = 250;

export class Markers {
    private readonly root: HTMLDivElement;
    private readonly planets: Label[];
    /** Each writes one label again in the current language */
    private readonly names: (() => void)[] = [];
    private readonly sun: Label;
    private readonly ghost: Label;
    private readonly target: HTMLDivElement;
    private readonly targetName: HTMLDivElement;
    private readonly targetInfo: HTMLDivElement;
    private readonly arrow: HTMLDivElement;
    private readonly popups: { node: HTMLDivElement; until: number }[] = [];
    private readonly v = new THREE.Vector3();
    private targetText = '';
    /** Where the reticle and its text are, or null */
    private targetAt: { x: number; y: number; leftSide: boolean } | null = null;
    private reserved: DOMRect[] = [];
    private reservedAt = 0;

    constructor(container: HTMLElement) {
        this.root = element('markers', container);
        this.root.setAttribute('aria-hidden', 'true');
        const label = (name: () => string, className = ''): Label => {
            const root = element(`marker ${className}`, this.root);
            const title = element('marker-name', root, name());
            this.names.push(() => { title.textContent = name(); });
            return { root, distance: element('marker-distance', root), text: '', visible: false };
        };
        this.planets = PLANETS.map((p) => {
            const l = label(() => planetName(p));
            l.root.style.setProperty('--tint', `#${p.color.toString(16).padStart(6, '0')}`);
            return l;
        });
        this.sun = label(() => tr('太陽', 'Sun'), 'marker-sun');
        this.ghost = label(() => tr('自己ベスト', 'Your best'), 'marker-ghost');
        this.target = element('target', this.root);
        element('target-frame', this.target);
        const text = element('target-text', this.target);
        this.targetName = element('target-name', text);
        this.targetInfo = element('target-info', text);
        this.arrow = element('target-arrow', this.root);
        for (let i = 0; i < POPUPS; i++) this.popups.push({ node: element('popup', this.root), until: 0 });
    }

    translate(): void {
        this.names.forEach((write) => write());
    }

    /** Project a world position. @returns null when it is behind the camera */
    private project(p: THREE.Vector3, camera: THREE.PerspectiveCamera, width: number, height: number): { x: number; y: number; depth: number } | null {
        const v = this.v.copy(p).applyMatrix4(camera.matrixWorldInverse);
        const depth = -v.z;
        if (depth <= camera.near) return null;
        v.applyMatrix4(camera.projectionMatrix);
        return { x: (v.x * 0.5 + 0.5) * width, y: (-v.y * 0.5 + 0.5) * height, depth };
    }

    private place(label: Label, at: { x: number; y: number } | null, text: string): void {
        const visible = at !== null;
        if (visible !== label.visible) {
            label.visible = visible;
            label.root.style.opacity = visible ? '' : '0';
        }
        if (!at) return;
        label.root.style.transform = `translate3d(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px, 0)`;
        if (text !== label.text) {
            label.text = text;
            label.distance.textContent = text;
        }
    }

    update(stage: Stage, frame: FrameInfo): void {
        const { sim, lead } = frame;
        const { camera } = stage.rig;
        const width = window.innerWidth;
        const height = window.innerHeight;
        const scale = height / (2 * Math.tan((camera.fov * Math.PI) / 360));
        const p = new THREE.Vector3();
        const ended = stage.rig.inEpilogue;
        const targetBody = sim.targetBody;
        const inFlight = !ended && sim.over === null && sim.countdown <= 0;
        this.updateTarget(stage, frame, inFlight, width, height);

        const wishes: Wish[] = [];
        const show = (label: Label, position: THREE.Vector3, radius: number, hidden: boolean) => {
            const at = hidden ? null : this.project(position, camera, width, height);
            // Labels sit above the disc; a planet that fills the view needs no name tag
            const size = at ? (radius * scale) / at.depth : 0;
            const usable = at && size < height * 0.22 && at.x > -60 && at.x < width + 60 && at.y > 0 && at.y < height;
            if (!usable) {
                this.place(label, null, '');
                return;
            }
            const away = position.distanceTo(stage.probePosition) / PHYSICS_SCALE.AU;
            wishes.push({ label, x: at.x, y: at.y - size - 10, depth: at.depth, text: ended ? '' : `${away.toFixed(away < 10 ? 2 : 1)} AU` });
        };
        this.planets.forEach((label, i) => {
            const body = i + 1;
            // The reticle already carries this name, and points to where the planet will be
            const named = this.targetAt !== null && body === targetBody;
            show(label, stage.bodyPosition(sim, body, lead, p), sim.system.radius[body], named);
            label.root.classList.toggle('visited', sim.stats.visited.includes(PLANETS[i].id));
        });
        show(this.sun, stage.bodyPosition(sim, SUN, lead, p), sim.system.radius[SUN], false);
        show(this.ghost, stage.ghostPosition, 1.5, !stage.ghostVisible || stage.ghostPosition.distanceTo(stage.probePosition) < 14);
        this.settle(wishes);
        this.root.classList.toggle('ended', ended);

        const now = performance.now();
        for (const popup of this.popups) {
            if (popup.until && now > popup.until) {
                popup.until = 0;
                popup.node.className = 'popup';
            }
        }
    }

    /** Labels must not cover each other, the target or the flight display: the nearer one wins, the other waits. */
    private settle(wishes: Wish[]): void {
        const now = performance.now();
        if (now - this.reservedAt > RESERVED_REFRESH_MS) {
            this.reservedAt = now;
            this.reserved = Array.from(document.querySelectorAll(RESERVED), (node) => node.getBoundingClientRect());
        }
        const shown: Wish[] = [];
        const target = this.targetAt;
        wishes.sort((a, b) => a.depth - b.depth);
        for (const wish of wishes) {
            const { x, y } = wish;
            const onLabel = shown.some((o) => Math.abs(o.x - x) < LABEL_HALF_WIDTH * 2 && Math.abs(o.y - y) < LABEL_HEIGHT);
            const onTarget = target !== null && Math.abs(y - LABEL_HEIGHT / 2 - target.y) < LABEL_HEIGHT / 2 + 24
                && Math.abs(x - target.x - (target.leftSide ? -45 : 45)) < LABEL_HALF_WIDTH + 70;
            const onDisplay = this.reserved.some((r) => x + LABEL_HALF_WIDTH > r.left && x - LABEL_HALF_WIDTH < r.right && y > r.top && y - LABEL_HEIGHT < r.bottom);
            const free = !onLabel && !onTarget && !onDisplay;
            if (free) shown.push(wish);
            this.place(wish.label, free ? wish : null, wish.text);
        }
    }

    private updateTarget(stage: Stage, frame: FrameInfo, inFlight: boolean, width: number, height: number): void {
        const { sim, approach, lead } = frame;
        const body = sim.targetBody;
        const wanted = inFlight && sim.mode === 'tour' && !(body > 0 && sim.zoneBody === body);
        this.target.style.opacity = wanted ? '' : '0';
        this.targetAt = null;
        if (!wanted) {
            this.arrow.style.opacity = '0';
            return;
        }
        const p = new THREE.Vector3();
        let name: string;
        let info: string;
        if (body > 0) {
            // Aim at where the planet will be, not where it is
            if (approach && approach.body === body) p.set(sim.system.x(body, approach.step), 0, sim.system.z(body, approach.step));
            else stage.bodyPosition(sim, body, lead, p);
            name = planetName(PLANETS[body - 1]);
            info = approach && approach.body === body ? tr(`${(approach.step / 60).toFixed(1)}秒後`, `in ${(approach.step / 60).toFixed(1)} s`) : `${(p.distanceTo(stage.probePosition) / PHYSICS_SCALE.AU).toFixed(2)} AU`;
        } else {
            const { x, z } = stage.probePosition;
            const r = Math.hypot(x, z) || 1;
            p.set((x / r) * 3600, 0, (z / r) * 3600);
            name = tr('太陽圏の境界', 'Heliopause');
            info = `${Math.max(0, 36 - sim.stats.distanceFromSun).toFixed(1)} AU`;
        }
        const { camera } = stage.rig;
        const at = this.project(p, camera, width, height);
        const margin = Math.min(70, width * 0.12);
        const onScreen = at && at.x > margin && at.x < width - margin && at.y > margin && at.y < height - margin;
        let x = at?.x ?? 0;
        let y = at?.y ?? 0;
        if (onScreen) {
            this.arrow.style.opacity = '0';
        } else {
            // Direction on screen, also when the target is behind us
            const v = this.v.copy(p).applyMatrix4(camera.matrixWorldInverse);
            const angle = Math.atan2(-v.y * 0.4, v.x);
            const dx = Math.cos(angle);
            const dy = Math.sin(angle);
            const k = Math.min((width / 2 - margin) / Math.max(Math.abs(dx), 1e-3), (height / 2 - margin * 1.6) / Math.max(Math.abs(dy), 1e-3));
            x = width / 2 + dx * k;
            y = height / 2 + dy * k;
            this.arrow.style.opacity = '';
            this.arrow.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${angle.toFixed(3)}rad)`;
        }
        this.target.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
        const leftSide = x > width * 0.7;
        this.targetAt = { x, y, leftSide };
        this.target.classList.toggle('offscreen', !onScreen);
        this.target.classList.toggle('left-side', leftSide);
        const textLeft = leftSide ? x - 120 : x + 32;
        this.target.classList.toggle('quiet', this.reserved.some((r) =>
            textLeft + 88 > r.left && textLeft < r.right && y + 21 > r.top && y - 21 < r.bottom));
        const text = `${name}|${info}`;
        if (text !== this.targetText) {
            this.targetText = text;
            this.targetName.textContent = name;
            this.targetInfo.textContent = info;
        }
        this.target.dataset.forecast = frame.forecast ?? 'none';
    }

    /** Points that float up from where they were earned. */
    popup(text: string, tone: string, stage: Stage, side = 0): void {
        const at = this.project(stage.probePosition, stage.rig.camera, window.innerWidth, window.innerHeight);
        if (!at) return;
        const slot = this.popups.find((p) => p.until === 0) ?? this.popups.reduce((a, b) => (a.until < b.until ? a : b));
        const { node } = slot;
        const now = performance.now();
        // Several at once are stacked instead of printed on top of each other
        const row = side === 0 ? this.popups.filter((p) => p.until - now > 450).length : 0;
        slot.until = now + 900;
        node.textContent = text;
        node.className = 'popup';
        // Reading the size restarts the CSS animation for a reused node
        void node.offsetWidth;
        node.style.left = `${(at.x + side * 90 + (Math.random() - 0.5) * 24).toFixed(0)}px`;
        node.style.top = `${(at.y - 50 + row * 24).toFixed(0)}px`;
        node.className = `popup show ${tone}`;
    }

    clear(): void {
        for (const popup of this.popups) {
            popup.until = 0;
            popup.node.className = 'popup';
        }
        this.arrow.style.opacity = '0';
        this.target.style.opacity = '0';
    }

    setVisible(visible: boolean): void {
        this.root.style.display = visible ? '' : 'none';
    }

    dispose(): void {
        this.root.remove();
    }
}
