import {
  Actor,
  ActorSource,
  GeneratedImageId,
  GeneratedImageKind,
  GeneratedImageSourceKind,
  GeneratedImageSourceRole,
  GeneratedImageStatus,
  HomeId,
  ImageGenerationOutcome,
  ImageGenerationProvider,
  ImageGenerationSkill,
  ImageGenerator,
  LevelId,
  PhotoCapture,
  PhotoId,
  PhotoPose,
  PhotoRequester,
  PhotoRequestId,
  PhotoRequestStatus,
  PhotoSensors,
  PoseProjectionMode,
  RoomId,
  SubjectKind,
} from '@my-home/shared';
import { CaptureReceipt } from '@my-home/shared/android';
import { isNotNull } from 'drizzle-orm';
import {
  bigint,
  boolean,
  customType,
  doublePrecision,
  index,
  integer,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { columnsOf } from './columns';

export const MEDIA_SCHEMA = 'media';
export const media = pgSchema(MEDIA_SCHEMA);

const bytea = customType<{ data: Buffer; driverData: Uint8Array }>({
  dataType: () => 'bytea',
  fromDriver: (value) => Buffer.from(value.buffer, value.byteOffset, value.byteLength),
});

const timestamptz = (name: string) => timestamp(name, { withTimezone: true });

const Strings = z.array(z.string());
const Params = z.record(z.string(), z.unknown());

const ingestColumns = columnsOf('media.photo_ingests');

export const photoIngests = media.table(
  'photo_ingests',
  {
    principalId: text('principal_id').notNull(),
    key: text('key').notNull(),
    requestHash: text('request_hash').notNull(),
    result: ingestColumns.jsonbOf('result', CaptureReceipt),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.principalId, t.key] })],
);

const photoColumns = columnsOf('media.photos');

export const photos = media.table(
  'photos',
  {
    id: photoColumns.textOf('id', PhotoId).primaryKey(),
    homeId: photoColumns.textOf('home_id', HomeId).notNull(),
    levelId: photoColumns.textOf('level_id', LevelId),
    x: doublePrecision('x').notNull(),
    y: doublePrecision('y').notNull(),
    z: doublePrecision('z').notNull(),
    yaw: doublePrecision('yaw').notNull(),
    pitch: doublePrecision('pitch').notNull(),
    fovH: doublePrecision('fov_h'),
    capturedRoomId: photoColumns.textOf('captured_room_id', RoomId),
    capturedRoomName: text('captured_room_name'),
    takenAt: timestamptz('taken_at').notNull(),
    note: text('note').notNull().default(''),
    tags: photoColumns.jsonbOf('tags', Strings).notNull().default([]),
    requestId: photoColumns.textOf('request_id', PhotoRequestId),
    contentType: text('content_type').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    byteSize: integer('byte_size').notNull(),
    thumbnailContentType: text('thumbnail_content_type').notNull(),
    thumbnailWidth: integer('thumbnail_width').notNull(),
    thumbnailHeight: integer('thumbnail_height').notNull(),
    thumbnailByteSize: integer('thumbnail_byte_size').notNull(),
    sha256: text('sha256').notNull(),
    sensors: photoColumns.jsonbOf('sensors', PhotoSensors, () => null),
    poseRoll: doublePrecision('pose_roll').notNull().default(0),
    poseProjectionMode: photoColumns
      .textOf('pose_projection_mode', PoseProjectionMode)
      .notNull()
      .default('symmetric'),
    capture: photoColumns.jsonbOf('capture', PhotoCapture),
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

const photoSubjectColumns = columnsOf('media.photo_subjects');

export const photoSubjects = media.table(
  'photo_subjects',
  {
    photoId: text('photo_id')
      .notNull()
      .references(() => photos.id, { onDelete: 'cascade' }),
    subjectKind: photoSubjectColumns.textOf('subject_kind', SubjectKind).notNull(),
    subjectId: text('subject_id').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.photoId, t.subjectKind, t.subjectId] }),
    index('photo_subjects_subject_idx').on(t.subjectKind, t.subjectId),
  ],
);

const requestColumns = columnsOf('media.photo_requests');

export const photoRequests = media.table(
  'photo_requests',
  {
    id: requestColumns.textOf('id', PhotoRequestId).primaryKey(),
    homeId: requestColumns.textOf('home_id', HomeId).notNull(),
    levelId: requestColumns.textOf('level_id', LevelId),
    roomId: requestColumns.textOf('room_id', RoomId),
    roomName: text('room_name'),
    x: doublePrecision('x'),
    z: doublePrecision('z'),
    yaw: doublePrecision('yaw'),
    pitch: doublePrecision('pitch'),
    reason: text('reason').notNull(),
    requester: requestColumns.textOf('requester', PhotoRequester).notNull(),
    status: requestColumns.textOf('status', PhotoRequestStatus).notNull().default('open'),
    subjectKind: requestColumns.textOf('subject_kind', SubjectKind),
    subjectId: text('subject_id'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
    closedAt: timestamptz('closed_at'),
    deletedAt: timestamptz('deleted_at'),
  },
  (t) => [index('photo_requests_home_idx').on(t.homeId, t.createdAt)],
);
export type PhotoRequestRow = typeof photoRequests.$inferSelect;

const poseChangeColumns = columnsOf('media.photo_pose_changes');

export const photoPoseChanges = media.table(
  'photo_pose_changes',
  {
    id: text('id').primaryKey(),
    seq: bigint('seq', { mode: 'number' }).generatedAlwaysAsIdentity(),
    photoId: text('photo_id')
      .notNull()
      .references(() => photos.id, { onDelete: 'cascade' }),
    actor: poseChangeColumns.textOf('actor', Actor).notNull(),
    actorSource: poseChangeColumns.textOf('actor_source', ActorSource).notNull(),
    actorName: text('actor_name'),
    at: timestamptz('at').notNull().defaultNow(),
    before: poseChangeColumns.jsonbOf('before', PhotoPose).notNull(),
    after: poseChangeColumns.jsonbOf('after', PhotoPose).notNull(),
    rollBefore: doublePrecision('roll_before'),
    rollAfter: doublePrecision('roll_after'),
    projectionBefore: poseChangeColumns.textOf('projection_before', PoseProjectionMode),
    projectionAfter: poseChangeColumns.textOf('projection_after', PoseProjectionMode),
    reason: text('reason'),
    undoesId: text('undoes_id'),
  },
  (t) => [
    index('photo_pose_changes_photo_idx').on(t.photoId, t.seq.desc()),
    uniqueIndex('photo_pose_changes_undoes_idx').on(t.undoesId).where(isNotNull(t.undoesId)),
  ],
);
export type PhotoPoseChangeRow = typeof photoPoseChanges.$inferSelect;

const generatedColumns = columnsOf('media.generated_images');

export const generatedImages = media.table(
  'generated_images',
  {
    id: generatedColumns.textOf('id', GeneratedImageId).primaryKey(),
    homeId: generatedColumns.textOf('home_id', HomeId).notNull(),
    kind: generatedColumns.textOf('kind', GeneratedImageKind).notNull(),
    status: generatedColumns.textOf('status', GeneratedImageStatus).notNull().default('pending'),
    generator: generatedColumns.textOf('generator', ImageGenerator).notNull(),
    prompt: text('prompt').notNull().default(''),
    template: text('template'),
    model: text('model'),
    generatorVersion: text('generator_version'),
    params: generatedColumns.jsonbOf('params', Params).notNull().default({}),
    actor: generatedColumns.textOf('actor', Actor).notNull(),
    actorName: text('actor_name'),
    note: text('note').notNull().default(''),
    tags: generatedColumns.jsonbOf('tags', Strings).notNull().default([]),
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
    version: integer('version').notNull().default(1),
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

const sourceColumns = columnsOf('media.generated_image_sources');

export const generatedImageSources = media.table(
  'generated_image_sources',
  {
    generatedImageId: text('generated_image_id')
      .notNull()
      .references(() => generatedImages.id, { onDelete: 'cascade' }),
    ordinal: integer('ordinal').notNull(),
    sourceKind: sourceColumns.textOf('source_kind', GeneratedImageSourceKind).notNull(),
    sourceId: text('source_id').notNull(),
    role: sourceColumns.textOf('role', GeneratedImageSourceRole).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.generatedImageId, t.ordinal] }),
    index('generated_image_sources_source_idx').on(t.sourceKind, t.sourceId),
  ],
);
export type GeneratedImageSourceRow = typeof generatedImageSources.$inferSelect;

const generatedSubjectColumns = columnsOf('media.generated_image_subjects');

export const generatedImageSubjects = media.table(
  'generated_image_subjects',
  {
    generatedImageId: text('generated_image_id')
      .notNull()
      .references(() => generatedImages.id, { onDelete: 'cascade' }),
    subjectKind: generatedSubjectColumns.textOf('subject_kind', SubjectKind).notNull(),
    subjectId: text('subject_id').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.generatedImageId, t.subjectKind, t.subjectId] }),
    index('generated_image_subjects_subject_idx').on(t.subjectKind, t.subjectId),
  ],
);

const limitColumns = columnsOf('media.image_generation_limit');

export const imageGenerationLimit = media.table('image_generation_limit', {
  provider: limitColumns.textOf('provider', ImageGenerationProvider).primaryKey(),
  blockedUntil: timestamptz('blocked_until').notNull(),
  estimated: boolean('estimated').notNull().default(false),
  message: text('message').notNull().default(''),
  recordedBy: limitColumns.textOf('recorded_by', Actor).notNull(),
  recordedAt: timestamptz('recorded_at').notNull().defaultNow(),
});

const attemptColumns = columnsOf('media.image_generation_attempts');

export const imageGenerationAttempts = media.table(
  'image_generation_attempts',
  {
    id: text('id').primaryKey(),
    provider: attemptColumns.textOf('provider', ImageGenerationProvider).notNull(),
    skill: attemptColumns.textOf('skill', ImageGenerationSkill).notNull(),
    outcome: attemptColumns.textOf('outcome', ImageGenerationOutcome).notNull(),
    generatedImageId: text('generated_image_id'),
    actor: attemptColumns.textOf('actor', Actor).notNull(),
    at: timestamptz('at').notNull().defaultNow(),
  },
  (t) => [index('image_generation_attempts_at_idx').on(t.provider, t.at)],
);
export type ImageGenerationAttemptRow = typeof imageGenerationAttempts.$inferSelect;
