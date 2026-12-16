import { describe, expect, it } from 'vitest';
import { headline, locateLines, type LocateResult } from './locate-report';

const none = { median: null, p95: null };

const result = (overrides: Partial<LocateResult> = {}): LocateResult => ({
  supported: true,
  requested: ['local-floor', 'depth-sensing'],
  granted: ['local-floor', 'depth-sensing', 'hit-test'],
  channel: 'bound',
  depth: {
    asked: 'raw',
    usage: 'cpu-optimized',
    format: 'luminance-alpha',
    type: 'raw',
    pauseResume: true,
  },
  planeDetection: false,
  start: { inside: true, ageS: 240 },
  map: { segments: 120, scored: 84, known: 80, buildMs: 14.2 },
  fix: {
    attempts: 2,
    ms: 9800,
    points: 400,
    share: 0.74,
    margin: 0.31,
    moveCm: 38,
    turnDeg: 7.5,
    tries: [
      {
        points: 380,
        turnedDeg: 310,
        share: 0.41,
        strict: 0.18,
        margin: 0.02,
        offsetCm: 64,
        turnDeg: 12,
        ms: 4900,
        outcome: 'low matching',
      },
      {
        points: 400,
        turnedDeg: 305,
        share: 0.74,
        strict: 0.33,
        margin: 0.31,
        offsetCm: 38,
        turnDeg: 7.5,
        ms: 4900,
        outcome: 'accepted',
      },
    ],
  },
  checks: {
    count: 12,
    accepted: 10,
    rejected: { 'low matching': 2 },
    correctionCm: { median: 4.1, p95: 9.8 },
    correctionDeg: { median: 0.6, p95: 1.4 },
    sharePct: { median: 68, p95: 81 },
    ms: { median: 21, p95: 35 },
  },
  taps: {
    count: 6,
    matched: 5,
    priorCm: { median: 41, p95: 60 },
    fixCm: { median: 9, p95: 15 },
    currentCm: { median: 7, p95: 12 },
  },
  areas: 3,
  walkedM: 23.4,
  resets: 0,
  resetsWithTransform: 0,
  frames: 9000,
  frame: { median: 33.4, p95: 40 },
  seconds: 310,
  endedBy: 'the End button',
  error: null,
  ...overrides,
});

describe('the Locate report', () => {
  it('records each session with counts, distances and timings', () => {
    const text = locateLines([result(), { failed: 'no walk-mode start' }]).join('\n');
    expect(text).toContain('#### Locate session 1');
    expect(text).toContain(
      'ARCore depth (asked: raw): raw, cpu-optimized, luminance-alpha; pause and resume: yes',
    );
    expect(text).toContain('matching 74 %, margin to the next pose 31 %');
    expect(text).toContain('moved the start by 38.0 cm and 7.5 °');
    expect(text).toContain('checks: 12, accepted 10, rejected: low matching 2');
    expect(text).toContain('with the checks 7.0 cm median, 12.0 cm p95');
    expect(text).toContain('walked 23.4 m through 3 rooms or areas');
    expect(text).toContain('start from walk mode: inside, on a level, 4 min old');
    expect(text).toContain(
      '| 1 | 380 | 310° | 41 % / 18 % | 2 % | 64.0 cm, 12.0 ° | 4900 ms | low matching |',
    );
    expect(text).toContain(
      '| 2 | 400 | 305° | 74 % / 33 % | 31 % | 38.0 cm, 7.5 ° | 4900 ms | accepted |',
    );
    expect(text).toContain('#### Locate session 2\n\n- failed before AR: no walk-mode start');
  });

  it('says when nothing was measured, no fix came or AR was not available', () => {
    expect(locateLines([])).toEqual(['- not measured']);
    const unfixed = locateLines([
      result({
        fix: {
          attempts: 3,
          ms: null,
          points: 210,
          share: null,
          margin: 0.04,
          moveCm: null,
          turnDeg: null,
          tries: [],
        },
        checks: {
          count: 0,
          accepted: 0,
          rejected: {},
          correctionCm: none,
          correctionDeg: none,
          sharePct: none,
          ms: none,
        },
      }),
    ]).join('\n');
    expect(unfixed).toContain('first fix: none');
    expect(
      locateLines([result({ supported: false, error: 'NotSupportedError' })]).join('\n'),
    ).toContain('AR with CPU-optimised depth is not available here');
  });

  it('reports a walking session by what the walking localization used, without the first fix', () => {
    const blank = { ...result().fix, attempts: 0, ms: null, points: 0, share: null, tries: [] };
    const walking = {
      status: 'tracking' as const,
      firstMs: 13653,
      evaluations: 49,
      rooms: 4,
      views: 124,
      noDepth: 3,
      searches: 52,
      wide: 9,
      searchMs: { median: 151, p95: 2219 },
      losses: 1,
      lostMs: 38_040,
    };
    const walked = result({ fix: blank, walking });
    const text = locateLines([walked]).join('\n');
    expect(text).toContain(
      '- walking localization: tracking at the end; first checked position after 13.7 s, lost it once, 38.0 s without one in all; 4 rooms',
    );
    expect(text).toContain(
      '- what it used: 124 depth views, ARCore gave no depth 3 times; 52 searches, 9 of them over the whole level, 49 gave a pose; search time 151 ms median, 2219 ms p95',
    );
    expect(text).toContain(
      'error from the start 41.0 cm median, 60.0 cm p95, at the first checked position 9.0 cm median, 15.0 cm p95, at the current position 7.0 cm median, 12.0 cm p95',
    );
    expect(text).not.toContain('first fix');
    expect(text).not.toContain('wall points');
    expect(text).not.toContain('- checks:');
    expect(text).not.toContain('Attempt');
    expect(headline(walked)).toBeUndefined();
    const unchecked = result({ fix: blank, walking: { ...walking, firstMs: null } });
    expect(locateLines([unchecked]).join('\n')).toContain('first checked position none;');
    const steady = result({ fix: blank, walking: { ...walking, losses: 0, lostMs: 0 } });
    expect(locateLines([steady]).join('\n')).toContain('after 13.7 s, never lost it; 4 rooms');
    const often = result({ fix: blank, walking: { ...walking, losses: 3, lostMs: 61_500 } });
    expect(locateLines([often]).join('\n')).toContain('lost it 3 times, 61.5 s without one in all');
    expect(headline(unchecked)).toBe('No verified position during this walk.');
  });

  it('keeps the first fix, its attempts and the checks for a session on the older path', () => {
    const text = locateLines([result()]).join('\n');
    expect(text).toContain('- first fix: after 9800 ms, attempt 2; 400 wall points');
    expect(text).toContain('- checks: 12, accepted 10');
    expect(text).toContain('after the first fix 9.0 cm median, 15.0 cm p95');
    expect(text).not.toContain('walking localization');
  });

  it('prints the lines the objects option wrote, or why it did not run', () => {
    const cube = {
      hands: 'on',
      view: 'on',
      shown: { walk: 10, simple: 0, size: '540 × 1170' },
      analysed: 0,
      handFrames: 0,
      readback: none,
      inference: none,
      grabs: 0,
      misses: 0,
      releases: 0,
      carriedM: 0,
      stopsWall: 0,
      stopsItem: 0,
    };
    const lines = ['- objects in AR: ready in 900 ms', '- animals tracked: 1 shown'];
    const ran = locateLines([result({ cube: { ...cube, objects: lines } })]);
    expect(ran.slice(-2)).toEqual(lines);
    const failed = locateLines([
      result({ cube: { ...cube, objects: 'not loaded (chunk missing)' } }),
    ]);
    expect(failed.at(-1)).toBe('- objects in AR: not loaded (chunk missing)');
    expect(locateLines([result({ cube })]).join('\n')).not.toContain('objects in AR');
    const doors = ['- doors in AR: 7 on this level; 12 checks', '- door d: last 30.0°'];
    const both = locateLines([result({ cube: { ...cube, objects: lines, doors } })]);
    expect(both.slice(-4)).toEqual([...lines, ...doors]);
  });

  it('puts a failure in a headline above the report', () => {
    expect(headline({ failed: 'no walk-mode start' })).toBe(
      'Locate failed before AR: no walk-mode start',
    );
    expect(headline(result({ fix: { ...result().fix, share: null } }))).toBe(
      'Locate found no first fix after 2 attempts (see the attempts in the report)',
    );
    expect(headline(result())).toBeUndefined();
    expect(headline(undefined)).toBeUndefined();
  });
});
