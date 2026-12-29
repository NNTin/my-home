import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../geom/types';
import {
  bakeBlockers,
  blocks,
  blockersIn,
  lampSeen,
  seenGrid,
  SHADE_STEP,
  shadesFor,
  withBlockers,
  type BlockerSource,
} from './bakeBlockers';
import { bakeBox, sampleMap, type BakeBox, type BakeLamp } from './lampBake';
import { furnished } from './sunInterior';
import type { SunInterior } from './sunShadow';

const ROOM: BakeBox = { id: 'room', min: [0, 0, 0], max: [4, 2.5, 4] };
const bounds = { low: ROOM.min, high: ROOM.max };

const piece = (over: Partial<BlockerSource> = {}): BlockerSource => ({
  position: [2, 0, 2],
  rotationY: 0,
  size: { width: 1, depth: 1, height: 0.75 },
  ...over,
});

const lamp = (position: Vec3): BakeLamp => ({
  id: 'lamp',
  position,
  color: [1, 1, 1],
  intensity: 65,
  range: 10,
  bounds: [bounds],
});

const total = ([r, g, b]: Vec3) => r + g + b;

describe('furniture in the floor bake', () => {
  it('takes the floor pieces as boxes, and neither rugs nor pieces on a wall or the ceiling', () => {
    const blockers = bakeBlockers([
      piece(),
      piece({ size: { width: 2, depth: 3, height: 0.01 } }),
      piece({ mounting: 'wall' }),
      piece({ mounting: 'ceiling' }),
    ]);
    expect(blockers).toHaveLength(1);
    expect(blockers[0]).toMatchObject({ bottom: 0, top: 0.75, halfWidth: 0.5, halfDepth: 0.5 });
  });

  it('gives a room box only the pieces that stand in it', () => {
    const blockers = bakeBlockers([piece(), piece({ position: [9, 0, 9] })]);
    expect(blockersIn(ROOM, blockers)).toHaveLength(1);
    expect(withBlockers([ROOM], [])).toEqual([ROOM]);
    expect(withBlockers([ROOM], blockers)[0]?.blockers).toHaveLength(1);
  });

  it('shades the floor under a table from the lamp above it, with a soft edge', () => {
    const above: Vec3 = [2, 2.25, 2];
    const solid = shadesFor(above, bakeBlockers([piece()]), 0);
    expect(lampSeen([2, 0, 2], above, solid)).toBe(0);
    expect(lampSeen([3.5, 0, 3.5], above, solid)).toBe(1);
    const penumbra = [2.6, 2.7, 2.75, 2.8, 2.85, 2.9].map((x) => lampSeen([x, 0, 2], above, solid));
    expect(penumbra.some((seen) => seen > 0 && seen < 1)).toBe(true);
  });

  it('turns a piece with its rotation', () => {
    const [long] = bakeBlockers([piece({ size: { width: 3, depth: 0.2, height: 1 } })]);
    const [turned] = bakeBlockers([
      piece({ size: { width: 3, depth: 0.2, height: 1 }, rotationY: Math.PI / 2 }),
    ]);
    const from: Vec3 = [3.2, 0.5, 2.5];
    const to: Vec3 = [3.2, 0.5, 1.5];
    expect(long && blocks(long, from, to)).toBe(true);
    expect(turned && blocks(turned, from, to)).toBe(false);
  });

  it('never shades a lamp by the piece it stands in', () => {
    const [floorLamp] = bakeBlockers([piece({ size: { width: 0.4, depth: 0.4, height: 1.7 } })]);
    const blockers = floorLamp ? [floorLamp] : [];
    expect(shadesFor([2, 1.6, 2], blockers, 0)).toEqual([]);
    expect(shadesFor([3, 1.6, 2], blockers, 0)).toHaveLength(1);
  });

  it('shades only the floor map: the ceiling and the volume stay as they were', () => {
    const blockers = bakeBlockers([piece()]);
    const lit = lamp([2, 2.25, 2]);
    const open = bakeBox(ROOM, [lit]);
    const furnished = bakeBox({ ...ROOM, blockers }, [lit]);
    expect(total(sampleMap(furnished, ROOM, [2, 0, 2], false))).toBe(0);
    expect(total(sampleMap(open, ROOM, [2, 0, 2], false))).toBeGreaterThan(0);
    expect(total(sampleMap(furnished, ROOM, [3.6, 0, 3.6], false))).toBe(
      total(sampleMap(open, ROOM, [3.6, 0, 3.6], false)),
    );
    expect(furnished.ceiling).toEqual(open.ceiling);
    expect(furnished.volume).toEqual(open.volume);
  });

  it('shades on a 10 cm grid, the texels between its nodes interpolated', () => {
    const above: Vec3 = [2, 2.25, 2];
    const shades = shadesFor(above, bakeBlockers([piece()]), 0);
    const seen = seenGrid([0, 0, 0], [4, 4], above, shades);
    const nodes = [26, 27, 28, 29].map((i) => i * SHADE_STEP);
    nodes.forEach((x) => expect(seen(x, 2)).toBeCloseTo(lampSeen([x, 0, 2], above, shades), 6));
    const [a = 0, b = 0] = [seen(2.7, 2), seen(2.8, 2)];
    expect(seen(2.75, 2)).toBeCloseTo((a + b) / 2, 6);
    expect(seenGrid([0, 0, 0], [4, 4], above, [])(2, 2)).toBe(1);
  });

  it('carries the furniture of the view with the interior', () => {
    const shell: SunInterior = { rooms: [], min: [0, 0, 0], max: [1, 1, 1], portals: [] };
    expect(furnished(shell, [piece()])?.blockers).toHaveLength(1);
    expect(furnished(undefined, [piece()])).toBeUndefined();
  });
});
