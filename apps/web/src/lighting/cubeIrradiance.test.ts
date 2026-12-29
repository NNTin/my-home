import { DataUtils, HalfFloatType, WebGLCoordinateSystem, WebGLCubeRenderTarget } from 'three';
import { LightProbeGenerator } from 'three/addons/lights/LightProbeGenerator.js';
import { describe, expect, it } from 'vitest';
import { cubeIrradiance } from './cubeIrradiance';

const SIZE = 8;

const faceOf = (face: number) =>
  Uint16Array.from({ length: SIZE * SIZE * 4 }, (_, i) =>
    DataUtils.toHalfFloat(((face * 7 + i * 13) % 17) / 8),
  );

const faces = Array.from({ length: 6 }, (_, face) => faceOf(face));

const faceAt = (face: number) => faces[face] ?? new Uint16Array(SIZE * SIZE * 4);

type Renderer = Parameters<WebGLCubeRenderTarget['fromEquirectangularTexture']>[0];

const readerOf = (read: (face: number) => Uint16Array): Renderer =>
  Object.assign(Object.create(null) as Renderer, {
    isWebGLRenderer: true,
    coordinateSystem: WebGLCoordinateSystem,
    readRenderTargetPixelsAsync: async (
      _target: unknown,
      _x: number,
      _y: number,
      _width: number,
      _height: number,
      into: Uint16Array,
      face: number,
    ) => {
      await Promise.resolve();
      into.set(read(face));
      return into;
    },
  });

describe('cubeIrradiance', () => {
  it('asks for all six faces at once, and projects them as three’s light probe generator does', async () => {
    const target = new WebGLCubeRenderTarget(SIZE, { type: HalfFloatType });
    const { sh } = await LightProbeGenerator.fromCubeRenderTarget(readerOf(faceAt), target);
    const asked: { face: number; into: Uint16Array; land: () => void }[] = [];
    const projecting = cubeIrradiance(
      SIZE,
      (face, into) => new Promise<void>((land) => asked.push({ face, into, land })),
    );
    expect(asked.map(({ face }) => face)).toEqual([0, 1, 2, 3, 4, 5]);
    for (const { face, into, land } of [...asked].reverse()) {
      into.set(faceAt(face));
      land();
    }
    const ours = await projecting;
    expect(ours.coefficients).toHaveLength(9);
    ours.coefficients.forEach((c, i) => {
      const [x, y, z] = sh.coefficients[i]?.toArray() ?? [];
      expect(c.x).toBeCloseTo(x ?? NaN, 6);
      expect(c.y).toBeCloseTo(y ?? NaN, 6);
      expect(c.z).toBeCloseTo(z ?? NaN, 6);
    });
  });

  it('gives an even light only its constant term', async () => {
    const one = DataUtils.toHalfFloat(1);
    const sh = await cubeIrradiance(SIZE, async (_face, into) => {
      await Promise.resolve();
      into.fill(one);
    });
    expect(sh.coefficients[0]?.x).toBeCloseTo(0.282095 * 4 * Math.PI, 4);
    for (const c of sh.coefficients.slice(1)) expect(c.length()).toBeLessThan(1e-6);
  });
});
