import type {
  GeneratedImageSource,
  HomeId,
  PhotoCapture,
  PhotoPose,
  PhotoSensors,
  PoseProjectionMode,
  SubjectKind,
} from '@my-home/shared';
import { isNotNull } from 'drizzle-orm';
import {
  bigint,
  boolean,
  customType,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const MEDIA_SCHEMA = 'media';
export const media = pgSchema(MEDIA_SCHEMA);

const bytea = customType<{ data: Buffer; driverData: Uint8Array }>({
  dataType: () => 'bytea',
  fromDriver: (value) => Buffer.from(value.buffer, value.byteOffset, value.byteLength),
});

const timestamptz = (name: string) => timestamp(name, { withTimezone: true });

export const photoIngests = media.table(
  'photo_ingests',
  {
    principalId: text('principal_id').notNull(),
    key: text('key').notNull(),
    requestHash: text('request_hash').notNull(),
    result: jsonb('result'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.principalId, t.key] })],
);

export const photos = media.table(
  'photos',
  {
    id: text('id').primaryKey(),
    homeId: text('home_id').$type<HomeId>().notNull(),
    levelId: text('level_id'),
    x: doublePrecision('x').notNull(),
    y: doublePrecision('y').notNull(),
    z: doublePrecision('z').notNull(),
    yaw: doublePrecision('yaw').notNull(),
    pitch: doublePrecision('pitch').notNull(),
    fovH: doublePrecision('fov_h'),
    capturedRoomId: text('captured_room_id'),
    capturedRoomName: text('captured_room_name'),
    takenAt: timestamptz('taken_at').notNull(),
    note: text('note').notNull().default(''),
    tags: jsonb('tags').$type<string[]>().notNull().default([]),
    requestId: text('request_id'),
    contentType: text('content_type').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    byteSize: integer('byte_size').notNull(),
    thumbnailContentType: text('thumbnail_content_type').notNull(),
    thumbnailWidth: integer('thumbnail_width').notNull(),
    thumbnailHeight: integer('thumbnail_height').notNull(),
    thumbnailByteSize: integer('thumbnail_byte_size').notNull(),
    sha256: text('sha256').notNull(),
    sensors: jsonb('sensors').$type<PhotoSensors>(),
    poseRoll: doublePrecision('pose_roll').notNull().default(0),
    poseProjectionMode: text('pose_projection_mode')
      .$type<PoseProjectionMode>()
      .notNull()
      .default('symmetric'),
    capture: jsonb('capture').$type<PhotoCapture>(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
    deletedAt: timestamptz('deleted_at'),
  },
  (t) => [
    index('photos_home_taken_at_idx').on(t.homeId, t.takenAt),
    index('photos_request_id_idx').on(t.requestId),
  ],
);
export type PhotoRow = typeof photos.$inferSelect;

export const photoBlobs = media.table('photo_blobs', {
  photoId: text('photo_id')
    .primaryKey()
    .references(() => photos.id, { onDelete: 'cascade' }),
  data: bytea('data').notNull(),
});

export const photoThumbnails = media.table('photo_thumbnails', {
  photoId: text('photo_id')
    .primaryKey()
    .references(() => photos.id, { onDelete: 'cascade' }),
  data: bytea('data').notNull(),
});

export const photoSubjects = media.table(
  'photo_subjects',
  {
    photoId: text('photo_id')
      .notNull()
      .references(() => photos.id, { onDelete: 'cascade' }),
    subjectKind: text('subject_kind').$type<SubjectKind>().notNull(),
    subjectId: text('subject_id').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.photoId, t.subjectKind, t.subjectId] }),
    index('photo_subjects_subject_idx').on(t.subjectKind, t.subjectId),
  ],
);

export const photoRequests = media.table(
  'photo_requests',
  {
    id: text('id').primaryKey(),
    homeId: text('home_id').$type<HomeId>().notNull(),
    levelId: text('level_id'),
    roomId: text('room_id'),
    roomName: text('room_name'),
    x: doublePrecision('x'),
    z: doublePrecision('z'),
    yaw: doublePrecision('yaw'),
    pitch: doublePrecision('pitch'),
    reason: text('reason').notNull(),
    requester: text('requester').notNull(),
    status: text('status').notNull().default('open'),
    subjectKind: text('subject_kind').$type<SubjectKind>(),
    subjectId: text('subject_id'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
    closedAt: timestamptz('closed_at'),
    deletedAt: timestamptz('deleted_at'),
  },
  (t) => [index('photo_requests_home_idx').on(t.homeId, t.createdAt)],
);
export type PhotoRequestRow = typeof photoRequests.$inferSelect;

export const photoPoseChanges = media.table(
  'photo_pose_changes',
  {
    id: text('id').primaryKey(),
    seq: bigint('seq', { mode: 'number' }).generatedAlwaysAsIdentity(),
    photoId: text('photo_id')
      .notNull()
      .references(() => photos.id, { onDelete: 'cascade' }),
    actor: text('actor').notNull(),
    actorSource: text('actor_source').notNull(),
    actorName: text('actor_name'),
    at: timestamptz('at').notNull().defaultNow(),
    before: jsonb('before').$type<PhotoPose>().notNull(),
    after: jsonb('after').$type<PhotoPose>().notNull(),
    rollBefore: doublePrecision('roll_before'),
    rollAfter: doublePrecision('roll_after'),
    projectionBefore: text('projection_before').$type<PoseProjectionMode>(),
    projectionAfter: text('projection_after').$type<PoseProjectionMode>(),
    reason: text('reason'),
    undoesId: text('undoes_id'),
  },
  (t) => [
    index('photo_pose_changes_photo_idx').on(t.photoId, t.seq.desc()),
    uniqueIndex('photo_pose_changes_undoes_idx').on(t.undoesId).where(isNotNull(t.undoesId)),
  ],
);
export type PhotoPoseChangeRow = typeof photoPoseChanges.$inferSelect;

export const generatedImages = media.table(
  'generated_images',
  {
    id: text('id').primaryKey(),
    homeId: text('home_id').$type<HomeId>().notNull(),
    kind: text('kind').notNull(),
    status: text('status').notNull().default('pending'),
    generator: text('generator').notNull(),
    prompt: text('prompt').notNull().default(''),
    template: text('template'),
    model: text('model'),
    generatorVersion: text('generator_version'),
    params: jsonb('params').$type<Record<string, unknown>>().notNull().default({}),
    actor: text('actor').notNull(),
    actorName: text('actor_name'),
    note: text('note').notNull().default(''),
    tags: jsonb('tags').$type<string[]>().notNull().default([]),
    supersedesId: text('supersedes_id'),
    contentType: text('content_type').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    byteSize: integer('byte_size').notNull(),
    thumbnailContentType: text('thumbnail_content_type').notNull(),
    thumbnailWidth: integer('thumbnail_width').notNull(),
    thumbnailHeight: integer('thumbnail_height').notNull(),
    thumbnailByteSize: integer('thumbnail_byte_size').notNull(),
    sha256: text('sha256').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
    deletedAt: timestamptz('deleted_at'),
  },
  (t) => [index('generated_images_home_created_idx').on(t.homeId, t.createdAt)],
);
export type GeneratedImageRow = typeof generatedImages.$inferSelect;

export const generatedImageBlobs = media.table('generated_image_blobs', {
  generatedImageId: text('generated_image_id')
    .primaryKey()
    .references(() => generatedImages.id, { onDelete: 'cascade' }),
  data: bytea('data').notNull(),
});

export const generatedImageThumbnails = media.table('generated_image_thumbnails', {
  generatedImageId: text('generated_image_id')
    .primaryKey()
    .references(() => generatedImages.id, { onDelete: 'cascade' }),
  data: bytea('data').notNull(),
});

export const generatedImageSources = media.table(
  'generated_image_sources',
  {
    generatedImageId: text('generated_image_id')
      .notNull()
      .references(() => generatedImages.id, { onDelete: 'cascade' }),
    ordinal: integer('ordinal').notNull(),
    sourceKind: text('source_kind').$type<GeneratedImageSource['kind']>().notNull(),
    sourceId: text('source_id').notNull(),
    role: text('role').$type<GeneratedImageSource['role']>().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.generatedImageId, t.ordinal] }),
    index('generated_image_sources_source_idx').on(t.sourceKind, t.sourceId),
  ],
);
export type GeneratedImageSourceRow = typeof generatedImageSources.$inferSelect;

export const generatedImageSubjects = media.table(
  'generated_image_subjects',
  {
    generatedImageId: text('generated_image_id')
      .notNull()
      .references(() => generatedImages.id, { onDelete: 'cascade' }),
    subjectKind: text('subject_kind').$type<SubjectKind>().notNull(),
    subjectId: text('subject_id').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.generatedImageId, t.subjectKind, t.subjectId] }),
    index('generated_image_subjects_subject_idx').on(t.subjectKind, t.subjectId),
  ],
);

export const imageGenerationLimit = media.table('image_generation_limit', {
  provider: text('provider').primaryKey(),
  blockedUntil: timestamptz('blocked_until').notNull(),
  estimated: boolean('estimated').notNull().default(false),
  message: text('message').notNull().default(''),
  recordedBy: text('recorded_by').notNull(),
  recordedAt: timestamptz('recorded_at').notNull().defaultNow(),
});

export const imageGenerationAttempts = media.table(
  'image_generation_attempts',
  {
    id: text('id').primaryKey(),
    provider: text('provider').notNull(),
    skill: text('skill').notNull(),
    outcome: text('outcome').notNull(),
    generatedImageId: text('generated_image_id'),
    actor: text('actor').notNull(),
    at: timestamptz('at').notNull().defaultNow(),
  },
  (t) => [index('image_generation_attempts_at_idx').on(t.provider, t.at)],
);
export type ImageGenerationAttemptRow = typeof imageGenerationAttempts.$inferSelect;
