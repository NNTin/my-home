import { describe, expect, it } from 'vitest';
import { box, CABINET, DOORWAY, SHELF, STOOL, TABLE, twoRooms } from '../../test/navWorld';
import { buildNav, CAT, edgeDistance, inside, nearestNode, type Nav } from './nav';

const nav = buildNav(twoRooms());
const node = (n: Nav, x: number, z: number, y = 0) => nearestNode(n, [x, z], y, 0.15);
const kindsOver = (n: Nav, polygon: readonly (readonly [number, number])[]) =>
  n.nodes.filter((at) => inside([at.x, at.z], polygon)).map((at) => `${at.kind}@${at.y}`);

describe('the navigation of a home', () => {
  it('has a node on the floor where a cat can stand, and none inside a wall or too near it', () => {
    expect(node(nav, 2, 2)).toBeDefined();
    expect(node(nav, 4, 0.5)).toBeUndefined();
    for (const at of nav.nodes.filter(({ kind, y }) => kind === 'floor' && y === 0))
      expect(edgeDistance([at.x, at.z], box(3.9, 0, 4.1, 1))).toBeGreaterThanOrEqual(CAT.radius);
  });

  it('leaves the doorway open, and shuts it when the door is closed', () => {
    expect(node(nav, 4, 1.45)).toBeDefined();
    expect(node(buildNav(twoRooms(), { closed: [DOORWAY] }), 4, 1.45)).toBeUndefined();
  });

  it('has no floor under furniture a cat does not fit under', () => {
    expect(kindsOver(nav, TABLE.polygon).filter((kind) => kind.startsWith('floor'))).toEqual([]);
  });

  it('lets a cat walk under what stands high enough', () => {
    const high = buildNav(twoRooms([{ polygon: box(5, 0.3, 5.8, 1), bottom: 0.5, top: 0.6 }]));
    expect(node(high, 5.4, 0.65)).toBeDefined();
  });

  it('makes the top of low furniture a place to stand, with a jump to and from the floor', () => {
    const tops = nav.nodes.flatMap((at, index) => (at.kind === 'top' ? [index] : []));
    expect(new Set(tops.map((index) => nav.nodes[index]?.y))).toEqual(new Set([TABLE.top]));
    const jumps = tops.flatMap((index) => nav.edgesOf(index).filter((edge) => edge.jump));
    expect(jumps.length).toBeGreaterThan(0);
    for (const index of tops)
      for (const edge of nav.edgesOf(index)) {
        if (!edge.jump) continue;
        const down = nav.nodes[edge.to];
        expect(down?.y).toBe(0);
        expect(nav.edgesOf(edge.to).some((back) => back.jump && back.to === index)).toBe(true);
        expect(edge.cost).toBeLessThan(nav.edgesOf(edge.to).find((b) => b.to === index)?.cost ?? 0);
      }
  });

  it('has no top on furniture that is too high, too small, or under something', () => {
    expect(kindsOver(nav, CABINET.polygon)).toEqual([]);
    expect(kindsOver(nav, SHELF.polygon)).toEqual([]);
    expect(kindsOver(nav, STOOL.polygon)).toEqual([]);
    const covered = buildNav(twoRooms([{ polygon: box(0.9, 0.9, 1.7, 1.7), bottom: 0.9, top: 1 }]));
    expect(kindsOver(covered, TABLE.polygon).filter((kind) => kind === 'top@0.7')).toEqual([]);
  });

  it('joins the steps of a stair to the floors at both ends, and nothing else across levels', () => {
    const stair = nav.nodes.filter(({ kind }) => kind === 'stair');
    expect([...new Set(stair.map(({ y }) => y.toFixed(1)))].sort()).toEqual([
      '0.2',
      '0.4',
      '0.6',
      '0.8',
    ]);
    const upper = node(nav, 7.5, 0.7, 1);
    expect(nav.nodes[upper ?? -1]).toMatchObject({ y: 1, levelId: 'high' });
    for (const index of nav.nodes.keys())
      for (const edge of nav.edgesOf(index)) {
        if (edge.jump) continue;
        const rise = Math.abs((nav.nodes[index]?.y ?? 0) - (nav.nodes[edge.to]?.y ?? 0));
        expect(rise).toBeLessThanOrEqual(CAT.step);
      }
  });

  it('never cuts a corner between two free cells', () => {
    for (const index of nav.nodes.keys()) {
      const from = nav.nodes[index];
      for (const edge of nav.edgesOf(index)) {
        const to = nav.nodes[edge.to];
        if (!from || !to || edge.jump || from.column === to.column || from.row === to.row) continue;
        const sides = [nav.at(to.column, from.row), nav.at(from.column, to.row)];
        expect(sides.every((side) => side.length > 0)).toBe(true);
      }
    }
  });
});
