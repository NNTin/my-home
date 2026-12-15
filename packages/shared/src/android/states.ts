import { z } from 'zod';
import { Count, Millis, NativeErrorCode, Pixels, Sha256, Uuid } from './primitives';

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
  names: z.enum(['coarse', 'words', 'classifier']).optional(),
  specificShare: z.number().min(0).max(1).nullable().optional(),
  namingMedianMs: Millis.nullable().optional(),
});
export type VisionMeasure = z.infer<typeof VisionMeasure>;

export const CAPTURE_STATES = ['prepared', 'cancelled', 'capturing', 'ready', 'failed'] as const;

const CaptureImage = z.strictObject({
  widthPx: Pixels,
  heightPx: Pixels,
  bytes: Count,
  sha256: Sha256,
  rotationDegrees: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
  captureMs: Millis,
  persistMs: Millis,
});
const CaptureOf = { operationId: Uuid, ageMs: z.number().int().min(0) };
const NoResult = { image: z.null(), vision: z.null(), thermal: z.null() };

export const FeasibilityCapture = z.discriminatedUnion('state', [
  z.strictObject({
    ...CaptureOf,
    state: z.enum(['prepared', 'cancelled', 'capturing']),
    ...NoResult,
    failure: z.null(),
  }),
  z.strictObject({
    ...CaptureOf,
    state: z.literal('ready'),
    image: CaptureImage,
    vision: VisionMeasure.nullable(),
    thermal: z.strictObject({ before: z.string().max(20), after: z.string().max(20) }),
    failure: z.null(),
  }),
  z.strictObject({
    ...CaptureOf,
    state: z.literal('failed'),
    ...NoResult,
    failure: NativeErrorCode,
  }),
]);
export type FeasibilityCapture = z.infer<typeof FeasibilityCapture>;

export const CaptureList = z.strictObject({ captures: z.array(FeasibilityCapture).max(50) });
export type CaptureList = z.infer<typeof CaptureList>;

export const DRAFT_STATES = [
  'capturing',
  'persisting',
  'failed',
  'ready',
  'uploading',
  'auth-required',
  'retryable',
  'refused',
  'conflicted',
  'uploaded',
  'discarded',
] as const;
export const UPLOAD_OUTCOMES = ['auth-required', 'retryable', 'refused', 'conflicted'] as const;
export const MAX_DRAFT_META_BYTES = 32 * 1024;
export const DraftMeta = z.record(z.string(), z.unknown());

const UploadOutcome = z.enum(UPLOAD_OUTCOMES);
const RetriedAfter = z.enum(['auth-required', 'retryable']).nullable();

const draftStates = <Extra extends z.ZodRawShape>(extra: Extra) => {
  const variant = <
    State extends (typeof DRAFT_STATES)[number],
    Digest extends z.ZodType,
    Failure extends z.ZodType,
  >(
    state: State,
    sha256: Digest,
    lastFailure: Failure,
  ) =>
    z.strictObject({
      captureId: Uuid,
      state: z.literal(state),
      bytes: Count,
      sha256,
      ageMs: z.number().int().min(0),
      lastFailure,
      ...extra,
    });
  const outcome = <State extends (typeof UPLOAD_OUTCOMES)[number]>(state: State) =>
    variant(state, Sha256, z.literal(state));
  return { variant, outcome };
};

const draftUnion = <Extra extends z.ZodRawShape>(extra: Extra) => {
  const { variant, outcome } = draftStates(extra);
  return z.discriminatedUnion('state', [
    variant('capturing', z.null(), z.null()),
    variant('persisting', Sha256, z.null()),
    variant('failed', Sha256.nullable(), NativeErrorCode),
    variant('ready', Sha256, z.null()),
    variant('uploading', Sha256, RetriedAfter),
    outcome('auth-required'),
    outcome('retryable'),
    outcome('refused'),
    outcome('conflicted'),
    variant('uploaded', Sha256, z.null()),
    variant('discarded', Sha256.nullable(), z.union([NativeErrorCode, UploadOutcome]).nullable()),
  ]);
};

export const DraftSummary = draftUnion({});
export type DraftSummary = z.infer<typeof DraftSummary>;
export const DraftList = z.strictObject({ captures: z.array(DraftSummary).max(500) });
export const DraftDetail = draftUnion({ meta: DraftMeta });

const FrozenOf = {
  meta: z.string().max(MAX_DRAFT_META_BYTES),
  inputSha256: Sha256,
  metadataSha256: Sha256,
  preparedBytes: Count,
};
const frozen = draftStates(FrozenOf);
export const FrozenUpload = z.discriminatedUnion('state', [
  frozen.variant('uploading', Sha256, RetriedAfter),
  frozen.outcome('auth-required'),
  frozen.outcome('retryable'),
]);
export type FrozenUpload = z.infer<typeof FrozenUpload>;
