import { MeshoptSimplifier } from 'meshoptimizer';
import { compose, invertAffine, multiply, transformPoint } from './mat.mjs';
import { forward, HOUSE_RIG, keptJointOf } from './humanoid.mjs';
import { paletteUv } from './palette.mjs';

const flipPoint = ([x, y, z]) => [-x, y, -z];

export function readPart(node, parentOf) {
  const primitive = node.getMesh().listPrimitives()[0];
  const skin = node.getSkin();
  const joints = skin.listJoints();
  const inverse = skin.getInverseBindMatrices();
  const matrices = joints.map((joint, i) =>
    multiply(joint.getWorldMatrix(), inverse.getElement(i, [])),
  );
  const [P, J, W] = ['POSITION', 'JOINTS_0', 'WEIGHTS_0'].map((name) =>
    primitive.getAttribute(name),
  );
  const count = P.getCount();
  const positions = new Float32Array(count * 3);
  const jointIndices = new Uint8Array(count * 4);
  const weights = new Float32Array(count * 4);
  const kept = joints.map((joint) => HOUSE_RIG.indexOf(keptJointOf(joint.getName(), parentOf)));
  for (let v = 0; v < count; v++) {
    const p = P.getElement(v, []);
    const [j, w] = [J.getElement(v, []), W.getElement(v, [])];
    const at = [0, 0, 0];
    const merged = new Map();
    j.forEach((joint, k) => {
      if (!w[k]) return;
      const q = transformPoint(matrices[joint], p);
      for (let axis = 0; axis < 3; axis++) at[axis] += w[k] * q[axis];
      merged.set(kept[joint], (merged.get(kept[joint]) ?? 0) + w[k]);
    });
    positions.set(flipPoint(at), v * 3);
    const top = [...merged].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((total, [, value]) => total + value, 0) || 1;
    top.forEach(([joint, value], k) => {
      jointIndices[v * 4 + k] = joint;
      weights[v * 4 + k] = value / sum;
    });
  }
  return {
    positions,
    joints: jointIndices,
    weights,
    indices: Uint32Array.from(primitive.getIndices().getArray()),
  };
}

export function weldAndSimplify(part, triangles) {
  const count = part.positions.length / 3;
  const keys = new Map();
  const remap = new Uint32Array(count);
  const unique = [];
  for (let v = 0; v < count; v++) {
    const p = Array.from(part.positions.subarray(v * 3, v * 3 + 3), (x) => Math.round(x * 1e5));
    const key = `${p.join(',')}|${part.joints.subarray(v * 4, v * 4 + 4).join(',')}`;
    let at = keys.get(key);
    if (at === undefined) {
      at = unique.length;
      keys.set(key, at);
      unique.push(v);
    }
    remap[v] = at;
  }
  const positions = new Float32Array(unique.length * 3);
  const joints = new Uint8Array(unique.length * 4);
  const weights = new Float32Array(unique.length * 4);
  unique.forEach((v, i) => {
    positions.set(part.positions.subarray(v * 3, v * 3 + 3), i * 3);
    joints.set(part.joints.subarray(v * 4, v * 4 + 4), i * 4);
    weights.set(part.weights.subarray(v * 4, v * 4 + 4), i * 4);
  });
  let indices = part.indices.map((index) => remap[index]);
  if (indices.length / 3 > triangles) {
    [indices] = MeshoptSimplifier.simplify(indices, positions, 3, triangles * 3, 1, []);
  }
  const used = new Map();
  const order = [];
  for (const index of indices)
    if (!used.has(index)) {
      used.set(index, order.length);
      order.push(index);
    }
  return {
    positions: Float32Array.from(
      order.flatMap((v) => Array.from(positions.subarray(v * 3, v * 3 + 3))),
    ),
    joints: Uint8Array.from(order.flatMap((v) => Array.from(joints.subarray(v * 4, v * 4 + 4)))),
    weights: Float32Array.from(
      order.flatMap((v) => Array.from(weights.subarray(v * 4, v * 4 + 4))),
    ),
    indices: Uint32Array.from(indices, (index) => used.get(index)),
  };
}

export function smoothNormals({ positions, indices }) {
  const normals = new Float32Array(positions.length);
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]];
    const p = [a, b, c].map((v) => positions.subarray(v * 3, v * 3 + 3));
    const [u, w] = [p[1].map((x, i) => x - p[0][i]), p[2].map((x, i) => x - p[0][i])];
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    for (const v of [a, b, c]) for (let i = 0; i < 3; i++) normals[v * 3 + i] += n[i];
  }
  for (let v = 0; v < normals.length; v += 3) {
    const length = Math.hypot(normals[v], normals[v + 1], normals[v + 2]) || 1;
    for (let i = 0; i < 3; i++) normals[v + i] /= length;
  }
  return normals;
}

export const dominant = (part, v) => {
  let best = 0;
  for (let k = 1; k < 4; k++) if (part.weights[v * 4 + k] > part.weights[v * 4 + best]) best = k;
  return part.joints[v * 4 + best];
};

export function triangleRegions(part, regionOfVertex) {
  const regions = [];
  for (let t = 0; t < part.indices.length; t += 3) {
    const votes = new Map();
    for (let k = 0; k < 3; k++) {
      const region = regionOfVertex(part.indices[t + k]);
      votes.set(region, (votes.get(region) ?? 0) + 1);
    }
    regions.push([...votes].sort((a, b) => b[1] - a[1])[0][0]);
  }
  return regions;
}

export function headMeasures(body, hair, eyes) {
  const head = HOUSE_RIG.indexOf('Head');
  const points = [];
  for (const part of [body, hair])
    for (let v = 0; v < part.positions.length / 3; v++)
      if (part === hair || dominant(part, v) === head)
        points.push(Array.from(part.positions.subarray(v * 3, v * 3 + 3)));
  const eyePoints = [];
  for (let v = 0; v < eyes.positions.length / 3; v++)
    eyePoints.push(Array.from(eyes.positions.subarray(v * 3, v * 3 + 3)));
  const eyeY =
    (Math.min(...eyePoints.map((p) => p[1])) + Math.max(...eyePoints.map((p) => p[1]))) / 2;
  const faceZ = Math.min(...eyePoints.map((p) => p[2]));
  const slice = points.filter((p) => Math.abs(p[1] - eyeY) < 0.02);
  const halfWidth = Math.max(...slice.map((p) => Math.abs(p[0])));
  const [zMin, zMax] = [Math.min(...slice.map((p) => p[2])), Math.max(...slice.map((p) => p[2]))];
  const topY = Math.max(...points.filter((p) => Math.abs(p[0]) < 0.03).map((p) => p[1]));
  return {
    eyeY,
    faceZ,
    halfWidth,
    headCentreZ: (zMin + zMax) / 2,
    headHalfDepth: (zMax - zMin) / 2,
    topY,
  };
}

export function assemble(parts) {
  const out = { positions: [], normals: [], uvs: [], joints: [], weights: [], indices: [] };
  for (const part of parts) {
    const copies = new Map();
    part.regions.forEach((region, t) => {
      for (let k = 0; k < 3; k++) {
        const v = part.indices[t * 3 + k];
        const key = `${v} ${region}`;
        let at = copies.get(key);
        if (at === undefined) {
          at = out.positions.length / 3;
          copies.set(key, at);
          out.positions.push(...part.positions.slice(v * 3, v * 3 + 3));
          out.normals.push(...part.normals.slice(v * 3, v * 3 + 3));
          out.uvs.push(...paletteUv(region));
          out.joints.push(...part.joints.slice(v * 4, v * 4 + 4));
          out.weights.push(...part.weights.slice(v * 4, v * 4 + 4));
        }
        out.indices.push(at);
      }
    });
  }
  return out;
}

export function skinner(skeleton, part) {
  const rest = forward(skeleton).map(({ rotation, position }) =>
    invertAffine(compose(position, rotation, [1, 1, 1])),
  );
  return (pose, keep = () => true) => {
    const matrices = forward(skeleton, pose).map(({ rotation, position }, i) =>
      multiply(compose(position, rotation, [1, 1, 1]), rest[i]),
    );
    const out = [];
    for (let v = 0; v < part.positions.length / 3; v++) {
      if (!keep(v)) continue;
      const p = part.positions.subarray(v * 3, v * 3 + 3);
      const at = [0, 0, 0];
      for (let k = 0; k < 4; k++) {
        const w = part.weights[v * 4 + k];
        if (!w) continue;
        const q = transformPoint(matrices[part.joints[v * 4 + k]], p);
        for (let axis = 0; axis < 3; axis++) at[axis] += w * q[axis];
      }
      out.push(at);
    }
    return out;
  };
}

export function fitSpeed(samples) {
  const n = samples.length;
  const [mt, mz] = [0, 1].map((k) => samples.reduce((sum, sample) => sum + sample[k], 0) / n);
  const num = samples.reduce((sum, [t, z]) => sum + (t - mt) * (z - mz), 0);
  const den = samples.reduce((sum, [t]) => sum + (t - mt) ** 2, 0);
  return num / den;
}

export function stanceOf(frames, seconds, heightOf) {
  const heights = frames.map(heightOf);
  const floor = Math.min(...heights);
  const swing = heights.findIndex((height) => height > floor + 0.05);
  const order = [
    ...frames.slice(swing).map((frame, i) => ({ ...frame, i: swing + i })),
    ...frames.slice(1, swing + 1).map((frame, i) => ({ ...frame, t: frame.t + seconds, i: i + 1 })),
  ];
  return order.filter(({ i }) => heights[i] <= floor + 0.01);
}
