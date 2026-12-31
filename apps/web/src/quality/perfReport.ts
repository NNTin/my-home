import { POOL_SIZE, SHADOW_LAMPS } from '../lighting/lamps';
import { modelReports, type ModelReport } from '../actors/report';
import type { PerfData, StepDown } from './governor';
import { SCENE_STEPS } from '../loading/sceneSteps';

export const BUDGETS = {
  drawCalls: { default: { phone: 150, desktop: 250 }, whole: { phone: 251, desktop: 400 } },
  trianglesWhole: 150_000,
  trianglesPerPiece: 5_000,
  shadowLights: { phone: 1 + SHADOW_LAMPS.phone, desktop: 1 + SHADOW_LAMPS.desktop },
  litLamps: POOL_SIZE,
  medianFrameMs: { phone: 33, desktop: 17 },
  modelParseMs: 150,
  modelWarmMs: 100,
  refinedFrameMs: { phone: 300, desktop: undefined },
} as const;

export interface PerfRow {
  name: string;
  value: string;
  budget?: string;
}

const ms = (value: number | undefined) => (value === undefined ? '–' : `${value.toFixed(1)} ms`);
const count = (value: number) => value.toLocaleString('en-US');

const modelRow = ({ id, bytes, triangles, fetchMs, parseMs, warmMs }: ModelReport): PerfRow => ({
  name: `Model ${id}`,
  value: `${Math.round(bytes / 1000)} kB, ${count(triangles)} triangles a pose; fetch ${ms(fetchMs)}, parse ${ms(parseMs)}, link and upload ${ms(warmMs)}`,
  budget: `parse ≤ ${BUDGETS.modelParseMs} ms, link and upload ≤ ${BUDGETS.modelWarmMs} ms`,
});

export const modelRows = (models: readonly ModelReport[] = modelReports()): PerfRow[] =>
  models.map(modelRow);

const stepped = (step: StepDown) =>
  step === 'movingOcclusion' ? 'moving frames without ambient occlusion' : `to ${step}`;

const steppedDown = (steps: readonly StepDown[]) =>
  steps.length ? `yes, ${steps.map(stepped).join(', then ')}` : 'no';

export function perfRows(data: PerfData, phone: boolean): PerfRow[] {
  const device = phone ? 'phone' : 'desktop';
  const calls = BUDGETS.drawCalls;
  const refined = BUDGETS.refinedFrameMs[device];
  return [
    { name: 'Setting', value: data.setting },
    { name: 'Stepped down', value: steppedDown(data.stepsDown) },
    {
      name: 'Tier',
      value: data.beautifulReady ? data.tier : `${data.tier} (beautiful not loaded)`,
    },
    { name: 'View', value: data.state === 'settled' ? 'resting' : 'moving' },
    {
      name: 'Draw calls, last frame',
      value: String(data.drawCalls),
      budget: `≤ ${calls.default[device]} first view, ≤ ${calls.whole[device]} whole house`,
    },
    {
      name: 'Draw calls, last 3 s',
      value: `${data.recentDrawCalls} (${data.recentFrames} frames)`,
      budget: '0 while resting',
    },
    {
      name: 'Triangles',
      value: String(data.triangles),
      budget: `≤ ${count(BUDGETS.trianglesWhole)} whole house`,
    },
    { name: 'Textures', value: String(data.textures) },
    {
      name: 'Texture files',
      value: `${data.textureFiles}${data.textureFailures ? `, ${data.textureFailures} failed` : ''}`,
    },
    {
      name: 'Lit lamps',
      value: `${data.litLamps} (${data.lampChanges} reassigned)`,
      budget: `≤ ${BUDGETS.litLamps[device]}`,
    },
    {
      name: 'Lights with shadows',
      value: String(data.shadowLights),
      budget: `≤ ${BUDGETS.shadowLights[device]}`,
    },
    {
      name: 'Shader programs',
      value: `${data.programs} (${data.compiles} compiled)`,
      budget: 'none compiled by a tier switch',
    },
    {
      name: 'Frame, median',
      value: ms(data.medianFrameMs),
      budget: `≤ ${BUDGETS.medianFrameMs[device]} ms`,
    },
    { name: 'Frame, 95th percentile', value: ms(data.p95FrameMs) },
    {
      name: 'Refined frame',
      value: `${ms(data.refinedFrameMs)} (${data.refinedFrames} drawn)`,
      budget: refined === undefined ? 'n/a' : `≤ ${refined} ms`,
    },
    {
      name: 'Supersampled still',
      value: data.stills
        ? `${ms(data.stillMs)} (${data.stills} drawn, ${data.stillSamples} frames each)`
        : 'none drawn',
    },
    { name: 'Frames', value: String(data.frames) },
  ];
}

export const viewerRow = (data: PerfData): PerfRow => ({
  name: 'Viewer renders',
  value: String(data.viewerRenders),
  budget: 'none for a camera move',
});

export const sceneRow = (data: PerfData): PerfRow => ({
  name: 'Scene build',
  value:
    SCENE_STEPS.flatMap((step) => {
      const cost = data.sceneSteps[step];
      return cost ? [`${step} ${cost.runs} × ${Math.round(cost.ms)} ms`] : [];
    }).join(', ') || 'none',
  budget: 'the house once for a load',
});

export interface PerfContext {
  commit: string | undefined;
  view: string;
  phone: boolean;
  viewport: { width: number; height: number };
  devicePixelRatio: number;
  canvas: { width: number; height: number } | undefined;
  userAgent: string;
  time: Date;
  graphics?: string;
}

const version = (found: RegExpMatchArray | null, parts = 1) =>
  found?.[1]?.split(/[._]/).slice(0, parts).join('.');

export function shortUserAgent(userAgent: string): string {
  const find = (pattern: RegExp, parts?: number) => version(userAgent.match(pattern), parts);
  const browsers: [string, RegExp][] = [
    ['Edge', /Edg(?:e|A|iOS)?\/([\d.]+)/],
    ['Samsung Internet', /SamsungBrowser\/([\d.]+)/],
    ['Opera', /OPR\/([\d.]+)/],
    ['Firefox', /(?:Firefox|FxiOS)\/([\d.]+)/],
    ['Chrome', /(?:Chrome|CriOS)\/([\d.]+)/],
    ['Safari', /Version\/([\d.]+).*Safari\//],
  ];
  const systems: [string, RegExp, number][] = [
    ['Android', /Android ([\d.]+)/, 1],
    ['iOS', /(?:iPhone|CPU) OS ([\d_]+)/, 2],
    ['Windows', /Windows NT ([\d.]+)/, 2],
    ['macOS', /Mac OS X ([\d_.]+)/, 2],
    ['ChromeOS', /CrOS \S+ ([\d.]+)/, 1],
  ];
  const named = <T extends [string, RegExp, ...number[]]>(known: T[]) => {
    for (const [name, pattern, parts] of known) {
      if (pattern.test(userAgent)) return [name, find(pattern, parts)].filter(Boolean).join(' ');
    }
    return undefined;
  };
  const browser = named(browsers);
  const system = named(systems) ?? (/Linux/.test(userAgent) ? 'Linux' : undefined);
  const short = [browser, system].filter(Boolean).join(', ');
  return short || userAgent.slice(0, 60) || 'unknown';
}

const cell = (text: string) => text.replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim();

const size = (s: { width: number; height: number }) => `${s.width}×${s.height}`;

export function perfReport(data: PerfData, context: PerfContext): string {
  const device = context.phone ? 'phone' : 'desktop';
  const about: PerfRow[] = [
    { name: 'Commit', value: context.commit ? context.commit.slice(0, 7) : 'unknown' },
    { name: 'Time', value: context.time.toISOString().replace(/\.\d+Z$/, 'Z') },
    { name: 'Device class', value: device },
    { name: 'Browser', value: shortUserAgent(context.userAgent) },
    {
      name: 'Viewport',
      value: `${size(context.viewport)}, device pixel ratio ${Number(context.devicePixelRatio.toFixed(2))}`,
    },
    { name: 'Canvas', value: context.canvas ? `${size(context.canvas)} px` : 'unknown' },
    { name: 'Mode', value: context.view },
    { name: 'Graphics settings', value: context.graphics ?? 'defaults' },
  ];
  const lines = [
    `| \`?perf=1\` | Measured | Budget (${device}) |`,
    '| --- | --- | --- |',
    ...[
      ...about,
      ...perfRows(data, context.phone),
      viewerRow(data),
      sceneRow(data),
      ...modelRows(),
    ].map((row) =>
      `| ${[row.name, row.value, row.budget ?? ''].map(cell).join(' | ')} |`.replace(/ {2,}/g, ' '),
    ),
  ];
  return `${lines.join('\n')}\n`;
}

export interface PerfViewSource {
  levels: readonly { id: string; name: string; index: number }[];
  maxLevelIndex: number;
  walk?: { view: 'first' | 'third'; levelId: string | undefined };
  viewpoint?: boolean;
}

export function perfView({ levels, maxLevelIndex, walk, viewpoint }: PerfViewSource): string {
  const named = (level: { name: string } | undefined) => (level ? `level "${level.name}"` : '');
  if (walk) {
    const on = levels.find((l) => l.id === walk.levelId);
    const mode = walk.view === 'first' ? 'walk, first person' : 'walk, overview';
    return `${mode}, ${on ? named(on) : 'outdoors'}`;
  }
  if (viewpoint) return 'photo viewpoint';
  const top = levels.find((l) => l.index === maxLevelIndex);
  return top ? `orbit, cutaway at ${named(top)}` : 'orbit, whole house with roof';
}
