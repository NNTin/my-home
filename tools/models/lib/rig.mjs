export const LEGS = [
  { name: 'hindLeft', side: -1, front: false, phase: 0 },
  { name: 'frontLeft', side: -1, front: true, phase: 0.25 },
  { name: 'hindRight', side: 1, front: false, phase: 0.5 },
  { name: 'frontRight', side: 1, front: true, phase: 0.75 },
];

export function bounds(positions) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    const axis = i % 3;
    if (positions[i] < min[axis]) min[axis] = positions[i];
    if (positions[i] > max[axis]) max[axis] = positions[i];
  }
  return { min, max };
}

export function smooth(a, b, value) {
  const t = Math.min(1, Math.max(0, (value - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export function quadrupedJoints(rig, positions) {
  const { min, max } = bounds(positions);
  const length = max[2] - min[2];
  const height = max[1];
  const at = ([along, up], x = 0) => [x * length, up * height, min[2] + along * length];
  const joints = [{ name: 'root', parent: -1, position: [0, 0, 0] }];
  const add = (name, parent, position) => {
    joints.push({ name, parent: joints.findIndex((joint) => joint.name === parent), position });
  };
  add('body', 'root', at(rig.chest));
  add('neck', 'body', at(rig.neck));
  add('head', 'neck', at(rig.head));
  add('leftEar', 'head', at(rig.ear, -0.08));
  add('rightEar', 'head', at(rig.ear, 0.08));
  rig.tail.forEach((point, i) => add(`tail${i + 1}`, i === 0 ? 'body' : `tail${i}`, at(point)));
  for (const { name, side, front } of LEGS) {
    const { points, centre } = front ? rig.frontLeg : rig.hindLeg;
    const x = centre + side * rig.legHalfWidth;
    for (const [i, suffix] of ['Upper', 'Lower', 'Paw'].entries())
      add(name + suffix, 'root', at(points[i], x));
  }
  return { joints, height, length, minZ: min[2], rig };
}

function legAt(x, z, rig) {
  const front = z < 0.5;
  const { centre } = front ? rig.frontLeg : rig.hindLeg;
  const side = x < centre ? -1 : 1;
  return LEGS.find((leg) => leg.front === front && leg.side === side);
}

export function levelPaws(positions, { rig, height, length, minZ }) {
  const feet = new Map(LEGS.map((leg) => [leg, []]));
  for (let i = 0; i < positions.length; i += 3) {
    const z = (positions[i + 2] - minZ) / length;
    if (positions[i + 1] < 0.25 * height && z < rig.tail[1][0])
      feet.get(legAt(positions[i] / length, z, rig)).push(i + 1);
  }
  for (const vertices of feet.values()) {
    const low = Math.min(...vertices.map((i) => positions[i]));
    for (const i of vertices) positions[i] -= low * (1 - smooth(0.09, 0.25, positions[i] / height));
  }
}

function influences(x, y, z, rig) {
  const tail = smooth(0.761, 0.82, z) * (1 - smooth(0.45, 0.65, y));
  if (z > 0.79 || (z > 0.755 && y > 0.35)) {
    const bend = smooth(0.27, 0.46, y);
    const tip = 1 - smooth(0.12, 0.29, y);
    return {
      body: 1 - tail,
      tail1: tail * bend,
      tail2: tail * (1 - bend - tip),
      tail3: tail * tip,
    };
  }
  const face = (1 - smooth(0.09, 0.22, z)) * smooth(0.48, 0.65, y);
  const neck = Math.max(face, (1 - smooth(0.19, 0.35, z)) * smooth(0.53, 0.69, y));
  if (neck > 0) {
    const head = Math.max(face, smooth(0.64, 0.8, y) * (1 - smooth(0.15, 0.26, z)));
    const ear = smooth(0.88, 0.96, y) * smooth(0.035, 0.075, Math.abs(x));
    return {
      body: 1 - neck,
      neck: neck * (1 - head),
      head: neck * head * (1 - ear),
      [x < 0 ? 'leftEar' : 'rightEar']: neck * head * ear,
    };
  }
  const { name, front } = legAt(x, z, rig);
  const centre = front ? rig.frontLeg.centre : rig.hindLeg.centre;
  const outside = smooth(0.015, 0.083, Math.abs(x - centre));
  const limb =
    (1 - smooth(0.235, 0.54, y)) *
    (1 - smooth(0.18, 0.28, y) * (1 - outside)) *
    (front ? 1 - smooth(0.31, 0.41, z) : smooth(0.51, 0.605, z));
  const arm = front ? (1 - smooth(0.22, 0.42, y)) * (1 - smooth(0.32, 0.42, z)) : 0;
  const joint = Math.max(arm, limb);
  const paw = 1 - (front ? smooth(0.11, 0.19, y) : smooth(0.09, 0.16, y));
  const upper = front ? smooth(0.23, 0.38, y) : smooth(0.16, 0.36, y);
  return {
    body: 1 - joint,
    [name + 'Upper']: joint * upper,
    [name + 'Lower']: joint * (1 - upper - paw),
    [name + 'Paw']: joint * paw,
  };
}

export function neighbours(positions, triangles) {
  const vertices = new Map();
  const links = [];
  for (let i = 0; i < positions.length; i += 3) {
    const key = positions.subarray(i, i + 3).join();
    if (!vertices.has(key)) vertices.set(key, new Set());
    links.push(vertices.get(key));
  }
  for (let i = 0; i < triangles.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const a = triangles[i + k],
        b = triangles[i + ((k + 1) % 3)];
      links[a].add(b);
      links[b].add(a);
    }
  }
  return links;
}

function blend(weights, links, v) {
  const result = {};

  for (const other of links[v]) {
    for (const [name, w] of Object.entries(weights[other]))
      result[name] = (result[name] ?? 0) + w / links[v].size;
  }
  for (const [name, w] of Object.entries(weights[v])) result[name] = (result[name] ?? 0) + w;
  return strongest(result);
}

function strongest(result) {
  const kept = Object.entries(result)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4);
  const sum = kept.reduce((value, [, w]) => value + w, 0);
  return Object.fromEntries(kept.map(([name, w]) => [name, w / sum]));
}

function wristWeights(arm, name, y, z, offset) {
  const outside = smooth(0, 0.06, Math.abs(offset));
  const grip =
    (1 - smooth(0.18 + 0.025 * outside, 0.29 + 0.065 * outside, y)) * (1 - smooth(0.32, 0.38, z));
  if (grip === 0) return arm;
  const lower = smooth(0.09, 0.157, y);
  for (const key of Object.keys(arm)) arm[key] *= 1 - grip;
  arm[name + 'Lower'] = (arm[name + 'Lower'] ?? 0) + grip * lower;
  arm[name + 'Paw'] = (arm[name + 'Paw'] ?? 0) + grip * (1 - lower);
  return strongest(arm);
}

export function skinWeights(positions, { joints, rig, height, length, minZ }, triangles) {
  const count = positions.length / 3;
  const indices = new Uint8Array(count * 4);
  const weights = new Float32Array(count * 4);
  const byName = new Map(joints.map(({ name }, i) => [name, i]));
  const links = neighbours(positions, triangles);
  let skin = Array.from({ length: count }, (_, v) => {
    const x = positions[v * 3] / length;
    const y = positions[v * 3 + 1] / height;
    const z = (positions[v * 3 + 2] - minZ) / length;
    return influences(x, y, z, rig);
  });
  for (let pass = 0; pass < 22; pass++) {
    skin = skin.map((current, v) => {
      const y = positions[v * 3 + 1] / height;
      const z = (positions[v * 3 + 2] - minZ) / length;
      if (z > 0.79 && y < 0.18) return current;
      if (pass >= 9 && (y < 0.125 || y > 0.45 || z > 0.39)) return current;
      if (y <= 0.09 || y >= 0.65 || !links[v].size) return current;
      const mixed = blend(skin, links, v);
      const keep = smooth(0.09, 0.18, y);
      if (keep >= 1) return mixed;
      const paw = legAt(positions[v * 3] / length, z, rig).name + 'Paw';
      for (const key of Object.keys(mixed)) mixed[key] *= keep;
      mixed[paw] = (mixed[paw] ?? 0) + 1 - keep;
      return strongest(mixed);
    });
  }
  skin.forEach((current, v) => {
    const z = (positions[v * 3 + 2] - minZ) / length;
    const leg = legAt(positions[v * 3] / length, z, rig);
    const weightsForLeg = leg.front
      ? wristWeights(
          current,
          leg.name,
          positions[v * 3 + 1] / height,
          z,
          positions[v * 3] / length - rig.frontLeg.centre,
        )
      : current;
    Object.entries(weightsForLeg).forEach(([name, weight], i) => {
      indices[v * 4 + i] = byName.get(name);
      weights[v * 4 + i] = weight;
    });
  });
  return { indices, weights };
}

export function closeEyes(positions, eyes) {
  const delta = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    const x = Math.abs(positions[i] - eyes.centre) - eyes.offset;
    const seam = eyes.height + 0.06 * x + 6 * x * x;
    const y = positions[i + 1] - seam;
    const lid =
      (1 - smooth(0.013, 0.02, Math.abs(x))) *
      (1 - smooth(0.012, 0.02, Math.abs(y))) *
      smooth(0, 0.016, eyes.front - positions[i + 2]);
    delta[i + 1] = -0.89 * y * lid;
  }
  return delta;
}
