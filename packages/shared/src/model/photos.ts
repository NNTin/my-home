import { z } from 'zod';
import {
  HomeId,
  insideOutline,
  LevelId,
  PhotoId,
  PhotoRequestId,
  type Polygon,
  RoomId,
} from './home-model';
import { Subject, SubjectQuery, SubjectRef, Subjects } from './subjects';
import { Actor, ActorSource } from './userdata';

const Timestamp = z.iso.datetime({ offset: true });

export const PhotoPosition = z.strictObject({ x: z.number(), y: z.number(), z: z.number() });
export type PhotoPosition = z.infer<typeof PhotoPosition>;

export const PhotoPose = z.strictObject({
  position: PhotoPosition,
  yaw: z.number(),
  pitch: z
    .number()
    .min(-Math.PI / 2)
    .max(Math.PI / 2),
  fovH: z.number().positive().lt(Math.PI).optional(),
});
export type PhotoPose = z.infer<typeof PhotoPose>;

export function poseDirection(pose: Pick<PhotoPose, 'yaw' | 'pitch'>): PhotoPosition {
  const horizontal = Math.cos(pose.pitch);
  return {
    x: -Math.sin(pose.yaw) * horizontal,
    y: Math.sin(pose.pitch),
    z: -Math.cos(pose.yaw) * horizontal,
  };
}

export const PhotoSensors = z.object({
  source: z.enum(['sensor', 'manual']),
  alpha: z.number().nullable().optional(),
  beta: z.number().nullable().optional(),
  gamma: z.number().nullable().optional(),
  absolute: z.boolean().optional(),
  compassHeading: z.number().optional(),
  compassAccuracy: z.number().optional(),
  screenAngle: z.number().optional(),
  tilt: z.boolean().optional(),
  magneticBearing: z.number().optional(),
  declination: z.number().optional(),
  calibrationOffset: z.number().optional(),
  trueBearing: z.number().optional(),
  yaw: z.number().optional(),
  pitch: z.number().optional(),
  roll: z.number().optional(),
  capturedAt: Timestamp.optional(),
});
export type PhotoSensors = z.infer<typeof PhotoSensors>;

export const PoseRoll = z.number().min(-Math.PI).max(Math.PI);
export const PoseProjectionMode = z.enum(['symmetric', 'capture']);
export type PoseProjectionMode = z.infer<typeof PoseProjectionMode>;

const finite = (length: number) => z.array(z.number()).length(length);
const UnitQuaternion = finite(4).refine(
  (q) => Math.abs(Math.hypot(q[0]!, q[1]!, q[2]!, q[3]!) - 1) < 1e-3,
  'A quaternion of unit length, [x, y, z, w]',
);
const Pixels = z.number().int().positive().max(32_768);

export const XrCaptureEvidence = z.strictObject({
  sessionId: z.uuid(),
  alignmentId: z.uuid(),
  referenceSpace: z.literal('local-floor'),
  homeFromXr: finite(16),
  xrFromCamera: finite(16),
  viewQuaternion: UnitQuaternion,
  projectionMatrix: finite(16),
  frameTimeMs: z.number().nonnegative(),
  performanceTimeOriginMs: z.number().nonnegative(),
  sensorExposureTimestampNs: z.null(),
  emulatedPosition: z.literal(false),
  cameraWidthPx: Pixels,
  cameraHeightPx: Pixels,
  imageFromCameraPixels: finite(9),
});
export type XrCaptureEvidence = z.infer<typeof XrCaptureEvidence>;

export const PhotoCapture = z
  .strictObject({
    version: z.literal(1),
    source: z.enum(['android-camerax', 'android-gallery', 'webxr-camera']),
    captureId: z.uuid(),
    takenAt: Timestamp,
    imageWidthPx: Pixels,
    imageHeightPx: Pixels,
    poseSource: z.enum(['manual', 'native-sensor', 'xr-frame']),
    homeRevision: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .nullable(),
    xr: XrCaptureEvidence.optional(),
  })
  .refine((capture) => (capture.source === 'webxr-camera') === (capture.xr !== undefined), {
    message: 'A camera frame of an XR session has its evidence, and no other capture does',
    path: ['xr'],
  })
  .refine((capture) => (capture.poseSource === 'xr-frame') === (capture.xr !== undefined), {
    message: 'Only a pose from an XR frame has XR evidence',
    path: ['poseSource'],
  });
export type PhotoCapture = z.infer<typeof PhotoCapture>;

export const MAX_PHOTO_NOTE_LENGTH = 2000;
export const MAX_PHOTO_TAGS = 20;

export const PhotoTag = z.string().trim().toLowerCase().min(1).max(40);
const PhotoTags = z
  .array(PhotoTag)
  .max(MAX_PHOTO_TAGS)
  .transform((tags) => [...new Set(tags)]);
const PhotoNote = z.string().max(MAX_PHOTO_NOTE_LENGTH);

export const PhotoImageInfo = z.object({
  contentType: z.string(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  byteSize: z.number().int().positive(),
});
export type PhotoImageInfo = z.infer<typeof PhotoImageInfo>;

export const CapturedRoomStatus = z.enum(['current', 'renamed', 'missing', 'none']);
export type CapturedRoomStatus = z.infer<typeof CapturedRoomStatus>;

export const RoomRef = z.object({ id: RoomId, name: z.string() });
export type RoomRef = z.infer<typeof RoomRef>;

export const Photo = z.object({
  id: PhotoId,
  homeId: HomeId,
  levelId: LevelId.nullable(),
  pose: PhotoPose,
  poseRoll: PoseRoll.default(0),
  poseProjectionMode: PoseProjectionMode.default('symmetric'),
  capture: PhotoCapture.nullable().default(null),
  capturedRoomId: RoomId.nullable(),
  capturedRoomName: z.string().nullable(),
  capturedRoomStatus: CapturedRoomStatus,
  room: RoomRef.nullable(),
  levelInModel: z.boolean(),
  takenAt: Timestamp,
  note: PhotoNote,
  tags: z.array(z.string()),
  requestId: PhotoRequestId.nullable(),
  image: PhotoImageInfo,
  thumbnail: PhotoImageInfo,
  sensors: PhotoSensors.nullable().default(null),
  subjects: z.array(SubjectRef).default([]),
  generated: z.number().int().nonnegative().optional(),
  createdAt: Timestamp,
  updatedAt: Timestamp,
  deletedAt: Timestamp.nullable(),
  purgeAt: Timestamp.nullable(),
});
export type Photo = z.infer<typeof Photo>;

export const CreatePhotoMeta = z.strictObject({
  id: z.uuid().brand<'PhotoId'>().optional(),
  levelId: LevelId.nullish(),
  pose: PhotoPose,
  poseRoll: PoseRoll.optional(),
  poseProjectionMode: PoseProjectionMode.optional(),
  capture: PhotoCapture.nullish(),
  takenAt: Timestamp.optional(),
  note: PhotoNote.default(''),
  tags: PhotoTags.default([]),
  requestId: PhotoRequestId.nullish(),
  capturedRoomId: RoomId.nullish(),
  capturedRoomName: z.string().max(200).nullish(),
  sensors: PhotoSensors.nullish(),
  subjects: Subjects.optional(),
});
export type CreatePhotoMeta = z.input<typeof CreatePhotoMeta>;

export const UpdatePhotoBody = z
  .strictObject({
    levelId: LevelId.nullable(),
    pose: PhotoPose,
    poseRoll: PoseRoll,
    poseProjectionMode: PoseProjectionMode,
    takenAt: Timestamp,
    note: PhotoNote,
    tags: PhotoTags,
    requestId: PhotoRequestId.nullable(),
    capturedRoomId: RoomId.nullable(),
    capturedRoomName: z.string().max(200).nullable(),
    sensors: PhotoSensors.nullable(),
    subjects: Subjects,
    poseReason: z.string().trim().min(1).max(500),
  })
  .partial();
export type UpdatePhotoBody = z.input<typeof UpdatePhotoBody>;

export const PhotoPoseChange = z.object({
  id: z.uuid(),
  photoId: PhotoId,
  actor: Actor,
  actorSource: ActorSource,
  actorName: z.string().nullable(),
  at: Timestamp,
  before: PhotoPose,
  after: PhotoPose,
  rollBefore: z.number().nullable().default(null),
  rollAfter: z.number().nullable().default(null),
  projectionBefore: PoseProjectionMode.nullable().default(null),
  projectionAfter: PoseProjectionMode.nullable().default(null),
  reason: z.string().nullable(),
  undoesId: z.uuid().nullable(),
  undoneById: z.uuid().nullable(),
  canUndo: z.boolean(),
});
export type PhotoPoseChange = z.infer<typeof PhotoPoseChange>;

export const PhotoPoseHistoryResponse = z.object({ items: z.array(PhotoPoseChange) });
export type PhotoPoseHistoryResponse = z.infer<typeof PhotoPoseHistoryResponse>;

export const PhotoPoseChangeParams = z.object({ id: PhotoId, changeId: z.uuid() });

export const UndoPhotoPoseResponse = z.object({ change: PhotoPoseChange, photo: Photo });
export type UndoPhotoPoseResponse = z.infer<typeof UndoPhotoPoseResponse>;

export const PhotoHomeParams = z.object({ homeId: HomeId });
export const PhotoParams = z.object({ id: PhotoId });
export const PhotoRequestParams = z.object({ id: PhotoRequestId });

const Near = z
  .string()
  .regex(/^-?\d+(\.\d+)?,-?\d+(\.\d+)?,\d+(\.\d+)?$/, 'Use "x,z,radius" in metres')
  .transform((value) => {
    const [x, z, radius] = value.split(',').map(Number) as [number, number, number];
    return { x, z, radius };
  });

export const ListPhotosQuery = z.object({
  levelId: LevelId.optional(),
  roomId: RoomId.optional(),
  tag: PhotoTag.optional(),
  requestId: PhotoRequestId.optional(),
  subject: SubjectQuery.optional(),
  near: Near.optional(),
  since: Timestamp.optional(),
  until: Timestamp.optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});
export type ListPhotosQuery = z.input<typeof ListPhotosQuery>;

export const ListPhotosResponse = z.object({
  items: z.array(Photo),
  total: z.number().int().nonnegative(),
});
export type ListPhotosResponse = z.infer<typeof ListPhotosResponse>;

export const PhotoRequester = z.enum(['owner', 'agent']);
export type PhotoRequester = z.infer<typeof PhotoRequester>;

export const PhotoRequestStatus = z.enum(['open', 'fulfilled', 'cancelled']);
export type PhotoRequestStatus = z.infer<typeof PhotoRequestStatus>;

const PlanPoint = z.strictObject({ x: z.number(), z: z.number() });
const Reason = z.string().trim().min(1).max(MAX_PHOTO_NOTE_LENGTH);

export const PhotoRequestAim = z.strictObject({
  position: PlanPoint,
  yaw: z.number().optional(),
  pitch: z.number().optional(),
});
export type PhotoRequestAim = z.infer<typeof PhotoRequestAim>;

const PhotoRequestFields = {
  id: PhotoRequestId,
  homeId: HomeId,
  levelId: LevelId.nullable(),
  roomId: RoomId.nullable(),
  roomName: z.string().nullable(),
  position: PlanPoint.nullable(),
  yaw: z.number().nullable(),
  pitch: z.number().nullable(),
  aim: PhotoRequestAim.nullable().optional(),
  reason: z.string(),
  requester: PhotoRequester,
  subject: SubjectRef.nullable().default(null),
  photoIds: z.array(PhotoId),
  createdAt: Timestamp,
  updatedAt: Timestamp,
  deletedAt: Timestamp.nullable(),
  purgeAt: Timestamp.nullable(),
};

export const PhotoRequest = z
  .discriminatedUnion('status', [
    z.object({ ...PhotoRequestFields, status: z.literal('open'), closedAt: z.null() }),
    z.object({ ...PhotoRequestFields, status: z.literal('fulfilled'), closedAt: Timestamp }),
    z.object({ ...PhotoRequestFields, status: z.literal('cancelled'), closedAt: Timestamp }),
  ])
  .meta({
    id: 'PhotoRequest',
    description: 'A photo request: open, or closed (fulfilled or cancelled) since closedAt.',
  });
export type PhotoRequest = z.infer<typeof PhotoRequest>;

export const PHOTO_REQUEST_MOVES: Readonly<
  Record<PhotoRequestStatus, readonly PhotoRequestStatus[]>
> = {
  open: ['fulfilled', 'cancelled'],
  cancelled: ['open'],
  fulfilled: ['open'],
};

export const requestMove = (
  request: Pick<PhotoRequest, 'status' | 'deletedAt' | 'photoIds'>,
  to: PhotoRequestStatus,
): string | null => {
  if (request.deletedAt !== null) return 'the request is in the trash: restore it first';
  if (!PHOTO_REQUEST_MOVES[request.status].includes(to))
    return `a ${request.status} request cannot become ${to}`;
  if (request.status === 'fulfilled' && request.photoIds.length > 0)
    return 'the request has its photo: a fulfilled request with a photo stays fulfilled';
  return null;
};

export const aimOf = (request: {
  position: { x: number; z: number } | null;
  yaw: number | null;
  pitch: number | null;
}): PhotoRequestAim | null =>
  request.position === null
    ? null
    : {
        position: request.position,
        ...(request.yaw !== null && { yaw: request.yaw }),
        ...(request.pitch !== null && { pitch: request.pitch }),
      };

export const CreatePhotoRequestBody = z
  .strictObject({
    levelId: LevelId.nullish(),
    roomId: RoomId.nullish(),
    position: PlanPoint.nullish(),
    yaw: z.number().nullish(),
    pitch: PhotoPose.shape.pitch.nullish(),
    reason: Reason,
    requester: PhotoRequester.optional(),
    subject: Subject.optional(),
  })
  .refine((body) => body.roomId != null || body.position != null || body.subject?.kind === 'use', {
    message: 'Give a roomId, a position, both, or a use subject',
    path: ['position'],
  })
  .refine((body) => body.position != null || (body.yaw == null && body.pitch == null), {
    message: 'A yaw or a pitch aims from a position: give the position too',
    path: ['position'],
  });
export type CreatePhotoRequestBody = z.input<typeof CreatePhotoRequestBody>;

export const ListPhotoRequestsQuery = z.object({
  status: z.enum([...PhotoRequestStatus.options, 'all']).default('open'),
});
export type ListPhotoRequestsQuery = z.input<typeof ListPhotoRequestsQuery>;

export const ListPhotoRequestsResponse = z.object({ items: z.array(PhotoRequest) });
export type ListPhotoRequestsResponse = z.infer<typeof ListPhotoRequestsResponse>;

export const FulfilPhotoRequestBody = z.strictObject({ photoId: PhotoId });
export type FulfilPhotoRequestBody = z.infer<typeof FulfilPhotoRequestBody>;

export interface ModelRooms {
  levels: { id: LevelId }[];
  rooms: { id: RoomId; name: string; levelId: LevelId; outline: Polygon }[];
}

export function roomAt(
  model: ModelRooms,
  levelId: string | null | undefined,
  point: { x: number; z: number },
): RoomRef | null {
  if (!levelId) return null;
  const room = model.rooms.find(
    (r) => r.levelId === levelId && insideOutline(point.x, point.z, r.outline),
  );
  return room ? { id: room.id, name: room.name } : null;
}

export interface ResolvedPhotoRoom {
  room: RoomRef | null;
  capturedRoomStatus: CapturedRoomStatus;
  levelInModel: boolean;
}

export function resolvePhotoRoom(
  model: ModelRooms | undefined,
  photo: {
    levelId: string | null;
    position: { x: number; z: number };
    capturedRoomId: RoomId | null;
    capturedRoomName: string | null;
  },
): ResolvedPhotoRoom {
  const captured = model?.rooms.find((r) => r.id === photo.capturedRoomId);
  const capturedRoomStatus: CapturedRoomStatus =
    photo.capturedRoomId === null
      ? 'none'
      : !captured
        ? 'missing'
        : captured.name === photo.capturedRoomName
          ? 'current'
          : 'renamed';
  return {
    room: model ? roomAt(model, photo.levelId, photo.position) : null,
    capturedRoomStatus,
    levelInModel: !!model?.levels.some((l) => l.id === photo.levelId),
  };
}
