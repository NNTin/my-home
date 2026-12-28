import type { CorrectionLine } from '@my-home/shared/locate';
import { createScope } from '../../scope/scope';
import { between, type PlanTransform } from './frame';
import {
  RECORDING_MOST_BYTES,
  RECORDING_MOST_MS,
  buildRecording,
  recordingLog,
  type RecordingHeader,
  type RecordingLine,
} from './recording';

export const VIDEO_FPS = 10;
export const VIDEO_BITS = 800_000;
export const DEPTH_BETWEEN_HZ = 5;

type Untimed<T> = T extends { t: number } ? Omit<T, 't'> : never;

export interface RecordedFile {
  bytes: Uint8Array<ArrayBuffer>;
  seconds: number;
  video: boolean;
  stoppedBy: string | null;
}

export interface RecorderOptions {
  clock?: () => number;
  video?: boolean;
  depthHz?: number;
  keepsDepth?: boolean;
  mostMs?: number;
  mostBytes?: number;
}

export interface Correction {
  source: CorrectionLine['source'];
  before: PlanTransform | null;
  after: PlanTransform;
  confidence?: number | null | undefined;
  margin?: number | null | undefined;
  computeMs?: number | null | undefined;
  applied?: CorrectionLine['applied'];
}

export interface Recorder {
  readonly active: boolean;
  readonly depthHz: number;
  readonly holdsDepth: boolean;
  readonly corrections: number;
  correction(correction: Correction, at: { x: number; z: number }): void;
  readonly videoType: string | null;
  since(time: number): number;
  line(line: Untimed<RecordingLine>): void;
  cameraDue(): boolean;
  camera(image: ImageData): void;
  depthDue(): boolean;
  finish(header: Omit<RecordingHeader, 'stoppedBy' | 'endedAt'>): Promise<RecordedFile>;
}

const videoType = () =>
  ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(
    (type) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type),
  ) ?? null;

export function startRecorder({
  clock = () => performance.now(),
  video = true,
  depthHz = DEPTH_BETWEEN_HZ,
  keepsDepth = true,
  mostMs = RECORDING_MOST_MS,
  mostBytes = RECORDING_MOST_BYTES,
}: RecorderOptions = {}): Recorder {
  const started = clock();
  const log = recordingLog();
  const chunks: Blob[] = [];
  let videoBytes = 0;
  const life = createScope();
  let stoppedBy: string | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let context: CanvasRenderingContext2D | null = null;
  let media: MediaRecorder | null = null;
  let lastCamera = -Infinity;
  let lastDepth = -Infinity;
  let endedAt = started;
  let corrections = 0;

  const stop = (why: string) => {
    if (life.ended) return;
    life.end();
    stoppedBy = why;
    endedAt = clock();
    if (media && media.state !== 'inactive') media.stop();
  };

  const watch = () => {
    if (life.ended) return;
    if (clock() - started >= mostMs) stop(`the ${mostMs / 60_000} min limit`);
    else if (log.bytes + videoBytes >= mostBytes) stop(`the ${mostBytes / 1_000_000} MB limit`);
  };

  const startVideo = (width: number, height: number) => {
    const type = videoType();
    canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    context = canvas.getContext('2d');
    if (!type || !context || typeof canvas.captureStream !== 'function') return;
    media = new MediaRecorder(canvas.captureStream(VIDEO_FPS), {
      mimeType: type,
      videoBitsPerSecond: VIDEO_BITS,
    });
    media.addEventListener('dataavailable', (event) => {
      if (event.data.size === 0) return;
      chunks.push(event.data);
      videoBytes += event.data.size;
      watch();
    });
    media.start(1000);
    log.add({ kind: 'video-start', t: Math.round(clock() - started) });
  };

  return {
    get active() {
      return !life.ended;
    },
    depthHz,
    get holdsDepth() {
      return keepsDepth && !life.ended;
    },
    get corrections() {
      return corrections;
    },
    correction(c, at) {
      if (life.ended) return;
      corrections++;
      log.add(correctionLine(c, at, Math.round(clock() - started)));
      watch();
    },
    get videoType() {
      return media?.mimeType ?? null;
    },
    since: (time) => Math.round(time - started),
    line(line) {
      if (life.ended) return;
      log.add({ ...line, t: Math.round(clock() - started) } as RecordingLine);
      watch();
    },
    cameraDue: () => video && !life.ended && clock() - lastCamera >= 1000 / VIDEO_FPS,
    camera(image) {
      if (life.ended) return;
      lastCamera = clock();
      if (!canvas) startVideo(image.width, image.height);
      context?.putImageData(image, 0, 0);
    },
    depthDue() {
      if (depthHz <= 0 || life.ended || clock() - lastDepth < 1000 / depthHz) return false;
      lastDepth = clock();
      return true;
    },
    async finish(header) {
      if (!life.ended) {
        life.end();
        endedAt = clock();
      }
      const recorder = media;
      if (recorder && recorder.state !== 'inactive') {
        const stopped = new Promise<void>((resolve) =>
          recorder.addEventListener('stop', () => resolve()),
        );
        recorder.stop();
        await stopped;
      } else if (recorder) await Promise.resolve();
      const video =
        chunks.length > 0
          ? new Uint8Array(await new Blob(chunks, { type: chunks[0]!.type }).arrayBuffer())
          : null;
      const bytes = await buildRecording(
        { ...header, endedAt: new Date(Date.now() - (clock() - endedAt)).toISOString(), stoppedBy },
        log,
        video,
      );
      return { bytes, seconds: (endedAt - started) / 1000, video: video !== null, stoppedBy };
    },
  };
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;
const plan3 = (p: PlanTransform): PlanTransform => ({
  yaw: round3(p.yaw),
  tx: round3(p.tx),
  tz: round3(p.tz),
  ty: round3(p.ty),
});
const nullable = (v: number | null | undefined, round: (v: number) => number) =>
  v === null || v === undefined ? null : round(v);

export function correctionLine(
  c: Correction,
  at: { x: number; z: number },
  t: number,
): CorrectionLine & { t: number } {
  const moved = c.before ? between(c.before, c.after, at.x, at.z) : { moveM: 0, turnRad: 0 };
  return {
    kind: 'correction',
    t,
    source: c.source,
    thread: c.source === 'walk search' ? 'worker' : 'main',
    applied: c.applied ?? (c.source === 'check' ? 'blend' : 'snap'),
    confidence: nullable(c.confidence, round3),
    margin: nullable(c.margin, round3),
    before: c.before && plan3(c.before),
    after: plan3(c.after),
    moveM: round3(moved.moveM),
    turnDeg: Math.round(((moved.turnRad * 180) / Math.PI) * 10) / 10,
    computeMs: nullable(c.computeMs, Math.round),
  };
}
