import { z } from 'zod';
import { AndroidCapabilities, canonicalJson } from './canonical';
import { Count, Millis, NativeErrorCode, Pixels, Sha256, Uuid } from './primitives';
import { DraftMeta, MAX_DRAFT_META_BYTES, UPLOAD_OUTCOMES } from './states';

export { AndroidCapabilities, canonicalJson, SignedValue } from './canonical';
export { NATIVE_ERRORS, NativeErrorCode } from './primitives';
export * from './states';

export const BRIDGE_PROTOCOL = 1;
export const MAX_ENVELOPE_BYTES = 160 * 1024;
export const PREPARED_OPERATION_MS = 60_000;

export const NATIVE_METHODS = [
  'app.info',
  'app.log',
  'measure.echo',
  'operations.prepare',
  'captures.list',
  'measure.captures',
  'captures.put',
  'captures.get',
  'captures.update',
  'captures.read',
  'captures.freezeUpload',
  'captures.report',
  'captures.retry',
  'captures.acknowledge',
  'captures.discard',
  'device.thermal',
  'surfaces.prepare',
  'surfaces.current',
  'session.challenge',
  'session.bind',
  'session.clear',
  'files.begin',
  'files.append',
  'files.commit',
  'files.read',
  'files.release',
  'vision.analyze',
  'vision.show',
] as const;
export const NativeMethod = z.enum(NATIVE_METHODS);
export type NativeMethod = z.infer<typeof NativeMethod>;

export const NativeRequest = z.strictObject({
  protocol: z.literal(BRIDGE_PROTOCOL),
  id: Uuid,
  pageInstanceId: Uuid,
  method: z.string().min(1).max(64),
  params: z.unknown(),
});
export type NativeRequest = z.infer<typeof NativeRequest>;

export const NativeResponse = z.discriminatedUnion('ok', [
  z.strictObject({
    protocol: z.literal(BRIDGE_PROTOCOL),
    id: Uuid,
    ok: z.literal(true),
    result: z.unknown(),
  }),
  z.strictObject({
    protocol: z.literal(BRIDGE_PROTOCOL),
    id: Uuid,
    ok: z.literal(false),
    error: z.strictObject({ code: NativeErrorCode, message: z.string().max(200) }),
  }),
]);
export type NativeResponse = z.infer<typeof NativeResponse>;

export const NativeHello = z.strictObject({
  protocol: z.literal(BRIDGE_PROTOCOL),
  event: z.literal('hello'),
});

export const AppInfo = z.strictObject({
  environment: z.enum(['production', 'staging']),
  applicationId: z.string().max(100),
  versionCode: Count,
  versionName: z.string().max(40),
  protocol: z.strictObject({ min: z.literal(1), max: z.number().int().min(1).max(100) }),
  methods: z.array(z.string().max(64)).max(200),
  android: z.strictObject({ sdk: Count, release: z.string().max(40) }),
  browser: z.strictObject({ package: z.string().max(100), version: z.string().max(60) }).nullable(),
  networkPermission: z.boolean(),
  vision: z
    .strictObject({
      library: z.literal('mlkit'),
      detector: z.string().max(60),
      labeler: z.string().max(60),
    })
    .nullable(),
});
export type AppInfo = z.infer<typeof AppInfo>;

export const AppLog = z.strictObject({
  lines: z.array(z.string().max(240)).max(300),
});
export type AppLog = z.infer<typeof AppLog>;

export const EchoParams = z.strictObject({ payload: z.string().max(MAX_ENVELOPE_BYTES) });
export const EchoResult = z.strictObject({ length: Count, sha256: Sha256 });
export type EchoResult = z.infer<typeof EchoResult>;

export const PrepareParams = z.strictObject({ kind: z.literal('capture') });
export const PreparedOperation = z.strictObject({
  operationId: Uuid,
  expiresInMs: z.number().int().min(1).max(PREPARED_OPERATION_MS),
  launchUrl: z
    .string()
    .max(400)
    .regex(
      /^intent:\/\/capture\?nonce=[0-9a-f]{32}#Intent;scheme=myhome(?:-staging)?;package=xyz\.nntin\.myhome(?:\.staging)?;end$/,
    ),
});
export type PreparedOperation = z.infer<typeof PreparedOperation>;

export const THERMAL_STATES = [
  'none',
  'light',
  'moderate',
  'severe',
  'critical',
  'emergency',
  'shutdown',
  'unknown',
] as const;
export const Thermal = z.strictObject({ status: z.enum(THERMAL_STATES) });
export type Thermal = z.infer<typeof Thermal>;

export const CONTEXT_LIFETIME_SECONDS = 300;
const Nonce = z.string().regex(/^[0-9a-f]{32}$/);

export const AndroidContextQuery = z.strictObject({
  nonce: Nonce,
  homeId: z.string().min(1).max(100).optional(),
});
export type AndroidContextQuery = z.infer<typeof AndroidContextQuery>;

export const AndroidContext = z.strictObject({
  environment: z.enum(['development', 'staging', 'production']),
  principalId: z.string().min(1).max(200),
  nonce: Nonce,
  lifetimeSeconds: z.literal(CONTEXT_LIFETIME_SECONDS),
  issuedAt: z.iso.datetime(),
  keyId: z.string().min(1).max(64).optional(),
  signature: z
    .string()
    .regex(/^[A-Za-z0-9+/]{86}==$/)
    .optional(),
  homeId: z.string().nullable(),
  homeRevision: Sha256.nullable(),
  homeSchemaVersion: z.number().int().positive(),
  maxUploadBytes: z.number().int().positive(),
  capabilities: AndroidCapabilities,
});
export type AndroidContext = z.infer<typeof AndroidContext>;

export const contextToSign = (context: AndroidContext): string => {
  const rest: Partial<AndroidContext> = { ...context };
  delete rest.signature;
  return canonicalJson(rest);
};

export const IDEMPOTENCY_HEADER = 'idempotency-key';

export const ReceiptParams = z.strictObject({ id: Uuid });

export const CaptureReceipt = z.strictObject({
  captureId: Uuid,
  photoId: z.string().min(1),
  homeId: z.string().min(1),
  environment: z.enum(['development', 'staging', 'production']),
  principalId: z.string().min(1),
  inputSha256: Sha256,
  metadataSha256: Sha256,
});
export type CaptureReceipt = z.infer<typeof CaptureReceipt>;

export const PlacementCommandReceipt = z.strictObject({
  commandId: Uuid,
  environment: z.enum(['development', 'staging', 'production']),
  principalId: z.string().min(1),
  method: z.enum(['POST', 'PATCH']),
  route: z.string().min(1).max(300),
  requestSha256: Sha256,
  homeId: z.string().min(1),
  placementId: z.string().min(1),
  version: z.number().int().positive(),
  response: z.unknown(),
});
export type PlacementCommandReceipt = z.infer<typeof PlacementCommandReceipt>;

const lookup = <R extends z.ZodType>(receipt: R) =>
  z.discriminatedUnion('status', [
    z.strictObject({ status: z.literal('none') }),
    z.strictObject({
      status: z.literal('committed'),
      resource: z.enum(['present', 'removed']),
      receipt,
    }),
  ]);

export const CaptureReceiptLookup = lookup(CaptureReceipt);
export type CaptureReceiptLookup = z.infer<typeof CaptureReceiptLookup>;
export const PlacementCommandReceiptLookup = lookup(PlacementCommandReceipt);
export type PlacementCommandReceiptLookup = z.infer<typeof PlacementCommandReceiptLookup>;

export const MAX_CHUNK_BYTES = 96 * 1024;
export const MAX_FILE_BYTES = 64 * 1024 * 1024;
const Base64Chunk = z
  .string()
  .regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/)
  .min(4)
  .max(Math.ceil(MAX_CHUNK_BYTES / 3) * 4);
const Offset = z.number().int().min(0).max(MAX_FILE_BYTES);

export const SessionChallenge = z.strictObject({
  nonce: Nonce,
  expiresInMs: z.literal(PREPARED_OPERATION_MS),
});
export const SessionBindParams = z.strictObject({ context: AndroidContext });
export const SessionState = z.strictObject({
  bound: z.boolean(),
  expiresInMs: z.number().int().positive().optional(),
});
export type SessionState = z.infer<typeof SessionState>;

export const FileBeginParams = z.strictObject({
  size: z.number().int().min(1).max(MAX_FILE_BYTES),
  sha256: Sha256,
});
export const FileHandle = z.strictObject({ handle: Uuid });
export const FileAppendParams = z.strictObject({ handle: Uuid, offset: Offset, data: Base64Chunk });
export const FileAppended = z.strictObject({ received: Offset });
export const FileCommitted = z.strictObject({ size: Offset });
export const FileReadParams = z.strictObject({
  handle: Uuid,
  offset: Offset,
  length: z.number().int().min(1).max(MAX_CHUNK_BYTES),
});
export const FileChunk = z.strictObject({ offset: Offset, data: Base64Chunk });

export const CaptureIdParams = z.strictObject({ captureId: Uuid });
export const CapturePutParams = z.strictObject({ captureId: Uuid, handle: Uuid, meta: DraftMeta });
export const CaptureUpdateParams = z.strictObject({ captureId: Uuid, meta: DraftMeta });
export const CaptureReadParams = z.strictObject({
  captureId: Uuid,
  file: z.enum(['original', 'prepared']),
  offset: Offset,
  length: z.number().int().min(1).max(MAX_CHUNK_BYTES),
});
export const CaptureFreezeParams = z.strictObject({
  captureId: Uuid,
  handle: Uuid,
  meta: z.string().max(MAX_DRAFT_META_BYTES),
});
export const CaptureReportParams = z.strictObject({
  captureId: Uuid,
  outcome: z.enum(UPLOAD_OUTCOMES),
});
export const CaptureAcknowledgeParams = z.strictObject({
  captureId: Uuid,
  receipt: CaptureReceipt,
});

export const SURFACE_PROTOCOL = 1;
export const SURFACE_PATH = '/camera-surface/';
export const MAX_SURFACE_BYTES = 4 * 1024 * 1024;
export const MAX_SURFACE_FILES = 16;
const SurfaceFileName = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}\.(?:html|css|js)$/);

export const SurfaceFile = z.strictObject({
  name: SurfaceFileName,
  size: z.number().int().min(1).max(MAX_SURFACE_BYTES),
  sha256: Sha256,
});
export type SurfaceFile = z.infer<typeof SurfaceFile>;

export const SurfaceManifest = z
  .strictObject({
    surfaceProtocol: z.number().int().min(1).max(100),
    bundle: Sha256,
    entry: SurfaceFileName,
    files: z.array(SurfaceFile).min(1).max(MAX_SURFACE_FILES),
  })
  .refine((manifest) => manifest.files.some((file) => file.name === manifest.entry), {
    message: 'The entry is one of the files',
    path: ['entry'],
  })
  .refine(
    (manifest) => new Set(manifest.files.map((file) => file.name)).size === manifest.files.length,
    { message: 'A file is listed once', path: ['files'] },
  )
  .refine(
    (manifest) => manifest.files.reduce((sum, file) => sum + file.size, 0) <= MAX_SURFACE_BYTES,
    { message: 'A surface is at most 4 MiB', path: ['files'] },
  );
export type SurfaceManifest = z.infer<typeof SurfaceManifest>;

export const surfaceBundleText = (files: readonly SurfaceFile[]): string =>
  [...files]
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .map((file) => `${file.name} ${file.size} ${file.sha256}\n`)
    .join('');

export const SurfacePrepareParams = z.strictObject({
  manifest: SurfaceManifest,
  files: z.record(SurfaceFileName, Uuid),
});
export const SurfaceState = z.strictObject({
  bundle: Sha256.nullable(),
  surfaceProtocol: z.number().int().min(1).max(100).nullable(),
});
export type SurfaceState = z.infer<typeof SurfaceState>;

export const SURFACE_METHODS = [
  'camera.capabilities',
  'camera.capture',
  'camera.zoom',
  'camera.torch',
  'camera.close',
  'vision.stream.start',
  'vision.stream.stop',
  'vision.names',
] as const;

export const NAME_MODES = ['coarse', 'words', 'classifier'] as const;
export const NameMode = z.enum(NAME_MODES);
export type NameMode = z.infer<typeof NameMode>;
export const SHOWN_CATEGORIES = ['furniture', 'animals', 'people', 'other'] as const;
export const VisionShowParams = z.strictObject({
  show: z
    .array(z.enum(SHOWN_CATEGORIES))
    .max(SHOWN_CATEGORIES.length)
    .refine((listed) => new Set(listed).size === listed.length, {
      message: 'A category is listed once',
    }),
});

export const SurfaceCapabilities = z.strictObject({
  zoom: z.boolean(),
  torch: z.boolean(),
  stream: z.literal(true).optional(),
  objects: z.boolean().optional(),
  names: NameMode.optional(),
  show: VisionShowParams.shape.show.optional(),
});
export type SurfaceCapabilities = z.infer<typeof SurfaceCapabilities>;

export const MAX_VISION_AGE_MS = 500;
const Fraction = z.number().finite().min(0).max(1);

export const VisionLabel = z.strictObject({
  index: z.number().int().min(0).max(100_000),
  text: z.string().min(1).max(64),
  confidence: Fraction,
});
export type VisionLabel = z.infer<typeof VisionLabel>;

export const VisionStreamObject = z.strictObject({
  trackingId: z.number().int().nullable(),
  box: z
    .tuple([Fraction, Fraction, Fraction, Fraction])
    .refine(([left, top, right, bottom]) => right > left && bottom > top, {
      message: 'A box has an area',
    }),
  labels: z.array(VisionLabel).max(3),
  words: z.array(VisionLabel).max(3).optional(),
});
export type VisionStreamObject = z.infer<typeof VisionStreamObject>;

export const VisionFrameEvent = z.strictObject({
  operationId: Uuid,
  sequence: z.number().int().min(1),
  ageMs: z.number().int().min(0).max(MAX_VISION_AGE_MS),
  names: NameMode.optional(),
  objects: z.array(VisionStreamObject).max(5),
});
export type VisionFrameEvent = z.infer<typeof VisionFrameEvent>;

export const VisionStateEvent = z.discriminatedUnion('state', [
  z.strictObject({ state: z.enum(['running', 'paused']), reason: z.null() }),
  z.strictObject({ state: z.literal('off'), reason: z.literal('thermal').nullable() }),
]);
export type VisionStateEvent = z.infer<typeof VisionStateEvent>;

export const MAX_VISION_LABELS = 20;
const ImagePixel = z.number().int().min(0).max(32_768);

export const VisionAnalyser = z.strictObject({
  library: z.literal('mlkit'),
  labeler: z.string().min(1).max(60),
  detector: z.string().min(1).max(60),
});
export type VisionAnalyser = z.infer<typeof VisionAnalyser>;

export const VisionStillObject = z.strictObject({
  trackingId: z.null(),
  box: z
    .tuple([ImagePixel, ImagePixel, ImagePixel, ImagePixel])
    .refine(([left, top, right, bottom]) => right > left && bottom > top, {
      message: 'A box has an area',
    }),
  labels: z.array(VisionLabel).max(3),
});
export type VisionStillObject = z.infer<typeof VisionStillObject>;

export const VisionResult = z
  .strictObject({
    captureId: Uuid,
    analyser: VisionAnalyser,
    inputSha256: Sha256,
    imageWidthPx: Pixels,
    imageHeightPx: Pixels,
    labels: z.array(VisionLabel).max(MAX_VISION_LABELS),
    objects: z.array(VisionStillObject).max(5),
    elapsedMs: Millis,
  })
  .refine(
    (result) =>
      result.objects.every(
        ({ box }) => box[2] <= result.imageWidthPx && box[3] <= result.imageHeightPx,
      ),
    { message: 'A box lies inside its image', path: ['objects'] },
  );
export type VisionResult = z.infer<typeof VisionResult>;
