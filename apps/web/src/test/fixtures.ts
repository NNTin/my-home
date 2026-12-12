import {
  HomeModel,
  GeneratedImage,
  type GeneratedImageKind,
  type ImageGenerator,
  type Photo,
  PhotoRequest,
  type Placement,
  type SeedPlacement,
} from '@my-home/shared';
import mockHomeJson from '../../../../packages/shared/test-fixtures/mock-home.json';
import type { EditorItem } from '../editor/item';
import type { Operation } from '../editor/operations';
import { HomeId } from '@my-home/shared';

export const mockHome = HomeModel.parse(mockHomeJson);

export function accepted(outcome: Operation): EditorItem {
  if (!outcome.ok) throw new Error(`refused: ${outcome.reason}`);
  return outcome.item;
}

export const reasonOf = (outcome: Operation): string | undefined =>
  outcome.ok ? undefined : outcome.reason;

export const editorItem = (overrides: Partial<EditorItem> = {}): EditorItem => ({
  id: 'item-1',
  typeId: 'furniture.bed',
  name: 'Bedroom · Bed',
  levelId: 'souterrain',
  position: { x: -3, z: 2.5 },
  rotationY: 0,
  params: {},
  ...overrides,
});

export const testPlacement = (overrides: Partial<Placement> = {}): Placement => ({
  id: 'souterrain-bed-1',
  homeId: HomeId.parse('mock-home'),
  typeId: 'furniture.bed',
  name: 'Bedroom · Bed',
  levelId: 'souterrain',
  roomId: 'souterrain-bedroom',
  position: { x: -3, z: 2.5 },
  rotationY: 0,
  mounting: 'floor',
  elevation: 0,
  params: {},
  version: 1,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  trash: null,
  ...overrides,
});

export const testPhoto = (overrides: Partial<Photo> = {}): Photo => ({
  id: 'photo-1',
  homeId: HomeId.parse('mock-home'),
  poseRoll: 0,
  poseProjectionMode: 'symmetric',
  capture: null,
  levelId: 'souterrain',
  pose: { position: { x: 0.5, y: 0.4, z: 0 }, yaw: 0, pitch: 0, fovH: 1.2 },
  capturedRoomId: 'souterrain-hallway',
  capturedRoomName: 'Hallway',
  capturedRoomStatus: 'current',
  room: { id: 'souterrain-hallway', name: 'Hallway' },
  levelInModel: true,
  takenAt: '2026-03-01T10:00:00.000Z',
  note: '',
  tags: [],
  requestId: null,
  image: { contentType: 'image/webp', width: 1600, height: 1200, byteSize: 1000 },
  thumbnail: { contentType: 'image/webp', width: 480, height: 360, byteSize: 100 },
  sensors: null,
  subjects: [],
  createdAt: '2026-03-01T10:00:00.000Z',
  updatedAt: '2026-03-01T10:00:00.000Z',
  deletedAt: null,
  purgeAt: null,
  ...overrides,
});

export const testGeneratedImage = (
  overrides: Partial<Omit<GeneratedImage, 'kind' | 'generator'>> & {
    kind?: GeneratedImageKind;
    generator?: ImageGenerator;
  } = {},
): GeneratedImage =>
  GeneratedImage.parse({
    id: 'ai-00000000-0000-4000-8000-000000000001',
    version: 1,
    homeId: HomeId.parse('mock-home'),
    kind: 'cleanup',
    status: 'pending',
    generator: 'codex',
    prompt: 'Remove the mess from this room photo.',
    template: 'cleanup@1',
    model: 'codex default',
    generatorVersion: 'codex-cli 0.172.0',
    params: {},
    actor: 'agent',
    actorName: null,
    note: '',
    tags: [],
    supersedesId: null,
    sources: [{ kind: 'photo', id: 'photo-1', role: 'base', status: 'current' }],
    subjects: [],
    image: { contentType: 'image/webp', width: 1086, height: 1448, byteSize: 1000 },
    thumbnail: { contentType: 'image/webp', width: 360, height: 480, byteSize: 100 },
    sha256: 'abc',
    createdAt: '2026-03-05T10:00:00.000Z',
    updatedAt: '2026-03-05T10:00:00.000Z',
    deletedAt: null,
    purgeAt: null,
    ...overrides,
  });

export const testRequest = (
  overrides: Partial<Omit<PhotoRequest, 'status' | 'closedAt'>> & {
    status?: PhotoRequest['status'];
    closedAt?: string | null;
  } = {},
): PhotoRequest =>
  PhotoRequest.parse({
    id: 'request-1',
    homeId: HomeId.parse('mock-home'),
    levelId: 'souterrain',
    roomId: 'souterrain-kitchen',
    roomName: 'Kitchen',
    position: { x: 3, z: -2 },
    yaw: 1.5,
    pitch: 0,
    reason: 'How wide is the window above the sink?',
    requester: 'agent',
    subject: null,
    status: 'open',
    photoIds: [],
    createdAt: '2026-03-01T09:00:00.000Z',
    updatedAt: '2026-03-01T09:00:00.000Z',
    deletedAt: null,
    purgeAt: null,
    ...overrides,
    closedAt:
      overrides.closedAt ??
      ((overrides.status ?? 'open') === 'open' ? null : '2026-03-02T09:00:00.000Z'),
  });

export const seedItem = (p: SeedPlacement): EditorItem => ({
  id: p.id,
  typeId: p.typeId,
  name: p.name ?? '',
  levelId: p.levelId,
  position: p.position,
  rotationY: p.rotationY,
  params: { ...p.params },
  ...(p.mounting !== undefined && { mounting: p.mounting }),
  ...(p.elevation !== undefined && { elevation: p.elevation }),
});
