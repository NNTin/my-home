import { describe, expect, it } from 'vitest';
import { setGraphics } from '../graphics/settings';
import {
  DEFAULT_CADENCE,
  DEFAULT_DELEGATE,
  cadenceFor,
  gates,
  handsLines,
  heatGate,
  storedHands,
  type HandsResult,
  type RunMeasure,
} from './hands-report';

const run = (overrides: Partial<RunMeasure> = {}): RunMeasure => ({
  delegate: 'GPU',
  cadence: 'every',
  stillFrames: 150,
  stillHandFrames: 140,
  jitterPx: 2.4,
  falsePinches: 0,
  pinchesAsked: 10,
  pinchesDetected: 10,
  triesAsked: 10,
  tries: 10,
  intendedPicked: 9,
  dropsWithin: 8,
  ...overrides,
});

const result = (overrides: Partial<HandsResult> = {}): HandsResult => ({
  step: 'hands',
  supported: true,
  requested: ['local-floor', 'camera-access'],
  granted: ['local-floor', 'camera-access'],
  channel: 'bound',
  files: { modelBytes: 7_819_105, wasmBytes: 15_000_000, loadMs: 2400 },
  camera: { widthPx: 886, heightPx: 1920 },
  readback: { widthPx: 240, heightPx: 520 },
  room: 'hit test',
  combos: [
    {
      delegate: 'GPU',
      cadence: 'every',
      frames: 9000,
      frame: { median: 33.3, p95: 40 },
      inferences: 9000,
      handFrames: 8000,
      readback: { median: 2, p95: 3 },
      inference: { median: 18, p95: 25 },
    },
  ],
  handsOff: { frames: 300, frame: { median: 31.8, p95: 35 } },
  runs: [run()],
  depth: null,
  thermal: ['+0 s none', '+150 s none', '+330 s moderate'],
  seconds: 340,
  endedBy: 'the End button',
  error: null,
  ...overrides,
});

describe('the gates', () => {
  it('pass a run within all four', () => {
    const measured = result();
    expect(gates(measured, measured.combos[0]!)).toEqual({
      fps: true,
      pinches: true,
      drops: true,
      heat: true,
    });
  });

  it('fail below 24 fps, missed pinches, missed drops and a hot phone', () => {
    const measured = result({
      runs: [run({ pinchesDetected: 8, dropsWithin: 7 })],
      thermal: ['+0 s none', '+200 s severe'],
    });
    const combo = { ...measured.combos[0]!, frame: { median: 45, p95: 60 } };
    expect(gates(measured, combo)).toEqual({
      fps: false,
      pinches: false,
      drops: false,
      heat: false,
    });
  });

  it('count extra pinches and false pinches against the run', () => {
    const measured = result({ runs: [run({ pinchesDetected: 12 })] });
    expect(gates(measured, measured.combos[0]!).pinches).toBe(false);
    const still = result({ runs: [run({ falsePinches: 2 })] });
    expect(gates(still, still.combos[0]!).pinches).toBe(false);
  });

  it('say not measured without a run of that combination or five minutes', () => {
    const measured = result({
      runs: [run({ delegate: 'CPU' })],
      seconds: 120,
      thermal: ['+0 s none', '+90 s none'],
    });
    expect(gates(measured, measured.combos[0]!)).toEqual({
      fps: true,
      pinches: null,
      drops: null,
      heat: null,
    });
    expect(heatGate(result({ thermal: [] }))).toBeNull();
  });

  it('never passes the heat gate on readings that are not a status', () => {
    expect(
      heatGate(result({ thermal: ['+0 s unknown', '+330 s unknown'], seconds: 340 })),
    ).toBeNull();
    expect(heatGate(result({ thermal: ['+0 s none', '+330 s unknown'], seconds: 340 }))).toBeNull();
    expect(heatGate(result({ thermal: ['+0 s unknown', '+310 s light'], seconds: 340 }))).toBe(
      true,
    );
    expect(heatGate(result({ thermal: ['+40 s severe'], seconds: 60 }))).toBe(false);
  });
});

describe('the Markdown', () => {
  it('records counts and timings, never a landmark', () => {
    const text = handsLines(result()).join('\n');
    expect(text).toContain('| GPU, every frame | 9000 (30.0 fps) | 33.3 ms / 40.0 ms |');
    expect(text).toContain('pass, pass, pass, pass');
    expect(text).toContain('model 7.8 MB, WASM 15.0 MB, first load 2400.0 ms');
    expect(text).toContain('pinches 10 detected of 10 asked');
    expect(text).not.toMatch(/landmark|"x"/);
  });

  it('adds depth only to the depth step', () => {
    expect(handsLines(result()).join('\n')).not.toContain('depth sensing');
    const depth = handsLines(
      result({
        step: 'depth',
        depth: {
          usage: 'cpu-optimized',
          format: 'luminance-alpha',
          widthPx: 160,
          heightPx: 90,
          calls: 400,
          missing: 3,
          cost: { median: 0.4, p95: 0.9 },
          wristSamples: 380,
          wristM: { median: 0.42, p95: 0.6 },
          indexTipSamples: 370,
          indexTipM: { median: 0.38, p95: 0.55 },
        },
      }),
    ).join('\n');
    expect(depth).toContain('depth sensing: cpu-optimized, luminance-alpha, 160 × 90 px');
    expect(depth).toContain('depth at the wrist: 0.42 m median, 0.60 m p95 (380 reads)');
    expect(handsLines(result({ step: 'depth' })).join('\n')).toContain(
      'depth sensing: not granted',
    );
  });

  it('says what failed before AR and what was not measured', () => {
    expect(handsLines(undefined)).toEqual(['- not measured']);
    expect(handsLines({ failed: 'the chunk did not load' })).toEqual([
      '- failed before AR: the chunk did not load',
    ]);
    expect(handsLines(result({ supported: false, error: 'no AR' }))[0]).toContain('not supported');
  });
});

describe('the defaults, tuned to the S23', () => {
  it('start with GPU at every second frame', () => {
    expect([DEFAULT_DELEGATE, DEFAULT_CADENCE]).toEqual(['GPU', 'second']);
    expect(cadenceFor('GPU')).toBe('second');
  });

  it('run CPU at every frame, where every second frame grabs less precisely', () => {
    expect(cadenceFor('CPU')).toBe('every');
  });
});

describe('the hand model the AR step starts with', () => {
  it('is the GPU delegate on every second frame, unless the graphics settings say CPU', () => {
    expect(storedHands()).toEqual({ delegate: 'GPU', cadence: 'second' });
    setGraphics('handDelegate', 'CPU');
    expect(storedHands()).toEqual({ delegate: 'CPU', cadence: 'every' });
  });
});
