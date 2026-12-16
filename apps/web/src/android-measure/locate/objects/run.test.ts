import { describe, expect, it } from 'vitest';
import { categoryOf } from './categories';
import { HOME_WAIT_MS, LOAD_MOST_MS } from './plan';
import { objectLines } from './report';
import { ObjectsRun } from './run';

const camera = { width: 886, height: 1920 };
const FRAME_MS = 33.3;

function walk(run: ObjectsRun, from: number, seconds: number, settled = true) {
  let time = from;
  let state = run.frame(time, camera, settled);
  const until = from + seconds * 1000;
  while (time + FRAME_MS <= until) {
    time += FRAME_MS;
    state = run.frame(time, camera, settled);
  }
  return { time, state };
}

const text = (run: ObjectsRun) => objectLines(run.report()).join('\n');

describe('the detector in a Locate session', () => {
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

  it('is not loaded before the home is drawn', () => {
    const run = new ObjectsRun(true);
    expect(walk(run, 0, 10, false).state).toBe('waiting');
    expect(run.report()).toMatchObject({ home: 'not reached', readyMs: null, stopped: null });
    expect(text(run)).toContain('not loaded: the session ended while it waited for the home');
    expect(run.frame(10_050, camera, true)).toBe('loading');
    expect(run.report().home).toBe('drawn');
  });

  it('is loaded without the home only after half a minute, and the report says so', () => {
    const run = new ObjectsRun(true);
    expect(walk(run, 0, HOME_WAIT_MS / 1000 - 1, false).state).toBe('waiting');
    expect(walk(run, HOME_WAIT_MS - 900, 2, false).state).toBe('loading');
    run.ready(1200);
    expect(text(run)).toContain(
      'ready in 1200 ms, loaded without the home, which was not drawn after 30 s',
    );
  });

  it('times the session’s frames while it loads apart from those while it runs', () => {
    const run = new ObjectsRun(true);
    let { time, state } = walk(run, 1000, 2);
    expect(state).toBe('loading');
    run.ready(1947);
    ({ time, state } = walk(run, time + FRAME_MS, 10));
    expect(state).toBe('running');
    run.frame(time + 80, camera, true);
    const report = run.report();
    expect(report.loading.count).toBe(60);
    expect(report.loading.median).toBeCloseTo(FRAME_MS, 3);
    expect(report.frame.count).toBe(301);
    expect(report.seconds).toBeCloseTo(10.07, 1);
    expect(report.slowShare).toBeCloseTo(1 / 301, 5);
  });

  it('counts its answers, the pictures it could not take and the objects by category', () => {
    const run = new ObjectsRun(true);
    const { time } = walk(run, 0, 1);
    run.ready(900);
    walk(run, time + FRAME_MS, 20);
    for (let i = 0; i < 110; i++)
      run.detected({
        ms: 160 + (i % 5),
        answerMs: 180 + (i % 7),
        whole: i % 3 === 2,
        categories: ['animals'],
      });
    run.detected({
      ms: 190,
      answerMs: 400,
      whole: true,
      categories: ['people', 'furniture', 'furniture'],
    });
    run.skipped();
    run.skipped();
    run.readback(9, 320, 693);
    run.thermal('light');
    run.thermal('light');
    run.thermal(undefined);
    run.thermal('moderate');
    run.failed('no answer in 30 s');
    run.failed('no answer in 30 s');
    const report = run.report();
    expect(run.answers).toBe(111);
    expect(report.detector.count).toBe(111);
    expect(report.first).toBe(180);
    expect(report.notSent).toBe(2);
    expect(report.perPicture?.animals).toBeCloseTo(110 / 111, 5);
    expect(report.perPicture?.furniture).toBeCloseTo(2 / 111, 5);
    expect(report.thermal).toBe('light → unknown → moderate');
    const lines = text(run);
    expect(lines).toContain(
      '- objects in AR: EfficientDet-Lite0, 8-bit, on the CPU in a worker of the page: ready in 900 ms, loaded once the home was drawn; it ran for 20 s',
    );
    expect(lines).toContain('5.6 answers a second');
    expect(lines).toContain('2 pictures not sent while it was busy');
    expect(lines).toContain(
      '- what it saw, in true proportion: the middle square of 74 pictures, the whole picture of 37',
    );
    expect(lines).toContain(
      'objects per picture: people 0.0, animals 1.0, furniture 0.0, other 0.0',
    );
    expect(lines).toContain('read back at 320 × 693: 9.0 ms median, 9.0 ms p95 (1 runs)');
    expect(lines).toContain('thermal status light → unknown → moderate');
    expect(lines).toContain('- object failures: no answer in 30 s (2 times)');
    expect(lines).not.toMatch(/\bcat\b|\bperson\b/);
  });

  it('stops when the detector does not load, and says why', () => {
    const slow = new ObjectsRun(true);
    walk(slow, 0, 1);
    expect(walk(slow, 1000, LOAD_MOST_MS / 1000 + 1).state).toBe('stopped');
    slow.ready(31_500);
    expect(slow.state).toBe('stopped');
    expect(text(slow)).toContain('off (the detector was not ready in 30 s)');

    const broken = new ObjectsRun(true);
    walk(broken, 0, 1);
    broken.unavailable('no WebAssembly here');
    expect(broken.frame(2000, camera, true)).toBe('stopped');
    expect(text(broken)).toContain('off (no WebAssembly here)');

    const died = new ObjectsRun(true);
    const { time } = walk(died, 0, 1);
    died.ready(800);
    walk(died, time + FRAME_MS, 5);
    died.unavailable('the worker stopped');
    expect(text(died)).toContain('it ran for 5 s, then stopped (the worker stopped)');
  });

  it('adds the tracked animals and their markers to the report', () => {
    const run = new ObjectsRun(true);
    const tracking = {
      pictures: 383,
      animals: 190,
      byDepth: 150,
      byFloor: 22,
      raised: 40,
      unplaced: 6,
      noPosition: 12,
      shown: 2,
      lost: 3,
      returned: 1,
      mostAtOnce: 2,
      people: 0,
      crowded: 14,
      doubted: 5,
    };
    const shared = { pose: 310, hide: 3, keepalive: 12 };
    const lines = objectLines({ ...run.report(), tracking, shared }).join('\n');
    expect(lines).toContain(
      '- animals tracked: 2 shown, 2 at once at most; lost 3 times, back under the same marker once',
    );
    expect(lines).toContain(
      '- two animals close together: 14 sightings within 0.8 m of another animal took no look; 5 returns another animal could have been dropped their name',
    );
    expect(lines).toContain(
      '- their places: 190 boxes of animals in 383 pictures; 150 placed by depth (40 of them off the floor), 22 by the floor under the box, 6 not placed, 12 while Locate had no checked position',
    );
    expect(lines).toContain('- people: not shown, the setting is off');
    expect(
      objectLines({ ...run.report(), tracking: { ...tracking, people: 2 }, people: true, shared }),
    ).toContain('- people: 2 shown as anonymous markers, with no crop, look or name');
    expect(lines).toContain(
      '- markers shared: 310 writes with a place, 3 that only hid a marker, 12 keepalives',
    );
    expect(objectLines({ ...run.report(), tracking, shared: null }).join('\n')).toContain(
      '- markers shared: none, Share position was off',
    );
    expect(objectLines(run.report()).join('\n')).not.toContain('animals tracked');
  });

  it('never loads in a session without the camera picture', () => {
    const run = new ObjectsRun(false);
    expect(walk(run, 0, 40).state).toBe('stopped');
    expect(text(run)).toContain('off (the session has no camera access)');
    expect(text(run)).toContain('camera picture in the session: not granted');
  });
});
