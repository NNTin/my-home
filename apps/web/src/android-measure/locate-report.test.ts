import { describe, expect, it } from 'vitest';
import { locateLines, type LocateResult } from './locate-report';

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
  start: { inside: true },
  map: { segments: 120, known: 80, buildMs: 14.2 },
  fix: { attempts: 1, ms: 5200, points: 400, share: 0.74, margin: 0.31, moveCm: 38, turnDeg: 7.5 },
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
});
