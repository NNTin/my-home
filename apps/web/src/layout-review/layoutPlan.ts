import {
  add,
  boundsOf,
  centroid,
  distanceToSegment,
  length,
  pointInPolygon,
  scale,
  sub,
  type HomeModel,
  type Vec2,
} from '@my-home/shared';
import { toOutline } from '../geom/plan';
import {
  openingSegment,
  roomEdges,
  wallSegment,
  type OpeningHandle,
  type RoomEdge,
  type Segment,
} from './dragGeometry';

type OpeningMark = ReturnType<typeof openingsOn>[number];

export type PlanHandle =
  { kind: 'edge'; edge: RoomEdge } | { kind: 'opening'; mark: OpeningMark; handle: OpeningHandle };

export const middle = ({ start, end }: Segment) => scale(add(start, end), 0.5);

function openingsOn(model: HomeModel, byId: ReadonlyMap<string, HomeModel['walls'][number]>) {
  return model.openings.flatMap((opening) => {
    const wall = byId.get(opening.wallId);
    return wall ? [{ opening, wall, ...openingSegment(wall, opening) }] : [];
  });
}

export function planGeometry(model: HomeModel, floor: string) {
  const rooms = model.rooms.filter(({ levelId }) => levelId === floor);
  const walls = model.walls.filter(({ levelId }) => levelId === floor);
  const openings = openingsOn(model, new Map(walls.map((wall) => [wall.id, wall])));
  return { rooms, walls, openings };
}

export type PlanGeometry = ReturnType<typeof planGeometry>;

export function planProjection(model: HomeModel, floor: string, width: number, height: number) {
  const { rooms, walls } = planGeometry(model, floor);
  const points = [
    ...rooms.flatMap(({ outline }) => toOutline(outline)),
    ...walls.flatMap((wall) => {
      const line = wallSegment(wall);
      return [line.start, line.end];
    }),
  ];
  const { min, max } = boundsOf(points.length ? points : toOutline(model.building.footprint));
  const size = sub(max, min);
  const pixelsPerMetre = Math.min(
    width / Math.max(2, size[0] + 1.6),
    height / Math.max(2, size[1] + 1.6),
  );
  const center = scale(add(min, max), 0.5);
  const centerPx: Vec2 = [width / 2, height / 2];
  return {
    pixelsPerMetre,
    project: (point: Vec2) => add(centerPx, scale(sub(point, center), pixelsPerMetre)),
    unproject: (pixel: Vec2) => add(center, scale(sub(pixel, centerPx), 1 / pixelsPerMetre)),
  };
}

export type Projection = ReturnType<typeof planProjection>;
const near = (a: Vec2, b: Vec2, reach: number) => length(sub(a, b)) <= reach;

export function roomHandle(edge: RoomEdge): Vec2 {
  const mid = middle(edge);
  const toward = sub(centroid(toOutline(edge.room.outline)), mid);
  return add(mid, scale(toward, Math.min(0.3 / (length(toward) || 1), 0.5)));
}

function openingHandle(mark: OpeningMark, target: Vec2, reach: number): OpeningHandle | undefined {
  const roomForEnds = length(sub(mark.end, mark.start)) * 0.35;
  const radius = Math.min(reach, roomForEnds);
  if (near(mark.start, target, radius)) return 'start';
  if (near(mark.end, target, radius)) return 'end';
}

export function pickPlan(
  plan: PlanGeometry,
  selected: string,
  point: Vec2,
  reach: number,
): { selected: string; drag?: PlanHandle } {
  const selectedOpening = plan.openings.find(
    ({ opening }) => selected === `openings:${opening.id}`,
  );
  const end = selectedOpening && openingHandle(selectedOpening, point, reach);
  if (selectedOpening && end)
    return {
      selected,
      drag: { kind: 'opening', mark: selectedOpening, handle: end },
    };
  const room = plan.rooms.find(({ id }) => selected === `rooms:${id}`);
  const edge =
    room && roomEdges(room).find((candidate) => near(point, roomHandle(candidate), reach));
  if (edge && near(point, roomHandle(edge), reach * 0.5))
    return { selected, drag: { kind: 'edge', edge } };
  const mark = plan.openings.find(
    ({ start, end }) => distanceToSegment(point, start, end) <= reach * 0.72,
  );
  if (mark)
    return {
      selected: `openings:${mark.opening.id}`,
      drag: { kind: 'opening', mark, handle: 'move' },
    };
  if (edge) return { selected, drag: { kind: 'edge', edge } };
  const inside = plan.rooms.find(({ outline }) => pointInPolygon(point, toOutline(outline)));
  if (inside) return { selected: `rooms:${inside.id}` };
  const wall = plan.walls.find((item) => {
    const { start, end } = wallSegment(item);
    return distanceToSegment(point, start, end) <= reach;
  });
  return { selected: wall ? `walls:${wall.id}` : selected };
}

type Palette = { card: string; ink: string; soft: string; primary: string; accent: string };
function paletteOf(canvas: HTMLCanvasElement): Palette {
  const css = getComputedStyle(canvas);
  return {
    card: css.getPropertyValue('--sk-card'),
    ink: css.getPropertyValue('--sk-ink'),
    soft: css.getPropertyValue('--sk-soft'),
    primary: css.getPropertyValue('--sk-pri'),
    accent: css.getPropertyValue('--sk-acc'),
  };
}

function drawRooms(
  ctx: CanvasRenderingContext2D,
  plan: PlanGeometry,
  project: Projection['project'],
  selected: string,
  palette: Palette,
) {
  for (const room of plan.rooms) {
    const outline = toOutline(room.outline);
    const points = outline.map(project);
    const first = points[0];
    if (!first) continue;
    const active = selected === `rooms:${room.id}`;
    ctx.beginPath();
    ctx.moveTo(...first);
    for (const point of points.slice(1)) ctx.lineTo(...point);
    ctx.closePath();
    ctx.fillStyle = active ? palette.soft : palette.card;
    ctx.fill();
    ctx.strokeStyle = active ? palette.primary : palette.soft;
    ctx.lineWidth = active ? 2 : 1;
    ctx.stroke();
    ctx.fillStyle = palette.ink;
    ctx.fillText(room.name, ...project(centroid(outline)), 110);
  }
}

function line(
  ctx: CanvasRenderingContext2D,
  { start, end }: Segment,
  project: Projection['project'],
  color: string,
  width: number,
) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(...project(start));
  ctx.lineTo(...project(end));
  ctx.stroke();
}

function handle(ctx: CanvasRenderingContext2D, [x, y]: Vec2, palette: Palette) {
  ctx.fillStyle = palette.card;
  ctx.strokeStyle = palette.primary;
  ctx.lineWidth = 2;
  ctx.fillRect(x - 5, y - 5, 10, 10);
  ctx.strokeRect(x - 5, y - 5, 10, 10);
}

export function drawPlan(
  canvas: HTMLCanvasElement,
  plan: PlanGeometry,
  projection: Projection,
  selected: string,
  width: number,
  height: number,
) {
  const resolution = Math.min(2, window.devicePixelRatio || 1);
  const pixelWidth = Math.round(width * resolution);
  const pixelHeight = Math.round(height * resolution);
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { project, pixelsPerMetre } = projection;
  const palette = paletteOf(canvas);
  ctx.setTransform(resolution, 0, 0, resolution, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.font = '12px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  drawRooms(ctx, plan, project, selected, palette);
  for (const wall of plan.walls)
    line(
      ctx,
      wallSegment(wall),
      project,
      selected === `walls:${wall.id}` ? palette.primary : palette.ink,
      Math.max(2, wall.thickness.value * pixelsPerMetre),
    );
  for (const opening of plan.openings)
    line(
      ctx,
      opening,
      project,
      opening.opening.type === 'door' ? palette.accent : palette.primary,
      selected === `openings:${opening.opening.id}` ? 8 : 5,
    );
  const room = plan.rooms.find(({ id }) => selected === `rooms:${id}`);
  for (const edge of room ? roomEdges(room) : []) handle(ctx, project(roomHandle(edge)), palette);
  const opening = plan.openings.find(({ opening }) => selected === `openings:${opening.id}`);
  if (opening) {
    handle(ctx, project(opening.start), palette);
    handle(ctx, project(opening.end), palette);
  }
}
