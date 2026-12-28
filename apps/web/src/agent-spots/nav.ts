import { catalog, isSeat, type HomeModel } from '@my-home/shared';
import { type ActivitySpot } from '@my-home/shared/activity-spots';
import type { HomeScene } from '../builder/buildHome';
import { elevationOfItem, mountingOfItem, type EditorItem } from '../editor/item';
import { typeOf, worldFootprints, type EditorContext } from '../editor/operations';
import { buildNav, nearestNode, type Nav, type NavOptions } from '../models/walking/nav';
import { findPath, straighten, type Hop } from '../models/walking/path';
import { buildWalkWorld, type FurnitureBlocker } from '../walk/world';

export const AGENT: NavOptions = {
  cell: 0.1,
  radius: 0.25,
  height: 1.8,
  step: 0.2,
  jumpUp: 0,
  jumpDown: 0,
  jumpReach: 0,
  minTopCells: Infinity,
  closed: [],
};

export const SPOT_REACH = 0.3;

export function agentBlockers(
  ctx: EditorContext,
  items: readonly EditorItem[],
): FurnitureBlocker[] {
  return items.flatMap((item): FurnitureBlocker[] => {
    const type = typeOf(ctx, item);
    const own = catalog.get(item.typeId);
    if (!type || type.outdoor || type.open || mountingOfItem(item) !== 'floor') return [];
    if (own && isSeat(own)) return [];
    return worldFootprints(ctx, item).map((polygon) => ({
      levelId: item.levelId,
      polygon,
      height: type.size.height,
      bottom: elevationOfItem(item),
    }));
  });
}

export interface AgentNav {
  nav: Nav;
  floorOf: ReadonlyMap<string, number>;
}

export function buildAgentNav(
  model: HomeModel,
  scene: HomeScene,
  ctx: EditorContext,
  items: readonly EditorItem[],
): AgentNav {
  const world = buildWalkWorld(model, scene, agentBlockers(ctx, items));
  return {
    nav: buildNav(world, AGENT),
    floorOf: new Map(scene.levels.map((level) => [level.id, level.elevation])),
  };
}

type Placed = Pick<ActivitySpot, 'levelId' | 'at'>;

export function spotNode({ nav, floorOf }: AgentNav, spot: Placed, reach = SPOT_REACH) {
  const onLevel = (index: number) => nav.nodes[index]?.levelId === spot.levelId;
  return nearestNode(nav, [spot.at.x, spot.at.z], floorOf.get(spot.levelId) ?? 0, reach, onLevel);
}

export interface AgentPath {
  hops: Hop[];
  points: { x: number; y: number; z: number; levelId: string | undefined }[];
  length: number;
  levels: string[];
}

export function pathBetween(agents: AgentNav, from: Placed, to: Placed): AgentPath | undefined {
  const [start, end] = [spotNode(agents, from), spotNode(agents, to)];
  if (start === undefined || end === undefined) return undefined;
  const found = findPath(agents.nav, start, end);
  if (!found) return undefined;
  const hops = straighten(agents.nav, found);
  const points = hops.flatMap(({ node }) => {
    const at = agents.nav.nodes[node];
    return at ? [{ x: at.x, y: at.y, z: at.z, levelId: at.levelId }] : [];
  });
  const length = points.reduce((sum, point, i) => {
    const before = points[i - 1];
    return before
      ? sum + Math.hypot(point.x - before.x, point.y - before.y, point.z - before.z)
      : sum;
  }, 0);
  const levels = [
    ...new Set(points.flatMap(({ levelId }) => (levelId === undefined ? [] : [levelId]))),
  ];
  return { hops, points, length, levels };
}

export function reachableFrom({ nav }: AgentNav, start: number): Set<number> {
  const reached = new Set([start]);
  for (const node of reached) for (const edge of nav.edgesOf(node)) reached.add(edge.to);
  return reached;
}
