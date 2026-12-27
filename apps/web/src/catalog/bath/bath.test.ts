import {
  catalog,
  effectiveParams,
  footprintOf,
  furnitureSize,
  pointInPolygon,
} from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { boundsOf } from '../../piece-page/Inspector';
import { BUDGETS } from '../../quality/perfReport';
import { partBatches } from '../../scene/PartsMesh';
import { pieces } from '../registry';

function draw(id: string, overrides: Record<string, unknown> = {}) {
  const type = catalog.get(id)!;
  const { values } = effectiveParams(type, overrides);
  const size = furnitureSize(values);
  const ctx = { width: size.width, height: size.height, wallDepth: size.depth };
  const piece = pieces.get(id)!;
  return { parts: piece.parts(values, ctx), size, values, ctx, piece };
}

function the<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('the part is missing');
  return value;
}

const each = (parts: Parameters<typeof boundsOf>[0]) => parts.map((p) => boundsOf([p]));

const CASES: [string, Record<string, unknown>, number][] = [
  ['bath.corner-tub', {}, 2],
  ['bath.corner-tub', { width: 1.2, depth: 1.7, height: 0.45, corner: 'right' }, 2],
  ['bath.corner-tub', { width: 1.7, depth: 1.2, height: 0.7 }, 2],
  ['bath.corner-tub', { mixer: 'back', height: 0.62 }, 2],
  ['bath.corner-tub', { mixer: 'side', corner: 'right', mixerFrom: 0.3, depth: 1.2 }, 2],
  ['bath.shower', {}, 2],
  ['bath.shower', { width: 0.7, depth: 1.8, height: 1.8, corner: 'right' }, 2],
  ['bath.shower', { width: 1.8, depth: 0.7, height: 2.2 }, 2],
  ['bath.shower', { step: 0.18, entry: 'corner', width: 0.98, depth: 1.25 }, 2],
  ['bath.shower', { step: 0.3, entry: 'corner', width: 0.7, depth: 0.7, height: 1.8 }, 2],
  ['bath.shower', { step: 0.004, corner: 'right' }, 2],
  [
    'bath.shower',
    { step: 0.18, entry: 'corner', drain: 'side', mixer: 'side', mixerHeight: 1.25 },
    2,
  ],
  [
    'bath.shower',
    { drain: 'side', mixer: 'side', corner: 'right', mixerHeight: 1.5, height: 1.8 },
    2,
  ],
  ['bath.toilet', {}, 2],
  ['bath.toilet', { depth: 0.48 }, 2],
  ['bath.toilet', { depth: 0.6 }, 2],
  ['bath.vanity', {}, 2],
  ['bath.vanity', { width: 0.4, depth: 0.35, height: 0.35, drawers: 3 }, 2],
  ['bath.vanity', { width: 1.4, depth: 0.55, height: 0.7, drawers: 1 }, 2],
  ['bath.ledge', {}, 1],
  ['bath.ledge', { width: 0.3, depth: 0.08, height: 0.2 }, 1],
  ['bath.ledge', { width: 4, depth: 0.6, height: 2.6, ends: 'both' }, 1],
  ['bath.ledge', { width: 0.9, depth: 0.22, height: 2.35, ends: 'right' }, 1],
  ['bath.ledge', { tiles: 'joints' }, 2],
  ['bath.ledge', { tiles: 'joints', ends: 'left', height: 2.03, width: 0.71, holder: 'left' }, 3],
  ['bath.ledge', { holder: 'right', holderFrom: 2, width: 0.3, height: 0.2 }, 1],
  ['bath.corner-panel', {}, 1],
  ['bath.corner-panel', { tiles: 'joints', corner: 'right' }, 1],
  ['bath.corner-panel', { width: 0.1, depth: 1, height: 0.2, corner: 'right' }, 1],
  ['bath.trolley', {}, 2],
  ['bath.trolley', { width: 0.3, depth: 0.2, height: 0.5, shelves: 4 }, 2],
  ['bath.trolley', { width: 0.8, depth: 0.5, height: 1, shelves: 2 }, 2],
  ['bath.mirror-cabinet', {}, 2],
  ['bath.mirror-cabinet', { width: 0.4, height: 0.4, depth: 0.1, doors: 3 }, 2],
  ['bath.mirror-cabinet', { width: 1.2, height: 0.9, depth: 0.22, doors: 1 }, 2],
  ['bath.fitting', {}, 1],
  ['bath.fitting', { kind: 'hook', width: 0.03, height: 0.2, depth: 0.1 }, 1],
  ['bath.shower', { rail: 'side', railFrom: 0.6, width: 0.7, mixer: 'side', drain: 'side' }, 2],
  ['bath.laundry-hamper', {}, 1],
  ['bath.laundry-hamper', { width: 0.25, depth: 0.24, height: 0.35 }, 1],
  ['appliance.washing-machine', {}, 2],
  ['appliance.washing-machine', { width: 0.55, height: 0.8, depth: 0.45 }, 2],
  ['appliance.washing-machine', { width: 0.7, height: 1.8, depth: 0.7 }, 2],
];

describe('the bath room pieces', () => {
  it.each(CASES)(
    '%s %j names a finish on every part and is %i mesh(es), within a piece’s triangles',
    (id, overrides, meshCount) => {
      const { parts } = draw(id, overrides);
      expect(parts.filter((p) => !p.material?.finish)).toEqual([]);
      const meshes = partBatches(parts);
      expect(meshes).toHaveLength(meshCount);
      expect(meshes.reduce((n, m) => n + m.triangles, 0)).toBeLessThanOrEqual(
        BUDGETS.trianglesPerPiece,
      );
      for (const part of parts)
        for (const n of [...part.center, ...part.size]) {
          expect(Number.isFinite(n)).toBe(true);
        }
      for (const part of parts) for (const n of part.size) expect(n).toBeGreaterThan(0);
    },
  );

  it.each(CASES)('%s %j stays inside its footprint, on its bottom', (id, overrides) => {
    const { parts, size } = draw(id, overrides);
    const { min, max } = boundsOf(parts);
    expect(min[1]).toBeGreaterThanOrEqual(-1e-6);
    const off = id === 'bath.shower' ? 0.052 : 0;
    expect(min[0]).toBeGreaterThanOrEqual(-size.width / 2 - off - 1e-6);
    expect(max[0]).toBeLessThanOrEqual(size.width / 2 + off + 1e-6);
    expect(min[2]).toBeGreaterThanOrEqual(-size.depth / 2 - 1e-6);
    const front = (catalog.get(id)?.allowance?.front ?? 0) * Number(overrides.holder !== undefined);
    expect(max[2]).toBeLessThanOrEqual(size.depth / 2 + Math.max(off, 0.015, front) + 1e-6);
  });

  it.each(['bath.corner-tub', 'bath.ledge', 'appliance.washing-machine'])(
    '%s is as high as its height says, and reaches its footprint’s back',
    (id) => {
      const { parts, size } = draw(id);
      const { min, max } = boundsOf(parts);
      expect(max[1]).toBeCloseTo(size.height, 2);
      expect(min[2]).toBeCloseTo(-size.depth / 2, 2);
    },
  );

  it.each(['left', 'right'])(
    'the tiled corner on the %s fills its footprint, a triangle, from the floor to its height',
    (corner) => {
      const { parts, size, values } = draw('bath.corner-panel', {
        corner,
        width: 0.27,
        depth: 0.3,
      });
      const footprint = footprintOf(the(catalog.get('bath.corner-panel')), values);
      const [panel] = parts;
      if (parts.length !== 1 || panel?.shape !== 'extrude') throw new Error('one extruded part');
      const drawn = panel.profile.map(([x, z]): [number, number] => [
        panel.center[0] + x,
        panel.center[2] + z,
      ]);
      expect(drawn).toHaveLength(3);
      for (const [x, z] of footprint)
        expect(Math.min(...drawn.map(([a, b]) => Math.hypot(a - x, b - z)))).toBeLessThan(1e-9);
      const side = corner === 'right' ? 1 : -1;
      expect(pointInPolygon([side * 0.13, -0.14], footprint)).toBe(true);
      expect(pointInPolygon([side * -0.05, 0.05], footprint)).toBe(false);
      const { min, max } = boundsOf(parts);
      expect([min[1], max[1]]).toEqual([0, size.height]);
    },
  );

  it('the ledge clads the ends it is told to in the tile of the top, and the body fills the rest', () => {
    const cases: Record<string, number[]> = { none: [], left: [-1], right: [1], both: [-1, 1] };
    for (const [ends, sides] of Object.entries(cases)) {
      const { parts, size, values } = draw('bath.ledge', { ends, height: 2.35, width: 0.9 });
      const [body, top, ...clad] = parts;
      if (!body || !top) throw new Error('the ledge has a body and a top');
      const t = Number(values.top);
      expect(clad.map((part) => part.color)).toEqual(sides.map(() => top.color));
      expect(body.color).not.toBe(top.color);
      clad.forEach((part, i) => {
        const side = sides[i] ?? 0;
        const end = boundsOf([part]);
        expect(side * (side < 0 ? end.min[0] : end.max[0])).toBeCloseTo(size.width / 2);
        expect(end.max[0] - end.min[0]).toBeCloseTo(t);
        expect(end.min[1]).toBeCloseTo(0);
        expect(end.max[1]).toBeCloseTo(size.height - t);
        expect(end.min[2]).toBeCloseTo(-size.depth / 2);
        expect(end.max[2]).toBeCloseTo(size.depth / 2);
      });
      const b = boundsOf([body]);
      expect(b.min[0]).toBeCloseTo(-size.width / 2 + (sides.includes(-1) ? t : 0));
      expect(b.max[0]).toBeCloseTo(size.width / 2 - (sides.includes(1) ? t : 0));
    }
  });

  it('a ledge with joints lays 20 x 50 cm tiles on its front from the floor and its left end, and the dark 60 cm tile on its top and ends', () => {
    const plain = draw('bath.ledge', { ends: 'both' }).parts;
    expect(plain.every((p) => p.material?.finish === 'plastic.matt' && !p.uv)).toBe(true);
    const { parts, size } = draw('bath.ledge', { tiles: 'joints', ends: 'both' });
    const [body, top, ...ends] = parts;
    expect(body?.material?.finish).toBe('tile.light-20x50');
    expect(body?.uv).toEqual({ origin: [-size.width / 2, 0, 0], u: [1, 0, 0], v: [0, 1, 0] });
    expect(top?.material?.finish).toBe('tile.light-60');
    expect(ends.map((p) => p.material?.finish)).toEqual(['tile.light-60', 'tile.light-60']);
    for (const end of ends) expect(end.uv).toMatchObject({ u: [0, 0, 1], v: [0, 1, 0] });
  });

  it('the toilet-roll holder hangs on the front, its mount where it is told, the roll under its arm towards the middle', () => {
    for (const [holder, side] of [
      ['left', -1],
      ['right', 1],
    ] as const) {
      const { parts, size } = draw('bath.ledge', {
        holder,
        holderFrom: 0.05,
        holderHeight: 1,
        height: 2.03,
        width: 0.71,
      });
      const [plate, , , , roll] = each(parts.slice(-5));
      if (!plate || !roll) throw new Error('the holder has a plate and a roll');
      expect((plate.min[0] + plate.max[0]) / 2).toBeCloseTo(side * (size.width / 2 - 0.05));
      expect((plate.min[1] + plate.max[1]) / 2).toBeCloseTo(1);
      expect(plate.min[2]).toBeCloseTo(size.depth / 2);
      expect((roll.min[1] + roll.max[1]) / 2).toBeCloseTo(0.88);
      expect(
        side * ((roll.min[0] + roll.max[0]) / 2 - (plate.min[0] + plate.max[0]) / 2),
      ).toBeCloseTo(-0.08);
      expect(roll.max[2]).toBeLessThanOrEqual(size.depth / 2 + 0.13);
    }
    expect(draw('bath.ledge', { holder: 'left', height: 0.2 }).parts).toHaveLength(2);
  });

  it('a tiled corner with joints counts its 60 cm tiles from the floor along its face', () => {
    for (const corner of ['left', 'right']) {
      const { parts, size } = draw('bath.corner-panel', { tiles: 'joints', corner });
      const [panel] = parts;
      expect(panel?.material?.finish).toBe('tile.light-60');
      const uv = the(panel?.uv);
      const side = corner === 'right' ? 1 : -1;
      expect(uv.origin).toEqual([(-side * size.width) / 2, 0, -size.depth / 2]);
      const reach = Math.hypot(size.width, size.depth);
      const end = uv.origin.map((o, i) => o + (uv.u[i] ?? 0) * reach);
      expect(end[0]).toBeCloseTo((side * size.width) / 2);
      expect(end[2]).toBeCloseTo(size.depth / 2);
      expect(uv.v).toEqual([0, 1, 0]);
    }
  });

  it('a wall fitting is a round cover, or a hook whose peg stands out of its rose and turns up at the tip', () => {
    const round = draw('bath.fitting');
    expect(round.parts).toHaveLength(1);
    const cover = the(each(round.parts)[0]);
    expect(cover.max[0] - cover.min[0]).toBeCloseTo(0.08);
    expect(cover.max[2] - cover.min[2]).toBeCloseTo(round.size.depth);
    const hook = draw('bath.fitting', { kind: 'hook', depth: 0.05 });
    const [rose, peg, tip] = each(hook.parts);
    if (!rose || !peg || !tip) throw new Error('a hook has a rose, a peg and a tip');
    expect(rose.min[2]).toBeCloseTo(-hook.size.depth / 2);
    expect(peg.max[2]).toBeCloseTo(hook.size.depth / 2);
    expect(tip.min[1]).toBeGreaterThan(peg.min[1]);
    expect(tip.max[2]).toBeLessThanOrEqual(hook.size.depth / 2 + 1e-9);
  });

  it('the shower’s riser stands near the side wall, carries a slider and no arm or head', () => {
    const middle = draw('bath.shower', { step: 0.18 });
    const { parts, size } = draw('bath.shower', { step: 0.18, rail: 'side', railFrom: 0.25 });
    expect(parts.length).toBe(middle.parts.length - 1);
    const [rail, , slider] = each(parts.slice(1, 4));
    if (!rail || !slider) throw new Error('the riser has a rail and a slider');
    const sideWall = size.width / 2;
    expect((rail.min[0] + rail.max[0]) / 2).toBeCloseTo(-sideWall + 0.25);
    expect((slider.min[0] + slider.max[0]) / 2).toBeCloseTo(-sideWall + 0.25);
    expect(slider.min[1]).toBeGreaterThan(rail.min[1]);
    expect(slider.max[1]).toBeLessThan(rail.max[1]);
    const right = draw('bath.shower', { rail: 'side', railFrom: 0.25, corner: 'right' });
    const riser = the(each(right.parts.slice(1, 2))[0]);
    expect((riser.min[0] + riser.max[0]) / 2).toBeCloseTo(right.size.width / 2 - 0.25);
  });

  it('the tub fills its corner: the rim along both walls, the front a quarter round, the apron under the lip', () => {
    for (const corner of ['left', 'right'] as const) {
      const { parts, size } = draw('bath.corner-tub', { corner });
      const wall = corner === 'left' ? -1 : 1;
      const [floor, walls, front, apron] = parts.map((p) => boundsOf([p]));
      expect(walls!.min[2]).toBeCloseTo(-size.depth / 2);
      expect(wall * (wall < 0 ? walls!.min[0] : walls!.max[0])).toBeCloseTo(size.width / 2);
      for (const [round, inside] of [
        [front!, 0.02],
        [apron!, 0],
      ] as const) {
        expect(round.max[2]).toBeCloseTo(size.depth / 2 - inside, 2);
        expect(-wall * (wall < 0 ? round.max[0] : round.min[0])).toBeCloseTo(
          size.width / 2 - inside,
          2,
        );
        expect(round.min[2]).toBeCloseTo(-size.depth / 2, 2);
      }
      for (const part of [walls!, front!, apron!]) expect(part.min[1]).toBeCloseTo(0);
      expect(apron!.max[1]).toBeCloseTo(size.height - 0.03);
      expect(walls!.max[1]).toBeCloseTo(size.height);
      expect(floor!.max[1]).toBeCloseTo(size.height - 0.42);
      const far = parts.flatMap((p) => {
        const b = boundsOf([p]);
        return -wall * (wall < 0 ? b.max[0] : b.min[0]) > size.width / 2 - 0.05 &&
          b.max[2] > size.depth / 2 - 0.05
          ? [p]
          : [];
      });
      expect(far.every((p) => p.shape === 'extrude')).toBe(true);
    }
  });

  it.each(['left', 'right'])(
    'the tub in a corner on the %s is drawn on its footprint, a quarter round',
    (corner) => {
      const { parts, values } = draw('bath.corner-tub', { corner, width: 1.6, depth: 1.2 });
      const footprint = footprintOf(the(catalog.get('bath.corner-tub')), values);
      const rim = parts.flatMap((part) =>
        part.shape === 'extrude'
          ? part.profile.map(([x, z]): [number, number] => [part.center[0] + x, part.center[2] + z])
          : [],
      );
      expect(rim.length).toBeGreaterThan(50);
      for (const point of rim) expect(pointInPolygon(point, footprint, 0.005)).toBe(true);
      for (const [x, z] of footprint)
        expect(Math.min(...rim.map(([a, b]) => Math.hypot(a - x, b - z)))).toBeLessThan(0.02);
    },
  );

  it('the tub’s mixer hangs on the wall it is told to, over the rim, its hand shower on it and the holder towards the corner', () => {
    expect(draw('bath.corner-tub').parts).toHaveLength(4);
    for (const corner of ['left', 'right'] as const)
      for (const on of ['back', 'side'] as const) {
        const { parts, size } = draw('bath.corner-tub', { corner, mixer: on, mixerFrom: 0.9 });
        const wall = corner === 'left' ? -1 : 1;
        const fittings = each(parts.slice(4));
        expect(fittings).toHaveLength(6);
        const [neck, body, spout] = [the(fittings[0]), the(fittings[1]), the(fittings[2])];
        const [hand, head, holder] = [the(fittings[3]), the(fittings[4]), the(fittings[5])];
        const fromCorner = (b: ReturnType<typeof boundsOf>): [number, number] =>
          on === 'back'
            ? wall > 0
              ? [size.width / 2 - b.max[0], size.width / 2 - b.min[0]]
              : [b.min[0] + size.width / 2, b.max[0] + size.width / 2]
            : [b.min[2] + size.depth / 2, b.max[2] + size.depth / 2];
        const fromWall = (b: ReturnType<typeof boundsOf>): [number, number] =>
          on === 'back'
            ? [b.min[2] + size.depth / 2, b.max[2] + size.depth / 2]
            : wall > 0
              ? [size.width / 2 - b.max[0], size.width / 2 - b.min[0]]
              : [b.min[0] + size.width / 2, b.max[0] + size.width / 2];
        expect(fromWall(neck)[0]).toBeCloseTo(0);
        expect(fromWall(holder)[0]).toBeCloseTo(0);
        expect((fromCorner(body)[0] + fromCorner(body)[1]) / 2).toBeCloseTo(0.9);
        expect((body.min[1] + body.max[1]) / 2).toBeCloseTo(size.height + 0.17);
        expect(fromWall(body)[0]).toBeLessThan(fromWall(neck)[1]);
        expect(fromWall(spout)[0]).toBeCloseTo(fromWall(body)[1]);
        expect(hand.min[1]).toBeCloseTo(body.max[1]);
        expect(fromCorner(head)[1]).toBeGreaterThan(fromCorner(hand)[0]);
        expect((fromCorner(holder)[0] + fromCorner(holder)[1]) / 2).toBeCloseTo(0.4);
        const all = boundsOf(parts);
        expect(all.max[1]).toBeLessThanOrEqual(size.height + 0.22);
        expect(all.max[1]).toBeGreaterThan(size.height + 0.2);
      }
    const near = draw('bath.corner-tub', { mixer: 'back', mixerFrom: 0.3 });
    expect(near.parts).toHaveLength(9);
    const far = draw('bath.corner-tub', { mixer: 'back', mixerFrom: 1.5, width: 1.2 });
    const body = boundsOf([the(far.parts[5])]);
    expect(body.min[0]).toBeGreaterThanOrEqual(-far.size.width / 2);
    expect(body.max[0]).toBeLessThanOrEqual(far.size.width / 2);
  });

  it('the shower’s drain is a channel along the back wall, or along the side wall from the back to the glass', () => {
    for (const corner of ['left', 'right'] as const)
      for (const step of [0, 0.18]) {
        const open = corner === 'left' ? 1 : -1;
        const back = draw('bath.shower', { corner, step });
        const along = boundsOf([the(back.parts[0])]);
        expect(along.max[0] - along.min[0]).toBeCloseTo(back.size.width * 0.7);
        expect(along.min[2]).toBeCloseTo(-back.size.depth / 2 + 0.035);
        const { parts, size } = draw('bath.shower', { corner, step, drain: 'side', depth: 1.27 });
        const channel = boundsOf([the(parts[0])]);
        expect(channel.min[1]).toBeCloseTo(step);
        expect(channel.max[0] - channel.min[0]).toBeCloseTo(0.07);
        expect(
          open > 0 ? channel.min[0] + size.width / 2 : size.width / 2 - channel.max[0],
        ).toBeCloseTo(0.035);
        expect(channel.min[2]).toBeCloseTo(-size.depth / 2 + 0.02);
        const glass = boundsOf(parts.filter((p) => p.role === 'glass'));
        expect(channel.max[2]).toBeLessThan(glass.max[2] - 0.1);
        expect(channel.max[2] - channel.min[2]).toBeGreaterThan(
          0.8 * (glass.max[2] + size.depth / 2),
        );
      }
  });

  it('the shower’s thermostat hangs on the side wall with the hand shower and its hose, and the rail loses its hand shower', () => {
    for (const corner of ['left', 'right'] as const)
      for (const [step, mixerHeight, height] of [
        [0.18, 1.25, 2],
        [0, 1.1, 2],
        [0.3, 1.5, 1.8],
      ] as const) {
        const overrides = { corner, step, height };
        const plain = draw('bath.shower', overrides);
        const { parts, size } = draw('bath.shower', { ...overrides, mixer: 'side', mixerHeight });
        expect(parts).toHaveLength(plain.parts.length + 3);
        const open = corner === 'left' ? 1 : -1;
        const fromWall = (b: ReturnType<typeof boundsOf>) =>
          open > 0 ? b.min[0] + size.width / 2 : size.width / 2 - b.max[0];
        const hung = each(parts.slice(6, 10));
        const [plate, valve] = [the(hung[0]), the(hung[1])];
        const [hand, hose] = [the(hung[2]), the(hung[3])];
        expect(fromWall(plate)).toBeCloseTo(0);
        expect((plate.min[1] + plate.max[1]) / 2).toBeCloseTo(
          Math.min(step + mixerHeight, height - 0.1),
        );
        expect((plate.min[2] + plate.max[2]) / 2).toBeCloseTo(0);
        expect(valve.max[1]).toBeCloseTo(plate.min[1]);
        for (const under of [hand, hose]) {
          expect(under.max[1]).toBeCloseTo(valve.min[1]);
          expect(under.min[1]).toBeGreaterThan(step);
          expect(under.min[2]).toBeGreaterThanOrEqual(plate.min[2]);
          expect(under.max[2]).toBeLessThanOrEqual(plate.max[2]);
        }
        expect(boundsOf(parts).max[1]).toBeCloseTo(size.height);
        const onRail = (list: typeof parts) =>
          list.filter((p) => p.size[0] === 0.045 && p.size[1] === 0.28);
        expect(onRail(plain.parts)).toHaveLength(1);
        expect(onRail(parts)).toEqual([]);
      }
  });

  it('the shower’s glass is on the front and on the side away from the wall, between profiles', () => {
    for (const corner of ['left', 'right'] as const) {
      const { parts, size } = draw('bath.shower', { corner });
      const open = corner === 'left' ? 1 : -1;
      const panes = parts.filter((p) => p.role === 'glass');
      expect(panes).toHaveLength(2);
      expect(panes.every((p) => p.material?.transparent)).toBe(true);
      expect(parts.slice(-2)).toEqual(panes);
      const [front, side] = panes;
      expect(front!.center[2]).toBeCloseTo(size.depth / 2 - 0.015);
      expect(open * side!.center[0]).toBeCloseTo(size.width / 2 - 0.015);
      const posts = parts.filter((p) => p.role === 'frame' && p.size[1] === size.height);
      expect(posts).toHaveLength(3);
      expect(front!.size[0]).toBeCloseTo(size.width - 0.06);
      expect(side!.size[2]).toBeCloseTo(size.depth - 0.06);
      const handle = boundsOf(parts.filter((p) => p.role === 'frame' && p.size[2] === 0.014));
      expect(open > 0 ? handle.min[0] : -handle.max[0]).toBeCloseTo(size.width / 2 - 0.011);
      expect(Math.abs(open > 0 ? handle.max[0] : handle.min[0])).toBeCloseTo(
        size.width / 2 + 0.037,
      );
      expect(parts.filter((p) => p.role === 'body')).toEqual([]);
    }
  });

  it('the shower’s rail, arm and head hang together at the back wall, under the top of the glass', () => {
    for (const overrides of [{}, { step: 0.18 }, { step: 0.3, height: 1.8 }]) {
      const { parts, size, values } = draw('bath.shower', overrides);
      const fittings = each(parts.slice(1, 5));
      const [rail, arm, head] = [the(fittings[0]), the(fittings[2]), the(fittings[3])];
      expect(rail.min[2]).toBeGreaterThanOrEqual(-size.depth / 2);
      expect(arm.min[2]).toBeLessThanOrEqual(rail.max[2]);
      expect(arm.max[1]).toBeCloseTo(rail.max[1]);
      expect(head.max[1]).toBeGreaterThanOrEqual(arm.min[1] - 1e-6);
      expect(head.min[2]).toBeLessThanOrEqual(arm.max[2]);
      expect(rail.max[1]).toBeCloseTo(size.height - 0.05);
      expect(rail.min[1]).toBeCloseTo(Number(values.step) + 1);
      expect(boundsOf(parts).max[1]).toBeCloseTo(size.height);
    }
  });

  it('a shower on a step stands on tile to its edges, a metal trim on the two open edges, the glass a border in', () => {
    for (const corner of ['left', 'right'] as const) {
      const step = 0.18;
      const { parts, size } = draw('bath.shower', { corner, step });
      const open = corner === 'left' ? 1 : -1;
      const tiles = boundsOf(parts.filter((p) => p.role === 'body'));
      expect(tiles.min).toEqual([-size.width / 2, 0, -size.depth / 2]);
      expect(tiles.max[1]).toBeCloseTo(step);
      const trims = parts.filter((p) => p.role === 'detail' && p.shape === 'box');
      expect(trims).toHaveLength(2);
      const [front, side] = [the(each(trims)[0]), the(each(trims)[1])];
      for (const trim of [front, side]) expect(trim.max[1]).toBeCloseTo(step);
      expect(front.max[2]).toBeCloseTo(size.depth / 2);
      expect(front.max[0] - front.min[0]).toBeCloseTo(size.width);
      expect(open > 0 ? side.max[0] : -side.min[0]).toBeCloseTo(size.width / 2);
      expect(side.min[2]).toBeCloseTo(-size.depth / 2);
      const all = boundsOf(parts.filter((p) => p.role === 'body' || p.role === 'detail'));
      expect(open > 0 ? all.max[0] : -all.min[0]).toBeCloseTo(size.width / 2);
      const panes = parts.filter((p) => p.role === 'glass');
      const glass = boundsOf(panes);
      expect(glass.min[1]).toBeCloseTo(step);
      expect(glass.max[1]).toBeCloseTo(size.height);
      expect(glass.max[2]).toBeCloseTo(size.depth / 2 - 0.08 - 0.011);
      expect(open > 0 ? glass.max[0] : -glass.min[0]).toBeCloseTo(size.width / 2 - 0.08 - 0.011);
      expect(boundsOf([the(parts[0])]).min[1]).toBeCloseTo(step);
    }
  });

  it('a corner entry is a fixed pane and a door on each open side, the doors meeting at the free corner', () => {
    for (const corner of ['left', 'right'] as const) {
      for (const [width, depth, step] of [
        [0.98, 1.25, 0.18],
        [0.9, 0.9, 0],
        [0.7, 1.8, 0.3],
      ] as const) {
        const { parts, size } = draw('bath.shower', {
          corner,
          entry: 'corner',
          width,
          depth,
          step,
        });
        const open = corner === 'left' ? 1 : -1;
        const border = step > 0 ? 0.08 : 0;
        const panes = parts.filter((p) => p.role === 'glass');
        expect(panes).toHaveLength(4);
        expect(parts.slice(-4)).toEqual(panes);
        const sheets = each(panes);
        const [frontFixed, frontDoor] = [the(sheets[0]), the(sheets[1])];
        const [sideFixed, sideDoor] = [the(sheets[2]), the(sheets[3])];
        const x = (b: ReturnType<typeof boundsOf>, far: boolean) =>
          open > 0 === far ? open * b.max[0] : open * b.min[0];
        expect(x(frontFixed, false)).toBeCloseTo(-size.width / 2 + 0.03);
        expect(x(frontDoor, true)).toBeCloseTo(size.width / 2 - border - 0.011);
        expect(sideFixed.min[2]).toBeCloseTo(-size.depth / 2 + 0.03);
        expect(sideDoor.max[2]).toBeCloseTo(size.depth / 2 - border - 0.019);
        expect(x(sideDoor, true)).toBeCloseTo(x(frontDoor, true));
        expect(frontDoor.max[2]).toBeCloseTo(sideDoor.max[2] + 0.008);
        for (const [door, fixed, run, axis] of [
          [frontDoor, frontFixed, width - border, 0],
          [sideDoor, sideFixed, depth - border, 2],
        ] as const) {
          const leaf = door.max[axis] - door.min[axis];
          expect(leaf).toBeGreaterThan(Math.min(0.5, 0.6 * run) - 0.035);
          expect(leaf).toBeLessThanOrEqual(0.5);
          expect(fixed.max[axis] - fixed.min[axis]).toBeGreaterThan(0.15);
        }
        const posts = parts.filter(
          (p) => p.role === 'frame' && Math.abs(p.size[1] - (size.height - step)) < 1e-9,
        );
        expect(posts).toHaveLength(4);
        const corners = posts.filter(
          (p) =>
            open * p.center[0] > size.width / 2 - border - 0.03 &&
            p.center[2] > size.depth / 2 - border - 0.03,
        );
        expect(corners).toEqual([]);
        const bars = parts.filter((p) => p.role === 'frame' && p.size[1] === 0.26);
        expect(bars).toHaveLength(2);
        const [frontBar, sideBar] = [the(each(bars)[0]), the(each(bars)[1])];
        expect(frontBar.max[2]).toBeCloseTo(size.depth / 2 - border + 0.037);
        expect(x(sideBar, true)).toBeCloseTo(size.width / 2 - border + 0.037);
        for (const bar of [frontBar, sideBar]) {
          expect((bar.min[1] + bar.max[1]) / 2).toBeCloseTo(step + 1.05);
        }
        const braces = parts.filter((p) => p.role === 'frame' && p.rotationY % Math.PI !== 0);
        expect(braces).toHaveLength(2);
        const fixedPanes = [frontFixed, sideFixed];
        braces.forEach((brace, i) => {
          const reach = brace.size[0] / 2;
          const ends = [-1, 1].map((end) => [
            brace.center[0] + end * reach * Math.cos(brace.rotationY),
            brace.center[2] - end * reach * Math.sin(brace.rotationY),
          ]);
          const [onGlass, atWall] = [the(ends[0]), the(ends[1])];
          const fixed = the(fixedPanes[i]);
          const [gx, gz, wx, wz] = [
            the(onGlass[0]),
            the(onGlass[1]),
            the(atWall[0]),
            the(atWall[1]),
          ];
          expect(gx).toBeGreaterThan(fixed.min[0] - 0.005);
          expect(gx).toBeLessThan(fixed.max[0] + 0.005);
          expect(gz).toBeGreaterThan(fixed.min[2] - 0.005);
          expect(gz).toBeLessThan(fixed.max[2] + 0.005);
          const toWall = i === 0 ? size.width / 2 + (open > 0 ? wx : -wx) : wz + size.depth / 2;
          expect(toWall).toBeCloseTo(0.014);
          const inside =
            i === 0 ? size.depth / 2 - border - wz : size.width / 2 - border - open * wx;
          expect(inside).toBeGreaterThan(0.15);
        });
        for (const brace of braces) {
          const b = boundsOf([brace]);
          expect(b.max[1]).toBeLessThanOrEqual(size.height);
          expect(b.min[1]).toBeGreaterThan(size.height - 0.05);
          expect(b.min[0]).toBeGreaterThanOrEqual(-size.width / 2);
          expect(b.max[0]).toBeLessThanOrEqual(size.width / 2);
          expect(b.min[2]).toBeGreaterThanOrEqual(-size.depth / 2);
        }
      }
    }
  });

  it('the toilet’s seat lies on its bowl and its flush plate is on the wall above', () => {
    for (const depth of [0.48, 0.54, 0.6]) {
      const { parts, size } = draw('bath.toilet', { depth });
      const [bowl, seat, plate] = parts.map((p) => boundsOf([p]));
      expect(seat!.min[1]).toBeCloseTo(bowl!.max[1]);
      expect(seat!.max[1]).toBeCloseTo(size.height);
      expect(bowl!.min[2]).toBeCloseTo(-depth / 2);
      expect(seat!.max[2]).toBeCloseTo(depth / 2, 2);
      expect(plate!.min[2]).toBeCloseTo(-depth / 2);
      expect(plate!.min[1]).toBeGreaterThan(size.height + 0.4);
    }
  });

  it('the vanity’s drawers fill its body under the basin, each with a handle on its front', () => {
    for (const drawers of [1, 2, 3]) {
      const { parts, size } = draw('bath.vanity', { drawers });
      const fronts = parts.filter((p) => p.role === 'leaf');
      expect(fronts).toHaveLength(drawers);
      expect(parts.filter((p) => p.role === 'handle')).toHaveLength(drawers);
      const basin = boundsOf([parts.find((p) => p.material?.finish === 'ceramic.white')!]);
      expect(basin.max[1]).toBeCloseTo(size.height);
      expect(boundsOf(fronts).max[1]).toBeCloseTo(basin.min[1] - 0.0015);
      expect(boundsOf([parts[0]!]).max[1]).toBeCloseTo(basin.min[1]);
      expect(boundsOf(fronts).max[2]).toBeCloseTo(size.depth / 2 - 0.02);
      for (const handle of parts.filter((p) => p.role === 'handle')) {
        const bar = boundsOf([handle]);
        expect(bar.min[2]).toBeCloseTo(size.depth / 2 - 0.02);
        expect(bar.max[1]).toBeLessThan(basin.min[1]);
      }
    }
  });

  it('the trolley rolls on four castors, its slatted shelves between the castors and the rail frame round its top', () => {
    for (const shelves of [2, 3, 4]) {
      const { parts, size } = draw('bath.trolley', { shelves });
      const wheels = parts.filter((p) => p.shape === 'cylinder');
      expect(wheels).toHaveLength(4);
      for (const wheel of wheels) expect(boundsOf([wheel]).min[1]).toBeCloseTo(0);
      const slats = parts.filter((p) => p.role === 'board' && p.size[0] === 0.03);
      const levels = [...new Set(slats.map((p) => p.center[1].toFixed(4)))];
      expect(levels).toHaveLength(shelves);
      expect(Math.max(...levels.map(Number))).toBeCloseTo(size.height - 0.12 - 0.005);
      const rails = parts.filter((p) => boundsOf([p]).min[1] > size.height - 0.04 - 1e-6);
      expect(rails).toHaveLength(4);
      expect(boundsOf(rails).max[1]).toBeCloseTo(size.height);
      expect(Math.max(...slats.map((p) => boundsOf([p]).max[1]))).toBeLessThan(
        size.height - 0.04 - 0.02,
      );
    }
  });

  it('the mirror cabinet’s doors are mirrors over its whole front, meeting at a seam', () => {
    const { parts, size } = draw('bath.mirror-cabinet');
    const doors = parts.filter((p) => p.role === 'leaf');
    expect(doors).toHaveLength(2);
    for (const door of doors) {
      expect(door.material).toEqual({ finish: 'glass.clear' });
      expect(boundsOf([door]).max[2]).toBeCloseTo(size.depth / 2);
    }
    const [left, right] = doors.map((d) => boundsOf([d]));
    expect(right!.min[0] - left!.max[0]).toBeCloseTo(0.003);
    expect(right!.max[0] - left!.min[0]).toBeCloseTo(size.width - 0.003);
    expect(parts[0]!.material).toEqual({ finish: 'plastic.matt' });
  });

  it('a washing machine is one machine up to 1.2 m and a column of two above', () => {
    for (const [height, machines] of [
      [0.85, 1],
      [1.19, 1],
      [1.2, 2],
      [1.7, 2],
    ] as const) {
      const { parts, size } = draw('appliance.washing-machine', { height });
      const bodies = parts.filter((p) => p.shape === 'roundedBox');
      expect(bodies).toHaveLength(machines);
      expect(parts.filter((p) => p.role === 'leaf')).toHaveLength(machines);
      expect(boundsOf(bodies).max[1]).toBeCloseTo(size.height);
      const feet = parts.filter((p) => p.size[1] === 0.01);
      bodies.forEach((body, i) => {
        const foot = boundsOf([feet[i]!]);
        expect(foot.max[1]).toBeCloseTo(boundsOf([body]).min[1]);
        expect(foot.min[1]).toBeCloseTo((i * height) / machines);
      });
      for (const door of parts.filter((p) => p.role === 'leaf')) {
        const ring = boundsOf([door]);
        expect(ring.max[0] - ring.min[0]).toBeLessThanOrEqual(size.width - 0.12 + 1e-6);
        expect(ring.max[2]).toBeLessThanOrEqual(size.depth / 2 + 1e-6);
      }
    }
  });
});
