import {
  CUT_FINISH,
  customTextureKey,
  finishes,
  resolveFinish,
  TERRAIN_FINISH,
  type CustomTexture,
  type ResolvedFinish,
} from '@my-home/shared';
import type { Part } from '../catalog/types';
import type { HomeScene, PlaneSlope, Prism, Surface, WallFace } from './buildHome';
import type { UvFrame } from './types';
import type { Box, Vec2, Vec3 } from '../geom/types';
import { roofIndex, type Visibility } from './visibility';

export type Matrix = number[];

export type DrawShape =
  | { kind: 'box'; size: Vec3 }
  | { kind: 'cylinder'; diameter: number; height: number }
  | { kind: 'profile'; outline: Vec2[]; depth: number }
  | { kind: 'roundedBox'; size: Vec3; radius: number }
  | { kind: 'lathe'; profile: Vec2[] }
  | {
      kind: 'prism';
      outline: Vec2[];
      holes: Vec2[][];
      bottom: number;
      top: number;
      slope?: PlaneSlope;
    }
  | { kind: 'surface'; outline: Vec2[]; holes: Vec2[][]; y: number; slope?: PlaneSlope }
  | { kind: 'polygon'; outline: Vec3[]; holes: Vec3[][] };

export const CYLINDER_SEGMENTS = 24;
export const ROUNDED_SEGMENTS = 2;

export interface DrawMaterial {
  transparent?: boolean;
  opacity?: number;
  depthWrite?: boolean;
  metalness?: number;
  roughness?: number;
  doubleSided?: boolean;
  emissive?: string;
  emissiveIntensity?: number;
}

export type DrawGroup =
  | { kind: 'level'; levelId: string; apartmentId?: string }
  | { kind: 'slab'; levelId: string; roof: boolean }
  | { kind: 'cut'; levelId: string; apartmentId?: string }
  | { kind: 'ceiling'; levelId: string; apartmentId?: string }
  | { kind: 'roof'; levelId: string }
  | { kind: 'terrain' }
  | { kind: 'area'; id: string }
  | { kind: 'structure'; id: string }
  | { kind: 'placement'; id: string };

export interface DrawItem {
  id: string;
  group: DrawGroup;
  piece?: string;
  shape: DrawShape;
  matrix: Matrix;
  finish: string;
  tint: string;
  texture?: CustomTexture;
  uv?: UvFrame;
  material?: DrawMaterial;
  castShadow: boolean;
  receiveShadow: boolean;
  closed: boolean;
}

export const PART_FINISH = 'part';

export const IDENTITY: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export function transform(
  position: Vec3,
  rotationY = 0,
  rotationX = 0,
  scale: Vec3 = [1, 1, 1],
): Matrix {
  const a = Math.cos(rotationX);
  const b = Math.sin(rotationX);
  const c = Math.cos(rotationY);
  const d = Math.sin(rotationY);
  const [sx, sy, sz] = scale;
  return [
    c * sx,
    0,
    -d * sx,
    0,
    d * b * sy,
    a * sy,
    c * b * sy,
    0,
    a * d * sz,
    -b * sz,
    a * c * sz,
    0,
    position[0],
    position[1],
    position[2],
    1,
  ];
}

export function multiply(a: Matrix, b: Matrix): Matrix {
  const out = new Array<number>(16);
  for (let column = 0; column < 4; column++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[k * 4 + row]! * b[column * 4 + k]!;
      out[column * 4 + row] = sum;
    }
  }
  return out;
}

const paint = (tint: string): ResolvedFinish =>
  resolveFinish(undefined, { finish: 'paint.plain', tint });
const fenceFinishes = {
  post: paint('#3d4043'),
  'chain-link': paint('#4a4e52'),
  privacy: paint('#8a8780'),
  trellis: paint('#4a342c'),
} as const;

export const PLAN_COLORS = ['#e9d8b4', '#d7e3c8', '#cfdbe6', '#ead0cc', '#ddd3e8', '#e6e0c4'];
const planColor = (index: number): ResolvedFinish =>
  resolveFinish(undefined, {
    finish: 'floor.neutral',
    tint: PLAN_COLORS[index % PLAN_COLORS.length]!,
  });

const srgbToLinear = (c: number) =>
  c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4);
export function linearRgb(color: string): Vec3 {
  const n = Number.parseInt(color.slice(1), 16);
  return [
    srgbToLinear(((n >> 16) & 0xff) / 255),
    srgbToLinear(((n >> 8) & 0xff) / 255),
    srgbToLinear((n & 0xff) / 255),
  ];
}

interface Common {
  id: string;
  group: DrawGroup;
  piece?: string;
}

const solid = (
  common: Common,
  shape: DrawShape,
  matrix: Matrix,
  finish: ResolvedFinish,
  rest: Partial<DrawItem> = {},
): DrawItem => ({
  ...common,
  shape,
  matrix,
  finish: finish.finish,
  tint: finish.tint,
  ...(finish.texture && { texture: finish.texture }),
  castShadow: true,
  receiveShadow: true,
  closed: true,
  ...rest,
});

const boxItem = (common: Common, box: Box, finish: ResolvedFinish, rest?: Partial<DrawItem>) =>
  solid(
    common,
    { kind: 'box', size: box.size },
    transform(box.center, box.rotationY),
    finish,
    rest,
  );

const profileItem = (
  common: Common,
  s: { center: Vec3; rotationY: number; depth: number; outline: Vec2[] },
  finish: ResolvedFinish,
  rest?: Partial<DrawItem>,
) =>
  solid(
    common,
    { kind: 'profile', outline: s.outline, depth: s.depth },
    transform(s.center, s.rotationY),
    finish,
    rest,
  );

const wallFaceItem = (f: WallFace): DrawItem =>
  solid(
    { id: f.id, group: levelGroup(f, f.part === 'top' ? 'cut' : 'level') },
    { kind: 'polygon', outline: f.outline, holes: f.holes },
    transform(f.center, f.rotationY),
    f.finish,
    { uv: f.uv, closed: false },
  );

export const wallSolidItems = (scene: Pick<HomeScene, 'walls'>): DrawItem[] =>
  scene.walls.map((w) => {
    const common = { id: w.id, group: levelGroup(w) };
    return w.outline
      ? profileItem(common, { ...w, depth: w.size[2], outline: w.outline }, CUT_FINISH)
      : boxItem(common, w, CUT_FINISH);
  });

const prismItem = (common: Common, p: Prism, finish: ResolvedFinish) =>
  solid(
    common,
    {
      kind: 'prism',
      outline: p.outline,
      holes: p.holes,
      bottom: p.bottom,
      top: p.top,
      ...(p.slope && { slope: p.slope }),
    },
    transform([0, p.top, 0], 0, Math.PI / 2),
    finish,
  );

const QUARTER_TURN: UvFrame = { origin: [0, 0, 0], u: [0, 0, 1], v: [-1, 0, 0] };

const surfaceItem = (common: Common, s: Surface, finish: ResolvedFinish): DrawItem => ({
  ...common,
  shape: {
    kind: 'surface',
    outline: s.outline,
    holes: s.holes ?? [],
    y: s.y,
    ...(s.slope && { slope: s.slope }),
  },
  matrix: transform([0, s.y, 0], 0, -Math.PI / 2),
  finish: finish.finish,
  tint: finish.tint,
  ...(finish.texture && { texture: finish.texture }),
  ...(finish.rotation === 90 && { uv: QUARTER_TURN }),
  material: { doubleSided: true },
  castShadow: false,
  receiveShadow: true,
  closed: false,
});

const levelGroup = (
  item: { levelId: string; apartmentId?: string },
  kind: 'level' | 'cut' = 'level',
): DrawGroup => ({
  kind,
  levelId: item.levelId,
  ...(item.apartmentId !== undefined && { apartmentId: item.apartmentId }),
});

const latheClosed = (profile: readonly Vec2[]) => {
  const [first, last] = [profile[0], profile.at(-1)];
  if (!first || !last) return false;
  const same = (a: number, b: number) => Math.abs(a - b) < 1e-5;
  return (
    (same(first[0], 0) && same(last[0], 0)) || (same(first[0], last[0]) && same(first[1], last[1]))
  );
};

export function partShape(part: Part): { shape: DrawShape; closed: boolean } {
  const [sx, sy, sz] = part.size;
  switch (part.shape) {
    case 'box':
      return { shape: { kind: 'box', size: part.size }, closed: true };
    case 'cylinder':
      return { shape: { kind: 'cylinder', diameter: sx, height: sy }, closed: true };
    case 'roundedBox':
      return {
        shape: { kind: 'roundedBox', size: part.size, radius: part.radius },
        closed: true,
      };
    case 'extrude':
      return { shape: { kind: 'profile', outline: part.profile, depth: sz }, closed: true };
    case 'lathe':
      return {
        shape: { kind: 'lathe', profile: part.profile },
        closed: latheClosed(part.profile),
      };
  }
}

export const partTransform = (part: Part): Matrix =>
  transform(
    part.center,
    part.rotationY,
    part.rotationX ?? 0,
    part.shape === 'cylinder' ? [1, 1, part.size[2] / part.size[0]] : [1, 1, 1],
  );

export function partItems(
  parts: readonly Part[],
  piece: string,
  group: DrawGroup,
  matrix: Matrix = IDENTITY,
): DrawItem[] {
  return parts.map((part, i): DrawItem => {
    const {
      castShadow = true,
      receiveShadow = true,
      finish,
      texture,
      glow,
      ...material
    } = part.material ?? {};
    const named = finish === undefined ? undefined : finishes.get(finish);
    if (named) {
      delete material.roughness;
      delete material.metalness;
    }
    const { shape, closed } = partShape(part);
    const settings = Object.fromEntries(
      Object.entries({
        ...material,
        ...(!closed && { doubleSided: true }),
        ...(glow !== undefined && { emissive: part.color, emissiveIntensity: glow }),
      }).filter(([, value]) => value !== undefined),
    ) as DrawMaterial;
    const local = partTransform(part);
    return {
      id: `${piece}/${i}`,
      group,
      piece,
      shape,
      matrix: matrix === IDENTITY ? local : multiply(matrix, local),
      finish: named ? named.id : PART_FINISH,
      tint: named && !named.tintable ? named.tint : part.color,
      ...(texture && { texture }),
      ...(Object.keys(settings).length > 0 && { material: settings }),
      castShadow,
      receiveShadow,
      closed,
    };
  });
}

export interface PieceDraw {
  id: string;
  group: DrawGroup;
  position: Vec3;
  rotationY: number;
  rotationX: number;
  parts: Part[];
}

const pieceMatrix = (p: Pick<PieceDraw, 'position' | 'rotationY' | 'rotationX'>) =>
  transform(p.position, p.rotationY, p.rotationX);

export function scenePieceDraws(scene: HomeScene): PieceDraw[] {
  const structure = (id: string): DrawGroup => ({ kind: 'structure', id });
  return [
    ...scene.roofWindows.map((w) => ({
      id: w.id,
      group: { kind: 'roof', levelId: w.levelId } as DrawGroup,
      position: w.center,
      rotationY: w.rotationY,
      rotationX: w.tilt,
      parts: w.parts,
    })),
    ...scene.openings.map((o) => ({
      id: o.id,
      group: levelGroup(o),
      position: o.center,
      rotationY: o.rotationY,
      rotationX: 0,
      parts: o.parts,
    })),
    ...scene.fences.flatMap((f) =>
      f.parts
        ? [
            {
              id: f.id,
              group: structure(f.id),
              position: [0, 0, 0] as Vec3,
              rotationY: 0,
              rotationX: 0,
              parts: f.parts,
            },
          ]
        : [],
    ),
    ...scene.outbuildings.flatMap((b) =>
      b.openings.map((o) => ({
        id: o.id,
        group: structure(b.id),
        position: o.center,
        rotationY: o.rotationY,
        rotationX: 0,
        parts: o.parts,
      })),
    ),
  ];
}

export interface ShellOptions {
  planColours?: boolean;
}

export function shellItems(scene: HomeScene, options: ShellOptions = {}): DrawItem[] {
  const terrain: DrawGroup = { kind: 'terrain' };
  const ceilingGroup = (c: { levelId: string; apartmentId?: string }): DrawGroup => ({
    kind: 'ceiling',
    levelId: c.levelId,
    ...(c.apartmentId !== undefined && { apartmentId: c.apartmentId }),
  });
  const floorOf = (f: { finish: ResolvedFinish; roomIndex?: number }, room = f.roomIndex) =>
    options.planColours && room !== undefined ? planColor(room) : f.finish;
  return [
    ...scene.terrain.map((t) => prismItem({ id: t.id, group: terrain }, t, TERRAIN_FINISH)),
    ...scene.outdoorAreas.map((a) =>
      surfaceItem({ id: a.id, group: { kind: 'area', id: a.id } }, a, a.finish),
    ),
    ...scene.slabs.map((s) =>
      prismItem(
        { id: s.id, group: { kind: 'slab', levelId: s.levelId, roof: s.kind === 'roof' } },
        s,
        s.finish,
      ),
    ),
    ...scene.ceilings.map((c) => prismItem({ id: c.id, group: ceilingGroup(c) }, c, c.finish)),
    ...scene.roomCeilings.map((c) =>
      surfaceItem({ id: c.id, group: ceilingGroup(c) }, c, c.finish),
    ),
    ...scene.roomFloors.map((r, i) =>
      surfaceItem({ id: r.id, group: levelGroup(r) }, r, floorOf(r, i)),
    ),
    ...scene.wallFaces.map(wallFaceItem),
    ...scene.skirting.map((b) => boxItem({ id: b.id, group: levelGroup(b) }, b, b.finish)),
    ...scene.doorReveals.flatMap((d) => [
      ...d.parts.map((part) => boxItem({ id: part.id, group: levelGroup(d) }, part, part.finish)),
      ...d.floors.map((f) => surfaceItem({ id: f.id, group: levelGroup(d) }, f, floorOf(f))),
    ]),
    ...scene.roofPlanes.map((r) =>
      profileItem({ id: r.id, group: { kind: 'roof', levelId: r.levelId } }, r, r.finish, {
        uv: r.uv,
      }),
    ),
    ...scene.roofTrim.map((r) =>
      profileItem({ id: r.id, group: { kind: 'roof', levelId: r.levelId } }, r, r.finish),
    ),
    ...scene.chimneys.flatMap((c) => {
      const group: DrawGroup = { kind: 'roof', levelId: c.levelId };
      return [
        boxItem({ id: c.id, group }, c.stack, c.finish),
        ...c.flues.map((f) =>
          solid(
            { id: f.id, group },
            { kind: 'cylinder', diameter: f.diameter, height: f.height },
            transform(f.center),
            c.flueFinish,
          ),
        ),
      ];
    }),
    ...scene.stairs.flatMap((s) => {
      const group = levelGroup(s);
      const { treads, risers, railing, balusters } = s.finishes;
      return [
        ...s.steps.map((step) => boxItem({ id: step.id, group }, step, treads)),
        ...s.flights.map((flight) => profileItem({ id: flight.id, group }, flight, risers)),
        ...s.slabs.map((slab) => boxItem({ id: slab.id, group }, slab, risers)),
        ...s.railing.posts.map((post) => boxItem({ id: post.id, group }, post, railing)),
        ...s.railing.rails.map((rail) => profileItem({ id: rail.id, group }, rail, railing)),
        ...s.railing.balusters.map((b) =>
          solid(
            { id: b.id, group },
            { kind: 'cylinder', diameter: b.diameter, height: b.height },
            transform(b.center),
            balusters,
          ),
        ),
      ];
    }),
    ...scene.fences.flatMap((f) => {
      if (f.parts) return [];
      const group: DrawGroup = { kind: 'structure', id: f.id };
      const kind = f.kind as Exclude<typeof f.kind, 'gate'>;
      return [
        ...f.posts.map((post) =>
          boxItem(
            { id: post.id, group },
            post,
            f.kind === 'trellis' ? fenceFinishes.trellis : fenceFinishes.post,
          ),
        ),
        ...(kind === 'chain-link' ? f.panels : []).map((panel) =>
          boxItem({ id: panel.id, group }, panel, fenceFinishes[kind], {
            material: { transparent: true, opacity: 0.35, depthWrite: false },
          }),
        ),
        ...f.slats.map((slat) =>
          profileItem(
            { id: slat.id, group },
            slat,
            kind === 'chain-link' ? fenceFinishes.post : fenceFinishes[kind],
          ),
        ),
      ];
    }),
    ...scene.outbuildings.flatMap((b) => {
      const group: DrawGroup = { kind: 'structure', id: b.id };
      return [
        ...b.walls.map((w) => boxItem({ id: w.id, group }, w, b.finishes.walls)),
        prismItem({ id: b.roof.id, group }, b.roof, b.finishes.roof),
      ];
    }),
  ];
}

export interface PlacementDraw {
  id: string;
  position: Vec3;
  rotationY: number;
  parts: readonly Part[];
}

export function drawList(
  scene: HomeScene,
  placements: readonly PlacementDraw[] = [],
  options: ShellOptions = {},
): DrawItem[] {
  return [
    ...shellItems(scene, options),
    ...scenePieceDraws(scene).flatMap((p) => partItems(p.parts, p.id, p.group, pieceMatrix(p))),
    ...placements.flatMap((p) =>
      partItems(p.parts, p.id, { kind: 'placement', id: p.id }, transform(p.position, p.rotationY)),
    ),
  ];
}

export const groupKey = (g: DrawGroup): string => {
  switch (g.kind) {
    case 'level':
    case 'cut':
    case 'ceiling':
      return `${g.kind}:${g.levelId}:${g.apartmentId ?? ''}`;
    case 'slab':
      return `slab:${g.levelId}:${g.roof ? 'roof' : 'floor'}`;
    case 'roof':
      return `roof:${g.levelId}`;
    case 'terrain':
      return 'terrain';
    default:
      return `${g.kind}:${g.id}`;
  }
};

export function groupShown(
  group: DrawGroup,
  scene: Pick<HomeScene, 'levels'>,
  v: Visibility,
): boolean {
  const levelShown = (levelId: string) => {
    const level = scene.levels.find((l) => l.id === levelId);
    return !!level && level.index <= v.maxLevelIndex && !v.hiddenLevels.includes(level.id);
  };
  const apartmentShown = (apartmentId: string | undefined) =>
    apartmentId === undefined || !v.hiddenApartments.includes(apartmentId);
  const showRoof = v.maxLevelIndex >= roofIndex(scene);
  switch (group.kind) {
    case 'level':
      return levelShown(group.levelId) && apartmentShown(group.apartmentId);
    case 'slab':
      return levelShown(group.levelId) && (!group.roof || showRoof);
    case 'cut':
    case 'ceiling': {
      const index = scene.levels.find((l) => l.id === group.levelId)?.index;
      const above = scene.levels.find((l) => l.index === (index ?? Infinity) + 1);
      const covered = above ? levelShown(above.id) : showRoof;
      return (
        levelShown(group.levelId) &&
        apartmentShown(group.apartmentId) &&
        covered === (group.kind === 'ceiling')
      );
    }
    case 'roof':
      return showRoof && levelShown(group.levelId);
    case 'terrain':
      return v.showTerrain;
    case 'area':
      return !v.hiddenOutdoorAreas.includes(group.id);
    default:
      return true;
  }
}

export const materialKey = (m: DrawMaterial | undefined): string =>
  [
    m?.transparent ? 't' : 'o',
    m?.depthWrite === false ? 'n' : 'w',
    m?.doubleSided ? '2' : '1',
    m?.metalness ?? '',
    m?.roughness ?? '',
    m?.emissive ? `${m.emissive}*${m.emissiveIntensity ?? 1}` : '',
  ].join('/');

export const batchKey = (item: DrawItem): string =>
  [
    item.piece !== undefined ? `piece:${item.piece}` : groupKey(item.group),
    item.finish,
    materialKey(item.material),
    item.castShadow ? 'c' : '-',
    item.receiveShadow ? 'r' : '-',
    ...(item.texture ? [customTextureKey(item.texture)] : []),
  ].join('|');
