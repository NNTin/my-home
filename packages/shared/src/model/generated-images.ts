import { z } from 'zod';
import { GeneratedImageId } from '../finishes/custom-texture';
import { HomeId, Id } from './home-model';
import { MAX_PHOTO_NOTE_LENGTH, PhotoImageInfo, PhotoTag } from './photos';
import { SubjectQuery, SubjectRef, Subjects } from './subjects';
import { Actor } from './userdata';

const Timestamp = z.iso.datetime({ offset: true });

export const GeneratedImageKind = z.enum([
  'geometry',
  'perspective',
  'cleanup',
  'texture',
  'artwork',
  'restyle',
  'model-render',
]);
export type GeneratedImageKind = z.infer<typeof GeneratedImageKind>;

export const GeneratedImageStatus = z.enum(['pending', 'approved', 'rejected']);
export type GeneratedImageStatus = z.infer<typeof GeneratedImageStatus>;

export const ImageGenerator = z.enum(['codex', 'my-home']);
export type ImageGenerator = z.infer<typeof ImageGenerator>;

export const GeneratedImageSourceKind = z.enum(['photo', 'generated']);
export type GeneratedImageSourceKind = z.infer<typeof GeneratedImageSourceKind>;

export const GeneratedImageSourceRole = z.enum(['base', 'reference', 'geometry', 'mask']);
export type GeneratedImageSourceRole = z.infer<typeof GeneratedImageSourceRole>;

export const MAX_GENERATED_IMAGE_SOURCES = 8;
export const MAX_GENERATED_IMAGE_PROMPT_LENGTH = 8000;

export const GeneratedImageSource = z.strictObject({
  kind: GeneratedImageSourceKind,
  id: Id,
  role: GeneratedImageSourceRole,
});
export type GeneratedImageSource = z.infer<typeof GeneratedImageSource>;

export const GeneratedImageSourceRef = GeneratedImageSource.extend({
  status: z.enum(['current', 'deleted', 'missing']),
});
export type GeneratedImageSourceRef = z.infer<typeof GeneratedImageSourceRef>;

const Note = z.string().max(MAX_PHOTO_NOTE_LENGTH);
const Tags = z
  .array(PhotoTag)
  .max(20)
  .transform((tags) => [...new Set(tags)]);
const Label = z.string().trim().min(1).max(200);
const Params = z.record(z.string(), z.unknown());

const generatedFields = {
  id: GeneratedImageId,
  homeId: HomeId,
  status: GeneratedImageStatus,
  version: z.number().int().positive(),
  prompt: z.string(),
  template: z.string().nullable(),
  model: z.string().nullable(),
  generatorVersion: z.string().nullable(),
  params: Params,
  actor: Actor,
  actorName: z.string().nullable(),
  note: Note,
  tags: z.array(z.string()),
  supersedesId: GeneratedImageId.nullable(),
  sources: z.array(GeneratedImageSourceRef),
  subjects: z.array(SubjectRef),
  image: PhotoImageInfo,
  thumbnail: PhotoImageInfo,
  sha256: z.string(),
  createdAt: Timestamp,
  updatedAt: Timestamp,
  deletedAt: Timestamp.nullable(),
  purgeAt: Timestamp.nullable(),
};

const CODEX_KINDS = [
  'geometry',
  'perspective',
  'cleanup',
  'texture',
  'artwork',
  'restyle',
] as const;

export const GeneratedImage = z.discriminatedUnion('generator', [
  z.object({
    ...generatedFields,
    generator: z.literal('my-home'),
    kind: z.literal('model-render'),
  }),
  z.object({ ...generatedFields, generator: z.literal('codex'), kind: z.enum(CODEX_KINDS) }),
]);
export type GeneratedImage = z.infer<typeof GeneratedImage>;

export const GENERATED_IMAGE_MOVES: Readonly<
  Record<GeneratedImageStatus, readonly GeneratedImageStatus[]>
> = {
  pending: ['approved', 'rejected'],
  approved: ['pending'],
  rejected: ['pending'],
};

export const generatedImageMove = (
  image: { status: GeneratedImageStatus; deletedAt: unknown },
  to: GeneratedImageStatus,
): string | null => {
  if (image.status === to) return null;
  if (image.deletedAt !== null) return 'the image is in the trash: restore it first';
  if (!GENERATED_IMAGE_MOVES[image.status].includes(to))
    return `the image is ${image.status} and cannot become ${to}: set it back to pending first`;
  return null;
};

export const CreateGeneratedImageMeta = z
  .strictObject({
    id: GeneratedImageId.optional(),
    kind: GeneratedImageKind,
    generator: ImageGenerator.default('codex'),
    sources: z.array(GeneratedImageSource).max(MAX_GENERATED_IMAGE_SOURCES).default([]),
    prompt: z.string().max(MAX_GENERATED_IMAGE_PROMPT_LENGTH).default(''),
    template: Label.nullish(),
    model: Label.nullish(),
    generatorVersion: Label.nullish(),
    params: Params.default({}),
    note: Note.default(''),
    tags: Tags.default([]),
    supersedesId: GeneratedImageId.nullish(),
    subjects: Subjects.optional(),
  })
  .refine((meta) => meta.kind === 'model-render' || meta.sources.length > 0, {
    message: 'Name at least one source: only a model render has none',
    path: ['sources'],
  })
  .refine((meta) => (meta.kind === 'model-render') === (meta.generator === 'my-home'), {
    message: 'A model render is made by "my-home", every other kind by "codex"',
    path: ['generator'],
  });
export type CreateGeneratedImageMeta = z.input<typeof CreateGeneratedImageMeta>;

export const UpdateGeneratedImageBody = z.strictObject({
  version: z.number().int().positive(),
  note: Note.optional(),
  tags: Tags.optional(),
  subjects: Subjects.optional(),
  status: GeneratedImageStatus.optional(),
});
export type UpdateGeneratedImageBody = z.input<typeof UpdateGeneratedImageBody>;

export const GeneratedImageParams = z.object({ id: GeneratedImageId });

export const GeneratedImageSourceQuery = z
  .string()
  .regex(/^(photo|generated):.{1,64}$/, 'Use "photo:<photoId>" or "generated:<ai-id>"')
  .transform((value) => {
    const at = value.indexOf(':');
    return { kind: value.slice(0, at) as GeneratedImageSourceKind, id: value.slice(at + 1) };
  });

export const ListGeneratedImagesQuery = z.object({
  kind: GeneratedImageKind.optional(),
  status: GeneratedImageStatus.optional(),
  source: GeneratedImageSourceQuery.optional(),
  subject: SubjectQuery.optional(),
  since: Timestamp.optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});
export type ListGeneratedImagesQuery = z.input<typeof ListGeneratedImagesQuery>;

export const ListGeneratedImagesResponse = z.object({
  items: z.array(GeneratedImage),
  total: z.number().int().nonnegative(),
});
export type ListGeneratedImagesResponse = z.infer<typeof ListGeneratedImagesResponse>;

export const ImageGenerationProvider = z.enum(['codex']);
export type ImageGenerationProvider = z.infer<typeof ImageGenerationProvider>;

export const ImageGenerationProviderQuery = z.object({
  provider: ImageGenerationProvider.default('codex'),
});

export const ImageGenerationLimit = z.object({
  provider: ImageGenerationProvider,
  blocked: z.boolean(),
  blockedUntil: Timestamp.nullable(),
  estimated: z.boolean(),
  message: z.string(),
  recordedBy: Actor.nullable(),
  recordedAt: Timestamp.nullable(),
});
export type ImageGenerationLimit = z.infer<typeof ImageGenerationLimit>;

export const RecordImageGenerationLimitBody = z.strictObject({
  provider: ImageGenerationProvider.default('codex'),
  blockedUntil: Timestamp,
  estimated: z.boolean().default(false),
  message: z.string().max(500).default(''),
});
export type RecordImageGenerationLimitBody = z.input<typeof RecordImageGenerationLimitBody>;

export const ImageGenerationSkill = z.enum([
  'geometry',
  'perspectives',
  'cleanup',
  'texture',
  'artwork',
  'restyle',
]);
export type ImageGenerationSkill = z.infer<typeof ImageGenerationSkill>;

export const ImageGenerationOutcome = z.enum([
  'ok',
  'rate_limited',
  'refused',
  'error',
  'rejected-by-check',
]);
export type ImageGenerationOutcome = z.infer<typeof ImageGenerationOutcome>;

export const ImageGenerationAttempt = z.object({
  id: z.uuid(),
  provider: ImageGenerationProvider,
  skill: ImageGenerationSkill,
  outcome: ImageGenerationOutcome,
  generatedImageId: GeneratedImageId.nullable(),
  actor: Actor,
  at: Timestamp,
});
export type ImageGenerationAttempt = z.infer<typeof ImageGenerationAttempt>;

export const RecordImageGenerationAttemptBody = z.strictObject({
  provider: ImageGenerationProvider.default('codex'),
  skill: ImageGenerationSkill,
  outcome: ImageGenerationOutcome,
  generatedImageId: GeneratedImageId.nullish(),
});
export type RecordImageGenerationAttemptBody = z.input<typeof RecordImageGenerationAttemptBody>;

export const ListImageGenerationAttemptsQuery = z.object({
  provider: ImageGenerationProvider.default('codex'),
  since: Timestamp.optional(),
});
export type ListImageGenerationAttemptsQuery = z.input<typeof ListImageGenerationAttemptsQuery>;

export const ListImageGenerationAttemptsResponse = z.object({
  items: z.array(ImageGenerationAttempt),
  total: z.number().int().nonnegative(),
  since: Timestamp,
});
export type ListImageGenerationAttemptsResponse = z.infer<
  typeof ListImageGenerationAttemptsResponse
>;
