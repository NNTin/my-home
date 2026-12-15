import type { PlanTransform } from './frame';
import type { LocateMap } from './map';
import type { Candidate, PlanPoint } from './match';
import type { LocateParams } from './params';
import type { DepthSampler } from './points';
import type { CubeLine } from './cube-carry';
import type { ObjectsLine } from './objects/types';
import type { PlaneLine } from './plane-spans';
import type { TrackedPose, TrackingDecision, TrackingStatus } from './trajectory';
import type { TrajectoryFit } from './trajectory-fit';
import type { AlignmentAdjustment } from './walk-alignment';
import { parseRecordingHeader, parseRecordingLine, RECORDING_FORMAT } from '@my-home/shared/locate';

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

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

export interface ZipEntry {
  name: string;
  bytes: Uint8Array<ArrayBuffer>;
}

export function zipStored(entries: readonly ZipEntry[]): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const crc = crc32(entry.bytes);
    const size = entry.bytes.length;
    const local = new Uint8Array(30 + name.length);
    const l = new DataView(local.buffer);
    l.setUint32(0, 0x04034b50, true);
    l.setUint16(4, 20, true);
    l.setUint16(8, 0, true);
    l.setUint32(14, crc, true);
    l.setUint32(18, size, true);
    l.setUint32(22, size, true);
    l.setUint16(26, name.length, true);
    local.set(name, 30);
    const central = new Uint8Array(46 + name.length);
    const c = new DataView(central.buffer);
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, size, true);
    c.setUint32(24, size, true);
    c.setUint16(28, name.length, true);
    c.setUint32(42, offset, true);
    central.set(name, 46);
    locals.push(local, entry.bytes);
    centrals.push(central);
    offset += local.length + size;
  }
  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const endRecord = new Uint8Array(22);
  const e = new DataView(endRecord.buffer);
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, entries.length, true);
  e.setUint16(10, entries.length, true);
  e.setUint32(12, centralSize, true);
  e.setUint32(16, offset, true);
  const all = new Uint8Array(offset + centralSize + endRecord.length);
  let at = 0;
  for (const part of [...locals, ...centrals, endRecord]) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

export function unzipStored(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a ZIP file');
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  const entries: ZipEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error('a broken ZIP directory');
    if (view.getUint16(at + 10, true) !== 0) throw new Error('a compressed ZIP entry');
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const extra = view.getUint16(at + 30, true);
    const comment = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = bytes.slice(start, start + size);
    if (crc32(data) !== view.getUint32(at + 16, true)) throw new Error(`${name}: CRC mismatch`);
    entries.push({ name, bytes: data });
    at += 46 + nameLength + extra + comment;
  }
  return entries;
}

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
  const m = line.normDepthBufferFromNormView;
  return {
    width: line.width,
    height: line.height,
    depthAt(u, v) {
      const w = m[3]! * u + m[7]! * v + m[15]!;
      const x = (m[0]! * u + m[4]! * v + m[12]!) / w;
      const y = (m[1]! * u + m[5]! * v + m[13]!) / w;
      const col = Math.floor(x * line.width);
      const row = Math.floor(y * line.height);
      if (col < 0 || row < 0 || col >= line.width || row >= line.height) return null;
      const raw = values[row * line.width + col] ?? 0;
      const metres = raw * line.rawValueToMeters;
      return metres > 0 ? metres : null;
    },
  };
}
