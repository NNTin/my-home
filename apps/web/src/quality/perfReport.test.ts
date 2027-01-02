import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { noGpuTimes } from './frameWork';
import type { PerfData } from './governor';
import {
  BUDGETS,
  perfReport,
  modelRows,
  perfRows,
  perfView,
  shortUserAgent,
  type PerfContext,
  gpuRow,
  moveRow,
  sceneRow,
} from './perfReport';

const PERF_COPY = pathToFileURL(
  join(process.cwd(), '../../.claude/skills/my-home-environments/scripts/perf-copy.mjs'),
).href;
const { copiedTable, REPORT_ONLY_ROWS } = (await import(/* @vite-ignore */ PERF_COPY)) as {
  copiedTable(
    text: string,
    device: string,
    build: { counters: boolean },
  ): { ok: boolean; detail: string };
  REPORT_ONLY_ROWS: readonly string[];
};

const data: PerfData = {
  setting: 'auto',
  tier: 'beautiful',
  state: 'settled',
  frames: 412,
  compileRuns: 3,
  heldFrames: 2,
  recentDrawCalls: 0,
  recentFrames: 0,
  medianFrameMs: 16.66,
  p95FrameMs: 24.04,
  refinedFrameMs: 180.25,
  refinedFrames: 3,
  beautifulReady: true,
  steppedDown: undefined,
  stepsDown: [],
  stillMs: undefined,
  stills: 0,
  stillSamples: 0,
  viewerRenders: 4,
  sceneSteps: {
    house: { runs: 1, ms: 203.6 },
    collisions: { runs: 2, ms: 50.2 },
    shell: { runs: 80, ms: 149.5 },
  },
  drawCalls: 134,
  triangles: 17169,
  programs: 7,
  compiles: 7,
  compiled: false,
  lateLinks: [],
  textures: 4,
  textureFiles: 0,
  textureFailures: 0,
  shadowLights: 1,
  litLamps: 6,
  lampChanges: 2,
  lampOutput: 0,
  lightsAtEye: 0,
  sunLight: 1.6,
  environmentLight: 0.15,
  exposure: 1,
  gpu: noGpuTimes(),
  moves: [],
};

const PIXEL =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.6723.58 Mobile Safari/537.36';

const context: PerfContext = {
  commit: 'e49f8121da8338b88e25e4ff26f0aaaaaaaaaaaa',
  view: 'walk, first person, level "Souterrain"',
  phone: true,
  viewport: { width: 844, height: 390 },
  devicePixelRatio: 2.625,
  canvas: { width: 1688, height: 780 },
  userAgent: PIXEL,
  time: new Date('2026-11-21T10:15:30.123Z'),
};

const table = (text: string) =>
  text
    .trimEnd()
    .split('\n')
    .map((line) =>
      line
        .split(/(?<!\\)\|/)
        .slice(1, -1)
        .map((c) => c.trim()),
    );

describe('perfRows', () => {
  it('has a row for each model that was loaded, for the copied report only', () => {
    const chili = { id: 'cat.chili', bytes: 255_164, fetchMs: 12.34, parseMs: 57, triangles: 3000 };
    expect(perfRows(data, true).some((row) => row.name.startsWith('Model'))).toBe(false);
    expect(modelRows([])).toEqual([]);
    expect(modelRows([chili])).toEqual([
      {
        name: 'Model cat.chili',
        value: '255 kB, 3,000 triangles a pose; fetch 12.3 ms, parse 57.0 ms, link and upload –',
        budget: 'parse ≤ 150 ms, link and upload ≤ 100 ms',
      },
    ]);
    expect(modelRows([{ ...chili, warmMs: 40 }])[0]?.value).toContain('link and upload 40.0 ms');
  });

  it('holds the measured values against the budgets of the device class', () => {
    const budget = (phone: boolean, name: string) =>
      perfRows(data, phone).find((r) => r.name === name)?.budget;
    expect(budget(true, 'Draw calls, last frame')).toBe('≤ 150 first view, ≤ 252 whole house');
    expect(budget(false, 'Draw calls, last frame')).toBe('≤ 250 first view, ≤ 400 whole house');
    expect(budget(true, 'Draw calls, last 3 s')).toBe('0 while resting');
    expect(budget(true, 'Triangles')).toBe('≤ 150,000 whole house');
    expect([budget(true, 'Lit lamps'), budget(false, 'Lit lamps')]).toEqual(['≤ 6', '≤ 12']);
    expect([budget(true, 'Lights with shadows'), budget(false, 'Lights with shadows')]).toEqual([
      '≤ 1',
      '≤ 5',
    ]);
    expect([budget(true, 'Frame, median'), budget(false, 'Frame, median')]).toEqual([
      '≤ 33 ms',
      '≤ 17 ms',
    ]);
    expect([budget(true, 'Refined frame'), budget(false, 'Refined frame')]).toEqual([
      '≤ 300 ms',
      'n/a',
    ]);
    expect(budget(true, 'Setting')).toBeUndefined();
  });

  it('says what is not known yet, and what the viewer stepped down to', () => {
    const rows = perfRows(
      {
        ...data,
        medianFrameMs: undefined,
        refinedFrameMs: undefined,
        refinedFrames: 0,
        beautifulReady: false,
        tier: 'fast',
        state: 'moving',
        steppedDown: 'fast',
        stepsDown: ['fast'],
      },
      true,
    );
    const value = (name: string) => rows.find((r) => r.name === name)?.value;
    expect(value('Frame, median')).toBe('–');
    expect(value('Refined frame')).toBe('– (0 drawn)');
    expect(value('Tier')).toBe('fast (beautiful not loaded)');
    expect(value('View')).toBe('moving');
    expect(value('Stepped down')).toBe('yes, to fast');
  });

  it('lists each step down, a desktop’s moving frames losing their ambient occlusion among them', () => {
    const rows = perfRows(
      {
        ...data,
        setting: 'beautiful',
        steppedDown: 'auto',
        stepsDown: ['auto', 'movingOcclusion'],
      },
      false,
    );
    expect(rows.find((r) => r.name === 'Stepped down')?.value).toBe(
      'yes, to auto, then moving frames without ambient occlusion',
    );
    expect(perfRows(data, false).find((r) => r.name === 'Stepped down')?.value).toBe('no');
  });

  it('says what a frame of each kind took on the GPU, and what the last move waited for', () => {
    const value = (shown: PerfData, name: string) =>
      [gpuRow(shown), moveRow(shown)].find((r) => r.name === name)?.value;
    expect(value(data, 'GPU time of a frame, by kind')).toBe('none measured');
    expect(value(data, 'Last move')).toBe('none yet');
    const gpu = {
      ...noGpuTimes(),
      moving: { frames: 1200, ms: 9840 },
      rest: { frames: 3, ms: 36.9 },
      captures: { frames: 1, ms: 61.25 },
    };
    const walk = {
      n: 3,
      source: 'walk',
      at: 5120,
      onGpu: [
        { kind: 'captures' as const, interactive: false, ms: 61.3 },
        { kind: 'moving' as const, interactive: true, ms: null },
      ],
      turns: 1,
      held: { compile: 0, gpu: 0 },
      tier: 'fast',
      firstMs: 15.9,
    };
    expect(value({ ...data, gpu }, 'GPU time of a frame, by kind')).toBe(
      'moving 1,200 × 8.2 ms, at rest 3 × 12.3 ms, captures 1 × 61.3 ms',
    );
    expect(value({ ...data, moves: [walk] }, 'Last move')).toBe(
      'walk: first frame in 1 turn, fast; 2 on the GPU at its start (captures, 61.3 ms; moving, interactive, drawing)',
    );
    const waiting = { ...walk, turns: 40, tier: null, held: { compile: 3, gpu: 37 }, onGpu: [] };
    expect(value({ ...data, moves: [walk, waiting] }, 'Last move')).toBe(
      'walk: no frame yet after 40 turns, 37 held for the GPU, 3 held by a compile; none on the GPU at its start',
    );
  });

  it('says what the last supersampled still took, and how many were drawn', () => {
    const still = (shown: PerfData) =>
      perfRows(shown, false).find((r) => r.name === 'Supersampled still')?.value;
    expect(still(data)).toBe('none drawn');
    expect(still({ ...data, stillMs: 312.44, stills: 2, stillSamples: 16 })).toBe(
      '312.4 ms (2 drawn, 16 frames each)',
    );
  });
});

describe('perfReport', () => {
  const text = perfReport(data, context);
  const lines = table(text);

  it('is one markdown table of three columns', () => {
    expect(lines[0]).toEqual(['`?perf=1`', 'Measured', 'Budget (phone)']);
    expect(text.split('\n')[1]).toBe('| --- | --- | --- |');
    for (const line of text.trimEnd().split('\n')) {
      expect(line.startsWith('| ') && line.endsWith(' |')).toBe(true);
      expect(line.match(/(?<!\\)\|/g)).toHaveLength(4);
    }
    expect(text.endsWith('|\n')).toBe(true);
    expect(text).not.toContain('\n\n');
  });

  it('says how often the viewer rendered, after the readout rows', () => {
    expect(lines).toContainEqual(['Viewer renders', '4', 'none for a camera move']);
  });

  it('says what each step of the scene build cost, in the order they run', () => {
    expect(lines.at(-3)).toEqual([
      'Scene build',
      'house 1 × 204 ms, shell 80 × 150 ms, collisions 2 × 50 ms',
      'the house once for a load',
    ]);
    expect(sceneRow({ ...data, sceneSteps: {} }).value).toBe('none');
  });

  it('ends with the GPU time of a frame of each kind and the last move, off the readout', () => {
    expect(lines.slice(-2)).toEqual([
      ['GPU time of a frame, by kind', 'none measured', ''],
      ['Last move', 'none yet', 'its first frame held for the GPU only behind a frame of a move'],
    ]);
    const shown = perfRows(data, true).map((row) => row.name);
    expect(shown).not.toContain('GPU time of a frame, by kind');
    expect(shown).not.toContain('Last move');
  });

  it('is the table the mobile smoke checks, with the rows the readout leaves to the report', () => {
    for (const phone of [true, false]) {
      const copied = copiedTable(
        perfReport(data, { ...context, phone }),
        phone ? 'phone' : 'desktop',
        { counters: Array.isArray(data.moves) },
      );
      expect(copied.ok, copied.detail).toBe(true);
    }
    const shown = perfRows(data, true).map((row) => row.name);
    expect(REPORT_ONLY_ROWS).toEqual([gpuRow(data).name, moveRow(data).name]);
    expect(REPORT_ONLY_ROWS.filter((name) => shown.includes(name))).toEqual([]);
  });

  it('starts with the context to compare runs', () => {
    expect(lines.slice(2, 10)).toEqual([
      ['Commit', 'e49f812', ''],
      ['Time', '2026-11-21T10:15:30Z', ''],
      ['Device class', 'phone', ''],
      ['Browser', 'Chrome 130, Android 14', ''],
      ['Viewport', '844×390, device pixel ratio 2.63', ''],
      ['Canvas', '1688×780 px', ''],
      ['Mode', 'walk, first person, level "Souterrain"', ''],
      ['Graphics settings', 'defaults', ''],
    ]);
  });

  it('carries every row of the readout, with its budget', () => {
    const rows = perfRows(data, true);
    expect(rows).toHaveLength(17);
    expect(rows.map((row) => row.name)).not.toContain('Viewer renders');
    expect(rows).toContainEqual({ name: 'Texture files', value: '0' });
    expect(perfRows({ ...data, textureFiles: 9, textureFailures: 2 }, true)).toContainEqual({
      name: 'Texture files',
      value: '9, 2 failed',
    });
    expect(lines.slice(10, -4)).toEqual(rows.map((r) => [r.name, r.value, r.budget ?? '']));
    expect(lines.at(-4)).toEqual(['Viewer renders', '4', 'none for a camera move']);
    expect(lines).toContainEqual(['Setting', 'auto', '']);
    expect(lines).toContainEqual(['Tier', 'beautiful', '']);
    expect(lines).toContainEqual([
      'Draw calls, last frame',
      '134',
      '≤ 150 first view, ≤ 252 whole house',
    ]);
    expect(lines).toContainEqual(['Draw calls, last 3 s', '0 (0 frames)', '0 while resting']);
    expect(lines).toContainEqual(['Frame, median', '16.7 ms', '≤ 33 ms']);
    expect(lines).toContainEqual(['Refined frame', '180.3 ms (3 drawn)', '≤ 300 ms']);
  });

  it("names a desktop's budgets on a desktop", () => {
    const desktop = table(perfReport(data, { ...context, phone: false }));
    expect(desktop[0]).toEqual(['`?perf=1`', 'Measured', 'Budget (desktop)']);
    expect(desktop).toContainEqual(['Frame, median', '16.7 ms', '≤ 17 ms']);
    expect(desktop).toContainEqual(['Device class', 'desktop', '']);
  });

  it('says what it does not know, and keeps the table whole', () => {
    const unknown = perfReport(data, {
      ...context,
      commit: undefined,
      canvas: undefined,
      view: 'orbit | a\nb',
    });
    const cells = table(unknown);
    expect(cells).toContainEqual(['Commit', 'unknown', '']);
    expect(cells).toContainEqual(['Canvas', 'unknown', '']);
    expect(unknown).toContain('| Mode | orbit \\| a b | |');
  });
});

describe('shortUserAgent', () => {
  it.each([
    [PIXEL, 'Chrome 130, Android 14'],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4.1 Mobile/15E148 Safari/604.1',
      'Safari 17, iOS 17.4',
    ],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0.6723.37 Mobile/15E148 Safari/604.1',
      'Chrome 130, iOS 17.4',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0',
      'Edge 130, Windows 10.0',
    ],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
      'Safari 18, macOS 10.15',
    ],
    [
      'Mozilla/5.0 (X11; Linux x86_64; rv:131.0) Gecko/20100101 Firefox/131.0',
      'Firefox 131, Linux',
    ],
    [
      'Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36',
      'Samsung Internet 26, Android 14',
    ],
    ['SomethingElse/1.0', 'SomethingElse/1.0'],
    ['', 'unknown'],
  ])('%s', (userAgent, short) => {
    expect(shortUserAgent(userAgent)).toBe(short);
  });
});

describe('perfView', () => {
  const levels = [
    { id: 'ug', name: 'Souterrain', index: 0 },
    { id: 'eg', name: 'Ground floor', index: 1 },
  ];

  it('names the cutaway of an orbit view', () => {
    expect(perfView({ levels, maxLevelIndex: 0 })).toBe('orbit, cutaway at level "Souterrain"');
    expect(perfView({ levels, maxLevelIndex: 2 })).toBe('orbit, whole house with roof');
  });

  it('names the walk view and the level the figure is on', () => {
    const walk = (view: 'first' | 'third', levelId?: string) =>
      perfView({ levels, maxLevelIndex: 2, walk: { view, levelId } });
    expect(walk('first', 'ug')).toBe('walk, first person, level "Souterrain"');
    expect(walk('third', 'eg')).toBe('walk, overview, level "Ground floor"');
    expect(walk('first')).toBe('walk, first person, outdoors');
  });

  it('names a photo viewpoint', () => {
    expect(perfView({ levels, maxLevelIndex: 2, viewpoint: true })).toBe('photo viewpoint');
  });
});

describe('BUDGETS', () => {
  it('are the ones of the design (§10.1)', () => {
    expect(BUDGETS.drawCalls).toEqual({
      default: { phone: 150, desktop: 250 },
      whole: { phone: 252, desktop: 400 },
    });
    expect(BUDGETS.shadowLights).toEqual({ phone: 1, desktop: 5 });
    expect(BUDGETS.litLamps).toEqual({ phone: 6, desktop: 12 });
  });
});
