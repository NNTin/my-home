import { SphericalHarmonics3, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { type Glslang, glslang } from '../test/glslang';
import { CUBE_FACES, SH_BASIS, SH_COEFFICIENTS, shFragment, shTarget } from './shProjection';

const SIZE = 16;

const FRAGMENT_PREFIX = [
  '#version 300 es',
  'precision highp float;',
  'precision highp int;',
  'precision highp samplerCube;',
  'layout(location = 0) out highp vec4 pc_fragColor;',
  '#define gl_FragColor pc_fragColor',
].join('\n');

function projected(radiance: (d: Vector3) => number): number[] {
  const sums = Array.from({ length: SH_COEFFICIENTS }, () => 0);
  let total = 0;
  for (const { normal, u, v } of CUBE_FACES) {
    for (let j = 0; j < SIZE; j += 1) {
      for (let i = 0; i < SIZE; i += 1) {
        const s = ((i + 0.5) * 2) / SIZE - 1;
        const t = ((j + 0.5) * 2) / SIZE - 1;
        const at = new Vector3(...normal)
          .addScaledVector(new Vector3(...u), s)
          .addScaledVector(new Vector3(...v), t);
        const lengthSq = at.lengthSq();
        const weight = 4 / (Math.sqrt(lengthSq) * lengthSq);
        const d = at.normalize();
        const light = radiance(d);
        SH_BASIS.forEach(({ scale, of }, k) => {
          sums[k] = (sums[k] ?? 0) + light * scale * of(d) * weight;
        });
        total += weight;
      }
    }
  }
  return sums.map((sum) => (sum * 4 * Math.PI) / total);
}

describe('the projection of a room cube to spherical harmonics on the GPU', () => {
  let glsl: Glslang;
  beforeAll(() => {
    glsl = glslang();
  });

  it('evaluates the basis as three does, in three’s order', () => {
    const basis = Array.from({ length: 9 }, () => 0);
    for (const d of [new Vector3(1, 2, 3), new Vector3(-2, 0.5, 1), new Vector3(0, -1, 0)]) {
      d.normalize();
      SphericalHarmonics3.getBasisAt(d, basis);
      SH_BASIS.forEach(({ scale, of }, k) => expect(scale * of(d)).toBeCloseTo(basis[k] ?? NaN, 5));
    }
  });

  it('covers the sphere once with its faces and weights, so a light made of the basis projects back to it', () => {
    const coefficients = [0.9, 0.2, -0.3, 0.4, 0.1, -0.15, 0.05, 0.25, -0.1];
    const radiance = (d: Vector3) =>
      SH_BASIS.reduce((sum, { scale, of }, k) => sum + (coefficients[k] ?? 0) * scale * of(d), 0);
    projected(radiance).forEach((c, k) => expect(c).toBeCloseTo(coefficients[k] ?? NaN, 2));
    for (const { normal, u, v } of CUBE_FACES) {
      const n = new Vector3(...normal);
      expect(n.dot(new Vector3(...u))).toBe(0);
      expect(n.dot(new Vector3(...v))).toBe(0);
    }
    expect(new Set(CUBE_FACES.map(({ normal }) => normal.join()))).toHaveProperty('size', 6);
  });

  it('compiles as a fragment shader, and fails on a typo', () => {
    const source = `${FRAGMENT_PREFIX}\n${shFragment(SIZE)}`;
    expect(glsl.compiles(source, 'sh-projection.frag')).toBe('');
    const broken = source.replace('textureLod( cube,', 'textureLod( cubeTypo,');
    expect(broken).toContain('cubeTypo');
    expect(glsl.compiles(broken, 'sh-projection-broken.frag')).toMatch(/undeclared identifier/);
  });

  it('writes the nine coefficients into a 9 by 1 half-float target', () => {
    const target = shTarget();
    expect([target.width, target.height]).toEqual([9, 1]);
    expect(target.depthBuffer).toBe(false);
  });
});
