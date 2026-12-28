import { z } from 'zod';
import { parseRecordingHeader, type RecordingHeader } from '../locate';
import { HomeId } from '../model/home-model';
import { unzipStored, type ZipEntry } from './zip';

export { crc32, unzipStored, zipStored, type ZipEntry } from './zip';

export const DIAGNOSTICS_KINDS = ['walk', 'locate'] as const;
export const DiagnosticsKind = z.enum(DIAGNOSTICS_KINDS);
export type DiagnosticsKind = z.infer<typeof DiagnosticsKind>;

export const DIAGNOSTICS_ENTRY = 'diagnostics.json';
export const RUN_ENTRIES = ['recording.json', 'frames.ndjson.gz', DIAGNOSTICS_ENTRY] as const;
export const FRAMES_ENTRY = 'video.webm';
export const DIAGNOSTICS_CONTENT_TYPE = 'application/zip';

export const diagnosticsPath = (homeId: string) =>
  `/api/homes/${encodeURIComponent(homeId)}/diagnostics`;

const Text = (most: number) => z.string().max(most);
const Count = z.int().min(0);
const Ms = z.number().min(0);

export const FrameTimes = z.strictObject({ p50: Ms, p95: Ms, max: Ms });
export type FrameTimes = z.infer<typeof FrameTimes>;

export const DiagnosticsSummary = z.strictObject({
  xrFrames: Count,
  dropped: Count,
  frameMs: FrameTimes.nullable(),
  workMs: FrameTimes.nullable(),
  longTasks: Count,
  longTaskMs: Ms,
  viewerFrames: Count,
  viewerMs: Ms.nullable(),
  arFrames: Count.nullable(),
  firstFixMs: Ms.nullable(),
  corrections: Count,
  thermal: Text(40).nullable(),
  endedBy: Text(200).nullable(),
  error: Text(500).nullable(),
});
export type DiagnosticsSummary = z.infer<typeof DiagnosticsSummary>;

export const DiagnosticsDevice = z.strictObject({
  userAgent: Text(400),
  cores: Count.nullable(),
  memoryGb: z.number().min(0).nullable(),
  screen: z.strictObject({ width: Count, height: Count, pixelRatio: z.number().min(0) }),
});
export type DiagnosticsDevice = z.infer<typeof DiagnosticsDevice>;

export const DiagnosticsApp = z.strictObject({
  versionName: Text(40),
  versionCode: Count,
  environment: z.enum(['production', 'staging']),
});
export type DiagnosticsApp = z.infer<typeof DiagnosticsApp>;

export const DiagnosticsMeta = z.strictObject({
  kind: DiagnosticsKind,
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime(),
  seconds: Ms,
  frames: z.boolean(),
  commit: Text(64).nullable(),
  app: DiagnosticsApp.nullable(),
  device: DiagnosticsDevice,
  summary: DiagnosticsSummary,
});
export type DiagnosticsMeta = z.infer<typeof DiagnosticsMeta>;

export const DiagnosticsRunId = z.uuid();

export const DiagnosticsRun = z.strictObject({
  ...DiagnosticsMeta.shape,
  id: DiagnosticsRunId,
  homeId: HomeId,
  byteSize: Count,
  receivedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
});
export type DiagnosticsRun = z.infer<typeof DiagnosticsRun>;

export const DiagnosticsLimits = z.strictObject({
  mostBytes: Count,
  retentionDays: Count,
  mostRuns: Count,
});
export type DiagnosticsLimits = z.infer<typeof DiagnosticsLimits>;

export const ListDiagnosticsResponse = z.strictObject({
  runs: z.array(DiagnosticsRun),
  limits: DiagnosticsLimits,
});
export type ListDiagnosticsResponse = z.infer<typeof ListDiagnosticsResponse>;

export const DiagnosticsHomeParams = z.strictObject({ homeId: HomeId });
export const DiagnosticsParams = z.strictObject({ homeId: HomeId, id: DiagnosticsRunId });

export interface CheckedRun {
  meta: DiagnosticsMeta;
  header: RecordingHeader;
  entries: ZipEntry[];
}

const json = (entry: ZipEntry) => {
  try {
    return JSON.parse(new TextDecoder().decode(entry.bytes)) as unknown;
  } catch {
    throw new Error(`${entry.name} is not JSON`);
  }
};

export function readDiagnosticsRun(bytes: Uint8Array, homeId?: string): CheckedRun {
  const entries = unzipStored(bytes);
  const names = new Map(entries.map((entry) => [entry.name, entry]));
  if (names.size !== entries.length) throw new Error('a run names an entry twice');
  for (const name of names.keys())
    if (!(RUN_ENTRIES as readonly string[]).includes(name) && name !== FRAMES_ENTRY)
      throw new Error(`a run holds no ${name}`);
  const entry = (name: string) => {
    const found = names.get(name);
    if (!found) throw new Error(`${name} is missing`);
    return found;
  };
  for (const name of RUN_ENTRIES) entry(name);
  const parsed = DiagnosticsMeta.safeParse(json(entry(DIAGNOSTICS_ENTRY)));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(
      `${DIAGNOSTICS_ENTRY}: ${issue?.path.join('.') || '(root)'}: ${issue?.message}`,
    );
  }
  const meta = parsed.data;
  if (names.has(FRAMES_ENTRY) && !meta.frames)
    throw new Error('camera frames were not chosen: a run without them holds no video');
  const header = parseRecordingHeader(json(entry('recording.json')));
  if (homeId !== undefined && header.start.homeId !== homeId)
    throw new Error(`a run of home ${header.start.homeId}, not of ${homeId}`);
  return { meta, header, entries };
}
