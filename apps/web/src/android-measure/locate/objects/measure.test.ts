import { describe, expect, it } from 'vitest';
import { categoryOf } from './categories';
import { ObjectsMeasure } from './measure';
import { TOTAL_S } from './plan';
import { objectLines } from './report';
import type { Loaded } from './types';

const loaded = (name: Loaded['name'], how: string): Loaded => ({ name, ms: 800, how, error: null });
const cat = {
  name: 'cat',
  score: 0.8,
  box: [0.1, 0.2, 0.3, 0.4] as [number, number, number, number],
};
const chair = { ...cat, name: 'chair' };
const camera = { width: 1920, height: 1080 };

function ready() {
  const measure = new ObjectsMeasure(true, 8, 40);
  measure.loaded(
    [
      loaded('detector', 'GPU'),
      loaded('segmenter', 'GPU'),
      loaded('embedder', 'CPU (GPU: no context)'),
      { name: 'edgetam', ms: null, how: '', error: 'no WebGPU adapter' },
    ],
    120,
    61.2,
    55,
  );
  measure.mainLoaded(loaded('detector', 'GPU'));
  measure.ready = true;
  return measure;
}

describe('the objects measurement', () => {
  it('sorts the detector’s classes into the categories of the suggestions', () => {
    expect(['person', 'cat', 'Dog', 'couch', 'tv', 'laptop'].map(categoryOf)).toEqual([
      'people',
      'animals',
      'animals',
      'furniture',
      'furniture',
      'other',
    ]);
  });

  it('counts no phase before the models are ready, then times each phase’s frames', () => {
    const waiting = new ObjectsMeasure(true, null, null);
    expect(waiting.frame(0, camera)).toBeNull();
    expect(waiting.report().state).toBe('ended while the models were loading: no phase was run');
    expect(waiting.report().camera).toMatchObject({ frames: 1, withImage: 1, width: 1920 });

    const measure = ready();
    for (let frame = 0; frame <= 30 * 25; frame++) {
      const step = measure.frame(1000 + frame * 33.3, frame % 10 === 0 ? null : camera);
      if (frame === 0) expect(step).toMatchObject({ index: 0, phase: 'baseline' });
    }
    measure.frame(1000 + 30 * 25 * 33.3 + 80, camera);
    measure.worked(12);
    const report = measure.report();
    expect(report.state).toBe(
      'NOT COMPLETE: the session ended in phase 3 of 6 ("detector on the main thread"), 3 later ones did not run',
    );
    expect(report.phases.map(({ phase }) => phase)).toEqual([
      'baseline',
      'detector-worker',
      'detector-main',
    ]);
    expect(report.phases[0]).toMatchObject({ planned: 10, slowShare: 0 });
    expect(report.phases[0]?.frame.median).toBeCloseTo(33.3, 1);
    expect(report.phases[0]?.seconds).toBeCloseTo(10, 0);
    expect(report.phases[2]?.slowShare).toBeGreaterThan(0);
    expect(report.phases[2]?.work).toMatchObject({ count: 1, median: 12 });
    expect(report.camera.withImage).toBeLessThan(report.camera.frames);
    const text = objectLines(report).join('\n');
    expect(text).toContain('| detector in a worker | 12 of 12 s |');
    expect(text).toContain('| detector in a worker, masks from EdgeTAM | not run (20 s planned) |');
    expect(text).toContain(
      'MagicTouch, a mask from a point: not measured: the session ended before its phase',
    );
    expect(text).toContain(
      'EdgeTAM, a mask from a box: not measured: the session ended before its phase',
    );
  });

  it('reports the models’ times, the objects by category and each failure once', () => {
    const measure = ready();
    measure.during = 'hands on; the home as Walk draws it';
    measure.frame(0, camera);
    measure.thermal(0, 'none');
    measure.thermal(0, 'light');
    measure.readback(9, 569, 320);
    measure.readback(11, 569, 320);
    measure.detectedInWorker(30, 41, [cat, chair, chair]);
    measure.detectedInWorker(34, 47, []);
    measure.detectedOnMain(28, [cat]);
    measure.skipped();
    measure.masked({ maskMs: 140, coverage: 0.12, embedMs: 8, dimensions: 1024, error: null });
    measure.masked({ maskMs: 160, coverage: 0.2, embedMs: 10, dimensions: 1024, error: null });
    measure.segmented({ prepMs: 14, encoderMs: 480, decoderMs: 35, coverage: 0.1, error: null });
    measure.failed('edgetam', 'EdgeTAM did not load');
    measure.failed('edgetam', 'EdgeTAM did not load');
    measure.ended(58, 122);
    const report = measure.report();
    expect(report.detector.worker).toMatchObject({ count: 2, median: 30, p95: 34 });
    expect(report.detector.roundTrip.median).toBe(41);
    expect(report.detector.main.count).toBe(1);
    expect(report.detector.skipped).toBe(1);
    expect(report.detector.perFrame).toEqual({
      people: 0,
      animals: 2 / 3,
      furniture: 2 / 3,
      other: 0,
    });
    expect(report.mask).toMatchObject({ dimensions: 1024, coverage: 0.12 });
    expect(report.edgetam.encoderMs).toMatchObject({ count: 1, median: 480 });
    expect(report.phases[0]?.thermal).toBe('none → light');
    expect(report.failures).toEqual(['edgetam: EdgeTAM did not load (2 times)']);
    expect(report.memory).toEqual({
      deviceGb: 8,
      pageMb: { before: 40, loaded: 55, end: 58 },
      workerMb: { loaded: 120, end: 122 },
      fetchedMb: 61.2,
    });

    const text = objectLines(report).join('\n');
    expect(text).toContain('the session while it measured: hands on; the home as Walk draws it');
    expect(text).toContain('camera picture in the session: granted, 1920 × 1080');
    expect(text).toContain(
      'EdgeTAM, a mask from a box: resize 14.0 ms median, 14.0 ms p95 (1 runs); encoder 480.0 ms',
    );
    expect(text).toContain('read back at 569 × 320: 9.0 ms median, 11.0 ms p95 (2 runs)');
    expect(text).toContain('detector on GPU, ready in 800 ms');
    expect(text).toContain('EdgeTAM failed (no WebGPU adapter)');
    expect(text).toContain('| no object models |');
    expect(text).toContain(
      'objects per detector frame: people 0.0, animals 0.7, furniture 0.7, other 0.0',
    );
    expect(text).toContain('appearance vector 8.0 ms median, 10.0 ms p95 (2 runs), 1024 numbers');
    expect(text).toContain('worker heap 120.0 MB with the models, 122.0 MB at the end');
    expect(text).not.toMatch(/\bcat\b|\bchair\b/);
  });

  it('says that every phase was measured once the plan is through', () => {
    const measure = ready();
    measure.frame(0, camera);
    expect(measure.done).toBe(false);
    expect(measure.frame(TOTAL_S * 1000, camera)).toBeNull();
    expect(measure.done).toBe(true);
    expect(measure.report().state).toBe('measured, every phase');
    expect(objectLines(null)).toEqual([]);
  });
});
