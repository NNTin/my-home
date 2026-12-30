import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { propertyConfig } from '../../../../../packages/shared/test-fixtures/property';
import { DOORWAY, twoRooms } from '../../test/navWorld';
import { buildNav, nearestNode, type Nav } from './nav';
import { findPath, pathCost, straighten, type Hop } from './path';

const nav = buildNav(twoRooms());
const shut = buildNav(twoRooms(), { closed: [DOORWAY] });
const at = (n: Nav, x: number, z: number, y = 0) => {
  const found = nearestNode(n, [x, z], y, 0.3);
  if (found === undefined) throw new Error(`no node at ${x}, ${z}, ${y}`);
  return found;
};
const tableTop = (n: Nav) => at(n, 1.3, 1.3, 0.7);
const through = (hops: readonly Hop[], n: Nav) => hops.map(({ node }) => n.nodes[node]);

describe('a path through a home', () => {
  it('goes through the door from one room to the other', () => {
    const hops = findPath(nav, at(nav, 1, 0.5), at(nav, 7, 2.5));
    if (!hops) throw new Error('no path');
    const crossing = through(hops, nav).filter((node) => node && node.x > 3.9 && node.x < 4.1);
    expect(crossing.length).toBeGreaterThan(0);
    for (const node of crossing) expect(node?.z).toBeGreaterThan(1);
    for (const node of crossing) expect(node?.z).toBeLessThan(1.9);
    expect(hops.some((hop) => hop.jump)).toBe(false);
  });

  it('does not exist through a wall when the door is closed', () => {
    expect(findPath(shut, at(shut, 1, 0.5), at(shut, 7, 2.5))).toBeUndefined();
    expect(findPath(shut, at(shut, 1, 0.5), at(shut, 3, 2.5))).toBeDefined();
  });

  it('takes the stairs to the upper level, step by step', () => {
    const hops = findPath(nav, at(nav, 5, 0.7), at(nav, 7.5, 0.7, 1));
    if (!hops) throw new Error('no path');
    const heights = through(hops, nav).map((node) => node?.y ?? 0);
    expect(heights.at(-1)).toBe(1);
    expect([...new Set(heights.map((y) => y.toFixed(1)))]).toEqual([
      '0.0',
      '0.2',
      '0.4',
      '0.6',
      '0.8',
      '1.0',
    ]);
    expect(hops.some((hop) => hop.jump)).toBe(false);
  });

  it('jumps onto a table and down again, once each', () => {
    const up = findPath(nav, at(nav, 3, 2.5), tableTop(nav));
    const down = findPath(nav, tableTop(nav), at(nav, 3, 2.5));
    expect(up?.filter((hop) => hop.jump)).toHaveLength(1);
    expect(down?.filter((hop) => hop.jump)).toHaveLength(1);
    expect(up?.at(-1)?.node).toBe(tableTop(nav));
  });

  it('prefers the floor to a short cut over the table', () => {
    const hops = findPath(nav, at(nav, 0.5, 1.3), at(nav, 2.2, 1.3));
    expect(hops?.some((hop) => hop.jump)).toBe(false);
  });

  it('avoids a node that is taken, and fails when the goal is', () => {
    const [from, to] = [at(nav, 3, 1.45), at(nav, 5, 1.45)];
    const door = at(nav, 4, 1.45);
    const round = findPath(nav, from, to, (node) => node === door);
    expect(round?.some((hop) => hop.node === door)).toBe(false);
    expect(findPath(nav, from, to, (node) => node === to)).toBeUndefined();
  });

  it('is the place itself when the goal is where it starts', () => {
    const here = at(nav, 2, 2);
    expect(findPath(nav, here, here)).toEqual([{ node: here, jump: false }]);
  });

  it('straightens a walk across open floor into one leg, and keeps every jump', () => {
    const open = findPath(nav, at(nav, 0.5, 1.9), at(nav, 3.5, 2.8));
    if (!open) throw new Error('no path');
    expect(straighten(nav, open).length).toBeLessThanOrEqual(3);
    const up = findPath(nav, at(nav, 3, 2.5), tableTop(nav)) ?? [];
    expect(straighten(nav, up).filter((hop) => hop.jump)).toHaveLength(1);
    expect(straighten(nav, up).at(-1)).toEqual(up.at(-1));
  });
});

describe('any path', () => {
  const index = fc.nat({ max: nav.nodes.length - 1 });

  it('walks only along edges of the navigation, from its start to its goal', async () => {
    await fc.assert(
      fc.property(index, index, (from, to) => {
        const hops = findPath(nav, from, to);
        if (!hops) return;
        expect(hops[0]?.node).toBe(from);
        expect(hops.at(-1)?.node).toBe(to);
        expect(Number.isFinite(pathCost(nav, hops))).toBe(true);
      }),
      propertyConfig(),
    );
  });

  it('is never longer than the way through any third place', async () => {
    await fc.assert(
      fc.property(index, index, index, (from, via, to) => {
        const [direct, first, second] = [
          findPath(nav, from, to),
          findPath(nav, from, via),
          findPath(nav, via, to),
        ];
        if (!direct || !first || !second) return;
        expect(pathCost(nav, direct)).toBeLessThanOrEqual(
          pathCost(nav, first) + pathCost(nav, second) + 1e-6,
        );
      }),
      propertyConfig(),
    );
  });

  it('is a shortest one, on stairs and over jumps too: no search without an estimate finds a cheaper', async () => {
    const cheapest = (from: number, to: number) => {
      const cost = new Map<number, number>([[from, 0]]);
      const open = new Set<number>([from]);
      const done = new Set<number>();
      while (open.size) {
        let at = -1;
        for (const node of open)
          if (at < 0 || (cost.get(node) ?? 0) < (cost.get(at) ?? 0)) at = node;
        open.delete(at);
        done.add(at);
        if (at === to) return cost.get(at);
        for (const edge of nav.edgesOf(at)) {
          const reached = (cost.get(at) ?? 0) + edge.cost;
          if (done.has(edge.to) || reached >= (cost.get(edge.to) ?? Infinity)) continue;
          cost.set(edge.to, reached);
          open.add(edge.to);
        }
      }
      return undefined;
    };
    const high = nav.nodes.flatMap((node, i) => (node.y > 0 ? [i] : []));
    await fc.assert(
      fc.property(index, fc.constantFrom(...high), fc.boolean(), (low, up, climb) => {
        const [from, to] = climb ? [low, up] : [up, low];
        const hops = findPath(nav, from, to);
        const least = cheapest(from, to);
        expect(hops === undefined).toBe(least === undefined);
        if (hops && least !== undefined) expect(pathCost(nav, hops)).toBeCloseTo(least, 6);
      }),
      { ...propertyConfig(), numRuns: 25 },
    );
  });

  it('never passes a closed door: the two rooms stay apart', async () => {
    await fc.assert(
      fc.property(
        fc.nat({ max: shut.nodes.length - 1 }),
        fc.nat({ max: shut.nodes.length - 1 }),
        (from, to) => {
          const [a, b] = [shut.nodes[from], shut.nodes[to]];
          if (!a || !b || a.x < 4 === b.x < 4) return;
          expect(findPath(shut, from, to)).toBeUndefined();
        },
      ),
      propertyConfig(),
    );
  });

  it('keeps its ends and its jumps when straightened', async () => {
    await fc.assert(
      fc.property(index, index, (from, to) => {
        const hops = findPath(nav, from, to);
        if (!hops) return;
        const kept = straighten(nav, hops);
        expect(kept[0]).toEqual(hops[0]);
        expect(kept.at(-1)).toEqual(hops.at(-1));
        expect(kept.filter((hop) => hop.jump)).toEqual(hops.filter((hop) => hop.jump));
      }),
      propertyConfig(),
    );
  });
});
