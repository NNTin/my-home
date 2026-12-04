import { rotate } from '@my-home/shared';
import { Matrix4, PerspectiveCamera, Vector3, Vector4 } from 'three';
import { describe, expect, it } from 'vitest';
import { main, parseArgs } from '../../../locate-replay';
import { between, toHome, toXr, type PlanTransform } from './frame';
import type { Segment } from './map';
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

const DEG = Math.PI / 180;
const seg = (ax: number, az: number, bx: number, bz: number): Segment => ({
  ax,
  az,
  bx,
  bz,
  weight: 1,
});

const ROOM: Segment[] = [
  seg(0, 0, 5.2, 0),
  seg(5.2, 0, 5.2, 3.6),
  seg(5.2, 3.6, 2.4, 3.6),
  seg(1.4, 3.6, 0, 3.6),
  seg(0, 3.6, 0, 0),
  seg(3.1, 0, 3.1, 1.6),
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
    start: { homeId: 'home', figure: { x: 0, y: 0, z: 0, yaw: 0 }, ageS: 10 },
    modelSha256: null,
    map: { segments: ROOM, scored: ROOM, known: [] },
    params: DEFAULT_PARAMS,
    stoppedBy: null,
  };
}

async function syntheticRecording({ between = false } = {}) {
  const log = recordingLog();
  const inXr = toXr(TRUTH, AT_HOME.x, AT_HOME.y, AT_HOME.z);
  for (let i = 0; i < 36; i++) {
    const headingHome = i * 10 * DEG;
    const view = new Matrix4()
      .makeRotationY(headingHome - TRUTH.yaw)
      .setPosition(inXr.x, inXr.y, inXr.z);
    const line: RecordingLine = {
      t: i * 100,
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
  if (between)
    for (let k = 0; k < 8; k++) {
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
  log.add({
    t: 3600,
    kind: 'attempt',
    n: 1,
    from: 0,
    to: 3500,
    points: 0,
    candidates: [],
    refined: null,
    share: 0.5,
    strict: 0.1,
    margin: 0.02,
    outcome: 'small margin',
  });
  return buildRecording(header(), log, null);
}

describe('replaying a recording', () => {
  it('finds the room from a start 0.5 m and 10° off, where the phone did not', async () => {
    const recording = await readRecording(await syntheticRecording());
    const result = replayLocate(recording);
    expect(result.rows).toHaveLength(1);
    const [row] = result.rows;
    expect(row!.recorded).toBe('small margin');
    expect(row!.outcome).toBe('accepted');
    expect(row!.share).toBeGreaterThan(0.8);
    const inXr = toXr(TRUTH, AT_HOME.x, AT_HOME.y, AT_HOME.z);
    const expected = between(PRIOR, TRUTH, inXr.x, inXr.z);
    expect(row!.moveCm!).toBeCloseTo(expected.moveM * 100, -1);
    expect(row!.turnDeg!).toBeCloseTo(expected.turnRad / DEG, 0);
    expect(result.summary).toMatchObject({ attempts: 1, accepted: 1 });
    expect(replayMarkdown(result)).toContain('| accepted | small margin |');
  }, 30_000);

  it('changes its outcome with an override, and decides windows anew when free', async () => {
    const recording = await readRecording(await syntheticRecording());
    expect(replayLocate(recording, { overrides: { fixMargin: 0.99 } }).rows[0]!.outcome).toBe(
      'small margin',
    );
    expect(() => replayLocate(recording, { overrides: { nothing: 1 } })).toThrow(
      'no parameter nothing',
    );
    const free = replayLocate(recording, { free: true });
    expect(free.rows.length).toBe(1);
    expect(free.rows[0]!.recorded).toBeNull();
  }, 30_000);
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

  it('replays only the depth reads the phone used for an attempt, not the ones between', async () => {
    const plain = replayLocate(await readRecording(await syntheticRecording()));
    const mixed = await readRecording(await syntheticRecording({ between: true }));
    expect(mixed.lines.filter((l) => l.kind === 'depth' && l.use === 'between')).toHaveLength(8);
    const replayed = replayLocate(mixed);
    expect(replayed.rows[0]!.frames).toBe(plain.rows[0]!.frames);
    expect(replayed.rows[0]!.points).toBe(plain.rows[0]!.points);
    expect(replayed.rows[0]!.share).toBeCloseTo(plain.rows[0]!.share!, 6);
    expect(replayLocate(mixed, { free: true }).rows[0]!.frames).toBe(plain.rows[0]!.frames + 8);
  }, 30_000);
});
