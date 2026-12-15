import { describe, expect, it } from 'vitest';
import { categoryOf, classifierCategoryOf } from './categories';
import { ObjectsMeasure } from './measure';
import { HOME_WAIT_MS, LOAD_MOST_MS, STEPS } from './plan';
import { objectLines } from './report';

const camera = { width: 1920, height: 886 };
const FRAME_MS = 33.3;

function walk(measure: ObjectsMeasure, from: number, seconds: number, settled = true) {
  let time = from;
  let step = measure.frame(time, camera, settled);
  const until = from + seconds * 1000;
  while (time + FRAME_MS <= until) {
    time += FRAME_MS;
    step = measure.frame(time, camera, settled);
  }
  return { time, step };
}

describe('the objects comparison', () => {
  it('sorts the classes of both detectors into the categories of the suggestions', () => {
    expect(['person', 'cat', 'Dog', 'couch', 'tv', 'laptop'].map(categoryOf)).toEqual([
      'people',
      'animals',
      'animals',
      'furniture',
      'furniture',
      'other',
    ]);
    expect(classifierCategoryOf(undefined)).toBe('other');
    expect(classifierCategoryOf({ index: 0, text: 'Smart speaker' })).toBe('other');
    expect(classifierCategoryOf({ index: 0, text: 'Cat' })).toBe('other');
  });

  it('waits for the home, and starts without it only after half a minute', () => {
    const waiting = new ObjectsMeasure(true, null, null);
    expect(walk(waiting, 0, 10, false).step).toBeNull();
    expect(waiting.report()).toMatchObject({ home: 'not reached', phases: [] });
    expect(waiting.report().state).toBe('ended before the first phase');
    expect(waiting.frame(10_050, camera, true)).toMatchObject({ index: 0, phase: 'baseline' });
    expect(waiting.report().home).toBe('drawn');

    const never = new ObjectsMeasure(true, null, null);
    expect(walk(never, 0, HOME_WAIT_MS / 1000 + 1, false).step).toMatchObject({ index: 0 });
    expect(never.report().home).toBe('not drawn');
    expect(objectLines(never.report()).join('\n')).toContain(
      'started without the home: it was not drawn after 30 s',
    );
  });

  it('times a detector only from when its model is ready, and its loading apart', () => {
    const measure = new ObjectsMeasure(true, 8, 40);
    let { time, step } = walk(measure, 1000, STEPS[0].seconds);
    expect(step).toMatchObject({ index: 0, phase: 'baseline', state: 'running' });
    ({ time, step } = walk(measure, time + FRAME_MS, 3));
    expect(step).toMatchObject({ index: 1, phase: 'cpu-int8', state: 'loading', leftS: null });
    measure.ready(1, { ms: 2900, how: 'CPU', error: null });
    measure.ready(1, { ms: 1, how: 'again', error: null });
    expect(walk(measure, time + 80, 10).step).toMatchObject({
      index: 1,
      state: 'running',
      leftS: 16,
    });
    const [baseline, first] = measure.report().phases;
    expect(baseline?.seconds).toBeCloseTo(20, 0);
    expect(baseline?.frame.median).toBeCloseTo(FRAME_MS, 1);
    expect(baseline?.slowShare).toBe(0);
    expect(first?.loaded).toMatchObject({ ms: 2900, how: 'CPU' });
    expect(first?.loading.count).toBeGreaterThan(80);
    expect(first?.seconds).toBeCloseTo(10, 0);
    expect(first?.frame.p95).toBeCloseTo(FRAME_MS, 1);
    expect(measure.report().state).toBe('ended in the phase "cpu-int8"');
  });

  it('passes a detector that cannot run or does not load, and says why', () => {
    const measure = new ObjectsMeasure(true, 8, 40);
    let { time, step } = walk(measure, 0, STEPS[0].seconds + 1);
    expect(step?.phase).toBe('cpu-int8');
    measure.unavailable(1, 'no WebAssembly threads');
    measure.ready(1, { ms: 5, how: 'CPU', error: null });
    step = measure.frame((time += FRAME_MS), camera, true);
    expect(step).toMatchObject({ index: 2, phase: 'cpu-float16', state: 'loading' });
    expect(walk(measure, time, LOAD_MOST_MS / 1000 + 1).step).toMatchObject({
      index: 3,
      phase: 'gpu-float16',
    });
    const { phases } = measure.report();
    expect(phases[1]).toMatchObject({ unavailable: 'no WebAssembly threads', loaded: null });
    expect(phases[2]?.unavailable).toBe('not ready in 30 s');
    const text = objectLines(measure.report()).join('\n');
    expect(text).toContain('| worker, CPU, 8-bit model | not run (no WebAssembly threads) |');
    expect(text).toContain('| worker, GPU | still loading |');
  });

  it('reports each detector’s times, its objects by category and each failure once', () => {
    const measure = new ObjectsMeasure(true, 8, 40);
    const { time } = walk(measure, 0, STEPS[0].seconds + 1);
    measure.thermal(0, 'none');
    measure.thermal(0, 'light');
    measure.ready(1, { ms: 800, how: 'CPU', error: null });
    walk(measure, time + FRAME_MS, 1);
    measure.readback(9, 693, 320);
    measure.readback(11, 693, 320);
    measure.detected(1, {
      ms: 30,
      answerMs: 41,
      categories: ['animals', 'furniture', 'furniture'],
    });
    measure.detected(1, { ms: 34, answerMs: 47, categories: [] });
    measure.skipped(1);
    measure.detected(4, { ms: 1, answerMs: 1, categories: [] });
    measure.failed('worker, CPU', 'it stopped');
    measure.failed('worker, CPU', 'it stopped');
    measure.ended(58);
    const report = measure.report();
    const first = report.phases[1];
    expect(first?.detector).toMatchObject({ count: 2, median: 30, p95: 34 });
    expect(first?.answer.median).toBe(41);
    expect(first?.first).toBe(41);
    expect(first?.skipped).toBe(1);
    expect(first?.perFrame).toEqual({ people: 0, animals: 0.5, furniture: 1, other: 0 });
    expect(report.phases[0]?.thermal).toBe('none → light');
    expect(report.failures).toEqual(['worker, CPU: it stopped (2 times)']);
    expect(report.memory).toEqual({ deviceGb: 8, pageMb: { before: 40, end: 58 } });

    const text = objectLines(report).join('\n');
    expect(text).toContain('objects in AR: ended in the phase "cpu-int8"; started once the home');
    expect(text).toContain('camera picture in the session: granted, 1920 × 886');
    expect(text).toContain('read back at 693 × 320: 9.0 ms median, 11.0 ms p95 (2 runs)');
    expect(text).toContain('| no object model | — | — | 20 s |');
    expect(text).toContain('| worker, CPU, 8-bit model | CPU, in 800 ms |');
    expect(text).toContain(
      '| worker, CPU, 8-bit model | 30.0 ms | 34.0 ms | 2 | 41.0 ms | 47.0 ms | 41.0 ms | 1 | people 0.0, animals 0.5, furniture 1.0, other 0.0 |',
    );
    expect(text).toContain('the way to the app: JPEG in a worker not measured');
    expect(text).not.toMatch(/\bcat\b|\bchair\b/);
  });

  it('keeps the app’s own steps apart and says when every phase is through', () => {
    const measure = new ObjectsMeasure(true, 8, 40);
    let time = 0;
    for (const [index, { phase, seconds }] of STEPS.entries()) {
      measure.frame(time, camera, true);
      measure.ready(index, { ms: 10, how: 'ready', error: null });
      measure.frame((time += FRAME_MS), camera, true);
      if (phase === 'native')
        measure.detected(index, {
          ms: 22,
          answerMs: 60,
          encodeMs: 6,
          decodeMs: 3,
          categories: ['animals'],
        });
      expect(measure.done).toBe(false);
      time += seconds * 1000 + FRAME_MS;
    }
    expect(measure.frame(time, camera, true)).toBeNull();
    expect(measure.done).toBe(true);
    expect(measure.report().state).toBe('measured, every phase');
    const text = objectLines(measure.report()).join('\n');
    expect(text).toContain('| the app, ML Kit | 22.0 ms | 22.0 ms | 1 | 60.0 ms |');
    expect(text).toContain(
      'the way to the app: JPEG in a worker 6.0 ms median, 6.0 ms p95 (1 runs); the app’s decoding 3.0 ms median',
    );
    expect(objectLines(null)).toEqual([]);
    expect(objectLines('not loaded (offline)')).toEqual(['- objects in AR: not loaded (offline)']);
  });
});
