import { createScope } from '../../scope/scope';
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

export interface Recorder {
  readonly active: boolean;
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

export function startRecorder(clock: () => number = () => performance.now()): Recorder {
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

  const stop = (why: string) => {
    if (life.ended) return;
    life.end();
    stoppedBy = why;
    endedAt = clock();
    if (media && media.state !== 'inactive') media.stop();
  };

  const watch = () => {
    if (life.ended) return;
    if (clock() - started >= RECORDING_MOST_MS) stop('the 5 min limit');
    else if (log.bytes + videoBytes >= RECORDING_MOST_BYTES) stop('the 120 MB limit');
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
    get videoType() {
      return media?.mimeType ?? null;
    },
    since: (time) => Math.round(time - started),
    line(line) {
      if (life.ended) return;
      log.add({ ...line, t: Math.round(clock() - started) } as RecordingLine);
      watch();
    },
    cameraDue: () => !life.ended && clock() - lastCamera >= 1000 / VIDEO_FPS,
    camera(image) {
      if (life.ended) return;
      lastCamera = clock();
      if (!canvas) startVideo(image.width, image.height);
      context?.putImageData(image, 0, 0);
    },
    depthDue() {
      if (life.ended || clock() - lastDepth < 1000 / DEPTH_BETWEEN_HZ) return false;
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
