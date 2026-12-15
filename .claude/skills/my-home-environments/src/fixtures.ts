import {
  GeneratedImage,
  HistoryEntry,
  HomeId,
  LevelId,
  type Note,
  type Photo,
  PhotoId,
  type PhotoRequest,
  PhotoRequestId,
  type Placement,
  PlacementId,
  RoomId,
  typeId,
  type Use,
  UseId,
} from '@my-home/shared';
import { Api } from './client/api';
import { SiteClient } from './client/site';
import type { Connect } from './commands/context';
import { BOT, clientDeps, fakeFetch, siteToken } from './testing';

const HOME = HomeId.parse('home');

const AT = '2026-01-02T03:04:05.000Z';
const IMAGE = { contentType: 'image/webp', width: 4, height: 3, byteSize: 10 };

export function gid(n: number): string {
  return `ai-0000000${n}-0000-4000-8000-000000000000`;
}

export function photo(id: string, overrides: Partial<Photo> = {}): Photo {
  return {
    id: PhotoId.parse(id),
    homeId: HOME,
    levelId: LevelId.parse('souterrain'),
    pose: { position: { x: 1, y: -1, z: 2 }, yaw: 0.5, pitch: 0 },
    poseRoll: 0,
    poseProjectionMode: 'symmetric',
    capture: null,
    capturedRoomId: RoomId.parse('souterrain-kitchen'),
    capturedRoomName: 'Kitchen',
    capturedRoomStatus: 'current',
    room: null,
    levelInModel: true,
    takenAt: AT,
    note: 'a note',
    tags: ['wall'],
    requestId: null,
    image: IMAGE,
    thumbnail: IMAGE,
    sensors: null,
    subjects: [],
    createdAt: AT,
    updatedAt: AT,
    deletedAt: null,
    purgeAt: null,
    ...overrides,
  };
}

export function generated(
  n: number,
  kind: GeneratedImage['kind'],
  status: GeneratedImage['status'],
  sources: {
    kind: 'photo' | 'generated';
    id: string;
    role: GeneratedImage['sources'][number]['role'];
  }[],
  supersedes: number | null = null,
): GeneratedImage {
  return GeneratedImage.parse({
    id: gid(n),
    homeId: HOME,
    kind,
    status,
    version: 1,
    generator: kind === 'model-render' ? 'my-home' : 'codex',
    prompt: 'p',
    template: kind === 'model-render' ? null : `${kind}@1`,
    model: null,
    generatorVersion: null,
    params: { n: 1 },
    actor: 'agent',
    actorName: null,
    note: '',
    tags: ['t'],
    supersedesId: supersedes === null ? null : gid(supersedes),
    sources: sources.map((source) => ({ ...source, status: 'current' })),
    subjects: [{ kind: 'type', id: 'furniture.bed', name: 'Bed', status: 'current' }],
    image: IMAGE,
    thumbnail: IMAGE,
    sha256: 'x',
    createdAt: `2026-02-0${n + 1}T00:00:00.000Z`,
    updatedAt: AT,
    deletedAt: null,
    purgeAt: null,
  });
}

export function use(id: string, overrides: Partial<Use> = {}): Use {
  return {
    id: UseId.parse(id),
    homeId: HOME,
    typeId: typeId('furniture.bed'),
    kind: 'furniture',
    source: 'db',
    name: 'Bedroom · Bed',
    levelId: LevelId.parse('souterrain'),
    roomIds: [],
    where: 'Bedroom',
    overrides: {},
    effective: {},
    version: 3,
    status: 'ok',
    problems: [],
    updatedAt: AT,
    removedAt: null,
    ...overrides,
  };
}

export function placement(id: string, overrides: Partial<Placement> = {}): Placement {
  return {
    id: PlacementId.parse(id),
    homeId: HOME,
    typeId: typeId('furniture.bed'),
    name: 'Bedroom · Bed',
    levelId: LevelId.parse('souterrain'),
    roomId: null,
    position: { x: 0, z: 0 },
    rotationY: 0,
    mounting: 'floor',
    elevation: 0,
    params: {},
    version: 3,
    createdAt: AT,
    updatedAt: AT,
    trash: null,
    ...overrides,
  };
}

export const ENTRY = '00000000-0000-4000-8000-000000000001';

export function historyEntry(overrides: Partial<HistoryEntry> = {}): HistoryEntry {
  return HistoryEntry.parse({
    id: ENTRY,
    homeId: HOME,
    useId: 'souterrain-bed-1',
    useKind: 'placement',
    action: 'update',
    actor: 'agent',
    actorSource: 'identity',
    actorName: null,
    at: AT,
    before: null,
    after: null,
    changes: [{ field: 'width', text: 'width 160.0 cm → 180.0 cm' }],
    undoesId: null,
    undoneById: null,
    canUndo: true,
    ...overrides,
  });
}

export function photoRequest(id: string): PhotoRequest {
  return {
    id: PhotoRequestId.parse(id),
    homeId: HOME,
    levelId: null,
    roomId: null,
    roomName: null,
    position: null,
    yaw: null,
    pitch: null,
    reason: 'why',
    requester: 'agent',
    subject: null,
    status: 'open',
    photoIds: [],
    createdAt: AT,
    updatedAt: AT,
    closedAt: null,
    deletedAt: null,
    purgeAt: null,
  };
}

export const NOTE_ID = '00000000-0000-4000-8000-0000000000aa';

export function note(body: string): Note {
  return {
    id: NOTE_ID,
    homeId: null,
    subject: { kind: 'type', id: 'window.casement' },
    body,
    createdBy: 'agent',
    updatedBy: 'agent',
    createdAt: AT,
    updatedAt: AT,
  };
}

export interface Sent {
  readonly env: string;
  readonly method: string;
  readonly path: string;
  readonly headers: Headers;
  readonly json: string | null;
  readonly form: FormData | null;
}

export type Handler = (request: Sent) => unknown;

export interface FakeSite {
  readonly connect: Connect;
  readonly sent: Sent[];
  readonly lines: () => string[];
}

export function fakeSite(handler: Handler): FakeSite {
  const sent: Sent[] = [];
  const deps = new Map<string, ReturnType<typeof clientDeps>>();
  const connect: Connect = (site, headers) => {
    const fetch = fakeFetch((url, init) => {
      const parsed = new URL(url);
      if (url === 'https://api.github.com/user') return BOT;
      if (parsed.pathname === '/agent-auth/token') return siteToken();
      const body = init?.body;
      const request: Sent = {
        env: site.env,
        method: init?.method ?? 'GET',
        path: `${parsed.pathname}${parsed.search}`,
        headers: new Headers(init?.headers),
        json: typeof body === 'string' ? body : null,
        form: body instanceof FormData ? body : null,
      };
      sent.push(request);
      const answer = handler(request);
      if (answer instanceof Uint8Array || typeof answer === 'string')
        return { status: 200, body: answer };
      if (answer && typeof answer === 'object' && 'status' in answer && 'reply' in answer) {
        return {
          status: (answer as { status: number }).status,
          body: (answer as { reply: unknown }).reply,
        };
      }
      return { status: 200, body: answer ?? {} };
    }).fetch;
    const client = deps.get(site.env) ?? clientDeps(fetch);
    deps.set(site.env, client);
    return new Api(new SiteClient(site, { ...client, fetch }), headers);
  };
  return {
    connect,
    sent,
    lines: () =>
      sent.map((request) =>
        [request.env, request.method, request.path, request.json].filter(Boolean).join(' '),
      ),
  };
}

export function status(code: number, reply: unknown = {}): { status: number; reply: unknown } {
  return { status: code, reply };
}
