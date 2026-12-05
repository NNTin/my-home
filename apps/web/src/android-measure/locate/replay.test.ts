import { createHash } from 'node:crypto';
import { readFile, rmdir, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { rotate } from '@my-home/shared';
import { Matrix4, PerspectiveCamera, Vector3, Vector4 } from 'three';
import { describe, expect, it } from 'vitest';
import { main, parseArgs } from '../../../locate-replay';
import { mockHome } from '../../test/fixtures';
import { between, toHome, toXr, type PlanTransform } from './frame';
import { locateMap, type Segment } from './map';
import { DEFAULT_PARAMS } from './params';
import {
  buildRecording,
  readRecording,
  recordingLog,
  toBase64,
  type RecordingHeader,
  type RecordingLine,
} from './recording';
import { replayLocate, replayMarkdown } from './replay';
import { diagnoseReplay } from './replay-diagnostics';
import { replayOverlay } from './replay-overlay';
import { comparisonMarkdown, diagnosticsMarkdown } from './replay-report';

const DEG = Math.PI / 180;
const seg = (ax: number, az: number, bx: number, bz: number): Segment => ({
  ax,
  az,
  bx,
  bz,
  weight: 1,
});

const INNER = { ...seg(3.1, 0, 3.1, 1.6), featureId: 'inner-wall', levelId: 'test-level' };
const ROOM: Segment[] = [
  seg(0, 0, 5.2, 0),
  seg(5.2, 0, 5.2, 3.6),
  seg(5.2, 3.6, 2.4, 3.6),
  seg(1.4, 3.6, 0, 3.6),
  seg(0, 3.6, 0, 0),
  INNER,
];

const TRUTH: PlanTransform = { yaw: 0.4, tx: 1, tz: 0.5, ty: 0 };
const PRIOR: PlanTransform = { yaw: 0.4 + 10 * DEG, tx: 1.45, tz: 0.25, ty: 0 };
const AT_HOME = { x: 1.8, y: 1.5, z: 1.9 };
const WIDTH = 64;
const HEIGHT = 48;
const lens = new PerspectiveCamera(60, WIDTH / HEIGHT, 0.1, 100);

function depthImage(view: Matrix4): Uint16Array {
  const inverse = lens.projectionMatrix.clone().invert();
  const origin = new Vector3().setFromMatrixPosition(view);
  const rotation = new Matrix4().extractRotation(view);
  const o = toHome(TRUTH, origin.x, origin.y, origin.z);
  const values = new Uint16Array(WIDTH * HEIGHT);
  for (let row = 0; row < HEIGHT; row++)
    for (let col = 0; col < WIDTH; col++) {
      const u = (col + 0.5) / WIDTH;
      const v = (row + 0.5) / HEIGHT;
      const near = new Vector4(2 * u - 1, 1 - 2 * v, -1, 1).applyMatrix4(inverse);
      const dir = new Vector3(near.x / near.w, near.y / near.w, near.z / near.w);
      dir.multiplyScalar(1 / -dir.z).applyMatrix4(rotation);
      const [wx, wz] = rotate([dir.x, dir.z], TRUTH.yaw);
      let best = Infinity;
      for (const s of ROOM) {
        const ex = s.bx - s.ax;
        const ez = s.bz - s.az;
        const det = wx * -ez - wz * -ex;
        if (Math.abs(det) < 1e-9) continue;
        const qx = s.ax - o.x;
        const qz = s.az - o.z;
        const t = (qx * -ez - qz * -ex) / det;
        const k = (wx * qz - wz * qx) / det;
        if (t <= 0 || k < 0 || k > 1) continue;
        const y = o.y + t * dir.y;
        if (y < 0 || y > 2.5) continue;
        best = Math.min(best, t);
      }
      values[row * WIDTH + col] = Number.isFinite(best) ? Math.round(best / 0.001) : 0;
    }
  return values;
}

function header(): RecordingHeader {
  return {
    format: 1,
    startedAt: '2026-12-05T10:15:00.000Z',
    endedAt: '2026-12-05T10:15:05.000Z',
    commit: null,
    channel: 'bound',
    browser: 'test',
    depth: {
      asked: 'default',
      usage: 'cpu-optimized',
      format: 'luminance-alpha',
      type: 'smooth',
      pauseResume: true,
      betweenChecksHz: 5,
    },
    planeDetection: false,
    camera: { granted: false, videoType: null },
    start: {
      homeId: 'home',
      figure: { x: 0, y: 0, z: 0, yaw: 0, levelId: 'test-level' },
      ageS: 10,
    },
    modelSha256: null,
    map: { segments: ROOM, scored: ROOM, known: [] },
    params: DEFAULT_PARAMS,
    stoppedBy: null,
  };
}

function addSpin(log: ReturnType<typeof recordingLog>, index: number, views: number) {
  const start = index * 4000;
  const inXr = toXr(TRUTH, AT_HOME.x + index * 0.25, AT_HOME.y, AT_HOME.z);
  for (let i = 0; i < views; i++) {
    const headingHome = i * 10 * DEG;
    const view = new Matrix4()
      .makeRotationY(headingHome - TRUTH.yaw)
      .setPosition(inXr.x, inXr.y, inXr.z);
    const line: RecordingLine = {
      t: start + i * 100,
      kind: 'depth',
      i,
      width: WIDTH,
      height: HEIGHT,
      format: 'luminance-alpha',
      rawValueToMeters: 0.001,
      normDepthBufferFromNormView: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      data: toBase64(new Uint8Array(depthImage(view).buffer)),
      projection: [...lens.projectionMatrix.elements],
      view: [...view.elements],
      floorX: 0,
      plan: PRIOR,
      use: 'fix',
    };
    log.add(line);
  }
  log.add({
    t: start + 3600,
    kind: 'attempt',
    n: index + 1,
    from: start,
    to: start + 3500,
    points: 0,
    candidates: [],
    refined: null,
    share: 0.5,
    strict: 0.1,
    margin: 0.02,
    outcome: 'small margin',
  });
}

async function syntheticRecording({ between = false, spins = 1, views = 36 } = {}) {
  const log = recordingLog();
  for (let i = 0; i < spins; i++) addSpin(log, i, views);
  if (between)
    for (let k = 0; k < 8; k++) {
      const inXr = toXr(TRUTH, AT_HOME.x, AT_HOME.y, AT_HOME.z);
      const view = new Matrix4().makeRotationY(k).setPosition(inXr.x, inXr.y, inXr.z);
      log.add({
        t: 150 + k * 400,
        kind: 'depth',
        i: 100 + k,
        width: WIDTH,
        height: HEIGHT,
        format: 'luminance-alpha',
        rawValueToMeters: 0.001,
        normDepthBufferFromNormView: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        data: toBase64(new Uint8Array(new Uint16Array(WIDTH * HEIGHT).fill(900).buffer)),
        projection: [...lens.projectionMatrix.elements],
        view: [...view.elements],
        floorX: 0,
        plan: PRIOR,
        use: 'between',
      });
    }
  return buildRecording(header(), log, null);
}

describe('replaying a recording', () => {
  it('finds the room from a start 0.5 m and 10° off, where the phone did not', async () => {
    const recording = await readRecording(await syntheticRecording());
    const result = replayLocate(recording);
    expect(result.rows).toHaveLength(1);
    const [row] = result.rows;
    if (!row) throw new Error('the recording has one attempt');
    expect(row.recorded).toBe('small margin');
    expect(row.outcome).toBe('accepted');
    expect(row.share).toBeGreaterThan(0.8);
    const inXr = toXr(TRUTH, AT_HOME.x, AT_HOME.y, AT_HOME.z);
    const expected = between(PRIOR, TRUTH, inXr.x, inXr.z);
    expect(row.moveCm).toBeCloseTo(expected.moveM * 100, -1);
    expect(row.turnDeg).toBeCloseTo(expected.turnRad / DEG, 0);
    expect(result.summary).toMatchObject({ attempts: 1, accepted: 1 });
    expect(replayMarkdown(result)).toContain('| accepted | small margin |');
  }, 30_000);

  it('changes its outcome with an override, and decides windows anew when free', async () => {
    const recording = await readRecording(await syntheticRecording());
    expect(replayLocate(recording, { overrides: { fixMargin: 0.99 } }).rows[0]?.outcome).toBe(
      'small margin',
    );
    expect(() => replayLocate(recording, { overrides: { nothing: 1 } })).toThrow(
      'no parameter nothing',
    );
    const free = replayLocate(recording, { free: true });
    expect(free.rows.length).toBe(1);
    expect(free.rows[0]?.recorded).toBeNull();
  }, 30_000);
});

describe('diagnosing localization and model geometry', () => {
  it('identifies a shifted wall in separate observations and compares the corrected model', async () => {
    const recording = await readRecording(await syntheticRecording({ spins: 2 }));
    const shifted = ROOM.map((wall) =>
      wall.featureId === INNER.featureId ? { ...wall, ax: 3.28, bx: 3.28 } : wall,
    );
    const shiftedInner = shifted.find(({ featureId }) => featureId === INNER.featureId);
    if (!shiftedInner) throw new Error('the mock room contains the shifted inner wall');
    const anotherLevel = { ...shiftedInner, featureId: 'other-wall', levelId: 'other-level' };
    const segments = [...shifted, anotherLevel];
    const before = diagnoseReplay(recording, { map: { segments, scored: segments, known: [] } });
    const after = diagnoseReplay(recording, {});
    expect(before.repeats).toEqual([
      expect.objectContaining({
        surface: expect.objectContaining({ segment: shiftedInner }),
        windows: [1, 2],
      }),
    ]);
    expect(before.repeats[0]?.min).toBeCloseTo(0.18, 1);
    expect(before.repeats[0]?.max).toBeCloseTo(0.18, 1);
    expect(after.repeats).toEqual([]);
    expect(diagnosticsMarkdown(before)).toContain(
      'Repeated in windows 1, 2: test-level / inner-wall',
    );
    expect(comparisonMarkdown(before.result.rows, after.result.rows)).toContain(
      'Compared 2 matching windows',
    );
    const plan = replayOverlay([{ label: 'Baseline <map>', diagnostics: before }]);
    expect(plan).toContain('Baseline &lt;map&gt;');
    expect(plan).toContain('inner-wall');
    expect(plan).toContain('class="matched"');
  }, 30_000);

  it('reports sparse evidence without recommending a wall edit', async () => {
    const recording = await readRecording(await syntheticRecording({ views: 1 }));
    recording.lines.push({ kind: 'reset', t: 3_900, transform: null });
    const run = diagnoseReplay(recording, {});
    expect(run.windows[0]?.limitation).toBe('few wall points');
    expect(run.repeats).toEqual([]);
    expect(diagnosticsMarkdown(run)).toContain('3.90 s (no transform)');
    expect(diagnosticsMarkdown(run)).toContain('No consistent offset');
  });
});

describe('the replay command', () => {
  it('reads its arguments', () => {
    expect(
      parseArgs(['/tmp/r.zip', '--set', 'scoring.full=0.2', '--map', 'current', '--free']),
    ).toEqual({
      file: '/tmp/r.zip',
      overrides: { 'scoring.full': 0.2 },
      map: 'current',
      free: true,
    });
    expect(() => parseArgs([])).toThrow('which recording?');
    expect(() => parseArgs(['a', '--set', 'x'])).toThrow('--set needs name=number');
    expect(() => parseArgs(['a', '--set', 'nope=1'])).toThrow('no parameter nope');
    expect(() => parseArgs(['a', 'b'])).toThrow('one recording at a time');
    expect(() =>
      parseArgs(['a', '--compare-model', 'current', '--compare-setting', 'fixMargin=0.1']),
    ).toThrow('one comparison at a time');
    expect(
      parseArgs(['a', '--diagnose', '--overlay', '--compare-model', '/tmp/home.json']),
    ).toMatchObject({
      diagnose: true,
      overlay: true,
      compare: { kind: 'model', file: '/tmp/home.json' },
    });
  });

  it('prints the replay of the file it is given, and reads nothing else', async () => {
    const bytes = await syntheticRecording();
    const read: string[] = [];
    const text = await main(['/tmp/synthetic.zip', '--set', 'fixMargin=0.99'], async (file) => {
      read.push(file);
      return bytes;
    });
    expect(read).toEqual(['/tmp/synthetic.zip']);
    expect(text).toContain('| small margin | small margin |');
  }, 30_000);

  it('compares one changed setting and writes a private, offline overlay', async () => {
    const bytes = await syntheticRecording();
    const output = await main(
      ['/tmp/synthetic.zip', '--compare-setting', 'fixMargin=0.99', '--overlay'],
      async () => bytes,
    );
    const file = output.match(/Private local plan overlay: `([^`]+)`/)?.[1];
    expect(file).toBeDefined();
    if (!file) return;
    try {
      expect((await stat(file)).mode & 0o777).toBe(0o600);
      expect(await readFile(file, 'utf8')).toContain('Content-Security-Policy');
      expect(output).toContain('lost 1');
      expect(output).toContain('competing poses fit these observations');
    } finally {
      await unlink(file);
      await rmdir(path.dirname(file));
    }
  }, 30_000);

  it('compares the specified model and recognizes the recorded revision', async () => {
    const model = JSON.stringify(mockHome);
    const revision = createHash('sha256').update(model).digest('hex');
    const sample = header();
    const levelId = mockHome.levels[0]?.id;
    if (!levelId) throw new Error('the mock home needs a level');
    sample.start = {
      ...sample.start,
      homeId: mockHome.id,
      figure: { ...sample.start.figure, levelId },
    };
    sample.map = locateMap(mockHome, levelId);
    sample.modelSha256 = revision;
    const bytes = await buildRecording(sample, recordingLog(), null);
    const reads: string[] = [];
    const output = await main(
      ['recorded.zip', '--compare-model', 'candidate.json'],
      async (file) => {
        reads.push(file);
        return file === 'candidate.json' ? new TextEncoder().encode(model) : bytes;
      },
    );
    expect(reads).toEqual(['recorded.zip', 'candidate.json']);
    expect(output).toContain(`Model SHA-256: ${revision}`);
    expect(output).toContain('Both runs use the same model revision.');
  });

  it('replays only the depth reads the phone used for an attempt, not the ones between', async () => {
    const plain = replayLocate(await readRecording(await syntheticRecording()));
    const mixed = await readRecording(await syntheticRecording({ between: true }));
    expect(mixed.lines.filter((l) => l.kind === 'depth' && l.use === 'between')).toHaveLength(8);
    const [replayed] = replayLocate(mixed).rows;
    const [expected] = plain.rows;
    if (!expected || expected.share === null)
      throw new Error('the synthetic recording has a match');
    expect(replayed?.frames).toBe(expected.frames);
    expect(replayed?.points).toBe(expected.points);
    expect(replayed?.share).toBeCloseTo(expected.share, 6);
    expect(replayLocate(mixed, { free: true }).rows[0]?.frames).toBe(expected.frames + 8);
  }, 30_000);
});
