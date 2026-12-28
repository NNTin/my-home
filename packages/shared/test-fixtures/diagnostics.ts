import type { DiagnosticsMeta } from '../src/diagnostics';
import { zipStored, type ZipEntry } from '../src/diagnostics/zip';
import type { RecordingHeader } from '../src/locate';

const window = { reach: 2, step: 0.1, turn: 0.5, turnStep: 0.03 };

export const runHeader = (
  homeId: string,
  overrides: Partial<RecordingHeader> = {},
): RecordingHeader => ({
  format: 1,
  startedAt: '2026-12-28T10:00:00.000Z',
  endedAt: '2026-12-28T10:01:00.000Z',
  commit: 'abc1234',
  channel: 'walk',
  browser: 'test',
  depth: {
    asked: 'default',
    usage: 'cpu-optimized',
    format: 'luminance-alpha',
    type: 'smooth',
    pauseResume: true,
    betweenChecksHz: 0,
  },
  planeDetection: false,
  camera: { granted: false, videoType: null },
  start: { homeId, figure: { x: 1, y: 0, z: 2, yaw: 0.5, levelId: 'souterrain' }, ageS: 30 },
  modelSha256: null,
  map: { segments: [], scored: [], known: [] },
  params: {
    scoring: { full: 0.15, zero: 0.3 },
    fixWindow: window,
    fineWindow: window,
    fineAround: 5,
    checkWindow: window,
    fixShare: 0.35,
    fixMargin: 0.08,
    distinctM: 0.6,
    distinctRad: 0.26,
    checkShare: 0.35,
    scoredMinM: 1,
    bandLowM: 0.3,
    bandHighM: 2,
    rangeNearM: 0.5,
    rangeFarM: 5,
    thinCellM: 0.05,
    sampleStep: 4,
    mostPoints: 4000,
    bufferMost: 8000,
    fixMinPoints: 300,
    fixCollectMs: 1500,
    fixTurnRad: 5.2,
    fixLongestMs: 12000,
    checkEveryMs: 10000,
    checkAfterM: 2,
    checkCollectMs: 1000,
  },
  stoppedBy: null,
  ...overrides,
});

export const runMeta = (overrides: Partial<DiagnosticsMeta> = {}): DiagnosticsMeta => ({
  kind: 'walk',
  startedAt: '2026-12-28T10:00:00.000Z',
  endedAt: '2026-12-28T10:01:00.000Z',
  seconds: 60,
  frames: false,
  commit: 'abc1234',
  app: { versionName: '0.8.0', versionCode: 90, environment: 'staging' },
  device: {
    userAgent: 'test',
    cores: 8,
    memoryGb: 8,
    screen: { width: 412, height: 915, pixelRatio: 2.625 },
  },
  summary: {
    xrFrames: 1800,
    dropped: 12,
    frameMs: { p50: 33.3, p95: 50, max: 120 },
    workMs: { p50: 6.1, p95: 11, max: 40 },
    longTasks: 3,
    longTaskMs: 240,
    viewerFrames: 0,
    viewerMs: 0,
    arFrames: 1790,
    firstFixMs: 4200,
    corrections: 4,
    thermal: 'none',
    endedBy: 'the walk',
    error: null,
  },
  ...overrides,
});

export interface RunParts {
  homeId?: string;
  meta?: DiagnosticsMeta | unknown;
  header?: RecordingHeader | unknown;
  frames?: Uint8Array<ArrayBuffer>;
  video?: Uint8Array<ArrayBuffer>;
  extra?: ZipEntry[];
}

const text = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

export function runZip({
  homeId = 'home',
  meta = runMeta(),
  header = runHeader(homeId),
  frames = new Uint8Array(0),
  video,
  extra = [],
}: RunParts = {}): Uint8Array<ArrayBuffer> {
  return zipStored([
    { name: 'recording.json', bytes: text(header) },
    { name: 'frames.ndjson.gz', bytes: frames },
    { name: 'diagnostics.json', bytes: text(meta) },
    ...(video ? [{ name: 'video.webm', bytes: video }] : []),
    ...extra,
  ]);
}
