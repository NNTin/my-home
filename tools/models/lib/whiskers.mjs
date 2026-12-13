import { neighbours, smooth } from './rig.mjs';

const SIDES = 4;
const SEGMENTS = 7;
const STRANDS = 6;

function softenProjections(positions, normals, triangles, muzzle) {
  const links = neighbours(positions, triangles);
  const patches = [];
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i] - muzzle[0];
    const y = positions[i + 1] - muzzle[1];
    const z = positions[i + 2] - muzzle[2];
    const brow = smooth(0.064, 0.075, y) * (1 - smooth(0.023, 0.031, z)) * smooth(0.012, 0.025, x);
    const cheek =
      smooth(0.011, 0.019, Math.abs(x)) *
      (1 - smooth(0.007, 0.023, z)) *
      (1 - smooth(0.008, 0.018, y));
    const weight = Math.max(brow, cheek);
    if (weight > 0 && links[i / 3].size) patches.push({ i, weight, passes: brow > 0 ? 9 : 60 });
  }
  relax(positions, links, patches, 60);
  relax(normals, links, patches, 6);
  for (const { i } of patches) {
    const length = Math.hypot(normals[i], normals[i + 1], normals[i + 2]);
    if (length > 0) for (let axis = 0; axis < 3; axis++) normals[i + axis] /= length;
  }
}

function relax(values, links, patches, iterations) {
  const next = values.slice();
  for (let pass = 0; pass < iterations; pass++) {
    for (const { i, weight, passes } of patches) {
      if (pass >= passes) continue;
      const adjacent = links[i / 3];
      for (let axis = 0; axis < 3; axis++) {
        let sum = 0;
        for (const v of adjacent) sum += values[v * 3 + axis];
        const from = values[i + axis];
        next[i + axis] = from + 0.7 * weight * (sum / adjacent.size - from);
      }
    }
    values.set(next);
  }
}

function nearest(positions, [x, y, z]) {
  let best = Infinity;
  let index = 0;
  for (let i = 0; i < positions.length; i += 3) {
    const d = (positions[i] - x) ** 2 + (positions[i + 1] - y) ** 2 + (positions[i + 2] - z) ** 2;
    if (d < best) {
      best = d;
      index = i / 3;
    }
  }
  return index;
}

function strand(mesh, root, side, index) {
  const height = index / (STRANDS - 1);
  const length = 0.036 + 0.013 * Math.sin(height * Math.PI) + 0.004 * Math.sin(13 * height + side);
  const slope = 0.024 * height - 0.012 + 0.003 * Math.cos(index * 5 + side);
  const first = mesh.points.length / 3;
  for (let k = 0; k <= SEGMENTS; k++) {
    const t = k / SEGMENTS;
    const radius = 0.00032 * (1 - 0.91 * t);
    const x = root[0] + side * length * t;
    const y = root[1] + slope * t - 0.017 * t * t;
    const z = root[2] - 0.012 * Math.sin(2.2 * t) + 0.021 * t * t;
    for (let j = 0; j < SIDES; j++) {
      const angle = (side * 2 * Math.PI * j) / SIDES;
      const dy = Math.cos(angle);
      const dz = Math.sin(angle);
      mesh.points.push(x, y + radius * dy, z + radius * dz);
      mesh.normals.push(0, dy, dz);
      if (!k) continue;
      const start = first + SIDES * (k - 1);
      const a = start + j,
        b = start + ((j + 1) % SIDES);
      mesh.faces.push(a, b, a + SIDES, b, b + SIDES, a + SIDES);
    }
  }
}

function append(accessor, extra) {
  const before = accessor.getArray();
  const after = new before.constructor(before.length + extra.length);
  after.set(before);
  after.set(extra, before.length);
  accessor.setArray(after);
}

export function addWhiskers(primitive, muzzle) {
  const positions = primitive.getAttribute('POSITION');
  const xyz = positions.getArray();
  const indices = primitive.getIndices();
  const normals = primitive.getAttribute('NORMAL');
  softenProjections(xyz, normals.getArray(), indices.getArray(), muzzle);
  const mesh = { points: [], normals: [], faces: [] };
  const anchors = [];
  const uv = primitive.getAttribute('TEXCOORD_0');
  const white = uv.getElement(nearest(xyz, [0, 0.16, -0.14]), []);
  for (const side of [-1, 1]) {
    for (let i = 0; i < STRANDS; i++) {
      const root = [
        muzzle[0] + side * 0.014,
        muzzle[1] + (0.008 * i) / (STRANDS - 1),
        muzzle[2] - 0.003 * Math.cos(3 * i),
      ];
      const pad = nearest(xyz, root);
      strand(mesh, root, side, i);
      for (let v = 0; v < (SEGMENTS + 1) * SIDES; v++) anchors.push(pad);
    }
  }
  const start = positions.getCount();
  append(
    indices,
    mesh.faces.map((v) => v + start),
  );
  append(positions, mesh.points);
  append(normals, mesh.normals);
  append(
    uv,
    anchors.flatMap(() => white),
  );
  for (const name of ['JOINTS_0', 'WEIGHTS_0']) {
    const attribute = primitive.getAttribute(name);
    append(
      attribute,
      anchors.flatMap((i) => attribute.getElement(i, [])),
    );
  }
  for (const target of primitive.listTargets())
    append(target.getAttribute('POSITION'), new Float32Array(mesh.points.length));
}
