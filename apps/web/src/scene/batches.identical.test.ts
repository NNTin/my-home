import { HomeModel } from '@my-home/shared';
import { Matrix4, type BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import { buildHome } from '../builder/buildHome';
import {
  batchKey,
  IDENTITY,
  partItems,
  shellItems,
  transform,
  type DrawItem,
  type Matrix,
} from '../builder/drawList';
import type { DrawShape } from '../builder/partShape';
import { furniture } from '../catalog/furniture';
import { farSegments, segmentsAround } from '../builder/segments';
import { farDetailOf } from '../graphics/farDetail';
import { batches, finishHasTexture, shapeGeometry } from './batches';
import { boxProjection, planar } from './batchUvs';

function uvsOf(g: BufferGeometry, project: typeof boxProjection) {
  const position = g.getAttribute('position');
  const normal = g.getAttribute('normal');
  const uv: number[] = [];
  for (let i = 0; i < position.count; i++) {
    uv.push(
      ...project(
        position.getX(i),
        position.getY(i),
        position.getZ(i),
        normal.getX(i),
        normal.getY(i),
        normal.getZ(i),
      ),
    );
  }
  return uv;
}

const roundRadius = (shape: DrawShape) =>
  shape.kind === 'cylinder'
    ? shape.diameter / 2
    : shape.kind === 'lathe'
      ? Math.max(...shape.profile.map(([r]) => r))
      : 0;

const farAround = (shape: DrawShape) => {
  const radius = roundRadius(shape);
  const near = segmentsAround(radius * 2);
  const far = radius > 0 ? farSegments(radius, near) : near;
  return far < near ? far : undefined;
};

function withThree(items: readonly DrawItem[], textured: boolean, far = false) {
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (const item of items) {
    const around = far ? farAround(item.shape) : undefined;
    if (far && around === undefined) continue;
    const g = shapeGeometry(item.shape, around);
    const local = !item.uv && item.shape.kind !== 'prism' && item.shape.kind !== 'surface';
    if (textured && local) uv.push(...uvsOf(g, boxProjection));
    g.applyMatrix4(new Matrix4().fromArray(item.matrix));
    if (textured && !local) uv.push(...uvsOf(g, item.uv ? planar(item.uv) : boxProjection));
    const from = position.length / 3;
    const count = g.getAttribute('position').count;
    position.push(...g.getAttribute('position').array);
    normal.push(...g.getAttribute('normal').array);
    if (g.index) index.push(...Array.from(g.index.array, (n) => n + from));
    else for (let k = 0; k < count; k++) index.push(from + k);
  }
  return { position, normal, uv, index };
}

const bits = (values: ArrayLike<number>) =>
  Buffer.from(Float32Array.from(values).buffer).toString('hex');

function expectTheSameBytes(items: readonly DrawItem[]) {
  let compared = 0;
  for (const batch of batches(items)) {
    const own = items.filter((item) => batchKey(item) === batch.key);
    const textured = finishHasTexture(batch.finish) || batch.texture !== undefined;
    const three = withThree(own, textured);
    const far = withThree(own, textured, true);
    const g = batch.geometry;
    const near = three.position.length / 3;
    const part = (name: string, size: number, from: number, to?: number) =>
      bits(g.getAttribute(name).array.slice(from * size, to === undefined ? undefined : to * size));
    expect(part('position', 3, 0, near)).toBe(bits(three.position));
    expect(part('normal', 3, 0, near)).toBe(bits(three.normal));
    expect(Array.from(g.index?.array ?? [])).toEqual(three.index);
    expect(g.hasAttribute('uv')).toBe(textured);
    if (textured) expect(part('uv', 2, 0, near)).toBe(bits(three.uv));
    expect(part('position', 3, near)).toBe(bits(far.position));
    expect(part('normal', 3, near)).toBe(bits(far.normal));
    if (textured) expect(part('uv', 2, near)).toBe(bits(far.uv));
    expect(farDetailOf(g) !== undefined).toBe(far.position.length > 0);
    if (far.position.length > 0) {
      const expected: number[] = [];
      let [nearFrom, farFrom, farVertex] = [0, 0, near];
      for (const item of own) {
        const nearCount = withThree([item], false).index.length;
        if (farAround(item.shape) === undefined)
          expected.push(...three.index.slice(nearFrom, nearFrom + nearCount));
        else {
          const one = withThree([item], false, true);
          expected.push(...one.index.map((k) => k + farVertex));
          farVertex += one.position.length / 3;
          farFrom += one.index.length;
        }
        nearFrom += nearCount;
      }
      expect(farFrom).toBe(far.index.length);
      expect(Array.from(farDetailOf(g)?.index.array ?? [])).toEqual(expected);
    }
    compared += own.length;
  }
  expect(compared).toBe(items.length);
}

const scene = buildHome(HomeModel.parse(structuredClone(realHomeJson)));

const TURNED = transform([1.25, -0.4, 3.1], 0.7);
const MIRRORED: Matrix = [-1.5, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 2, 0, 0.3, 1.1, -2, 1];

const lone = (shape: DrawShape, matrix: Matrix, finish = 'part'): DrawItem => ({
  id: 'lone',
  group: { kind: 'placement', id: 'p' },
  closed: true,
  shape,
  matrix,
  finish,
  tint: '#8090a0',
  castShadow: true,
  receiveShadow: true,
});

describe('the merged geometry, against one three.js geometry per shape', () => {
  it('holds the same bytes for the house', () => {
    expectTheSameBytes(shellItems(scene));
    expectTheSameBytes(shellItems(scene, { planColours: true }));
  });

  it('holds the same bytes for every catalogue piece', () => {
    const kinds = new Set<string>();
    for (const type of furniture.categories.flatMap((c) => c.types)) {
      const parts = furniture.resolve(type.id)?.parts ?? [];
      const items = partItems(parts, type.id, { kind: 'placement', id: type.id }, TURNED);
      for (const item of items) kinds.add(item.shape.kind);
      expectTheSameBytes(items);
    }
    expect([...kinds].sort()).toEqual(
      expect.arrayContaining(['box', 'cylinder', 'lathe', 'profile', 'roundedBox']),
    );
  });

  it.each([
    ['a flat box', { kind: 'box', size: [1.2, 0, 0.4] }],
    ['a box turned inside out', { kind: 'box', size: [-1, 0.5, -0.25] }],
    ['a cylinder', { kind: 'cylinder', diameter: 0.37, height: 1.9 }],
    ['a flat cylinder', { kind: 'cylinder', diameter: 0.5, height: 0 }],
    ['an upside-down cylinder', { kind: 'cylinder', diameter: 0.5, height: -0.3 }],
    ['a cylinder without a radius', { kind: 'cylinder', diameter: 0, height: 1 }],
  ] as [string, DrawShape][])('holds the same bytes for %s', (_, shape) => {
    for (const matrix of [IDENTITY, TURNED, MIRRORED]) {
      expectTheSameBytes([lone(shape, matrix)]);
      expectTheSameBytes([lone(shape, matrix, 'tile.light-60')]);
    }
  });
});
