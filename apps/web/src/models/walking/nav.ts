export type Point = readonly [number, number];

export interface NavSurface {
  kind: 'floor' | 'stair' | 'terrain';
  levelId?: string;
  outline: readonly Point[];
  holes: readonly (readonly Point[])[];
  heightAt(point: [number, number]): number;
}

export interface NavBlocker {
  polygon: readonly Point[];
  bottom: number;
  top: number;
}

export interface NavWorld {
  surfaces: readonly NavSurface[];
  blockers: readonly NavBlocker[];
}

export interface NavOptions {
  cell: number;
  radius: number;
  height: number;
  step: number;
  jumpUp: number;
  jumpDown: number;
  jumpReach: number;
  minTopCells: number;
  closed: readonly (readonly Point[])[];
}

export const CAT: NavOptions = {
  cell: 0.1,
  radius: 0.12,
  height: 0.33,
  step: 0.25,
  jumpUp: 1.2,
  jumpDown: 1.5,
  jumpReach: 0.45,
  minTopCells: 9,
  closed: [],
};

export interface NavNode {
  x: number;
  y: number;
  z: number;
  column: number;
  row: number;
  levelId: string | undefined;
  kind: 'floor' | 'stair' | 'top';
}

export interface NavEdge {
  to: number;
  cost: number;
  jump: boolean;
}

export interface Nav {
  options: NavOptions;
  nodes: readonly NavNode[];
  edgesOf(index: number): readonly NavEdge[];
  at(column: number, row: number): readonly number[];
}

const TOLERANCE = 0.05;
const JUMP_COST = 0.8;
const TOP_INSET = 0.06;

export function inside([x, z]: Point, polygon: readonly Point[]): boolean {
  let within = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ax, az] = polygon[i] ?? [0, 0];
    const [bx, bz] = polygon[j] ?? [0, 0];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) within = !within;
  }
  return within;
}

export function edgeDistance([x, z]: Point, polygon: readonly Point[]): number {
  let least = Infinity;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ax, az] = polygon[i] ?? [0, 0];
    const [bx, bz] = polygon[j] ?? [0, 0];
    const [dx, dz] = [bx - ax, bz - az];
    const span = dx * dx + dz * dz;
    const t = span ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / span)) : 0;
    least = Math.min(least, Math.hypot(x - ax - t * dx, z - az - t * dz));
  }
  return least;
}

interface Bounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

const known = new WeakMap<readonly Point[], Bounds>();

function boundsOf(polygon: readonly Point[]): Bounds {
  let bounds = known.get(polygon);
  if (bounds) return bounds;
  bounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const [x, z] of polygon) {
    bounds.minX = Math.min(bounds.minX, x);
    bounds.maxX = Math.max(bounds.maxX, x);
    bounds.minZ = Math.min(bounds.minZ, z);
    bounds.maxZ = Math.max(bounds.maxZ, z);
  }
  known.set(polygon, bounds);
  return bounds;
}

function cellsOf(polygon: readonly Point[], cell: number, grow: number) {
  const { minX, maxX, minZ, maxZ } = boundsOf(polygon);
  const cells: [number, number][] = [];
  for (let c = Math.floor((minX - grow) / cell); c <= Math.floor((maxX + grow) / cell); c++)
    for (let r = Math.floor((minZ - grow) / cell); r <= Math.floor((maxZ + grow) / cell); r++)
      cells.push([c, r]);
  return cells;
}

function touches(at: Point, polygon: readonly Point[], radius: number): boolean {
  const { minX, maxX, minZ, maxZ } = boundsOf(polygon);
  if (at[0] < minX - radius || at[0] > maxX + radius) return false;
  if (at[1] < minZ - radius || at[1] > maxZ + radius) return false;
  return inside(at, polygon) || edgeDistance(at, polygon) < radius;
}

const centre = (index: number, cell: number) => (index + 0.5) * cell;
const SPAN = 1 << 15;
const key = (column: number, row: number) => (column + SPAN) * 2 * SPAN + row + SPAN;

interface Draft extends NavNode {
  free: boolean;
}

const SLICE = 1500;

function* standingNodes(world: NavWorld, { cell }: NavOptions): Generator<void, Draft[]> {
  const drafts: Draft[] = [];
  let seen = 0;
  for (const surface of world.surfaces) {
    if (surface.kind === 'terrain') continue;
    for (const [column, row] of cellsOf(surface.outline, cell, 0)) {
      if (++seen % SLICE === 0) yield;
      const at: [number, number] = [centre(column, cell), centre(row, cell)];
      if (!inside(at, surface.outline) || surface.holes.some((hole) => inside(at, hole))) continue;
      drafts.push({
        x: at[0],
        z: at[1],
        y: surface.heightAt(at),
        column,
        row,
        levelId: surface.levelId,
        kind: surface.kind,
        free: true,
      });
    }
  }
  return drafts;
}

function* block(
  columns: Map<number, Draft[]>,
  blockers: readonly NavBlocker[],
  options: NavOptions,
): Generator<void, void> {
  for (const blocker of blockers) {
    yield;
    for (const [column, row] of cellsOf(blocker.polygon, options.cell, options.radius)) {
      const at: Point = [centre(column, options.cell), centre(row, options.cell)];
      if (!touches(at, blocker.polygon, options.radius)) continue;
      for (const node of columns.get(key(column, row)) ?? [])
        if (blocker.bottom < node.y + options.height && blocker.top > node.y + TOLERANCE)
          node.free = false;
    }
  }
}

function* topNodes(
  world: NavWorld,
  columns: Map<number, Draft[]>,
  options: NavOptions,
): Generator<void, Draft[]> {
  const tops: Draft[] = [];
  for (const blocker of world.blockers) {
    yield;
    if (!Number.isFinite(blocker.top)) continue;
    const made: Draft[] = [];
    for (const [column, row] of cellsOf(blocker.polygon, options.cell, 0)) {
      const at: Point = [centre(column, options.cell), centre(row, options.cell)];
      if (!inside(at, blocker.polygon) || edgeDistance(at, blocker.polygon) < TOP_INSET) continue;
      const below = (columns.get(key(column, row)) ?? [])
        .filter((node) => node.kind !== 'top' && node.y <= blocker.bottom + TOLERANCE)
        .sort((a, b) => b.y - a.y)[0];
      const rise = below ? blocker.top - below.y : Infinity;
      if (!below || rise <= options.step || rise > options.jumpUp) continue;
      const covered = world.blockers.some(
        (other) =>
          other !== blocker &&
          other.bottom < blocker.top + options.height &&
          other.top > blocker.top + TOLERANCE &&
          touches(at, other.polygon, options.radius),
      );
      if (covered) continue;
      made.push({
        x: at[0],
        z: at[1],
        y: blocker.top,
        column,
        row,
        levelId: below.levelId,
        kind: 'top',
        free: true,
      });
    }
    if (made.length >= options.minTopCells) tops.push(...made);
  }
  return tops;
}

const AROUND: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

const AROUND_AND_HERE: readonly (readonly [number, number])[] = [...AROUND, [0, 0]];

function reaches(nav: Nav, node: NavNode, dc: number, dr: number): boolean {
  for (const other of nav.at(node.column + dc, node.row + dr))
    if (Math.abs((nav.nodes[other]?.y ?? Infinity) - node.y) <= nav.options.step) return true;
  return false;
}

function stepsFrom(nav: Nav, index: number): NavEdge[] {
  const node = nav.nodes[index];
  if (!node) return [];
  const { step, cell } = nav.options;
  const edges: NavEdge[] = [];
  for (const [dc, dr] of AROUND_AND_HERE) {
    const corner = dc !== 0 && dr !== 0;
    if (corner && !(reaches(nav, node, dc, 0) && reaches(nav, node, 0, dr))) continue;
    const cost = (corner ? Math.SQRT2 : 1) * cell;
    for (const to of nav.at(node.column + dc, node.row + dr)) {
      const rise = Math.abs((nav.nodes[to]?.y ?? Infinity) - node.y);
      if (to !== index && rise <= step) edges.push({ to, cost, jump: false });
    }
  }
  return edges;
}

function jumpsFrom(nav: Nav, index: number): NavEdge[] {
  const node = nav.nodes[index];
  if (node?.kind !== 'top') return [];
  const { cell, jumpReach, jumpUp, step } = nav.options;
  const span = Math.ceil(jumpReach / cell);
  let best: { to: number; distance: number } | undefined;
  for (let dc = -span; dc <= span; dc++)
    for (let dr = -span; dr <= span; dr++) {
      const distance = Math.hypot(dc, dr) * cell;
      if (distance > jumpReach || (best && distance >= best.distance)) continue;
      const to = nav.at(node.column + dc, node.row + dr).find((other) => {
        const rise = node.y - (nav.nodes[other]?.y ?? Infinity);
        return rise > step && rise <= jumpUp;
      });
      if (to !== undefined) best = { to, distance };
    }
  return best ? [{ to: best.to, cost: best.distance + JUMP_COST, jump: true }] : [];
}

export function* buildNavSteps(
  world: NavWorld,
  overrides: Partial<NavOptions> = {},
): Generator<void, Nav> {
  const options = { ...CAT, ...overrides };
  const drafts = yield* standingNodes(world, options);
  const columns = new Map<number, Draft[]>();
  const file = (node: Draft) => {
    const at = key(node.column, node.row);
    const filed = columns.get(at);
    if (filed) filed.push(node);
    else columns.set(at, [node]);
  };
  drafts.forEach(file);
  yield;
  const closed = options.closed.map((polygon) => ({ polygon, bottom: -Infinity, top: Infinity }));
  const blockers = [...world.blockers, ...closed];
  yield* block(columns, blockers, options);
  const tops = yield* topNodes({ ...world, blockers }, columns, options);
  tops.forEach(file);

  const nodes = [...drafts, ...tops].filter((node) => node.free);
  const lookup = new Map<number, number[]>();
  nodes.forEach((node, index) => {
    const at = key(node.column, node.row);
    const filed = lookup.get(at);
    if (filed) filed.push(index);
    else lookup.set(at, [index]);
  });
  yield;
  const none: readonly number[] = [];
  const jumps = new Map<number, NavEdge[]>();
  const walks = new Map<number, readonly NavEdge[]>();
  const nav: Nav = {
    options,
    nodes: nodes.map(({ free: _free, ...node }) => node),
    at: (column, row) => lookup.get(key(column, row)) ?? none,
    edgesOf(index) {
      let known = walks.get(index);
      if (!known) {
        known = [...stepsFrom(nav, index), ...(jumps.get(index) ?? [])];
        walks.set(index, known);
      }
      return known;
    },
  };
  const link = (from: number, edge: NavEdge) => {
    const linked = jumps.get(from);
    if (linked) linked.push(edge);
    else jumps.set(from, [edge]);
  };
  for (const [index, node] of nodes.entries()) {
    if (node.kind !== 'top') continue;
    if (index % 200 === 0) yield;
    for (const down of jumpsFrom(nav, index)) {
      const fall = node.y - (nodes[down.to]?.y ?? 0);
      if (fall <= options.jumpDown) link(index, down);
      link(down.to, { ...down, to: index, cost: down.cost + fall });
    }
  }
  return nav;
}

export function buildNav(world: NavWorld, overrides: Partial<NavOptions> = {}): Nav {
  const steps = buildNavSteps(world, overrides);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

export function nearestNode(
  nav: Nav,
  [x, z]: Point,
  y: number,
  reach = 1,
  free: (index: number) => boolean = () => true,
): number | undefined {
  const { cell } = nav.options;
  const [column, row] = [Math.floor(x / cell), Math.floor(z / cell)];
  const span = Math.ceil(reach / cell);
  let best: { index: number; distance: number } | undefined;
  for (let dc = -span; dc <= span; dc++)
    for (let dr = -span; dr <= span; dr++)
      for (const index of nav.at(column + dc, row + dr)) {
        const node = nav.nodes[index];
        if (!node || !free(index)) continue;
        const distance = Math.hypot(node.x - x, node.z - z) + Math.abs(node.y - y);
        if (distance <= reach && (!best || distance < best.distance)) best = { index, distance };
      }
  return best?.index;
}
