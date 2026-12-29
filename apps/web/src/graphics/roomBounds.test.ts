import { describe, expect, it } from 'vitest';
import { MeshStandardMaterial, ShaderChunk, ShaderLib, type Vector3 } from 'three';
import {
  clearRoomBounds,
  patchRoomBounds,
  ROOM_BOUNDS_FADE,
  ROOM_BOUNDS_PARS,
  ROOM_BOUNDS_SLOTS,
  roomBoundsChunk,
  roomBoundsUniforms,
  setRoomBounds,
} from './roomBounds';

const original = ShaderChunk.lights_fragment_begin;
const pointBlock = (chunk: string) => {
  const from = chunk.indexOf('#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )');
  return chunk.slice(from, chunk.indexOf('#endif', chunk.indexOf('#pragma unroll_loop_end', from)));
};

function unrolled(chunk: string, lights: number): string {
  return chunk
    .replaceAll('NUM_POINT_LIGHTS', String(lights))
    .replace(
      /#pragma unroll_loop_start\s+for\s*\(\s*int\s+i\s*=\s*(\d+)\s*;\s*i\s*<\s*(\d+)\s*;\s*i\s*\+\+\s*\)\s*{([\s\S]+?)}\s+#pragma unroll_loop_end/g,
      (_, start: string, end: string, body: string) =>
        Array.from({ length: Number(end) - Number(start) }, (__, k) =>
          body
            .replace(/\[\s*i\s*\]/g, `[ ${Number(start) + k} ]`)
            .replace(/UNROLLED_LOOP_INDEX/g, String(Number(start) + k)),
        ).join(''),
    );
}

const at = (uniform: { value: readonly Vector3[] }, slot: number): number[] => {
  const v = uniform.value[slot];
  if (!v) throw new Error(`no slot ${slot}`);
  return v.toArray();
};

describe('the room bounds of the point lights', () => {
  it('scales each point light by its share after its light is found and before it is added', () => {
    const block = pointBlock(roomBoundsChunk(original));
    const info = block.indexOf('getPointLightInfo( pointLight, geometryPosition, directLight );');
    const share = block.indexOf('directLight.color *= lampRoomShare( lampWorld, lampRoomLow[ i ]');
    expect(info).toBeGreaterThan(0);
    expect(share).toBeGreaterThan(info);
    expect(share).toBeLessThan(block.indexOf('RE_Direct( directLight'));
    expect(block.indexOf('vec3 lampWorld')).toBeLessThan(
      block.indexOf('#pragma unroll_loop_start'),
    );
  });

  it('gives every unrolled light its own boxes', () => {
    const block = unrolled(pointBlock(roomBoundsChunk(original)), 3);
    for (const k of [0, 1, 2])
      expect(block).toContain(
        `lampRoomShare( lampWorld, lampRoomLow[ ${k} ], lampRoomHigh[ ${k} ], lampOpenLow[ ${k} ], lampOpenHigh[ ${k} ] )`,
      );
    expect(block).not.toMatch(/\[\s*i\s*\]/);
  });

  it('patches the chunk once, and leaves the other lights and a shader without the switch as three has them', () => {
    const patched = roomBoundsChunk(original);
    expect(roomBoundsChunk(patched)).toBe(patched);
    expect(patched.replace(pointBlock(patched), '')).toBe(
      original.replace(pointBlock(original), ''),
    );
    expect(pointBlock(patched).match(/#ifdef LAMP_ROOMS/g)).toHaveLength(2);
    expect(() => roomBoundsChunk('three without point lights')).toThrow(/lights_fragment_begin/);
  });

  it('declares its switch and uniforms after the common chunk of the standard shader, and shares one set of values', () => {
    const shader = { uniforms: {}, fragmentShader: ShaderLib.physical.fragmentShader };
    patchRoomBounds(shader);
    expect(shader.uniforms).toEqual(roomBoundsUniforms);
    for (const [name, uniform] of Object.entries(roomBoundsUniforms))
      expect((shader.uniforms as Record<string, unknown>)[name]).toBe(uniform);
    expect(shader.fragmentShader.split(ROOM_BOUNDS_PARS)).toHaveLength(2);
    expect(shader.fragmentShader.indexOf(ROOM_BOUNDS_PARS)).toBeGreaterThan(
      shader.fragmentShader.indexOf('#include <common>'),
    );
    expect(shader.fragmentShader.indexOf(ROOM_BOUNDS_PARS)).toBeLessThan(
      shader.fragmentShader.indexOf('#include <lights_fragment_begin>'),
    );
    expect(ShaderChunk.lights_fragment_begin).toContain('lampRoomShare');
    expect(ROOM_BOUNDS_PARS).toContain(`smoothstep( 0.0, ${ROOM_BOUNDS_FADE}`);
  });

  it('keeps one program for every standard material', () => {
    expect(new MeshStandardMaterial().customProgramCacheKey()).toBe(
      new MeshStandardMaterial({ color: '#123456' }).customProgramCacheKey(),
    );
  });

  it('has a slot for every light of the largest pool, a room box and an open box for each', () => {
    expect(ROOM_BOUNDS_SLOTS).toBeGreaterThanOrEqual(12);
    for (const uniform of Object.values(roomBoundsUniforms))
      expect(uniform.value).toHaveLength(ROOM_BOUNDS_SLOTS);
  });

  it('sets a slot to its boxes, an unbounded room and no open box without them, and clears every slot', () => {
    const u = roomBoundsUniforms;
    setRoomBounds(2, [
      { low: [0, -2.6, -10], high: [3, -0.25, -7] },
      { low: [3, -2.6, -7], high: [13, -0.25, -6] },
    ]);
    expect(
      [u.lampRoomLow, u.lampRoomHigh, u.lampOpenLow, u.lampOpenHigh].map((x) => at(x, 2)),
    ).toEqual([
      [0, -2.6, -10],
      [3, -0.25, -7],
      [3, -2.6, -7],
      [13, -0.25, -6],
    ]);
    setRoomBounds(3, [{ low: [1, 2, 3], high: [4, 5, 6] }]);
    expect(at(u.lampOpenLow, 3)[0]).toBeGreaterThan(at(u.lampOpenHigh, 3)[0] ?? 0);
    setRoomBounds(4, undefined);
    expect(at(u.lampRoomLow, 4)[0]).toBeLessThan(-1e5);
    expect(at(u.lampRoomHigh, 4)[0]).toBeGreaterThan(1e5);
    setRoomBounds(ROOM_BOUNDS_SLOTS, [{ low: [0, 0, 0], high: [1, 1, 1] }]);
    clearRoomBounds();
    for (const slot of [2, 3]) expect(at(u.lampRoomHigh, slot)).toEqual(at(u.lampRoomHigh, 0));
  });
});
