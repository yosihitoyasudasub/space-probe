// The round map in the corner: the whole solar system on a compressed scale, always ship-up.

import { HELIOPAUSE_AU, PHYSICS_SCALE } from '../lib/constants';
import { SUN } from '../lib/ephemeris';
import { PLANETS } from '../game/planets';
import type { FrameInfo } from '../scene/stage';
import { FORECAST_COLOR } from '../scene/guide';

const AU = PHYSICS_SCALE.AU;
const EDGE = HELIOPAUSE_AU * AU;

const css = (hex: number): string => `#${hex.toString(16).padStart(6, '0')}`;

export class Radar {
    private readonly ctx: CanvasRenderingContext2D | null;
    private size = 0;

    constructor(private readonly canvas: HTMLCanvasElement) {
        this.ctx = canvas.getContext('2d');
    }

    /** Square-root scale: inner planets stay readable while Neptune still fits. */
    private static squeeze(r: number): number {
        return Math.sqrt(Math.min(r, EDGE) / EDGE);
    }

    draw(frame: FrameInfo): void {
        const { ctx, canvas } = this;
        if (!ctx) return;
        const css_ = canvas.clientWidth;
        if (css_ === 0) return;
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const size = Math.round(css_ * ratio);
        if (size !== this.size) {
            this.size = size;
            canvas.width = canvas.height = size;
        }
        const { sim } = frame;
        const { system, probe } = sim;
        const half = size / 2;
        const scale = half * 0.93;
        const sx = system.x(SUN);
        const sz = system.z(SUN);
        const heading = Math.atan2(probe.vx, probe.vz);

        // The Sun is the centre; the map turns so that the ship always flies upwards
        const map = (x: number, z: number): [number, number] => {
            const dx = x - sx;
            const dz = z - sz;
            const r = Radar.squeeze(Math.hypot(dx, dz)) * scale;
            const a = Math.atan2(dx, dz) - heading;
            return [half - Math.sin(a) * r, half - Math.cos(a) * r];
        };

        ctx.clearRect(0, 0, size, size);
        ctx.lineWidth = ratio;
        for (const planet of PLANETS) {
            ctx.beginPath();
            ctx.arc(half, half, Radar.squeeze(planet.rAU * AU) * scale, 0, Math.PI * 2);
            ctx.strokeStyle = 'rgba(244, 237, 220, 0.13)';
            ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(half, half, scale, 0, Math.PI * 2);
        ctx.setLineDash([3 * ratio, 4 * ratio]);
        ctx.strokeStyle = 'rgba(240, 182, 78, 0.55)';
        ctx.stroke();
        ctx.setLineDash([]);

        // Where we have been
        const { track } = sim;
        ctx.beginPath();
        const step = Math.max(1, Math.floor(track.length / 3 / 160)) * 3;
        for (let i = 0; i < track.length; i += step) {
            const [x, y] = map(track[i], track[i + 1]);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = 'rgba(159, 220, 255, 0.55)';
        ctx.lineWidth = 1.2 * ratio;
        ctx.stroke();

        // Where we are going
        const { points, count } = frame.prediction;
        ctx.beginPath();
        for (let i = 0; i < count; i += 6) {
            const [x, y] = map(points[i * 2], points[i * 2 + 1]);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = css(FORECAST_COLOR[frame.forecast ?? 'none']);
        ctx.lineWidth = 1.6 * ratio;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(half, half, 3.2 * ratio, 0, Math.PI * 2);
        ctx.fillStyle = '#ffc36a';
        ctx.fill();

        PLANETS.forEach((planet, i) => {
            const body = i + 1;
            const [x, y] = map(system.x(body), system.z(body));
            const visited = sim.stats.visited.includes(planet.id);
            const r = (body >= 5 ? 3.4 : 2.5) * ratio;
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.globalAlpha = visited ? 0.45 : 1;
            ctx.fillStyle = css(planet.color);
            ctx.fill();
            ctx.globalAlpha = 1;
            if (body === sim.targetBody) {
                ctx.beginPath();
                ctx.arc(x, y, r + 3.5 * ratio, 0, Math.PI * 2);
                ctx.strokeStyle = '#f0b64e';
                ctx.lineWidth = 1.4 * ratio;
                ctx.stroke();
            }
        });

        const [px, py] = map(probe.x, probe.z);
        ctx.beginPath();
        ctx.moveTo(px, py - 6 * ratio);
        ctx.lineTo(px + 4 * ratio, py + 4.5 * ratio);
        ctx.lineTo(px, py + 2.2 * ratio);
        ctx.lineTo(px - 4 * ratio, py + 4.5 * ratio);
        ctx.closePath();
        ctx.fillStyle = '#ffffff';
        ctx.fill();
    }
}
