import { furnitureSize, isPlacedKind, type CatalogType } from '@my-home/shared';
import type {
  DimensionLine,
  Part,
  PieceEmitter,
  PieceModule,
  SectionShape,
} from '../../catalog/types';
import type { Vec3 } from '../../geom/types';
import type { PieceCase } from './cases';
import { boxesApart, gapBetween, gapToMount, measured, ownAxes, touching } from './contact';
import { AXES, AXIS_NAMES, boundsOf, reach, type Bounds, type Span } from './extent';

export const PROPERTIES = [
  'builds',
  'inside',
  'attached',
  'slits',
  'dimensions',
  'emitters',
  'sections',
  'monotone',
] as const;
export type Property = (typeof PROPERTIES)[number];

export interface Finding {
  property: Property;
  what: string;
  subject: string;
  by: number;
}

export const TOLERANCE = 1e-6;
export const LABEL = 0.0005;
export const REVEAL = 0.006;
export const TOUCH = 0.0001;
export const SLIT = 0.02;
export const FACING = 0.005;

const mm = (metres: number) => `${(metres * 1000).toFixed(1)} mm`;
const at = (metres: number) => metres.toFixed(4);

interface Built {
  parts: Part[];
  lines: DimensionLine[];
  emitters: PieceEmitter[];
  shapes: SectionShape[];
}

function numbersIn(value: unknown, path: string, into: [string, number][]) {
  if (typeof value === 'number') into.push([path, value]);
  else if (Array.isArray(value)) value.forEach((item, i) => numbersIn(item, `${path}[${i}]`, into));
  else if (value !== null && typeof value === 'object')
    for (const [key, item] of Object.entries(value)) numbersIn(item, `${path}.${key}`, into);
}

function build(module: PieceModule, { values, ctx }: PieceCase, findings: Finding[]): Built {
  const built: Built = { parts: [], lines: [], emitters: [], shapes: [] };
  const run = <K extends keyof Built>(key: K, name: string, make: () => Built[K] | undefined) => {
    try {
      built[key] = make() ?? built[key];
    } catch (error) {
      findings.push({
        property: 'builds',
        subject: name,
        by: Infinity,
        what: `${name} throws: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  };
  run('parts', 'parts', () => module.parts(values, ctx));
  run('lines', 'dimensions', () => module.dimensions(values, ctx));
  run('emitters', 'emits', () => module.emits?.(values, ctx));
  run('shapes', 'section', () => module.section?.(values, ctx));
  for (const [name, list] of Object.entries(built)) {
    const numbers: [string, number][] = [];
    numbersIn(list, name, numbers);
    for (const [path, value] of numbers)
      if (!Number.isFinite(value))
        findings.push({
          property: 'builds',
          subject: name,
          by: Infinity,
          what: `${path} is ${value}`,
        });
  }
  built.parts.forEach((part, i) =>
    part.size.forEach((size, axis) => {
      if (!(size > 0))
        findings.push({
          property: 'builds',
          subject: `${part.role} size`,
          by: -size,
          what: `part ${i} (${part.role}, ${part.shape}) has size ${size} along ${AXIS_NAMES[axis]}`,
        });
    }),
  );
  return built;
}

const SIDES = [
  ['left of', 'right of'],
  ['below', 'above'],
  ['behind', 'in front of'],
] as const;

export function declaredSpace(type: CatalogType, { values, ctx }: PieceCase): Bounds {
  const a = type.allowance;
  const [sides, above, below] = [a?.sides ?? 0, a?.above ?? 0, a?.below ?? 0];
  const [front, back] = [a?.front ?? 0, a?.back ?? 0];
  if (isPlacedKind(type)) {
    const { width: w, depth: d, height: h } = furnitureSize(values);
    return [
      [-w / 2 - sides, w / 2 + sides],
      [-below, h + above],
      [-d / 2 - back, d / 2 + front],
    ];
  }
  const { width: w, height: h, wallDepth: d } = ctx;
  const x: Span = [-w / 2 - sides, w / 2 + sides];
  if (type.placement === 'roof')
    return [x, [-d / 2 - below, d / 2 + above], [-h / 2 - back, h / 2 + front]];
  if (type.placement === 'fence') return [x, [-below, h + above], [-d / 2 - back, d / 2 + front]];
  const floor = ctx.sill === undefined ? undefined : -h / 2 - ctx.sill;
  const hole = -h / 2 - below;
  const bottom = a?.toFloor && floor !== undefined ? Math.min(floor, hole) : hole;
  const swing = a?.swing ? w : 0;
  const step = a?.pastStep ? (ctx.ceilingStep?.reach ?? 0) : 0;
  const [room, outdoors] = [d / 2 + front + swing + step, d / 2 + back + swing];
  return [
    x,
    [bottom, h / 2 + above],
    (ctx.outside ?? 1) > 0 ? [-room, outdoors] : [-outdoors, room],
  ];
}

export function looseSpace(type: CatalogType, { values }: PieceCase): Bounds | undefined {
  const piece = type.loose && type.plan?.(values)[type.loose.piece];
  if (!piece) return undefined;
  const [c, s] = [Math.cos(piece.rotationY), Math.sin(piece.rotationY)];
  const corners = [-1, 1].flatMap((i) =>
    [-1, 1].map((k) => {
      const [x, z] = [(i * piece.width) / 2, (k * piece.depth) / 2];
      return [piece.center[0] + x * c + z * s, piece.center[1] - x * s + z * c] as const;
    }),
  );
  const span = (axis: 0 | 1): Span => [
    Math.min(...corners.map((p) => p[axis])),
    Math.max(...corners.map((p) => p[axis])),
  ];
  return [span(0), [0, piece.height], span(1)];
}

function inside(type: CatalogType, c: PieceCase, parts: Part[], findings: Finding[]) {
  const own = declaredSpace(type, c);
  const loose = looseSpace(type, c);
  const { ctx } = c;
  const wall = !isPlacedKind(type) && type.placement === 'wall';
  const outside = ctx.outside ?? 1;
  const floor = ctx.sill === undefined ? undefined : -ctx.height / 2 - ctx.sill;
  const lowCeiling = ctx.headroom === undefined ? undefined : ctx.height / 2 + ctx.headroom;
  parts.forEach((part, i) => {
    const bounds = boundsOf(part);
    const space = part.loose && loose ? loose : own;
    const name = `part ${i} (${part.role}, ${part.shape})`;
    bounds.forEach(([low, high], axis) => {
      const [from, to] = space[axis]!;
      const report = (side: 0 | 1, by: number, edge: number, limit: number) =>
        findings.push({
          property: 'inside',
          subject: `${part.role} ${SIDES[axis]![side]}`,
          by,
          what: `${name} is ${mm(by)} ${SIDES[axis]![side]} the declared size: ${AXIS_NAMES[axis]} ${at(edge)} past ${at(limit)}`,
        });
      if (from - low > TOLERANCE) report(0, from - low, low, from);
      if (high - to > TOLERANCE) report(1, high - to, high, to);
    });
    if (!wall) return;
    const [zLow, zHigh] = bounds[2];
    const inRoom =
      outside > 0 ? zLow < -ctx.wallDepth / 2 - TOLERANCE : zHigh > ctx.wallDepth / 2 + TOLERANCE;
    if (!inRoom) return;
    const [yLow, yHigh] = bounds[1];
    const step = ctx.ceilingStep;
    const pastStep =
      step !== undefined &&
      (outside > 0
        ? zHigh < -ctx.wallDepth / 2 - step.reach + TOLERANCE
        : zLow > ctx.wallDepth / 2 + step.reach - TOLERANCE);
    const ceiling = pastStep ? ctx.height / 2 + step.headroom : lowCeiling;
    if (floor !== undefined && floor - yLow > TOLERANCE)
      findings.push({
        property: 'inside',
        subject: `${part.role} under the floor`,
        by: floor - yLow,
        what: `${name} is ${mm(floor - yLow)} under the floor of its room: y ${at(yLow)} past ${at(floor)}`,
      });
    if (ceiling !== undefined && yHigh - ceiling > TOLERANCE)
      findings.push({
        property: 'inside',
        subject: `${part.role} over the ceiling`,
        by: yHigh - ceiling,
        what: `${name} is ${mm(yHigh - ceiling)} over the ceiling of its room: y ${at(yHigh)} past ${at(ceiling)}`,
      });
  });
}

const overlap = ([aLow, aHigh]: Span, [bLow, bHigh]: Span) =>
  Math.min(aHigh, bHigh) - Math.max(aLow, bLow);

function contact(
  type: CatalogType,
  { ctx, values }: PieceCase,
  parts: Part[],
  findings: Finding[],
) {
  const all = measured(parts);
  const count = all.length;
  const name = (i: number) => `part ${i} (${parts[i]!.role}, ${parts[i]!.shape})`;
  const toMount = all.map((part) => gapToMount(type, ctx, part, values));
  const attached = toMount.map((gap) => gap <= TOUCH);
  const queue = attached.flatMap((is, i) => (is ? [i] : []));
  for (let next = queue.pop(); next !== undefined; next = queue.pop())
    for (let i = 0; i < count; i++)
      if (!attached[i] && touching(all[next]!, all[i]!, TOUCH)) {
        attached[i] = true;
        queue.push(i);
      }
  for (let i = 0; i < count; i++) {
    if (attached[i]) continue;
    let [nearest, apart] = [-1, Infinity];
    for (let j = 0; j < count; j++) {
      if (!attached[j]) continue;
      const boxes = boxesApart(all[i]!, all[j]!);
      if (boxes < apart) [nearest, apart] = [j, boxes];
    }
    const gap = nearest < 0 ? Infinity : gapBetween(all[i]!, all[nearest]!);
    const [near, by] =
      gap < toMount[i]! ? [gap, name(nearest)] : [toMount[i]!, 'what the piece is mounted on'];
    findings.push({
      property: 'attached',
      subject: `${parts[i]!.role} floats`,
      by: near,
      what: `${name(i)} floats: nothing it touches leads to what the piece is mounted on, and it is ${mm(near)} from ${by}`,
    });
  }
  const meant = type.allowance?.clearance;
  for (let i = 0; i < count; i++)
    for (let j = 0; j < count; j++) {
      if (i === j) continue;
      const [under, over] = [all[i]!.bounds, all[j]!.bounds];
      const gap = over[1][0] - under[1][1];
      if (!(gap > REVEAL + TOLERANCE && gap < SLIT)) continue;
      if (meant !== undefined && Math.abs(gap - meant) <= TOUCH) continue;
      const facing: Span[] = [0, 2].map((axis) => [
        Math.max(under[axis]![0], over[axis]![0]),
        Math.min(under[axis]![1], over[axis]![1]),
      ]);
      if (facing.some(([low, high]) => high - low < FACING)) continue;
      const filled = all.some(
        ({ bounds }, k) =>
          k !== i &&
          k !== j &&
          overlap(bounds[0], facing[0]!) > TOUCH &&
          overlap(bounds[2], facing[1]!) > TOUCH &&
          overlap(bounds[1], [under[1][1], over[1][0]]) > TOUCH,
      );
      if (filled) continue;
      findings.push({
        property: 'slits',
        subject: `${parts[j]!.role} over ${parts[i]!.role}`,
        by: gap,
        what: `${name(j)} is ${mm(gap)} over ${name(i)} with nothing between them: a slit`,
      });
    }
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function dimensions(
  type: CatalogType,
  { ctx }: PieceCase,
  lines: DimensionLine[],
  parts: Part[],
  findings: Finding[],
) {
  const wall = !isPlacedKind(type) && type.placement === 'wall';
  const floor = wall && ctx.sill !== undefined ? -ctx.height / 2 - ctx.sill : undefined;
  for (const line of lines) {
    const name = line.name ?? line.label;
    const span: Vec3 = [
      line.to[0] - line.from[0],
      line.to[1] - line.from[1],
      line.to[2] - line.from[2],
    ];
    const length = Math.hypot(...span);
    if (Math.abs(length - line.value) > TOLERANCE)
      findings.push({
        property: 'dimensions',
        subject: `${name}: value`,
        by: Math.abs(length - line.value),
        what: `"${name}" says ${at(line.value)} and is drawn ${at(length)} long`,
      });
    if (!(length > TOLERANCE)) continue;
    const along: Vec3 = [span[0] / length, span[1] / length, span[2] / length];
    const faces = parts.flatMap((part) => reach(part, along));
    for (const part of parts) {
      if (part.shape !== 'cylinder') continue;
      const axis = ownAxes(part)[1] ?? AXES[1]!;
      if (Math.abs(dot(axis, along)) <= TOLERANCE) faces.push(dot(part.center, along));
    }
    if (floor !== undefined && Math.abs(along[1]) > 1 - TOLERANCE) faces.push(floor * along[1]);
    const loose = Math.max(LABEL, (type.allowance?.nominal ?? 0) * line.value);
    for (const [end, point] of [
      ['from', line.from],
      ['to', line.to],
    ] as const) {
      const where = dot(point, along);
      const before = Math.min(...faces.filter((f) => f <= where).map((f) => where - f));
      const after = Math.min(...faces.filter((f) => f >= where).map((f) => f - where));
      const off = Math.min(before, after);
      if (off <= loose || before + after <= REVEAL + TOLERANCE) continue;
      findings.push({
        property: 'dimensions',
        subject: `${name}: ${end}`,
        by: off,
        what: `"${name}" ${end === 'from' ? 'starts' : 'ends'} ${mm(off)} from the nearest face of a part`,
      });
    }
  }
}

function emitters(type: CatalogType, c: PieceCase, lights: PieceEmitter[], findings: Finding[]) {
  const space = declaredSpace(type, c);
  const grow = type.allowance?.emitter ?? 0;
  lights.forEach((light, i) => {
    const out = Math.max(
      ...AXES.map((_, axis) =>
        Math.max(space[axis]![0] - light.position[axis]!, light.position[axis]! - space[axis]![1]),
      ),
    );
    if (out - grow > TOLERANCE)
      findings.push({
        property: 'emitters',
        subject: 'emitter outside',
        by: out,
        what: `emitter ${i} is ${mm(out)} outside the declared size`,
      });
    if (!(light.intensity > 0 && light.range > 0))
      findings.push({
        property: 'emitters',
        subject: 'emitter strength',
        by: Infinity,
        what: `emitter ${i} has intensity ${light.intensity} and range ${light.range}`,
      });
  });
}

function sections(type: CatalogType, c: PieceCase, shapes: SectionShape[], findings: Finding[]) {
  const space = declaredSpace(type, c);
  shapes.forEach((shape, i) => {
    for (const [name, [low, high], [from, to]] of [
      ['z', shape.z, space[2]],
      ['y', shape.y, space[1]],
    ] as const) {
      const out = Math.max(from - low, high - to);
      if (!(high > low))
        findings.push({
          property: 'sections',
          subject: 'section size',
          by: low - high,
          what: `section shape ${i} (${shape.role}) has no extent along ${name}`,
        });
      if (out > TOLERANCE)
        findings.push({
          property: 'sections',
          subject: 'section outside',
          by: out,
          what: `section shape ${i} (${shape.role}) is ${mm(out)} outside the declared size along ${name}`,
        });
    }
  });
}

export function findingsOf(type: CatalogType, module: PieceModule, c: PieceCase): Finding[] {
  const findings: Finding[] = [];
  const built = build(module, c, findings);
  inside(type, c, built.parts, findings);
  contact(type, c, built.parts, findings);
  dimensions(type, c, built.lines, built.parts, findings);
  emitters(type, c, built.emitters, findings);
  sections(type, c, built.shapes, findings);
  return findings;
}
