import type { LocateMap } from './map';
import type { PlanPoint } from './match';
import { OVERLAY_SCRIPT, OVERLAY_STYLE } from './trajectory-overlay-page';

export interface OverlayPose extends PlanPoint {
  yaw: number | null;
}

export interface OverlaySample {
  t: number;
  raw: PlanPoint & { yaw: number };
  position: (OverlayPose & { status: string; room: string | null }) | null;
}

export interface OverlaySearch {
  t: number;
  floor: boolean;
  views: number;
  status: string;
  verification?: string;
  candidates: (OverlayPose & { score: number })[];
}

export interface TrajectoryOverlayInput {
  title: string;
  map: LocateMap;
  start: OverlayPose;
  samples: readonly OverlaySample[];
  searches: readonly OverlaySearch[];
  resets: readonly number[];
  depth: readonly number[];
  missing: readonly { t: number; reason: string }[];
}

const GAP_MS = 1_000;
const ARROW_MS = 1_000;
const COLOURS = [
  '#1d5bc5',
  '#146645',
  '#a02287',
  '#b94318',
  '#6752a2',
  '#0b7285',
  '#8a6d00',
  '#c2255c',
];
const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const html = (value: string) => value.replace(/[&<>"]/g, (c) => ENTITIES[c] ?? c);
const n = (value: number) => value.toFixed(3);
const seconds = (t: number) => (t / 1000).toFixed(1);

interface Placed extends OverlayPose {
  t: number;
  status: string;
  room: string | null;
  carried: boolean;
}

interface Rigid {
  yaw: number;
  tx: number;
  tz: number;
}

const turned = ({ x, z }: PlanPoint, yaw: number): PlanPoint => ({
  x: x * Math.cos(yaw) + z * Math.sin(yaw),
  z: -x * Math.sin(yaw) + z * Math.cos(yaw),
});

function rigidOf({ raw, position }: OverlaySample): Rigid | null {
  if (!position || position.yaw === null) return null;
  const yaw = position.yaw - raw.yaw;
  const at = turned(raw, yaw);
  return { yaw, tx: position.x - at.x, tz: position.z - at.z };
}

export function placeSamples(samples: readonly OverlaySample[]): Placed[] {
  const known = samples.flatMap((sample) => {
    const rigid = rigidOf(sample);
    return rigid ? [{ t: sample.t, rigid }] : [];
  });
  return samples.flatMap((sample): Placed[] => {
    const { t, raw, position } = sample;
    if (position) return [{ ...position, t, carried: false }];
    let nearest = known[0];
    for (const entry of known)
      if (nearest && Math.abs(entry.t - t) < Math.abs(nearest.t - t)) nearest = entry;
    if (!nearest) return [];
    const at = turned(raw, nearest.rigid.yaw);
    return [
      {
        t,
        x: at.x + nearest.rigid.tx,
        z: at.z + nearest.rigid.tz,
        yaw: raw.yaw + nearest.rigid.yaw,
        status: 'none',
        room: null,
        carried: true,
      },
    ];
  });
}

export function depthGaps(
  depth: readonly number[],
  missing: TrajectoryOverlayInput['missing'],
  end: number,
) {
  const times = [...depth, end];
  return times.flatMap((to, i) => {
    const from = i === 0 ? 0 : (times[i - 1] ?? 0);
    if (to - from < GAP_MS) return [];
    const reasons = new Map<string, number>();
    for (const { t, reason } of missing)
      if (t >= from && t <= to) reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
    const why = [...reasons].map(([reason, count]) => `${reason} ×${count}`).join(', ');
    return [{ from, to, why: why || 'no reason recorded' }];
  });
}

function tip({ x, z, yaw }: OverlayPose, length: number): PlanPoint {
  return yaw === null ? { x, z } : { x: x - length * Math.sin(yaw), z: z - length * Math.cos(yaw) };
}

const line = (a: PlanPoint, b: PlanPoint, kind: string, style = '') =>
  `<line class="${kind}" x1="${n(a.x)}" y1="${n(a.z)}" x2="${n(b.x)}" y2="${n(b.z)}"${style}/>`;

function marker(at: PlanPoint, kind: string, label: string) {
  return `<g class="mark ${kind}"><circle cx="${n(at.x)}" cy="${n(at.z)}" r="0.11"/><title>${html(label)}</title></g>`;
}

function rooms(map: LocateMap) {
  const names = map.recovery?.names ?? [];
  return (map.recovery?.areas ?? []).map((area, i) => {
    const points = area.map(([x, z]) => `${n(x)},${n(z)}`).join(' ');
    const cx = area.reduce((sum, [x]) => sum + x, 0) / area.length;
    const cz = area.reduce((sum, [, z]) => sum + z, 0) / area.length;
    const colour = COLOURS[i % COLOURS.length] ?? '#39414f';
    return `<polygon class="room" points="${points}" fill="${colour}"/><text class="room-name" x="${n(cx)}" y="${n(cz)}">${html(names[i] ?? '')}</text>`;
  });
}

function path(
  placed: readonly Placed[],
  names: readonly string[],
  gaps: ReturnType<typeof depthGaps>,
) {
  const colourOf = (room: string | null) =>
    room === null ? '#39414f' : (COLOURS[names.indexOf(room) % COLOURS.length] ?? '#39414f');
  const parts: string[] = [];
  let arrowAt = -Infinity;
  placed.forEach((at, i) => {
    const next = placed[i + 1];
    if (next) {
      const blind = gaps.some(({ from, to }) => at.t >= from && next.t <= to);
      const kind = `walked${at.carried ? ' carried' : ''}${blind ? ' blind' : ''}`;
      parts.push(line(at, next, kind, ` stroke="${colourOf(at.room)}"`));
    }
    if (at.yaw !== null && at.t - arrowAt >= ARROW_MS) {
      arrowAt = at.t;
      parts.push(line(at, tip(at, 0.28), 'arrow', ` stroke="${colourOf(at.room)}"`));
    }
  });
  return parts;
}

function events(placed: readonly Placed[], resets: readonly number[]) {
  const at = (t: number) =>
    placed.reduce<Placed | undefined>(
      (best, sample) => (!best || Math.abs(sample.t - t) < Math.abs(best.t - t) ? sample : best),
      undefined,
    );
  const marks: string[] = [];
  placed.forEach((sample, i) => {
    const before = placed[i - 1]?.status ?? 'none';
    if (sample.status === before) return;
    if (sample.status === 'tracking' && before !== 'position')
      marks.push(marker(sample, 'fix', `Fix at ${seconds(sample.t)} s`));
    if (sample.status === 'none')
      marks.push(marker(sample, 'lost', `Lost at ${seconds(sample.t)} s`));
  });
  for (const t of resets) {
    const where = at(t);
    if (where) marks.push(marker(where, 'reset', `Tracking reset at ${seconds(t)} s`));
  }
  return marks;
}

function viewBox(map: LocateMap, placed: readonly Placed[]) {
  const xs = [...map.segments.flatMap(({ ax, bx }) => [ax, bx]), ...placed.map(({ x }) => x)];
  const zs = [...map.segments.flatMap(({ az, bz }) => [az, bz]), ...placed.map(({ z }) => z)];
  const x0 = Math.min(0, ...xs) - 0.6;
  const z0 = Math.min(0, ...zs) - 0.6;
  return [x0, z0, Math.max(1, ...xs) - x0 + 0.6, Math.max(1, ...zs) - z0 + 0.6].map(n).join(' ');
}

export function trajectoryOverlay(input: TrajectoryOverlayInput): string {
  const { map, samples, searches, resets, depth, missing, start, title } = input;
  const placed = placeSamples(samples);
  const end = samples.at(-1)?.t ?? 0;
  const gaps = depthGaps(depth, missing, end);
  const names = map.recovery?.names ?? [];
  const data = JSON.stringify({ placed, searches, gaps, end }).replace(/</g, '\\u003c');
  return [
    '<!doctype html><html lang="en"><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">`,
    `<title>${html(title)}</title>`,
    `<style>${OVERLAY_STYLE}</style>`,
    `<h1>${html(title)}</h1>`,
    '<p>Private and local: this page holds positions inside the home. Keep it on this machine.</p>',
    `<svg viewBox="${viewBox(map, placed)}" role="img" aria-label="Walked path over the floor plan">`,
    ...rooms(map),
    ...map.segments.map((wall) =>
      line({ x: wall.ax, z: wall.az }, { x: wall.bx, z: wall.bz }, 'model'),
    ),
    ...path(placed, names, gaps),
    marker(start, 'start', 'Walk-mode start'),
    line(start, tip(start, 0.45), 'start-heading'),
    ...events(placed, resets),
    '<g id="candidates"></g>',
    '<g id="now"><circle r="0.16"/><line/></g>',
    '</svg>',
    `<label>Time <input id="time" type="range" min="0" max="${end}" step="100" value="0"> <output id="clock"></output></label>`,
    '<p id="state" role="status"></p>',
    '<ul class="legend">',
    '<li><span class="key walked-key"></span>walked path, coloured by the room published</li>',
    '<li><span class="key carried-key"></span>no position published: placed with the nearest alignment</li>',
    '<li><span class="key blind-key"></span>no depth</li>',
    '<li><span class="key start-key"></span>walk-mode start · <span class="key fix-key"></span>fix · <span class="key lost-key"></span>lost · <span class="key reset-key"></span>tracking reset</li>',
    '</ul>',
    '<h2>Depth gaps</h2>',
    gaps.length
      ? `<ul>${gaps.map(({ from, to, why }) => `<li>${seconds(from)}–${seconds(to)} s (${seconds(to - from)} s): ${html(why)}</li>`).join('')}</ul>`
      : '<p>None of a second or more.</p>',
    '<h2>Search at this time</h2>',
    '<table id="search"><thead><tr><th>Candidate</th><th>x (m)</th><th>z (m)</th><th>Heading (°)</th><th>Score</th></tr></thead><tbody></tbody></table>',
    `<script type="application/json" id="data">${data}</script>`,
    `<script>${OVERLAY_SCRIPT}</script>`,
    '</html>',
  ].join('\n');
}
