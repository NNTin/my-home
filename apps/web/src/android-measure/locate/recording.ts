import type { PlanTransform } from './frame';
import type { LocateMap } from './map';
import type { Candidate, PlanPoint } from './match';
import type { LocateParams } from './params';
import { depthPicture, type DepthSampler } from './points';
import type { CubeLine } from './cube-carry';
import type { ObjectsLine } from './objects/types';
import type { PlaneLine } from './plane-spans';
import type { TrackedPose, TrackingDecision, TrackingStatus } from './trajectory';
import type { TrajectoryFit } from './trajectory-fit';
import type { AlignmentAdjustment } from './walk-alignment';
import {
  parseRecordingHeader,
  parseRecordingLine,
  RECORDING_FORMAT,
  type CorrectionLine,
  type PerfLine,
  type ShownLine,
} from '@my-home/shared/locate';
import { unzipStored, zipStored } from '@my-home/shared/diagnostics';

export { crc32, unzipStored, zipStored, type ZipEntry } from '@my-home/shared/diagnostics';

export { RECORDING_FORMAT };

export const RECORDING_MOST_MS = 5 * 60_000;
export const RECORDING_MOST_BYTES = 120_000_000;
export const RECORDING_NAME = /^my-home-locate-\d{8}-\d{6}\.zip$/;

export interface RecordingHeader {
  format: typeof RECORDING_FORMAT;
  startedAt: string;
  endedAt: string;
  commit: string | null;
  channel: string;
  browser: string;
  depth: {
    asked: string;
    usage: string | null;
    format: string | null;
    type: string | null;
    pauseResume: boolean;
    betweenChecksHz: number;
  };
  planeDetection: boolean;
  camera: { granted: boolean; videoType: string | null };
  start: {
    homeId: string;
    figure: { x: number; y: number; z: number; yaw: number; levelId?: string };
    ageS: number;
  };
  modelSha256: string | null;
  map: LocateMap;
  params: LocateParams;
  stoppedBy: string | null;
}

interface Timed {
  t: number;
}

export type RecordingLine = Timed &
  (
    | { kind: 'frame'; i: number; pose: number[]; phase: string; plan: PlanTransform | null }
    | {
        kind: 'depth';
        i: number;
        width: number;
        height: number;
        format: string;
        rawValueToMeters: number;
        normDepthBufferFromNormView: number[];
        data: string;
        projection: number[];
        view: number[];
        floorX: number;
        plan: PlanTransform;
        use: 'fix' | 'check' | 'between';
      }
    | { kind: 'floor'; floorX: number; how: string }
    | {
        kind: 'attempt';
        n: number;
        from: number;
        to: number;
        points: number;
        candidates: Candidate[];
        refined: Candidate | null;
        share: number;
        strict: number | null;
        margin: number;
        outcome: string;
      }
    | {
        kind: 'check';
        from: number;
        to: number;
        wide: boolean;
        points: number;
        candidates: Candidate[];
        refined: Candidate | null;
        share: number;
        outcome: string;
      }
    | { kind: 'reset'; transform: { x: number; y: number; z: number; yaw: number } | null }
    | { kind: 'tap'; point: { x: number; y: number; z: number } }
    | { kind: 'walk-pose'; status: TrackingStatus; position: TrackedPose | null }
    | { kind: 'walk-motion' }
    | {
        kind: 'walk-search';
        captured: number;
        from: number;
        workerMs: number;
        global: boolean;
        views: number;
        best: TrajectoryFit | null;
        margin: number | null;
        status: TrackingStatus;
        adjustment?: AlignmentAdjustment;
        verification?: TrackingDecision['verification'];
      }
    | { kind: 'walk-mark'; n: number; poseAt: number; position: TrackedPose | null; xr?: PlanPoint }
    | { kind: 'prompt'; text: string }
    | { kind: 'depth-missing'; reason: string }
    | { kind: 'video-start' }
    | PlaneLine
    | { kind: 'plane-gone'; id: number }
    | CubeLine
    | ObjectsLine
    | PerfLine
    | CorrectionLine
    | ShownLine
  );

export interface Recording {
  header: RecordingHeader;
  lines: RecordingLine[];
  video: Uint8Array | null;
}

export const round = (value: number, digits = 5) => {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
};

export const rounded = (values: ArrayLike<number>, digits = 5) =>
  Array.from(values, (v) => round(v, digits));

export function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export interface RecordingLog {
  readonly bytes: number;
  readonly count: number;
  add(line: RecordingLine): void;
  text(): string;
}

export function recordingLog(): RecordingLog {
  const parts: string[] = [];
  let bytes = 0;
  return {
    get bytes() {
      return bytes;
    },
    get count() {
      return parts.length;
    },
    add(line) {
      const text = JSON.stringify(line);
      parts.push(text);
      bytes += text.length + 1;
    },
    text: () => (parts.length === 0 ? '' : `${parts.join('\n')}\n`),
  };
}

async function through(bytes: Uint8Array<ArrayBuffer>, stream: GenericTransformStream) {
  const source = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
  const reader = source.pipeThrough(stream).getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = value as Uint8Array;
    chunks.push(chunk);
    length += chunk.length;
  }
  const out = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

export const gzip = (text: string) =>
  through(new TextEncoder().encode(text), new CompressionStream('gzip'));

export const gunzip = async (bytes: Uint8Array<ArrayBuffer>) =>
  new TextDecoder().decode(await through(bytes, new DecompressionStream('gzip')));

export async function buildRecording(
  header: RecordingHeader,
  log: RecordingLog,
  video: Uint8Array<ArrayBuffer> | null,
): Promise<Uint8Array<ArrayBuffer>> {
  const encoder = new TextEncoder();
  return zipStored([
    { name: 'recording.json', bytes: encoder.encode(JSON.stringify(header, null, 1)) },
    { name: 'frames.ndjson.gz', bytes: await gzip(log.text()) },
    ...(video ? [{ name: 'video.webm', bytes: video }] : []),
  ]);
}

function json(text: string, where: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`not a locate recording: ${where} is not JSON`);
  }
}

export async function readRecording(bytes: Uint8Array): Promise<Recording> {
  const entries = new Map(unzipStored(bytes).map((entry) => [entry.name, entry.bytes]));
  const head = entries.get('recording.json');
  const frames = entries.get('frames.ndjson.gz');
  if (!head || !frames) throw new Error('not a locate recording: recording.json or frames missing');
  const header: RecordingHeader = parseRecordingHeader(
    json(new TextDecoder().decode(head), 'recording.json'),
  );
  const lines = (await gunzip(frames))
    .split('\n')
    .flatMap((line, i) =>
      line.length > 0 ? [parseRecordingLine(json(line, `frames line ${i + 1}`), i + 1)] : [],
    );
  return { header, lines, video: entries.get('video.webm') ?? null };
}

export function recordingName(date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `my-home-locate-${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}-${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}.zip`;
}

export function depthSamplerOf(line: Extract<RecordingLine, { kind: 'depth' }>): DepthSampler {
  const bytes = fromBase64(line.data);
  const values =
    line.format === 'float32'
      ? new Float32Array(bytes.buffer, 0, Math.floor(bytes.length / 4))
      : new Uint16Array(bytes.buffer, 0, Math.floor(bytes.length / 2));
  return depthPicture({ ...line, values });
}
