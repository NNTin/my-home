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
  it('projects the faces it reads as three’s light probe generator does, without waiting for the GPU', async () => {
    const target = new WebGLCubeRenderTarget(SIZE, { type: HalfFloatType });
    const renderer = readerOf(faceAt);
    const { sh } = await LightProbeGenerator.fromCubeRenderTarget(renderer, target);
    const read: number[] = [];
    const ours = cubeIrradiance(SIZE, (face, into) => {
      read.push(face);
      into.set(faceAt(face));
    });
    expect(read).toEqual([0, 1, 2, 3, 4, 5]);
    expect(ours.coefficients).toHaveLength(9);
    ours.coefficients.forEach((c, i) => {
      const [x, y, z] = sh.coefficients[i]?.toArray() ?? [];
      expect(c.x).toBeCloseTo(x ?? NaN, 6);
      expect(c.y).toBeCloseTo(y ?? NaN, 6);
      expect(c.z).toBeCloseTo(z ?? NaN, 6);
    });
  });

  it('gives an even light only its constant term', () => {
    const one = DataUtils.toHalfFloat(1);
    const sh = cubeIrradiance(SIZE, (_face, into) => into.fill(one));
    expect(sh.coefficients[0]?.x).toBeCloseTo(0.282095 * 4 * Math.PI, 4);
    for (const c of sh.coefficients.slice(1)) expect(c.length()).toBeLessThan(1e-6);
  });
});
