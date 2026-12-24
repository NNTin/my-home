import {
  catalog,
  centroid,
  effectiveParams,
  footprintsOf,
  segmentRectangle,
  splitWall,
  type Vec2,
} from '@my-home/shared';
import type { ViewerScene } from '@my-home/shared/viewer';
import { found } from '../core/errors';

export const PLAN_WIDTHS = [512, 768, 1024] as const;
export type PlanWidth = (typeof PLAN_WIDTHS)[number];
export const DEFAULT_PLAN_WIDTH: PlanWidth = 1024;

const MARGIN_M = 0.6;
const BAR_SPACE_M = 0.5;
const BAR_STEPS_M = [5, 2, 1, 0.5];

export type PlanShape =
  | { kind: 'room'; id: string; name: string; area: number; outline: Vec2[]; labelAt: Vec2 }
  | { kind: 'wall'; id: string; exterior: boolean; polygon: Vec2[] }
  | { kind: 'window'; id: string; polygon: Vec2[] }
  | { kind: 'door'; id: string; polygon: Vec2[] }
  | { kind: 'stair'; id: string; polygon: Vec2[] }
  | { kind: 'furniture'; id: string; polygon: Vec2[] };

export interface PlanRectangle {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

export interface PlanDrawing {
  level: { id: string; name: string };
  room: { id: string; name: string } | null;
  width: number;
  height: number;
  metresPerPixel: number;
  rectangle: PlanRectangle;
  labels: boolean;
  scaleBar: { metres: number; from: Vec2; to: Vec2 };
  shapes: PlanShape[];
}

const round = (value: number, digits = 3) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor || 0;
};
const rounded = (polygon: Vec2[]): Vec2[] => polygon.map(([x, z]) => [round(x), round(z)]);

function areaOf(outline: Vec2[]): number {
  let twice = 0;
  outline.forEach(([ax, az], i) => {
    const [bx, bz] = outline[(i + 1) % outline.length]!;
    twice += ax * bz - bx * az;
  });
  return Math.abs(twice) / 2;
}

function boundsOf(points: Vec2[]): PlanRectangle {
  const xs = points.map((p) => p[0]);
  const zs = points.map((p) => p[1]);
  return {
    minX: Math.min(...xs),
    minZ: Math.min(...zs),
    maxX: Math.max(...xs),
    maxZ: Math.max(...zs),
  };
}

export function planDrawing(
  scene: ViewerScene,
  options: {
    roomId?: string | undefined;
    width?: PlanWidth | undefined;
    labels?: boolean | undefined;
  } = {},
): PlanDrawing {
  const { home } = scene;
  const longSide = options.width ?? DEFAULT_PLAN_WIDTH;
  const labels = options.labels ?? true;
  const room =
    options.roomId === undefined
      ? undefined
      : found(
          home.rooms.find((r) => r.id === options.roomId),
          'Room',
          options.roomId,
        );

  const shapes: PlanShape[] = [];
  for (const r of home.rooms) {
    const outline = r.outline.map((p): Vec2 => [p.x, p.z]);
    shapes.push({
      kind: 'room',
      id: r.id,
      name: r.name,
      area: round(areaOf(outline), 2),
      outline: rounded(outline),
      labelAt: rounded([centroid(outline)])[0]!,
    });
  }
  for (const stair of home.stairs) {
    for (let i = 0; i + 1 < stair.path.length; i++) {
      const [a, b] = [stair.path[i]!, stair.path[i + 1]!];
      shapes.push({
        kind: 'stair',
        id: `${stair.id}:${i}`,
        polygon: rounded(segmentRectangle([a.x, a.z], [b.x, b.z], stair.width)),
      });
    }
  }
  for (const placed of scene.placements) {
    const type = catalog.get(placed.typeId);
    if (!type || placed.mounting === 'ceiling') continue;
    const [c, s] = [Math.cos(placed.rotationY), Math.sin(placed.rotationY)];
    const parts = footprintsOf(type, effectiveParams(type, placed.params).values);
    parts.forEach((part, index) => {
      const polygon = part.map(([x, z]): Vec2 => [
        placed.position.x + x * c + z * s,
        placed.position.z - x * s + z * c,
      ]);
      const id = parts.length === 1 ? placed.id : `${placed.id}:${index}`;
      if (polygon.length >= 3) shapes.push({ kind: 'furniture', id, polygon: rounded(polygon) });
    });
  }
  for (const pillar of home.pillars) {
    const [halfWidth, halfDepth] = [pillar.width / 2, pillar.depth / 2];
    shapes.push({
      kind: 'wall',
      id: pillar.id,
      exterior: false,
      polygon: rounded([
        [pillar.x - halfWidth, pillar.z - halfDepth],
        [pillar.x + halfWidth, pillar.z - halfDepth],
        [pillar.x + halfWidth, pillar.z + halfDepth],
        [pillar.x - halfWidth, pillar.z + halfDepth],
      ]),
    });
  }
  for (const wall of home.walls) {
    const [start, end]: [Vec2, Vec2] = [
      [wall.start.x, wall.start.z],
      [wall.end.x, wall.end.z],
    ];
    const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
    if (length === 0) continue;
    const at = (along: number): Vec2 => [
      start[0] + ((end[0] - start[0]) * along) / length,
      start[1] + ((end[1] - start[1]) * along) / length,
    ];
    const openings = home.openings.filter((o) => o.wallId === wall.id);
    const solid = splitWall(length, wall.height, openings).filter((span) => span.part === 'full');
    solid.forEach((span, index) =>
      shapes.push({
        kind: 'wall',
        id: `${wall.id}:${index}`,
        exterior: wall.kind === 'exterior',
        polygon: rounded(segmentRectangle(at(span.from), at(span.to), wall.thickness)),
      }),
    );
    for (const opening of openings) {
      shapes.push({
        kind: opening.type === 'window' ? 'window' : 'door',
        id: opening.id,
        polygon: rounded(
          segmentRectangle(
            at(opening.offset),
            at(Math.min(length, opening.offset + opening.width)),
            wall.thickness,
          ),
        ),
      });
    }
  }

  const around = room
    ? boundsOf(room.outline.map((p): Vec2 => [p.x, p.z]))
    : boundsOf(home.building.footprint.map((p): Vec2 => [p.x, p.z]));
  const [minX, minZ] = [round(around.minX - MARGIN_M), round(around.minZ - MARGIN_M)];
  const [across, down] = [
    around.maxX + MARGIN_M - minX,
    around.maxZ + MARGIN_M + BAR_SPACE_M - minZ,
  ];
  const metresPerPixel = round(Math.max(across, down) / longSide, 6);
  const width = Math.max(1, Math.round(across / metresPerPixel));
  const height = Math.max(1, Math.round(down / metresPerPixel));
  const rectangle: PlanRectangle = {
    minX,
    minZ,
    maxX: round(minX + width * metresPerPixel, 4),
    maxZ: round(minZ + height * metresPerPixel, 4),
  };
  const metres = BAR_STEPS_M.find((step) => step <= across / 3) ?? BAR_STEPS_M.at(-1)!;
  const barZ = round(rectangle.maxZ - BAR_SPACE_M / 2);
  const barX = round(rectangle.minX + MARGIN_M / 2);

  return {
    level: { id: home.level.id, name: home.level.name },
    room: room ? { id: room.id, name: room.name } : null,
    width,
    height,
    metresPerPixel,
    rectangle,
    labels,
    scaleBar: { metres, from: [barX, barZ], to: [round(barX + metres), barZ] },
    shapes,
  };
}

const COLOUR = {
  paper: '#ffffff',
  floor: '#f3efe6',
  wall: '#2c2f36',
  inner: '#4a4e57',
  window: '#7fb4d8',
  door: '#ffffff',
  doorLine: '#8b8f98',
  stair: '#d9d3c5',
  furniture: '#e4e6ea',
  furnitureLine: '#7b8089',
  ink: '#1d2129',
} as const;
const FONT = 'DejaVu Sans, sans-serif';

const escaped = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

export function planSvg(drawing: PlanDrawing): string {
  const { rectangle, metresPerPixel, width, height } = drawing;
  const px = (metres: number) => Math.round((metres / metresPerPixel) * 10) / 10;
  const at = ([x, z]: Vec2) => `${px(x - rectangle.minX)},${px(z - rectangle.minZ)}`;
  const polygon = (points: Vec2[], style: string) =>
    `<polygon points="${points.map(at).join(' ')}" ${style}/>`;
  const of = <K extends PlanShape['kind']>(kind: K) =>
    drawing.shapes.filter((s): s is Extract<PlanShape, { kind: K }> => s.kind === kind);
  const line = Math.max(1, px(0.02));
  const parts: string[] = [
    `<rect width="${width}" height="${height}" fill="${COLOUR.paper}"/>`,
    ...of('room').map((s) => polygon(s.outline, `fill="${COLOUR.floor}"`)),
    ...of('stair').map((s) =>
      polygon(
        s.polygon,
        `fill="${COLOUR.stair}" stroke="${COLOUR.doorLine}" stroke-width="${line}"`,
      ),
    ),
    ...of('furniture').map((s) =>
      polygon(
        s.polygon,
        `fill="${COLOUR.furniture}" stroke="${COLOUR.furnitureLine}" stroke-width="${line}"`,
      ),
    ),
    ...of('wall').map((s) =>
      polygon(s.polygon, `fill="${s.exterior ? COLOUR.wall : COLOUR.inner}"`),
    ),
    ...of('window').map((s) =>
      polygon(s.polygon, `fill="${COLOUR.window}" stroke="${COLOUR.wall}" stroke-width="${line}"`),
    ),
    ...of('door').map((s) =>
      polygon(
        s.polygon,
        `fill="${COLOUR.door}" stroke="${COLOUR.doorLine}" stroke-width="${line}"`,
      ),
    ),
  ];
  const text = (
    point: Vec2,
    dy: number,
    size: number,
    content: string,
    anchor = 'middle',
    dx = 0,
  ) =>
    `<text x="${px(point[0] - rectangle.minX) + dx}" y="${Math.round((px(point[1] - rectangle.minZ) + dy) * 10) / 10}" ` +
    `font-family="${FONT}" font-size="${size}" text-anchor="${anchor}" fill="${COLOUR.ink}">${escaped(content)}</text>`;
  if (drawing.labels) {
    const size = Math.max(10, Math.min(18, Math.round(px(0.26))));
    for (const room of of('room')) {
      parts.push(text(room.labelAt, -size * 0.2, size, room.name));
      parts.push(text(room.labelAt, size, Math.round(size * 0.8), `${room.area.toFixed(2)} m²`));
    }
  }
  const { from, to, metres } = drawing.scaleBar;
  const [x1, x2, y] = [
    px(from[0] - rectangle.minX),
    px(to[0] - rectangle.minX),
    px(from[1] - rectangle.minZ),
  ];
  parts.push(
    `<path d="M${x1},${y - 4}V${y + 4}M${x1},${y}H${x2}M${x2},${y - 4}V${y + 4}" stroke="${COLOUR.ink}" stroke-width="2" fill="none"/>`,
    text([to[0], to[1]], 4, 12, `${metres} m`, 'start', 8),
  );
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    parts.join('') +
    '</svg>'
  );
}
