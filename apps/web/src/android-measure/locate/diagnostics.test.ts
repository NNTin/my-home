import { readDiagnosticsRun } from '@my-home/shared/diagnostics';
import { describe, expect, it } from 'vitest';
import { runHeader, runMeta } from '../../../../../packages/shared/test-fixtures/diagnostics';
import { main } from '../../../locate-replay';
import { noGpuTimes } from '../../quality/frameWork';
import { buildRun, droppedOf, frameTimes, startCapture, type CaptureSystem } from './diagnostics';
import { correctionLine, startRecorder } from './recorder';
import { buildRecording, readRecording, recordingLog, type RecordingLine } from './recording';
import { shownViews } from './shown-view';

function called<T extends unknown[]>(run: ((...args: T) => unknown) | undefined, ...args: T) {
  if (!run) throw new Error('not observed');
  run(...args);
}

function fakeSystem() {
  const every = new Map<number, () => void>();
  let page: (() => void) | undefined;
  let longTask: ((ms: number) => void) | undefined;
  let change: ((n: number) => void) | undefined;
  const viewer = {
    count: 10,
    beautiful: 1,
    ms: 50,
    tier: 'fast',
    pixelRatio: 1.5,
    onGpu: [],
    gpu: noGpuTimes(),
  };
  const ar = {
    count: 5,
    beautiful: 0,
    ms: 20,
    tier: 'fast',
    pixelRatio: 1,
    onGpu: [0, 3] as number[],
    gpu: noGpuTimes(),
  };
  const clock = { now: 0 };
  const system: CaptureSystem = {
    now: () => clock.now,
    every(ms, run) {
      every.set(ms, run);
      return () => every.delete(ms);
    },
    frame(run) {
      page = run;
      return () => (page = undefined);
    },
    longTasks(record) {
      longTask = record;
      return () => (longTask = undefined);
    },
    changes(_target, count) {
      change = count;
      return () => (change = undefined);
    },
    thermal: () => Promise.resolve('moderate'),
    heapMb: () => 80,
    pixelRatio: () => 2.625,
    viewer: () => ({ ...viewer }),
    arView: () => ({ ...ar }),
  };
  return {
    system,
    viewer,
    ar,
    clock,
    second: () => called(every.get(1000)),
    page: () => called(page),
    longTask: (ms: number) => called(longTask, ms),
    change: (n: number) => called(change, n),
    stopped: () => every.size === 0 && !page && !longTask && !change,
  };
}

const plan = (tx: number, yaw = 0) => ({ yaw, tx, tz: 0, ty: 0 });

describe('the diagnostics of a session', () => {
  it('counts a frame missed against the usual frame time', () => {
    expect(droppedOf([33, 33, 67, 100, 34], 33.3)).toBe(3);
    expect(droppedOf([50], 0)).toBe(0);
    expect(frameTimes([])).toBeNull();
    expect(frameTimes([10, 20, 30, 40])).toEqual({ p50: 20, p95: 40, max: 40 });
  });

  it('says where a correction was made and how it was applied', () => {
    const check = correctionLine(
      { source: 'check', before: null, after: plan(1) },
      { x: 0, z: 0 },
      5,
    );
    expect(check).toMatchObject({ t: 5, thread: 'main', applied: 'blend', moveM: 0, margin: null });
    const search = correctionLine(
      { source: 'walk search', before: plan(0), after: plan(0.5) },
      { x: 1, z: 1 },
      9,
    );
    expect(search).toMatchObject({ thread: 'worker', applied: 'snap', moveM: 0.5 });
  });

  it('records each change of the view shown, why, and how long the one before lasted', () => {
    const lines: unknown[] = [];
    const showing = shownViews((line) => lines.push(line));
    showing('camera', 'no pose');
    showing('camera', 'no pose');
    showing('home', 'drawn');
    showing('shapes', 'nothing drawn');
    expect(lines).toEqual([
      { kind: 'shown', view: 'camera', why: 'no pose', after: 0 },
      { kind: 'shown', view: 'home', why: 'drawn', after: 2 },
      { kind: 'shown', view: 'shapes', why: 'nothing drawn', after: 1 },
    ]);
  });

  it('logs each second and each correction, and sums them up', async () => {
    const fake = fakeSystem();
    const recorder = startRecorder({ clock: () => 0, video: false, depthHz: 0 });
    expect(recorder.cameraDue()).toBe(false);
    expect(recorder.depthDue()).toBe(false);
    const capture = startCapture(recorder, document.createElement('div'), fake.system);
    capture.layer({ width: 540, height: 1170 });
    await Promise.resolve();
    const frame = (time: number, late: number, work: number) => {
      fake.clock.now = time + late;
      capture.frame(time);
      fake.clock.now += work;
      capture.worked();
    };
    for (let i = 0; i <= 40; i++) frame(i * 33, 2, 5);
    frame(40 * 33 + 99, 30, 12);
    capture.worked();
    fake.page();
    fake.page();
    fake.longTask(120);
    fake.change(7);
    fake.viewer.count = 40;
    fake.viewer.ms = 410;
    fake.viewer.beautiful = 3;
    fake.ar.count = 47;
    fake.ar.ms = 230;
    fake.ar.onGpu = [0, 30, 12];
    fake.viewer.gpu = {
      ...noGpuTimes(),
      moving: { frames: 24, ms: 199.2 },
      rest: { frames: 5, ms: 40 },
      captures: { frames: 1, ms: 61.3 },
    };
    fake.ar.gpu = { ...noGpuTimes(), moving: { frames: 42, ms: 294 } };
    fake.second();
    recorder.correction(
      {
        source: 'walk search',
        applied: 'blend',
        confidence: 0.81234,
        margin: 0.2,
        before: plan(0),
        after: plan(0.25, 0.1),
        computeMs: 41.6,
      },
      { x: 0, z: 0 },
    );
    capture.stop();
    expect(fake.stopped()).toBe(true);

    const bytes = await recorder.finish({
      ...runHeader('home'),
    });
    const lines = (await readRecording(bytes.bytes)).lines;
    const perf = lines.filter((l) => l.kind === 'perf');
    expect(perf[0]).toMatchObject({
      frames: 41,
      dropped: 2,
      lateMs: { p50: 2, p95: 2, max: 30 },
      workMs: { p50: 5, p95: 5, max: 12 },
      busyMs: 217,
      longTasks: 1,
      longTaskMs: 120,
      pageFrames: 2,
      viewerFrames: 30,
      viewerMs: 360,
      viewerBeautiful: 2,
      viewerTier: 'fast',
      arFrames: 42,
      arMs: 210,
      arOnGpu: { mean: 1.31, most: 2 },
      viewerGpu: {
        moving: { frames: 24, ms: 199.2 },
        refine: { frames: 0, ms: 0 },
        rest: { frames: 5, ms: 40 },
        captures: { frames: 1, ms: 61.3 },
      },
      arGpu: { ...noGpuTimes(), moving: { frames: 42, ms: 294 } },
      overlayChanges: 7,
      pixelRatio: 2.625,
      layer: { width: 540, height: 1170 },
      thermal: 'moderate',
      heapMb: 80,
    });
    expect(perf[1]).toMatchObject({
      frames: 0,
      lateMs: null,
      busyMs: 0,
      viewerFrames: 0,
      arFrames: 0,
      arOnGpu: null,
      viewerGpu: null,
      arGpu: null,
      longTasks: 0,
    });
    const correction = lines.find((l) => l.kind === 'correction');
    expect(correction).toMatchObject({
      source: 'walk search',
      thread: 'worker',
      applied: 'blend',
      confidence: 0.812,
      moveM: 0.25,
      turnDeg: 5.7,
      computeMs: 42,
    });
    expect(capture.summary()).toEqual({
      xrFrames: 42,
      dropped: 2,
      frameMs: { p50: 33, p95: 33, max: 99 },
      workMs: { p50: 5, p95: 5, max: 12 },
      longTasks: 1,
      longTaskMs: 120,
      viewerFrames: 30,
      viewerMs: 360,
      arFrames: 42,
      corrections: 1,
      thermal: 'moderate',
    });
  });
});

async function recordingWith(lines: RecordingLine[], video: Uint8Array<ArrayBuffer> | null) {
  const log = recordingLog();
  for (const line of lines) log.add(line);
  return buildRecording(runHeader('home'), log, video);
}

const perfLine = (t: number, frames: number, dropped: number, viewerFrames: number) =>
  ({
    kind: 'perf',
    t,
    frames,
    dropped,
    frameMs: { p50: 33, p95: 70, max: 120 },
    lateMs: { p50: 3, p95: dropped > 0 ? 41 : 6, max: 60 },
    workMs: { p50: 6, p95: dropped > 0 ? 18 : 9, max: 25 },
    busyMs: frames * 7,
    longTasks: dropped > 0 ? 1 : 0,
    longTaskMs: dropped > 0 ? 90 : 0,
    pageFrames: 60,
    viewerFrames,
    viewerMs: viewerFrames * 9,
    viewerBeautiful: t > 1500 ? 1 : 0,
    viewerTier: 'fast',
    viewerPixelRatio: 1.5,
    arFrames: frames,
    arMs: frames * 4,
    arOnGpu: frames ? { mean: dropped > 0 ? 1.9 : 1.2, most: dropped > 0 ? 3 : 2 } : null,
    viewerGpu: {
      moving: { frames: viewerFrames - 1, ms: (viewerFrames - 1) * 8 },
      refine: { frames: 0, ms: 0 },
      rest: { frames: 0, ms: 0 },
      captures: { frames: 1, ms: 60.5 },
    },
    arGpu: frames
      ? {
          moving: { frames, ms: frames * 5 },
          refine: { frames: 0, ms: 0 },
          rest: { frames: 0, ms: 0 },
          captures: { frames: 0, ms: 0 },
        }
      : null,
    overlayChanges: 30,
    pixelRatio: 2.625,
    layer: { width: 540, height: 1170 },
    thermal: t > 1500 ? 'light' : 'none',
    heapMb: 90,
  }) as const satisfies RecordingLine;

describe('a run as it is sent', () => {
  it('holds the camera video only with the frames chosen', async () => {
    const recording = await recordingWith([], new Uint8Array([1, 2, 3]));
    const without = readDiagnosticsRun(buildRun(recording, runMeta(), 'home'), 'home');
    expect(without.entries.map((e) => e.name)).not.toContain('video.webm');
    const chosen = buildRun(recording, runMeta({ frames: true }), 'home');
    expect(readDiagnosticsRun(chosen).entries.map((e) => e.name)).toContain('video.webm');
    expect(() => buildRun(recording, runMeta(), 'other')).toThrow('not of other');
  });

  it('is replayed offline from before the frames on the GPU were counted', async () => {
    const { arOnGpu, ...before } = perfLine(1000, 30, 0, 30);
    expect(arOnGpu).not.toBeNull();
    const run = buildRun(await recordingWith([before], null), runMeta(), 'home');
    const text = await main(['--diagnostics', '/tmp/run.zip'], () => Promise.resolve(run));
    expect(text).toContain(
      'the AR home view, a second: median 30, p95 30, max 30 frames, drawing median 120, p95 120, max 120 ms; frames on the GPU after each, itself included: none, at most unknown',
    );
  });

  it('is replayed offline from before the GPU time of each kind of frame was measured', async () => {
    const { viewerGpu, arGpu, ...before } = perfLine(1000, 30, 0, 30);
    expect(viewerGpu).not.toBeNull();
    expect(arGpu).not.toBeNull();
    const recording = await recordingWith([before], null);
    expect((await readRecording(recording)).lines).toEqual([before]);
    const run = buildRun(recording, runMeta(), 'home');
    const text = await main(['--diagnostics', '/tmp/run.zip'], () => Promise.resolve(run));
    expect(text).toContain(
      'GPU time of a frame, by kind: the home viewer not recorded; the AR home view not recorded',
    );
    expect(text).toContain('frames on the GPU after each, itself included: median 1.2');
  });

  it('is replayed offline: its seconds and corrections', async () => {
    const recording = await recordingWith(
      [
        perfLine(1000, 30, 0, 30),
        perfLine(2000, 18, 12, 29),
        { kind: 'shown', t: 100, view: 'camera', why: 'no pose', after: 0 },
        { kind: 'shown', t: 1100, view: 'home', why: 'drawn', after: 30 },
        { kind: 'shown', t: 1150, view: 'shapes', why: 'nothing drawn', after: 40 },
        { kind: 'shown', t: 1200, view: 'home', why: 'drawn', after: 2 },
        { kind: 'shown', t: 1300, view: 'camera', why: 'no tracking', after: 3 },
        { kind: 'shown', t: 1310, view: 'home', why: 'drawn', after: 1 },
        {
          kind: 'correction',
          t: 2100,
          source: 'walk search',
          thread: 'worker',
          applied: 'snap',
          confidence: 0.7,
          margin: 0.1,
          before: plan(0),
          after: plan(0.4),
          moveM: 0.4,
          turnDeg: 0,
          computeMs: 55,
        },
      ],
      null,
    );
    const run = buildRun(recording, runMeta(), 'home');
    const text = await main(['--diagnostics', '/tmp/run.zip'], async (file) => {
      expect(file).toBe('/tmp/run.zip');
      return run;
    });
    expect(text).toContain('## Diagnostics: walk');
    expect(text).toContain('app 0.8.0 (90, staging)');
    expect(text).toContain(
      'the home viewer under AR, a second: median 29, p95 30, max 30 frames, drawing median 261, p95 270, max 270 ms (tier fast, pixel ratio 1.5); 1 beautiful frames in all',
    );
    expect(text).toContain(
      'AR frame callbacks, p95 of each second: started late median 6.0, p95 41.0, max 41.0 ms, worked median 9.0, p95 18.0, max 18.0 ms; busy median 126, p95 210, max 210 ms a second',
    );
    expect(text).toContain(
      'the AR home view, a second: median 18, p95 30, max 30 frames, drawing median 72, p95 120, max 120 ms; frames on the GPU after each, itself included: median 1.2, p95 1.9, max 1.9, at most 3',
    );
    expect(text).toContain(
      'GPU time of a frame, by kind: the home viewer moving 57 × 8.0 ms, captures 2 × 60.5 ms; the AR home view moving 48 × 5.0 ms',
    );
    expect(text).toContain(
      'why it left the home: no pose 1, nothing drawn 1, no tracking 1; why the flickers: nothing drawn 1, no tracking 1',
    );
    expect(text).toContain('thermal none → light');
    expect(text).toContain(
      'the view shown: 5 changes, 2 of them back within 3 frames; frames of the home 43, of the simple shapes 2, of the camera 31',
    );
    expect(text).toContain('| 2.0 s | 18 | 12 | 126 ms | 1 (90 ms) | 29 | 261 ms | 30 |');
    expect(text).toContain(
      '| 2.1 s | walk search | worker | snap | 40 cm | 0.0° | 0.7 | 0.1 | 55 ms |',
    );
  });
});
