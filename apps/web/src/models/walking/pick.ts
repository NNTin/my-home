import { nearestNode, type Nav } from './nav';

export interface Ray {
  origin: readonly [number, number, number];
  direction: readonly [number, number, number];
}

const SAME = 0.02;
const NEAR_FLOOR = 0.4;

export function pickNode(
  nav: Nav,
  { origin, direction }: Ray,
  shown: (levelId: string | undefined) => boolean = () => true,
): number | undefined {
  if (Math.abs(direction[1]) < 1e-6) return undefined;
  const heights = [...new Set(nav.nodes.map((node) => Math.round(node.y * 1000) / 1000))];
  let best: { node: number; along: number } | undefined;
  for (const height of heights) {
    const along = (height - origin[1]) / direction[1];
    if (along <= 0 || (best && along >= best.along)) continue;
    const [x, z] = [origin[0] + direction[0] * along, origin[2] + direction[2] * along];
    const { cell } = nav.options;
    const here = nav
      .at(Math.floor(x / cell), Math.floor(z / cell))
      .find((index) => Math.abs((nav.nodes[index]?.y ?? Infinity) - height) < SAME);
    const node =
      here ??
      nearestNode(nav, [x, z], height, NEAR_FLOOR, (index) => {
        const candidate = nav.nodes[index];
        return candidate?.kind !== 'top' && Math.abs((candidate?.y ?? Infinity) - height) < SAME;
      });
    if (node !== undefined && shown(nav.nodes[node]?.levelId)) best = { node, along };
  }
  return best?.node;
}
