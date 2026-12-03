import { z } from 'zod';

export const BRIDGE_PROTOCOL = 1;
export const MAX_ENVELOPE_BYTES = 160 * 1024;
export const PREPARED_OPERATION_MS = 60_000;

const Uuid = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
const Sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const Count = z.number().int().min(0).max(1_000_000_000);
const Millis = z.number().finite().min(0).max(3_600_000);
const Pixels = z.number().int().min(1).max(32_768);

export const NATIVE_METHODS = [
  'app.info',
  'measure.echo',
  'operations.prepare',
  'captures.list',
  'device.thermal',
] as const;
export const NativeMethod = z.enum(NATIVE_METHODS);
export type NativeMethod = z.infer<typeof NativeMethod>;

export const NATIVE_ERRORS = [
  'unsupported',
  'invalid-request',
  'not-authorized',
  'permission-denied',
  'permission-blocked',
  'cancelled',
  'busy',
  'camera-unavailable',
  'storage-full',
  'integrity-failed',
  'expired-operation',
  'channel-lost',
  'stale-model',
  'tracking-lost',
] as const;
export const NativeErrorCode = z.enum(NATIVE_ERRORS);
export type NativeErrorCode = z.infer<typeof NativeErrorCode>;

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

export const VisionMeasure = z.strictObject({
  analysisWidthPx: Pixels,
  analysisHeightPx: Pixels,
  frames: Count,
  dropped: Count,
  medianMs: Millis,
  p95Ms: Millis,
  objectsMax: z.number().int().min(0).max(5),
  tracked: z.boolean(),
  stillMs: Millis.nullable(),
  stillLabels: z.number().int().min(0).max(1000).nullable(),
  stillObjects: z.number().int().min(0).max(5).nullable(),
});
export type VisionMeasure = z.infer<typeof VisionMeasure>;

export const CAPTURE_STATES = ['prepared', 'cancelled', 'capturing', 'ready', 'failed'] as const;

export const FeasibilityCapture = z.strictObject({
  operationId: Uuid,
  state: z.enum(CAPTURE_STATES),
  ageMs: z.number().int().min(0),
  image: z
    .strictObject({
      widthPx: Pixels,
      heightPx: Pixels,
      bytes: Count,
      sha256: Sha256,
      rotationDegrees: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
      captureMs: Millis,
      persistMs: Millis,
    })
    .nullable(),
  vision: VisionMeasure.nullable(),
  thermal: z.strictObject({ before: z.string().max(20), after: z.string().max(20) }).nullable(),
  failure: NativeErrorCode.nullable(),
});
export type FeasibilityCapture = z.infer<typeof FeasibilityCapture>;

export const CaptureList = z.strictObject({ captures: z.array(FeasibilityCapture).max(50) });
export type CaptureList = z.infer<typeof CaptureList>;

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
