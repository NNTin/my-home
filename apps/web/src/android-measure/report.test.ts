import { describe, expect, it } from 'vitest';
import { androidReport, displayModeOf, pixelStats, realPicture, type MeasureData } from './report';

const empty: MeasureData = {
  when: '2026-12-03T10:00:00.000Z',
  userAgent: 'Chrome/143 Android 15',
  origin: 'https://home-staging.nntin.xyz',
  commit: 'abc1234',
  displayMode: 'standalone',
  channel: { state: 'absent', arrival: undefined, error: undefined },
  info: undefined,
  echoes: [],
  checks: [],
  thermal: undefined,
  binding: undefined,
  surface: undefined,
  prepare: undefined,
  captures: undefined,
  appLog: undefined,
  probes: [],
  xr: undefined,
};

describe('the display mode of the page', () => {
  it('is the first mode the browser says it is in, as it says it', () => {
    expect(displayModeOf((query) => query === '(display-mode: standalone)')).toBe('standalone');
    expect(displayModeOf((query) => query === '(display-mode: browser)')).toBe('browser');
    expect(displayModeOf((query) => query !== '(display-mode: fullscreen)')).toBe('standalone');
    expect(displayModeOf(() => false)).toBe('unknown');
  });

  it("is printed as measured: a bar shown for a sign-in elsewhere is not the app's", () => {
    expect(androidReport({ ...empty, displayMode: 'minimal-ui' })).toContain(
      'display mode `minimal-ui`',
    );
  });
});

describe('the Android measurement report', () => {
  it('says "not measured" for everything that was not', () => {
    const report = androidReport(empty);
    expect(report.match(/not measured/g)?.length).toBe(15);
    expect(report).toContain('- state: `absent`');
    expect(report).toContain('- the port: none arrived');
    expect(report).toContain('open "Channel log", press "Copy the log"');
    expect(report).toContain('### Channel log of the app\n\n- not measured');
  });

  it('prints the app, the round trips, a capture and the XR readback', () => {
    const report = androidReport({
      ...empty,
      channel: {
        state: 'bound',
        arrival: { origin: 'https://home-staging.nntin.xyz', source: 'none', data: '', ports: 1 },
        error: undefined,
      },
      info: {
        environment: 'staging',
        applicationId: 'xyz.nntin.myhome.staging',
        versionCode: 7,
        versionName: '0.2.0',
        protocol: { min: 1, max: 1 },
        methods: ['app.info'],
        android: { sdk: 35, release: '15' },
        browser: { package: 'com.android.chrome', version: '143.0.1' },
        networkPermission: false,
        vision: { library: 'mlkit', detector: '17.0.2', labeler: '17.0.9' },
      },
      echoes: [{ bytes: 98304, ms: [12, 10, 30], intact: true }],
      checks: [{ at: '10:01:00', outcome: 'answered in 4.0 ms' }],
      thermal: 'none',
      binding: 'bound for 300 s, signed by key staging-1',
      surface: 'bundle 0123456789ab, protocol 1, in 420 ms',
      prepare: { ms: 3.2 },
      appLog: [
        '+0 ms launch: app 0.4.2 (40)',
        '+2480 ms channel: ready',
        '3 × message from the page',
      ],
      captures: [
        {
          operationId: '5c6f0a52-6a0f-4a57-9d55-0f3a5a1d2e01',
          state: 'ready',
          ageMs: 1000,
          image: {
            widthPx: 4000,
            heightPx: 3000,
            bytes: 3_456_789,
            sha256: 'a'.repeat(64),
            rotationDegrees: 90,
            captureMs: 412.5,
            persistMs: 38.25,
          },
          vision: {
            analysisWidthPx: 640,
            analysisHeightPx: 480,
            frames: 320,
            dropped: 41,
            medianMs: 18.4,
            p95Ms: 31,
            objectsMax: 3,
            tracked: true,
            stillMs: 140,
            stillLabels: 9,
            stillObjects: 2,
            names: 'words',
            specificShare: 0.42,
            namingMedianMs: 21.5,
          },
          thermal: { before: 'none', after: 'light' },
          failure: null,
        },
      ],
      probes: [{ what: 'GET /api/whoami, redirect manual', type: 'opaqueredirect', status: 0 }],
      xr: {
        supported: true,
        requested: ['local-floor', 'dom-overlay', 'camera-access'],
        granted: ['local-floor', 'dom-overlay', 'camera-access'],
        overlay: 'screen',
        frames: 300,
        medianFrameMs: 16.7,
        emulatedFrames: 2,
        poseFrames: 298,
        cameraViews: 298,
        camera: { widthPx: 1920, heightPx: 1080 },
        pixels: [
          { widthPx: 64, heightPx: 64, distinct: 240, spread: 180 },
          { widthPx: 64, heightPx: 64, distinct: 1, spread: 0 },
        ],
        overlayTaps: 2,
        selectsThroughOverlay: 0,
        sakugaFrames: 30,
        seconds: 5,
        endedBy: 'the End button',
        error: null,
      },
      hands: { failed: 'the hands chunk did not load' },
      depth: { failed: 'the hands chunk did not load' },
      locates: [{ failed: 'no walk-mode start' }],
      suggestions: {
        elapsedMs: 212.4,
        labels: 9,
        objects: 2,
        shown: 4,
        categoriesOn: ['furniture', 'animals', 'other'],
      },
    });
    expect(report).toContain(
      '### Channel log of the app\n\n```\n+0 ms launch: app 0.4.2 (40)\n+2480 ms channel: ready\n3 × message from the page\n```',
    );
    expect(report).toContain('xyz.nntin.myhome.staging 0.2.0 (7)');
    expect(report).toContain('network permission in the app: none');
    expect(report).toContain(
      '- binding to the signed-in principal: bound for 300 s, signed by key staging-1',
    );
    expect(report).toContain('| 98304 bytes | 3 | 12.0 ms | 30.0 ms | yes |');
    expect(report).toContain('saved image: 4000 × 3000 px, 3456789 bytes, rotation 90°');
    expect(report).toContain('inference: median 18.4 ms, 95th percentile 31.0 ms');
    expect(report).toContain(
      '- names: words; objects with a specific name: 42 %; naming a crop: median 21.5 ms',
    );
    expect(report).toContain('response type `opaqueredirect`, status 0');
    expect(report).toContain('readbacks: 2, of which 1 hold a real picture');
    expect(report).toContain('- labels: 9; objects: 2; suggestions shown: 4');
    expect(report).toContain('- categories on: furniture, animals, other');
    expect(report).not.toMatch(/not measured/);
    expect(report).toContain('### Hands in AR\n\n- failed before AR: the hands chunk did not load');
  });

  it('says why a capture has no stream numbers', () => {
    const report = androidReport({
      ...empty,
      captures: [
        {
          operationId: '5c6f0a52-6a0f-4a57-9d55-0f3a5a1d2e02',
          state: 'cancelled',
          ageMs: 5,
          image: null,
          vision: null,
          thermal: null,
          failure: null,
        },
      ],
    });
    expect(report).toContain('- ML Kit stream: not measured (no photo was kept)');
    expect(report).not.toContain('Objects was off');
  });

  it('prints no file path, hash or label', () => {
    const report = androidReport({
      ...empty,
      captures: [
        {
          operationId: '5c6f0a52-6a0f-4a57-9d55-0f3a5a1d2e01',
          state: 'failed',
          ageMs: 5,
          image: null,
          vision: null,
          thermal: null,
          failure: 'camera-unavailable',
        },
      ],
    });
    expect(report).toContain('failure: `camera-unavailable`');
    expect(report).not.toMatch(/sha256|\/data\/|5c6f0a52/);
  });
});

describe('the check that a readback is a picture', () => {
  it('tells a flat frame from one with many tones', () => {
    const flat = new Uint8Array(64 * 64 * 4).fill(0);
    expect(realPicture(pixelStats(flat, 64, 64))).toBe(false);
    const varied = new Uint8Array(64 * 64 * 4);
    for (let i = 0; i < varied.length; i += 4) {
      varied[i] = (i * 7) % 256;
      varied[i + 1] = (i * 13) % 256;
      varied[i + 2] = (i * 3) % 256;
      varied[i + 3] = 255;
    }
    const stats = pixelStats(varied, 64, 64);
    expect(stats.distinct).toBeGreaterThan(16);
    expect(realPicture(stats)).toBe(true);
  });
});
