import type { HomeScene } from '../builder/buildHome';
import type { Vec2, Vec3 } from '../geom/types';
import { wholeVisibility, type Visibility } from '../builder/visibility';
import type { Backdrop, Look, RigView } from '../lighting/rig';
import type { FrameRequest } from '../placements/focus';

export type NamedView =
  | { kind: 'cutaway'; levelId: string; apartment?: boolean }
  | { kind: 'section'; look: Look; at: number }
  | { kind: 'eye'; roomId: string; look: number };

export type ViewKind = NamedView['kind'];

export const VIEW_KINDS: readonly ViewKind[] = ['cutaway', 'section', 'eye'];

export const LOOKS: readonly Look[] = ['north', 'east', 'south', 'west'];

const DIRECTION: Record<Look, Vec2> = {
  north: [0, -1],
  east: [1, 0],
  south: [0, 1],
  west: [-1, 0],
};

const DEG = Math.PI / 180;
export const VIEW_FOV: Record<ViewKind, number> = { cutaway: 20, section: 25, eye: 70 };
export const EYE_LEVEL = 1.6;
const CUTAWAY_ELEVATION = 40 * DEG;
export const CUTAWAY_SIDE: Vec2 = [Math.SQRT1_2, Math.SQRT1_2];
const CUTAWAY_GARDEN = 1.4;
const FOCUS_MARGIN = 0.6;
const SECTION_GARDEN = 6;
export const CUT_OFFSET = 0.003;

type Scene = Pick<
  HomeScene,
  'levels' | 'slabs' | 'roofPlanes' | 'roomFloors' | 'bounds' | 'terrain' | 'walls' | 'outdoorAreas'
>;

export function houseBounds(scene: Scene): { min: Vec3; max: Vec3 } {
  const points = scene.slabs.flatMap((s) => s.outline);
  if (points.length === 0) return scene.bounds;
  const xs = points.map((p) => p[0]);
  const zs = points.map((p) => p[1]);
  return {
    min: [Math.min(...xs), Math.min(...scene.slabs.map((s) => s.bottom)), Math.min(...zs)],
    max: [Math.max(...xs), scene.bounds.max[1], Math.max(...zs)],
  };
}

export function sectionRange(scene: Scene, look: Look): { near: number; depth: number } {
  const [dx, dz] = DIRECTION[look];
  const { min, max } = houseBounds(scene);
  const along = [min[0] * dx + min[2] * dz, max[0] * dx + max[2] * dz];
  const near = Math.min(...along);
  return { near, depth: Math.max(...along) - near };
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function sectionPlane(
  scene: Scene,
  view: { look: Look; at: number },
): { normal: Vec3; constant: number } {
  const [dx, dz] = DIRECTION[view.look];
  const { near, depth } = sectionRange(scene, view.look);
  return { normal: [dx, 0, dz], constant: -(near + clamp(view.at, 0, depth) + CUT_OFFSET) };
}

const lowestLevel = (scene: Scene) =>
  scene.levels.reduce<Scene['levels'][number] | undefined>(
    (lowest, l) => (!lowest || l.index < lowest.index ? l : lowest),
    undefined,
  );

export const eyeRooms = (scene: Scene) =>
  scene.roomFloors.filter((r) => r.levelId === lowestLevel(scene)?.id);

export const modelledLevel = (scene: Scene, levelId: string): boolean =>
  eyeRooms(scene).some((r) => r.levelId === levelId);

export type Cutaway = Extract<NamedView, { kind: 'cutaway' }>;

export const cutawayView = (scene: Scene, levelId: string, apartment = true): Cutaway => ({
  kind: 'cutaway',
  levelId,
  ...(modelledLevel(scene, levelId) && { apartment }),
});

export function levelCutaway(
  scene: Scene,
  view: NamedView | undefined,
  levelIndex: number,
): Cutaway | undefined {
  if (view?.kind !== 'cutaway') return undefined;
  const level = scene.levels.find((l) => l.index === levelIndex);
  return level && cutawayView(scene, level.id, view.apartment ?? true);
}

export const focusLevel = (view: NamedView | undefined): string | undefined =>
  view?.kind === 'cutaway' && view.apartment ? view.levelId : undefined;

export function levelBox(
  scene: Pick<Scene, 'walls'>,
  levelId: string,
): { min: Vec3; max: Vec3 } | undefined {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const w of scene.walls) {
    if (w.levelId !== levelId) continue;
    const [c, s] = [Math.abs(Math.cos(w.rotationY)), Math.abs(Math.sin(w.rotationY))];
    const half: Vec3 = [
      (c * w.size[0] + s * w.size[2]) / 2,
      w.size[1] / 2,
      (s * w.size[0] + c * w.size[2]) / 2,
    ];
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i]!, w.center[i]! - half[i]!);
      max[i] = Math.max(max[i]!, w.center[i]! + half[i]!);
    }
  }
  return Number.isFinite(min[0]) ? { min, max } : undefined;
}

function defaultEyeLook(room: Scene['roomFloors'][number]): number {
  const [cx, , cz] = room.labelAt;
  let far: Vec2 = [0, -1];
  let best = -1;
  for (const [x, z] of room.outline) {
    const d = Math.hypot(x - cx, z - cz);
    if (d > best) [best, far] = [d, [x - cx, z - cz]];
  }
  return (Math.round(Math.atan2(far[0], -far[1]) / DEG) + 360) % 360;
}

export function defaultView(scene: Scene, kind: ViewKind, id?: string): NamedView | undefined {
  if (kind === 'cutaway') {
    const level = scene.levels.find((l) => l.id === id) ?? lowestLevel(scene);
    return level && cutawayView(scene, level.id);
  }
  if (kind === 'section')
    return { kind, look: 'north', at: sectionRange(scene, 'north').depth / 2 };
  const rooms = eyeRooms(scene);
  const room = rooms.find((r) => r.roomId === id) ?? rooms[0];
  return room && { kind, roomId: room.roomId, look: defaultEyeLook(room) };
}

const VIEW_PARAMS = ['view', 'level', 'apartment', 'look', 'at', 'room'] as const;

const numberOf = (value: string | null): number | undefined => {
  const n = value === null || value.trim() === '' ? NaN : Number(value);
  return Number.isFinite(n) ? n : undefined;
};

export function parseView(search: string, scene: Scene): NamedView | undefined {
  const params = new URLSearchParams(search);
  const kind = VIEW_KINDS.find((k) => k === params.get('view'));
  if (!kind) return undefined;
  if (kind === 'cutaway') {
    const view = defaultView(scene, kind, params.get('level') ?? undefined);
    return view?.kind === 'cutaway' && view.apartment && params.get('apartment') === 'off'
      ? { ...view, apartment: false }
      : view;
  }
  if (kind === 'section') {
    const look = LOOKS.find((l) => l === params.get('look')) ?? 'north';
    const { depth } = sectionRange(scene, look);
    return { kind, look, at: clamp(numberOf(params.get('at')) ?? depth / 2, 0, depth) };
  }
  const view = defaultView(scene, kind, params.get('room') ?? undefined);
  const look = numberOf(params.get('look'));
  return view?.kind === 'eye' && look !== undefined
    ? { ...view, look: ((look % 360) + 360) % 360 }
    : view;
}

export function viewQuery(view: NamedView): Record<string, string> {
  switch (view.kind) {
    case 'cutaway':
      return {
        view: view.kind,
        level: view.levelId,
        ...(view.apartment !== undefined && { apartment: view.apartment ? 'on' : 'off' }),
      };
    case 'section':
      return { view: view.kind, look: view.look, at: String(Math.round(view.at * 100) / 100) };
    case 'eye':
      return { view: view.kind, room: view.roomId, look: String(Math.round(view.look)) };
  }
}

export function withView(search: string, view: NamedView | undefined): string {
  const params = new URLSearchParams(search);
  for (const key of VIEW_PARAMS) params.delete(key);
  for (const [key, value] of Object.entries(view ? viewQuery(view) : {})) params.set(key, value);
  const text = params.toString();
  return text ? `?${text}` : '';
}

export function writeViewUrl(view: NamedView | undefined) {
  const { pathname, search, hash } = window.location;
  const next = withView(search, view);
  if (next !== search)
    window.history.replaceState(window.history.state, '', pathname + next + hash);
}

export function viewVisibility(scene: Scene, view: NamedView): Visibility {
  const whole = wholeVisibility(scene);
  if (view.kind !== 'cutaway') return whole;
  const level = scene.levels.find((l) => l.id === view.levelId);
  if (!level) return whole;
  return {
    ...whole,
    maxLevelIndex: level.index,
    hiddenLevels: scene.levels.filter((l) => l.index > level.index).map((l) => l.id),
    ...(view.apartment && {
      showTerrain: false,
      hiddenOutdoorAreas: scene.outdoorAreas.map((a) => a.id),
    }),
  };
}

function reach(from: Vec2, d: Vec2, outline: readonly Vec2[]): number {
  let nearest = Infinity;
  outline.forEach(([ax, az], i) => {
    const [bx, bz] = outline[(i + 1) % outline.length]!;
    const [ex, ez] = [bx - ax, bz - az];
    const cross = d[0] * ez - d[1] * ex;
    if (Math.abs(cross) < 1e-9) return;
    const t = ((ax - from[0]) * ez - (az - from[1]) * ex) / cross;
    const u = ((ax - from[0]) * d[1] - (az - from[1]) * d[0]) / cross;
    if (t > 0 && u >= 0 && u <= 1) nearest = Math.min(nearest, t);
  });
  return nearest;
}

const EYE_BACK = 0.6;
const EYE_CLEAR = 0.5;

export function eyePosition(room: Scene['roomFloors'][number], look: number): Vec3 {
  const [x, y, z] = room.labelAt;
  const [dx, dz] = [Math.sin(look * DEG), -Math.cos(look * DEG)];
  const behind = reach([x, z], [-dx, -dz], room.outline);
  const back = Number.isFinite(behind)
    ? Math.max(0, Math.min(behind * EYE_BACK, behind - EYE_CLEAR))
    : 0;
  return [x - dx * back, y + EYE_LEVEL, z - dz * back];
}

export function viewFrame(scene: Scene, view: NamedView): FrameRequest {
  const fov = VIEW_FOV[view.kind];
  const { min, max } = houseBounds(scene);
  const middle: Vec2 = [(min[0] + max[0]) / 2, (min[2] + max[2]) / 2];
  switch (view.kind) {
    case 'cutaway': {
      const level = scene.levels.find((l) => l.id === view.levelId);
      const y = level ? level.elevation + level.height / 2 : (min[1] + max[1]) / 2;
      const flat = Math.cos(CUTAWAY_ELEVATION);
      const from: Vec3 = [
        CUTAWAY_SIDE[0] * flat,
        Math.sin(CUTAWAY_ELEVATION),
        CUTAWAY_SIDE[1] * flat,
      ];
      const box = view.apartment ? levelBox(scene, view.levelId) : undefined;
      if (box) {
        const half = box.max.map((high, i) => (high - box.min[i]!) / 2);
        const reach = [half[0]! + FOCUS_MARGIN, half[1]!, half[2]! + FOCUS_MARGIN];
        return {
          center: [box.min[0] + half[0]!, box.min[1] + half[1]!, box.min[2] + half[2]!],
          radius: 0,
          from,
          fov,
          corners: [-1, 1].flatMap((x) =>
            [-1, 1].flatMap((up) =>
              [-1, 1].map((z): Vec3 => [x * reach[0]!, up * reach[1]!, z * reach[2]!]),
            ),
          ),
        };
      }
      return {
        center: [middle[0], y, middle[1]],
        radius: (Math.hypot(max[0] - min[0], max[2] - min[2]) / 2) * CUTAWAY_GARDEN,
        from,
        fov,
      };
    }
    case 'section': {
      const [dx, dz] = DIRECTION[view.look];
      const width = Math.abs(dz) * (max[0] - min[0]) + Math.abs(dx) * (max[2] - min[2]);
      return {
        center: [middle[0], (min[1] + max[1]) / 2, middle[1]],
        radius: 0,
        from: [-dx, 0, -dz],
        fov,
        extent: [width / 2 + SECTION_GARDEN, (max[1] - min[1]) / 2 + 1],
      };
    }
    case 'eye': {
      const room = scene.roomFloors.find((r) => r.roomId === view.roomId);
      const [x, y, z] = room
        ? eyePosition(room, view.look)
        : [middle[0], min[1] + EYE_LEVEL, middle[1]];
      const [dx, dz] = [Math.sin(view.look * DEG), -Math.cos(view.look * DEG)];
      const ahead = 0.1;
      return {
        center: [x + dx * ahead, y, z + dz * ahead],
        radius: 0,
        from: [-dx, 0, -dz],
        fov,
        distance: ahead,
      };
    }
  }
}

export const viewRig = (view: NamedView): RigView =>
  view.kind === 'section' ? { kind: 'section', look: view.look } : { kind: view.kind };

export const VIEW_BACKDROP: Backdrop = 'studio-light';

export function imageName(view: string, at: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const day = `${at.getFullYear()}${two(at.getMonth() + 1)}${two(at.getDate())}`;
  return `my-home-${view}-${day}-${two(at.getHours())}${two(at.getMinutes())}.png`;
}

export function exportSize(
  width: number,
  height: number,
): { width: number; height: number; ratio: number } {
  const ratio = Math.min(2, 3840 / Math.max(1, width));
  return { width: Math.floor(width * ratio), height: Math.floor(height * ratio), ratio };
}
