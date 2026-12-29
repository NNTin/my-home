import { DataUtils } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { BakedLamps, bakeHere, bakeLamps, packBakes, type Baker } from './bakedLamps';
import { bakeBox, type BakeBox } from './lampBake';
import type { Emitter } from './lamps';

const A: BakeBox = { id: 'a', min: [0, 0, 0], max: [3.9, 2.5, 4] };
const B: BakeBox = { id: 'b', min: [4.1, 0, 0], max: [8, 2.5, 4] };
const BOXES = [A, B];

const emitter = (id: string, x: number, box: BakeBox): Emitter => ({
  id,
  position: [x, 2.25, 2],
  color: '#ffd8a8',
  intensity: 65,
  range: 10,
  roomId: box.id,
  bounds: [{ low: box.min, high: box.max }],
});

const flush = async () => {
  for (let turn = 0; turn < 6; turn += 1) await Promise.resolve();
};

function counting(): { baker: Baker; asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    baker: (box, lamps) => {
      asked.push(box.id);
      return bakeHere(box, lamps);
    },
  };
}

describe('packing the bakes into textures', () => {
  it('stacks the room volumes in rows and the channels side by side', () => {
    const lamps = bakeLamps([emitter('l', 2, A)]);
    const bakes = BOXES.map((box) => bakeBox(box, lamps));
    const packed = packBakes(bakes);
    const [nx, ny] = bakes[0]?.nodes ?? [0, 0];
    expect(packed.slabs[0]).toEqual([0, ...(bakes[0]?.nodes ?? [])]);
    expect(packed.slabs[1]?.[0]).toBe(ny);
    const [width, high] = packed.volumeSize;
    expect(width).toBe(3 * Math.max(nx, bakes[1]?.nodes[0] ?? 0));
    const node = (2 * ny + 1) * nx + 3;
    const source = bakes[0]?.volume[node * 12 + 4] ?? 0;
    const at = ((2 * high + 1) * width + width / 3 + 3) * 4;
    expect(source).toBeGreaterThan(0);
    expect(DataUtils.fromHalfFloat(packed.volume[at] ?? 0)).toBeCloseTo(source, 0);
  });

  it('puts each room’s ceiling tile to the right of its floor tile', () => {
    const bakes = BOXES.map((box) => bakeBox(box, []));
    const { tiles, mapSize } = packBakes(bakes);
    expect(tiles[0]).toEqual([0, 0, ...(bakes[0]?.tile ?? [])]);
    expect(tiles[1]?.[0]).toBe((bakes[0]?.tile[0] ?? 0) * 2);
    expect(mapSize[0]).toBeGreaterThanOrEqual((tiles[1]?.[0] ?? 0) + (tiles[1]?.[2] ?? 0) * 2);
  });
});

describe('the baked lamps of a home', () => {
  it('shows nothing until every room is baked, then tells the frame', async () => {
    const baked = vi.fn();
    const lamps = new BakedLamps(bakeHere, baked);
    const emitters = [emitter('a1', 2, A)];
    expect(lamps.update(BOXES, emitters)).toBeUndefined();
    await flush();
    expect(baked).toHaveBeenCalled();
    const shown = lamps.update(BOXES, emitters);
    expect(shown?.packed.slabs).toHaveLength(2);
    expect(lamps.update(BOXES, emitters)).toBe(shown);
  });

  it('bakes again only the room a changed lamp reaches, and keeps the old light meanwhile', async () => {
    const { baker, asked } = counting();
    const lamps = new BakedLamps(baker, () => {});
    lamps.update(BOXES, [emitter('a1', 2, A), emitter('b1', 6, B)]);
    await flush();
    const before = lamps.update(BOXES, [emitter('a1', 2, A), emitter('b1', 6, B)]);
    expect(asked.sort()).toEqual(['a', 'b']);
    asked.length = 0;
    const moved = [emitter('a1', 2, A), emitter('b1', 6.5, B)];
    expect(lamps.update(BOXES, moved)).toBe(before);
    await flush();
    expect(asked).toEqual(['b']);
    expect(lamps.update(BOXES, moved)).not.toBe(before);
  });
});
