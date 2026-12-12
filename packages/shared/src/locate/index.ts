import { z } from 'zod';
export const RECORDING_FORMAT = 1;

const vec2 = z.tuple([z.number(), z.number()]);
const vec3 = z.tuple([z.number(), z.number(), z.number()]);
const point = z.object({ x: z.number(), z: z.number() });
const known = point;

const segmentShape = {
  ax: z.number(),
  az: z.number(),
  bx: z.number(),
  bz: z.number(),
  weight: z.number(),
  featureId: z.string().exactOptional(),
  levelId: z.string().exactOptional(),
  face: z.union([z.literal(-1), z.literal(1)]).exactOptional(),
};

const segment = z.object(segmentShape);

const door = z.object({
  ...segmentShape,
  id: z.string(),
  wallId: z.string(),
  halfThickness: z.number(),
});

const map = z.object({
  segments: z.array(segment),
  scored: z.array(segment),
  known: z.array(known),
  recovery: z
    .object({
      levelId: z.string(),
      areas: z.array(z.array(vec2)),
      names: z.array(z.string()).exactOptional(),
      pathWalls: z.array(segment).exactOptional(),
      doors: z.array(door).exactOptional(),
      objects: z.array(segment).exactOptional(),
    })
    .exactOptional(),
});

const scoring = z.object({ full: z.number(), zero: z.number() });

const searchWindow = z.object({
  reach: z.number(),
  step: z.number(),
  turn: z.number(),
  turnStep: z.number(),
});

const params = z.object({
  scoring,
  fixWindow: searchWindow,
  fineWindow: searchWindow,
  fineAround: z.number(),
  checkWindow: searchWindow,
  fixShare: z.number(),
  fixMargin: z.number(),
  distinctM: z.number(),
  distinctRad: z.number(),
  checkShare: z.number(),
  scoredMinM: z.number(),
  bandLowM: z.number(),
  bandHighM: z.number(),
  rangeNearM: z.number(),
  rangeFarM: z.number(),
  thinCellM: z.number(),
  sampleStep: z.number(),
  mostPoints: z.number(),
  bufferMost: z.number(),
  fixMinPoints: z.number(),
  fixCollectMs: z.number(),
  fixTurnRad: z.number(),
  fixLongestMs: z.number(),
  checkEveryMs: z.number(),
  checkAfterM: z.number(),
  checkCollectMs: z.number(),
});

const nullableString = z.string().nullable();

export const RecordingHeader = z.object({
  format: z.literal(RECORDING_FORMAT),
  startedAt: z.string(),
  endedAt: z.string(),
  commit: nullableString,
  channel: z.string(),
  browser: z.string(),
  depth: z.object({
    asked: z.string(),
    usage: nullableString,
    format: nullableString,
    type: nullableString,
    pauseResume: z.boolean(),
    betweenChecksHz: z.number(),
  }),
  planeDetection: z.boolean(),
  camera: z.object({ granted: z.boolean(), videoType: nullableString }),
  start: z.object({
    homeId: z.string(),
    figure: z.object({
      x: z.number(),
      y: z.number(),
      z: z.number(),
      yaw: z.number(),
      levelId: z.string().exactOptional(),
    }),
    ageS: z.number(),
  }),
  modelSha256: nullableString,
  map,
  params,
  stoppedBy: nullableString,
});

const plan = z.object({
  yaw: z.number(),
  tx: z.number(),
  tz: z.number(),
  ty: z.number(),
});

const candidate = z.object({
  dx: z.number(),
  dz: z.number(),
  dyaw: z.number(),
  pivotX: z.number(),
  pivotZ: z.number(),
  share: z.number(),
});

const trackingStatus = z.enum(['pending', 'start', 'position', 'tracking', 'lost']);

const trackedPose = z.object({
  x: z.number(),
  z: z.number(),
  yaw: z.number().nullable(),
  room: nullableString,
  lastRoom: z.string().exactOptional(),
  roomReason: z.enum(['boundary', 'disagreement', 'outside', 'transition']).exactOptional(),
  status: z.enum(['start', 'position', 'tracking']),
});

const fit = z.object({
  plan,
  score: z.number(),
  depth: z.number(),
  outside: z.number(),
  conflicts: z.number(),
  crossings: z.number(),
});

const adjustment = z.object({
  at: z.number(),
  durationMs: z.number(),
  distanceM: z.number(),
  turnDeg: z.number(),
  kind: z.enum(['start', 'first fix', 'tracking', 'recovery']),
});

const verification = z.enum([
  'later views',
  'the start refined',
  'independent views',
  'needs later views',
  'retained on later views',
  'retained on the walk',
]);

const numbers = z.array(z.number());

const planeLine = z.object({
  kind: z.literal('plane'),
  id: z.number(),
  origin: vec3,
  normal: vec3,
  polygon: z.array(vec3),
});

const cubeLine = z.object({
  kind: z.literal('cube'),
  event: z.enum(['grab', 'carry', 'release', 'reset']),
  x: z.number(),
  z: z.number(),
  toX: z.number().exactOptional(),
  toZ: z.number().exactOptional(),
});

const search = {
  from: z.number(),
  to: z.number(),
  points: z.number(),
  candidates: z.array(candidate),
  refined: candidate.nullable(),
  share: z.number(),
  outcome: z.string(),
};

const body = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('frame'),
    i: z.number(),
    pose: numbers,
    phase: z.string(),
    plan: plan.nullable(),
  }),
  z.object({
    kind: z.literal('depth'),
    i: z.number(),
    width: z.number(),
    height: z.number(),
    format: z.string(),
    rawValueToMeters: z.number(),
    normDepthBufferFromNormView: numbers,
    data: z.string(),
    projection: numbers,
    view: numbers,
    floorX: z.number(),
    plan,
    use: z.enum(['fix', 'check', 'between']),
  }),
  z.object({ kind: z.literal('floor'), floorX: z.number(), how: z.string() }),
  z.object({
    kind: z.literal('attempt'),
    n: z.number(),
    ...search,
    strict: z.number().nullable(),
    margin: z.number(),
  }),
  z.object({ kind: z.literal('check'), wide: z.boolean(), ...search }),
  z.object({
    kind: z.literal('reset'),
    transform: z
      .object({ x: z.number(), y: z.number(), z: z.number(), yaw: z.number() })
      .nullable(),
  }),
  z.object({
    kind: z.literal('tap'),
    point: z.object({ x: z.number(), y: z.number(), z: z.number() }),
  }),
  z.object({
    kind: z.literal('walk-pose'),
    status: trackingStatus,
    position: trackedPose.nullable(),
  }),
  z.object({ kind: z.literal('walk-motion') }),
  z.object({
    kind: z.literal('walk-search'),
    captured: z.number(),
    from: z.number(),
    workerMs: z.number(),
    global: z.boolean(),
    views: z.number(),
    best: fit.nullable(),
    margin: z.number().nullable(),
    status: trackingStatus,
    adjustment: adjustment.exactOptional(),
    verification: verification.exactOptional(),
  }),
  z.object({
    kind: z.literal('walk-mark'),
    n: z.number(),
    poseAt: z.number(),
    position: trackedPose.nullable(),
    xr: point.exactOptional(),
  }),
  z.object({ kind: z.literal('prompt'), text: z.string() }),
  z.object({ kind: z.literal('depth-missing'), reason: z.string() }),
  z.object({ kind: z.literal('video-start') }),
  planeLine,
  z.object({ kind: z.literal('plane-gone'), id: z.number() }),
  cubeLine,
]);

export const RecordingLine = z.intersection(z.object({ t: z.number() }), body);

const issueOf = (error: z.ZodError) =>
  error.issues
    .slice(0, 3)
    .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
    .join('; ');

export function parseRecordingHeader(value: unknown): RecordingHeader {
  const format = value && typeof value === 'object' && 'format' in value ? value.format : undefined;
  if (format !== RECORDING_FORMAT)
    throw new Error(`recording format ${String(format)}, this harness reads ${RECORDING_FORMAT}`);
  const parsed = RecordingHeader.safeParse(value);
  if (!parsed.success)
    throw new Error(`not a locate recording: recording.json ${issueOf(parsed.error)}`);
  return parsed.data;
}

export function parseRecordingLine(value: unknown, line: number): RecordingLine {
  const parsed = RecordingLine.safeParse(value);
  if (!parsed.success) throw new Error(`frames line ${line}: ${issueOf(parsed.error)}`);
  return parsed.data;
}

export type RecordingHeader = z.infer<typeof RecordingHeader>;
export type RecordingLine = z.infer<typeof RecordingLine>;

export const LOCATE_KEPT_VERSION = 3;

export const StoredLocates = z.object({
  v: z.literal(LOCATE_KEPT_VERSION),
  outcomes: z.array(z.unknown()),
});

export const StoredLocatePending = z.object({
  v: z.literal(LOCATE_KEPT_VERSION),
  startedAt: z.string(),
  depth: z.enum(['default', 'raw']),
});

export const KEPT_WALKS_VERSION = 1;

const FeatureReading = z.object({
  key: z.string(),
  kind: z.enum(['face', 'jamb']),
  wallId: z.string(),
  openingId: z.string().exactOptional(),
  side: z.union([z.literal(1), z.literal(-1)]),
  exterior: z.boolean(),
  offsetM: z.number(),
  spreadM: z.number(),
  views: z.number(),
  coverageM: z.number(),
  separationM: z.number(),
});

const PassReading = z.object({
  walk: z.string(),
  index: z.number(),
  fromMs: z.number(),
  toMs: z.number(),
  views: z.number(),
  shiftM: z.number(),
  turn: z.number(),
  noiseM: z.number().nullable(),
  usable: z.boolean(),
  reason: z.string().nullable(),
  features: z.array(FeatureReading),
});

const KeptWalks = z.object({
  revision: z.string(),
  walks: z.array(z.object({ walk: z.string(), passes: z.array(PassReading) })),
});

const CurrentKeptWalks = z.object({ v: z.literal(KEPT_WALKS_VERSION), value: KeptWalks });

export const StoredKeptWalks = z.union([
  CurrentKeptWalks,
  KeptWalks.transform((value): z.infer<typeof CurrentKeptWalks> => ({
    v: KEPT_WALKS_VERSION,
    value,
  })),
]);
