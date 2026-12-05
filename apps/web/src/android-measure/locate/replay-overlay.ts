import type { ReplayDiagnostics, WindowDiagnostic } from './replay-diagnostics';
import type { Segment } from './map';
import type { PlanPoint } from './match';
import type { ReplayPose } from './replay';
import { residualLine } from './replay-report';

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const html = (value: string) => value.replace(/[&<>"]/g, (c) => ENTITIES[c] ?? c);
const n = (value: number) => value.toFixed(3);

function bounds(window: WindowDiagnostic, segments: readonly Segment[]) {
  const coordinates = window.points.flatMap(({ before, fitted }) => [before, fitted]);
  if (window.evidence.before) coordinates.push(window.evidence.before);
  if (window.evidence.after) coordinates.push(window.evidence.after);
  if (window.evidence.rivalPose) coordinates.push(window.evidence.rivalPose);
  if (!coordinates.length)
    coordinates.push(
      ...segments.flatMap(({ ax, az, bx, bz }) => [
        { x: ax, z: az },
        { x: bx, z: bz },
      ]),
    );
  if (!coordinates.length) coordinates.push({ x: 0, z: 0 });
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (const { x, z } of coordinates) {
    x0 = Math.min(x0, x);
    z0 = Math.min(z0, z);
    x1 = Math.max(x1, x);
    z1 = Math.max(z1, z);
  }
  return [x0 - 0.6, z0 - 0.6, x1 - x0 + 1.2, z1 - z0 + 1.2] as const;
}

function line(a: PlanPoint, b: PlanPoint, kind: string) {
  return `<line class="${kind}" x1="${n(a.x)}" y1="${n(a.z)}" x2="${n(b.x)}" y2="${n(b.z)}"/>`;
}

function dot({ x, z }: PlanPoint, kind: string, radius = 0.024) {
  return `<circle class="${kind}" cx="${n(x)}" cy="${n(z)}" r="${radius}"/>`;
}

function heading(pose: ReplayPose | null, kind: string) {
  if (!pose) return '';
  const tip = { x: pose.x - 0.32 * Math.sin(pose.yaw), z: pose.z - 0.32 * Math.cos(pose.yaw) };
  return dot(pose, kind, 0.06) + line(pose, tip, kind);
}

function poseDescription(pose: ReplayPose | null) {
  if (!pose) return 'unavailable';
  return `x ${pose.x.toFixed(2)} m, z ${pose.z.toFixed(2)} m, yaw ${((pose.yaw * 180) / Math.PI).toFixed(1)}°`;
}

function plan(window: WindowDiagnostic, { map, taps }: ReplayDiagnostics) {
  const view = bounds(window, map.segments);
  const scale = { x: view[0] + 0.18, z: view[1] + view[3] - 0.2 };
  return [
    `<svg viewBox="${view.map(n).join(' ')}" role="img" aria-label="Top-down model and fitted observations">`,
    ...map.segments.map((wall) =>
      line({ x: wall.ax, z: wall.az }, { x: wall.bx, z: wall.bz }, 'model'),
    ),
    ...window.surfaces.map(({ segment, points, offset, index }) => {
      const position = { x: (segment.ax + segment.bx) / 2, z: (segment.az + segment.bz) / 2 };
      return `<text class="segment" x="${n(position.x)}" y="${n(position.z)}">${index + 1}<title>${html(segment.featureId ?? 'Scored segment')}, ${points} points, ${(offset * 100).toFixed(1)} cm median</title></text>`;
    }),
    ...window.points.map(({ before }) => dot(before, 'before')),
    ...window.points.map(({ fitted, match }) => dot(fitted, match ? 'matched' : 'unassigned')),
    ...taps.map(
      (tap) =>
        `<g>${dot(tap, 'tap', 0.07)}<title>Recorded tap at ${(tap.t / 1000).toFixed(2)} s</title></g>`,
    ),
    heading(window.evidence.before, 'prior'),
    heading(window.evidence.after, 'fitted'),
    heading(window.evidence.rivalPose, 'rival'),
    line(scale, { x: scale.x + 1, z: scale.z }, 'scale'),
    `<text class="scale-label" x="${n(scale.x)}" y="${n(scale.z - 0.06)}">1 m</text>`,
    '</svg>',
  ].join('\n');
}

function windowCard(window: WindowDiagnostic, diagnostics: ReplayDiagnostics, index: number) {
  const { row, before, after } = window.evidence;
  const time = `${(row.from / 1000).toFixed(2)}–${(row.to / 1000).toFixed(2)} s`;
  return [
    `<details${index === 0 ? ' open' : ''}><summary>Window ${index + 1} · ${row.kind} · ${time} · ${html(row.outcome)}</summary>`,
    `<p>Last depth-frame pose before fitting: ${poseDescription(before)}. After fitting: ${poseDescription(after)}.${row.outcome === 'position only' ? ' The fitted yaw remains a hypothesis.' : ''}</p>`,
    window.limitation ? `<p>Evidence limitation: ${html(window.limitation)}.</p>` : '',
    plan(window, diagnostics),
    '<ul>',
    ...window.surfaces.map(
      (surface) =>
        `<li>${html(residualLine(surface))}${surface.supported ? '' : ' (weak support)'}</li>`,
    ),
    '</ul></details>',
  ].join('\n');
}

export function replayOverlay(runs: readonly { label: string; diagnostics: ReplayDiagnostics }[]) {
  return [
    '<!doctype html><html lang="en"><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">`,
    '<title>Locate replay plans</title>',
    `<style>
      :root { color-scheme: light dark; font: 1rem system-ui; }
      body { max-width: 62rem; margin: 2rem auto; padding: 0 1rem; }
      summary { cursor: pointer; font-weight: 600; }
      details { border-top: 1px solid #9199a3; padding: .8rem 0; }
      svg { max-height: 65vh; width: 100%; background: #f7f8fa; border: 1px solid #9199a3; }
      line { vector-effect: non-scaling-stroke; stroke-width: 1.5; }
      .model, .scale { stroke: #39414f; }
      .before { fill: #9199a3; }
      .matched { fill: #1d5bc5; }
      .unassigned { fill: #b94318; }
      .tap { fill: #a02287; }
      .prior { fill: #6a7482; stroke: #6a7482; }
      .fitted { fill: #146645; stroke: #146645; }
      .rival { fill: #6752a2; stroke: #6752a2; }
      svg text { fill: #1a2535; font-size: .14px; paint-order: stroke; stroke: #f7f8fa; stroke-width: .035; }
    </style>`,
    '<h1>Locate replay plans</h1>',
    '<p>Dark lines show model geometry. Grey dots are matcher inputs before fitting. Blue dots are fitted points assigned to a surface. Orange dots are points without a clear fitted assignment. Magenta dots mark recorded landmark taps. Grey and green headings show the last depth-frame pose before and after fitting. The purple heading is the best distinct rival, when found.</p>',
    '<p>Plan +x points right and +z points down. Segment numbers refer to the scored map for each run. Landmark taps use the pose recorded on the phone and need an independent reference to validate alignment.</p>',
    ...runs.flatMap(({ label, diagnostics }) => [
      `<section><h2>${html(label)}</h2>`,
      ...(diagnostics.windows.length ? [] : ['<p>No replay windows were recorded.</p>']),
      ...diagnostics.windows.map((window, index) => windowCard(window, diagnostics, index)),
      '</section>',
    ]),
    '</html>',
  ].join('\n');
}
