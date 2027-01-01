import { DataUtils } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { BAKE_SLICE_MS, BakedLamps, bakeLamps, packBakes, type Baker } from './bakedLamps';
import { bakeBox, NODE_FLOATS, type BakeBox } from './lampBake';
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

function counting(): { baker: Baker; asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    baker: (box, lamps) => {
      asked.push(box.id);
      return bakeBox(box, lamps);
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
    expect(width).toBe(4 * Math.max(nx, bakes[1]?.nodes[0] ?? 0));
    const node = (2 * ny + 1) * nx + 3;
    const source = bakes[0]?.volume[node * NODE_FLOATS + 4] ?? 0;
    const at = ((2 * high + 1) * width + width / 4 + 3) * 4;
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

function queued(): {
  schedule: (run: () => void) => void;
  flush: () => number;
  one: () => boolean;
} {
  const runs: (() => void)[] = [];
  return {
    schedule: (run) => runs.push(run),
    one: () => {
      const run = runs.shift();
      run?.();
      return run !== undefined;
    },
    flush: () => {
      let slices = 0;
      for (let run = runs.shift(); run; run = runs.shift()) {
        slices += 1;
        run();
      }
      return slices;
    },
  };
}

const still = () => 0;

describe('the baked lamps of a home', () => {
  it('bakes off the frame loop, then asks for one frame that shows every room', () => {
    const baked = vi.fn();
    const { schedule, flush } = queued();
    const lamps = new BakedLamps(baked, { schedule, now: still });
    const emitters = [emitter('a1', 2, A)];
    expect(lamps.update(BOXES, emitters)).toBeUndefined();
    expect(baked).not.toHaveBeenCalled();
    expect(lamps.update(BOXES, emitters)).toBeUndefined();
    expect(flush()).toBe(1);
    expect(baked).toHaveBeenCalledTimes(1);
    const shown = lamps.update(BOXES, emitters);
    expect(shown?.packed.slabs).toHaveLength(2);
    expect(lamps.update(BOXES, emitters)).toBe(shown);
    expect(flush()).toBe(0);
  });

  it('says it is baking from the first owed box until the bake is done', () => {
    const { schedule, flush } = queued();
    const lamps = new BakedLamps(() => {}, { schedule, now: still });
    expect(lamps.baking).toBe(false);
    lamps.update(BOXES, [emitter('a1', 2, A)]);
    expect(lamps.baking).toBe(true);
    flush();
    expect(lamps.baking).toBe(false);
    lamps.update(BOXES, [emitter('a1', 2, A)]);
    expect(lamps.baking).toBe(false);
  });

  it('yields between slices of its time budget, so input and frames run between them', () => {
    const { baker, asked } = counting();
    const { schedule, flush } = queued();
    let clock = 0;
    const now = () => (clock += BAKE_SLICE_MS);
    const lamps = new BakedLamps(() => {}, { baker, schedule, now });
    lamps.update(BOXES, [emitter('a1', 2, A)]);
    expect(flush()).toBe(2);
    expect(asked.sort()).toEqual(['a', 'b']);
  });

  it('bakes on a timer of its own, and nothing more once disposed', () => {
    vi.useFakeTimers();
    try {
      const kept = counting();
      const baked = vi.fn();
      const lamps = new BakedLamps(baked, { baker: kept.baker });
      lamps.update(BOXES, [emitter('a1', 2, A)]);
      expect(kept.asked).toEqual([]);
      vi.runAllTimers();
      expect(kept.asked.sort()).toEqual(['a', 'b']);
      expect(baked).toHaveBeenCalledTimes(1);
      const dropped = counting();
      const gone = new BakedLamps(() => {}, { baker: dropped.baker });
      gone.update(BOXES, [emitter('a1', 2, A)]);
      gone.dispose();
      vi.runAllTimers();
      expect(dropped.asked).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('bakes again only the room a changed lamp reaches, and keeps the old light meanwhile', () => {
    const { baker, asked } = counting();
    const { schedule, flush } = queued();
    const lamps = new BakedLamps(() => {}, { baker, schedule, now: still });
    const lit = [emitter('a1', 2, A), emitter('b1', 6, B)];
    lamps.update(BOXES, lit);
    flush();
    const before = lamps.update(BOXES, lit);
    expect(before).toBeDefined();
    expect(asked.sort()).toEqual(['a', 'b']);
    asked.length = 0;
    const moved = [emitter('a1', 2, A), emitter('b1', 6.5, B)];
    expect(lamps.update(BOXES, moved)).toBe(before);
    flush();
    const after = lamps.update(BOXES, moved);
    expect(asked).toEqual(['b']);
    expect(after).not.toBe(before);
    lamps.update(BOXES, lit);
    flush();
    expect(lamps.update(BOXES, lit)).not.toBe(after);
    expect(asked).toEqual(['b', 'b']);
  });

  it('shows no bake while a new set of boxes bakes, so no slab points at another box', () => {
    const { schedule, flush } = queued();
    const lamps = new BakedLamps(() => {}, { schedule, now: still });
    const lit = [emitter('a1', 2, A), emitter('b1', 6, B)];
    lamps.update(BOXES, lit);
    flush();
    const before = lamps.update(BOXES, lit);
    expect(before).toBeDefined();
    expect(lamps.update([...BOXES], [...lit])).toBe(before);
    const C: BakeBox = { id: 'c', min: [0, 0, 4.2], max: [3.9, 2.5, 8] };
    const D: BakeBox = { id: 'd', min: [4.1, 0, 4.2], max: [8, 2.5, 8] };
    const more = [C, D, ...BOXES];
    expect(lamps.update(more, lit)).toBeUndefined();
    flush();
    expect(lamps.update(more, lit)?.packed.slabs).toHaveLength(4);
  });

  it('cuts one room’s bake into slices of its time budget, and shows what one whole bake shows', () => {
    const { schedule, flush } = queued();
    let clock = 0;
    const now = () => (clock += BAKE_SLICE_MS);
    const lamps = new BakedLamps(() => {}, { schedule, now });
    const lit = [emitter('a1', 2, A), emitter('b1', 6, B)];
    lamps.update(BOXES, lit);
    const [nx, ny, nz] = bakeBox(A, bakeLamps(lit)).nodes;
    expect(flush()).toBeGreaterThan(2 * ny * nz);
    const whole = packBakes(BOXES.map((box) => bakeBox(box, bakeLamps(lit))));
    const shown = lamps.update(BOXES, lit)?.packed;
    expect(shown?.volume).toEqual(whole.volume);
    expect(shown?.map).toEqual(whole.map);
    expect(nx).toBeGreaterThan(1);
  });

  it('bakes a room once though the boxes change under its bake, and drops a room no longer asked', () => {
    const { schedule, one, flush } = queued();
    let clock = 0;
    const now = () => (clock += BAKE_SLICE_MS);
    const lamps = new BakedLamps(() => {}, { schedule, now });
    const lit = [emitter('a1', 2, A), emitter('b1', 6, B)];
    lamps.update(BOXES, lit);
    const alone = queued();
    const uninterrupted = new BakedLamps(() => {}, { schedule: alone.schedule, now });
    uninterrupted.update(BOXES, lit);
    const slices = alone.flush();
    expect(one()).toBe(true);
    lamps.update([...BOXES], [...lit]);
    expect(flush() + 1).toBe(slices);
    expect(lamps.update([...BOXES], [...lit])?.packed.slabs).toHaveLength(2);
    const dropping = new BakedLamps(() => {}, { schedule: alone.schedule, now });
    dropping.update([A], lit);
    alone.one();
    dropping.update([B], lit);
    alone.flush();
    expect(dropping.update([B], lit)?.packed.slabs).toEqual(
      packBakes([bakeBox(B, bakeLamps(lit))]).slabs,
    );
  });
});
