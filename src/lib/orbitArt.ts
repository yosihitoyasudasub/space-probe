// Turns a flight into a line drawing: the title screen's live demo and the poster on the result screen.

import { HELIOPAUSE_AU, PHYSICS_SCALE } from './constants';
import { tr } from './i18n';
import { PLANETS } from '../game/planets';
import type { RunStats } from '../game/sim';

const AU = PHYSICS_SCALE.AU;
const KMS = PHYSICS_SCALE.VELOCITY_TO_KM_PER_SEC;

const IVORY = '244, 237, 220';
const GOLD = '#f0b64e';

/** Keep in step with SPEED_COLOR in scene/ribbon.ts. */
const SPEED_STOPS: readonly [number, number, number, number][] = [
    [15, 51, 107, 230],
    [50, 158, 219, 255],
    [110, 255, 189, 82],
    [220, 255, 87, 46],
];

export function speedColor(kms: number, alpha = 1): string {
    let i = 0;
    while (i < SPEED_STOPS.length - 2 && kms > SPEED_STOPS[i + 1][0]) i++;
    const a = SPEED_STOPS[i];
    const b = SPEED_STOPS[i + 1];
    const t = Math.min(1, Math.max(0, (kms - a[0]) / (b[0] - a[0])));
    const mix = (k: number) => Math.round(a[k] + (b[k] - a[k]) * t);
    return `rgba(${mix(1)}, ${mix(2)}, ${mix(3)}, ${alpha})`;
}

/** World (x, z) to canvas, seen from the north: planets run counter-clockwise. */
export type Projection = (x: number, z: number) => [number, number];

/** Square-root scale, so Mercury and Neptune fit in one picture. */
export function squeezed(cx: number, cy: number, radius: number, reachAU = HELIOPAUSE_AU): Projection {
    return (x, z) => {
        const r = Math.hypot(x, z);
        const k = r > 0 ? (Math.sqrt(r / (reachAU * AU)) * radius) / r : 0;
        return [cx - x * k, cy - z * k];
    };
}

export function linear(cx: number, cy: number, scale: number, x0: number, z0: number): Projection {
    return (x, z) => [cx - (x - x0) * scale, cy - (z - z0) * scale];
}

export function drawOrbits(ctx: CanvasRenderingContext2D, project: Projection, alpha: number, width: number): void {
    ctx.lineWidth = width;
    const circle = (r: number) => {
        ctx.beginPath();
        for (let i = 0; i <= 180; i++) {
            const a = (i / 180) * Math.PI * 2;
            const [x, y] = project(Math.sin(a) * r, Math.cos(a) * r);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        }
        ctx.stroke();
    };
    ctx.strokeStyle = `rgba(${IVORY}, ${alpha})`;
    for (const planet of PLANETS) circle(planet.rAU * AU);
    ctx.setLineDash([width * 3, width * 6]);
    ctx.strokeStyle = `rgba(240, 182, 78, ${Math.min(1, alpha * 2.4)})`;
    circle(HELIOPAUSE_AU * AU);
    ctx.setLineDash([]);
}

/**
 * Draw a flight coloured by speed.
 * @param track x, z, speed triplets
 */
export function drawTrack(
    ctx: CanvasRenderingContext2D, project: Projection, track: readonly number[], width: number, glow: boolean, from = 0, to = track.length / 3,
): void {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const passes: [number, number][] = glow ? [[width * 7, 0.07], [width * 3, 0.16], [width, 1]] : [[width, 1]];
    for (const [w, alpha] of passes) {
        ctx.lineWidth = w;
        for (let i = Math.max(1, from); i < to; i++) {
            const a = (i - 1) * 3;
            const b = i * 3;
            const [x1, y1] = project(track[a], track[a + 1]);
            const [x2, y2] = project(track[b], track[b + 1]);
            ctx.strokeStyle = speedColor(track[b + 2] * KMS, alpha);
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
        }
    }
}

export interface PosterText {
    headline: string;
    rank: string;
    stats: RunStats;
    date: Date;
}

const DISPLAY = '"Space Mono", monospace';
const TEXT = '"IBM Plex Sans JP", sans-serif';

/** The poster offered for download: 4:5, sized for sharing. */
export async function createPoster(track: readonly number[], text: PosterText): Promise<HTMLCanvasElement> {
    // Canvas text silently falls back to a system font unless the web fonts are already loaded
    await Promise.all([`700 40px ${DISPLAY}`, `400 24px ${TEXT}`].map((font) => document.fonts?.load(font, 'A航').catch(() => [])));
    const w = 1080;
    const h = 1350;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas is not available');
    ctx.fillStyle = '#07080b';
    ctx.fillRect(0, 0, w, h);

    const cx = w / 2;
    const cy = 585;
    const radius = 455;
    const reach = Math.max(2.2, Math.min(HELIOPAUSE_AU, text.stats.maxDistance * 1.12));
    const project = squeezed(cx, cy, radius, reach);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, 1080);
    ctx.clip();
    drawOrbits(ctx, project, 0.2, 1.4);
    const sun = ctx.createRadialGradient(cx, cy, 0, cx, cy, 60);
    sun.addColorStop(0, 'rgba(255, 214, 140, 0.9)');
    sun.addColorStop(0.14, 'rgba(255, 190, 90, 0.55)');
    sun.addColorStop(1, 'rgba(255, 150, 50, 0)');
    ctx.fillStyle = sun;
    ctx.fillRect(cx - 60, cy - 60, 120, 120);
    ctx.globalCompositeOperation = 'lighter';
    drawTrack(ctx, project, track, 2.6, true);
    ctx.globalCompositeOperation = 'source-over';
    ctx.restore();

    ctx.fillStyle = `rgb(${IVORY})`;
    ctx.textBaseline = 'alphabetic';
    ctx.font = `700 44px ${DISPLAY}`;
    ctx.fillText('ORBITAL LINES', 64, 96);
    ctx.font = `400 25px ${TEXT}`;
    ctx.fillStyle = `rgba(${IVORY}, 0.7)`;
    ctx.fillText(text.headline, 64, 138);
    ctx.textAlign = 'right';
    const { date } = text;
    ctx.font = `400 22px ${DISPLAY}`;
    ctx.fillText(`${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')}`, w - 64, 92);

    ctx.textAlign = 'left';
    ctx.strokeStyle = `rgba(${IVORY}, 0.3)`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(64, 1104);
    ctx.lineTo(w - 64, 1104);
    ctx.stroke();
    ctx.fillStyle = GOLD;
    ctx.font = `700 150px ${DISPLAY}`;
    ctx.fillText(text.rank, 56, 1256);
    const rankWidth = ctx.measureText(text.rank).width;
    ctx.fillStyle = `rgb(${IVORY})`;
    ctx.font = `700 74px ${DISPLAY}`;
    ctx.fillText(text.stats.score.toLocaleString('en-US'), 56 + rankWidth + 44, 1206);
    ctx.font = `400 25px ${TEXT}`;
    ctx.fillStyle = `rgba(${IVORY}, 0.75)`;
    const { stats } = text;
    ctx.fillText(
        tr(
            `最高 ${stats.topSpeed.toFixed(0)} km/s   到達 ${stats.maxDistance.toFixed(1)} AU   スイングバイ ${stats.slingshots}回`,
            `Top ${stats.topSpeed.toFixed(0)} km/s   Reached ${stats.maxDistance.toFixed(1)} AU   Slingshots ${stats.slingshots}`,
        ),
        56 + rankWidth + 46, 1252,
    );
    return canvas;
}
