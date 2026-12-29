import {
  PMREMGenerator,
  Scene,
  ShaderChunk,
  SphericalHarmonics3,
  Texture,
  Vector3,
  WebGLCubeRenderTarget,
  WebGLRenderTarget,
} from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { REFLECTION_SIZE, type SceneEnvironment } from './environment';
import type { LampRoom } from './lamps';
import {
  REFLECTION_MEASURE,
  reflectionSwitches,
  roomBounds,
  RoomReflections,
  type ReflectionUniforms,
  type ReflectionView,
} from './reflections';
import type { SunInterior } from './sunShadow';

describe("three's PMREM, which the reflection code samples", () => {
  it('is a cube render target with one mip per roughness level, sampled as a samplerCube', () => {
    const allocate: unknown = Reflect.get(PMREMGenerator.prototype, '_allocateTarget');
    if (typeof allocate !== 'function') throw new Error('PMREMGenerator allocates its target');
    const target: unknown = allocate.call({ _cubeSize: REFLECTION_SIZE });
    expect(target).toBeInstanceOf(WebGLCubeRenderTarget);
    if (!(target instanceof WebGLCubeRenderTarget)) return;
    expect(target.texture.mipmaps).toHaveLength(Math.log2(REFLECTION_SIZE) - 3 + 1);
    expect(Reflect.get(target.texture, 'isPMREMTexture')).toBe(true);
    target.dispose();
    expect(ShaderChunk.envmap_common_pars_fragment).toContain('uniform samplerCube envMap;');
    expect(ShaderChunk.envmap_common_pars_fragment).toContain('#ifdef ENVMAP_TYPE_PMREM');
    expect(ShaderChunk.envmap_physical_pars_fragment).toContain('textureLod( envMap,');
    expect(ShaderChunk.lights_fragment_maps).toContain('radiance += iblRadiance;');
  });
});

const lRoom: LampRoom = {
  id: 'living',
  levelId: 'eg',
  outline: [
    [0, 0],
    [6, 0],
    [6, 2],
    [2, 2],
    [2, 6],
    [0, 6],
  ],
  floor: 0,
  ceiling: 2.5,
};

const square: LampRoom = {
  id: 'hall',
  levelId: 'eg',
  outline: [
    [10, 0],
    [14, 0],
    [14, 4],
    [10, 4],
  ],
  floor: 0,
  ceiling: 2.4,
};

describe('roomBounds', () => {
  it('captures a room from the middle of its box when that is inside it, else under the eye', () => {
    expect(roomBounds(square, [11, 1.6, 1])).toEqual({
      min: [10, 0, 0],
      max: [14, 2.4, 4],
      at: [12, 1.2, 2],
    });
    expect(roomBounds(lRoom, [1, 1.6, 5]).at).toEqual([1, 1.25, 5]);
  });
});

function uniforms(): ReflectionUniforms {
  return {
    reflectionMap: { value: null },
    reflectionWeight: { value: 0 },
    reflectionIntensity: { value: 1 },
    reflectionMaxLod: { value: 0 },
    reflectionBox: { value: 0 },
    reflectionMin: { value: new Vector3() },
    reflectionMax: { value: new Vector3() },
    reflectionAt: { value: new Vector3() },
  };
}

interface Made {
  name: string;
  disposed: boolean;
}

function fakeEnvironment() {
  const made: Made[] = [];
  const target = (name: string) => {
    const record = { name, disposed: false };
    made.push(record);
    const rendered = new WebGLRenderTarget(1, 1);
    rendered.texture.name = name;
    rendered.texture.mipmaps = Array.from({ length: 6 }, () => ({
      data: new Uint8Array(),
      width: 1,
      height: 1,
    }));
    rendered.addEventListener('dispose', () => void (record.disposed = true));
    return rendered;
  };
  const rooms: { at: number[]; background: string }[] = [];
  const environment: SceneEnvironment = {
    studio: new Texture(),
    room: (_scene, at, background) => {
      rooms.push({ at, background: background.getHexString() });
      return target(`room ${rooms.length}`);
    },
    irradiance: () => Promise.resolve(new SphericalHarmonics3()),
    dispose: vi.fn(),
  };
  return { environment, made, rooms };
}

const interior: SunInterior = {
  rooms: [lRoom, square],
  min: [0, 0, 0],
  max: [14, 3, 6],
  portals: [],
};
const rig = {};
const emitters: unknown[] = [];

const view = (change: Partial<ReflectionView> = {}): ReflectionView => ({
  mode: 'box',
  lit: true,
  eye: true,
  interior,
  at: [12, 1.6, 2],
  moving: false,
  background: '#cfdde8',
  rig,
  emitters,
  ...change,
});

afterEach(() => {
  reflectionSwitches.on = true;
  performance.clearMeasures(REFLECTION_MEASURE);
});

describe('RoomReflections', () => {
  const scene = new Scene();

  it("shows the focused room's cube, box-projected by its bounds, and measures its capture", () => {
    const { environment, rooms } = fakeEnvironment();
    const u = uniforms();
    const reflections = new RoomReflections(environment, u);
    reflections.update(scene, view());
    expect(rooms).toEqual([{ at: [12, 1.2, 2], background: 'cfdde8' }]);
    expect(u.reflectionMap.value?.name).toBe('room 1');
    expect(u.reflectionWeight.value).toBe(1);
    expect(u.reflectionIntensity.value).toBe(1);
    expect(u.reflectionMaxLod.value).toBe(5);
    expect(u.reflectionBox.value).toBe(1);
    expect(u.reflectionMin.value.toArray()).toEqual([10, 0, 0]);
    expect(u.reflectionMax.value.toArray()).toEqual([14, 2.4, 4]);
    expect(u.reflectionAt.value.toArray()).toEqual([12, 1.2, 2]);
    expect(performance.getEntriesByName(REFLECTION_MEASURE)).toHaveLength(1);
    reflections.update(scene, view({ mode: 'room' }));
    expect(rooms).toHaveLength(1);
    expect(u.reflectionBox.value).toBe(0);
  });

  it('captures a room again when the light, the lamps or the casters change, and frees the last', () => {
    const { environment, made, rooms } = fakeEnvironment();
    const reflections = new RoomReflections(environment, uniforms());
    reflections.update(scene, view());
    reflections.update(scene, view({ rig: {} }));
    reflections.update(scene, view({ rig: {} }));
    expect(rooms).toHaveLength(3);
    reflections.changed();
    reflections.update(scene, view({ emitters: [] }));
    expect(rooms).toHaveLength(4);
    expect(made.filter((m) => m.name.startsWith('room') && !m.disposed).map((m) => m.name)).toEqual(
      ['room 4'],
    );
  });

  it('keeps a stale cube of the same room while moving, and the studio in another room until still', () => {
    const { environment, rooms } = fakeEnvironment();
    const u = uniforms();
    const reflections = new RoomReflections(environment, u);
    reflections.update(scene, view({ moving: true }));
    expect(rooms).toHaveLength(0);
    expect(u.reflectionWeight.value).toBe(0);
    reflections.update(scene, view());
    reflections.update(scene, view({ moving: true, rig: {} }));
    expect(rooms).toHaveLength(1);
    expect(u.reflectionWeight.value).toBe(1);
    reflections.update(scene, view({ moving: true, at: [1, 1.6, 1] }));
    expect(rooms).toHaveLength(1);
    expect(u.reflectionWeight.value).toBe(0);
    reflections.update(scene, view({ at: [1, 1.6, 1] }));
    expect(rooms).toHaveLength(2);
    expect(u.reflectionMin.value.toArray()).toEqual([0, 0, 0]);
  });

  it('keeps the maps outside a room and outside the eye view', () => {
    const { environment, rooms } = fakeEnvironment();
    const u = uniforms();
    const reflections = new RoomReflections(environment, u);
    reflections.update(scene, view());
    for (const asked of [
      view({ eye: false }),
      view({ at: [20, 1.6, 20] }),
      view({ interior: undefined }),
    ]) {
      reflections.update(scene, asked);
      expect(u.reflectionWeight.value).toBe(0);
    }
    expect(rooms).toHaveLength(1);
  });

  it('keeps the maps with `studio`, without the environment light and in the what-if', () => {
    const { environment, rooms } = fakeEnvironment();
    const u = uniforms();
    const reflections = new RoomReflections(environment, u);
    for (const asked of [view({ mode: 'studio' }), view({ lit: false })]) {
      reflections.update(scene, asked);
      expect(u.reflectionWeight.value).toBe(0);
    }
    reflectionSwitches.on = false;
    reflections.update(scene, view());
    expect(u.reflectionWeight.value).toBe(0);
    expect(rooms).toHaveLength(0);
  });

  it('frees its cubes and the environment', () => {
    const { environment, made } = fakeEnvironment();
    const u = uniforms();
    const reflections = new RoomReflections(environment, u);
    reflections.update(scene, view());
    reflections.dispose();
    expect(made.every((m) => m.disposed)).toBe(true);
    expect(environment.dispose).toHaveBeenCalledOnce();
    expect(u.reflectionMap.value).toBeNull();
    expect(REFLECTION_SIZE).toBe(256);
  });
});
