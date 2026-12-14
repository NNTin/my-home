import { axisAngle, multiplyQuaternions } from './mat.mjs';

const LOW = 0.25;
const BELLY = 0.56;
const SOFT = 0.012;
const INFLUENCES = 4;
const BLEND = 0.05;
const KEYS = 24;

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

function lateralCentre(positions, height) {
  let sum = 0;
  let count = 0;
  for (let v = 0; v < positions.length / 3; v++) {
    if (positions[v * 3 + 1] > LOW * height) continue;
    sum += positions[v * 3];
    count++;
  }
  return count ? sum / count : 0;
}

export function quadrupedJoints(rig, positions) {
  const { min, max } = bounds(positions);
  const length = max[2] - min[2];
  const height = max[1];
  const centre = lateralCentre(positions, height);
  const at = ([along, up], side = 0) => [
    centre + side * rig.legHalfWidth * length,
    up * height,
    min[2] + along * length,
  ];
  const joints = [{ name: 'root', parent: -1, position: [0, 0, 0] }];
  const add = (name, parent, from, to, side = 0) => {
    joints.push({
      name,
      parent: joints.findIndex((joint) => joint.name === parent),
      position: at(from, side),
      end: at(to, side),
      side,
    });
  };
  add('body', 'root', rig.spine[0], rig.spine[1]);
  add('neck', 'body', rig.neck[0], rig.neck[1]);
  add('head', 'neck', rig.head[0], rig.head[1]);
  rig.tail.slice(0, -1).forEach((from, i) => {
    add(`tail${i + 1}`, i === 0 ? 'body' : `tail${i}`, from, rig.tail[i + 1]);
  });
  for (const { name, side, front } of LEGS) {
    const [top, middle, foot] = front ? rig.frontLeg : rig.hindLeg;
    add(`${name}Upper`, 'body', top, middle, side);
    add(`${name}Lower`, `${name}Upper`, middle, foot, side);
  }
  return { joints, centre, height, length };
}

function distance(py, pz, [, ay, az], [, by, bz]) {
  const [dy, dz] = [by - ay, bz - az];
  const span = dy * dy + dz * dz;
  const t = span ? Math.max(0, Math.min(1, ((py - ay) * dy + (pz - az) * dz) / span)) : 0;
  return Math.hypot(py - (ay + t * dy), pz - (az + t * dz));
}

export function skinWeights(positions, { joints, centre, height, length }) {
  const count = positions.length / 3;
  const indices = new Uint8Array(count * 4);
  const weights = new Float32Array(count * 4);
  const bones = joints.map((joint, index) => ({ ...joint, index })).filter((joint) => joint.end);
  const band = BLEND * length;
  for (let v = 0; v < count; v++) {
    const [x, y, z] = [positions[v * 3] - centre, positions[v * 3 + 1], positions[v * 3 + 2]];
    const near = [];
    for (const bone of bones) {
      const share = bone.side ? Math.min(1, Math.max(0, (x * bone.side) / band + 0.5)) : 1;
      if (share === 0) continue;
      let d = distance(y, z, bone.position, bone.end) / length;
      if (bone.side && y > BELLY * height) d += ((y - BELLY * height) / length) * 3;
      near.push([bone.index, share / (d + SOFT) ** 4]);
    }
    near.sort((a, b) => b[1] - a[1]);
    const taken = near.slice(0, INFLUENCES);
    const sum = taken.reduce((total, [, weight]) => total + weight, 0);
    taken.forEach(([index, weight], i) => {
      indices[v * 4 + i] = index;
      weights[v * 4 + i] = weight / sum;
    });
  }
  return { indices, weights };
}

const TWO_PI = Math.PI * 2;

const turnX = (radians) => axisAngle('x', radians);
const turnY = (radians) => axisAngle('y', radians);

function sampled(seconds, at) {
  const times = [];
  const values = [];
  for (let key = 0; key <= KEYS; key++) {
    times.push((key / KEYS) * seconds);
    values.push(...at((key % KEYS) / KEYS));
  }
  return { times, values };
}

export function walkClip({ seconds, strideMetres, swing, lift, bob, name = 'walk' }, rest) {
  const tracks = [];
  const rotation = (joint, at) => tracks.push({ joint, path: 'rotation', ...sampled(seconds, at) });
  for (const { name: leg, front, phase } of LEGS) {
    const cycle = (t) => (t + phase) * TWO_PI;
    rotation(`${leg}Upper`, (t) =>
      turnX(swing * Math.sin(cycle(t)) + (front ? 0.1 : -0.05) * Math.max(0, Math.cos(cycle(t)))),
    );
    rotation(`${leg}Lower`, (t) =>
      turnX(
        (front ? -lift : lift * 0.9) * Math.max(0, Math.cos(cycle(t))) - 0.12 * Math.sin(cycle(t)),
      ),
    );
  }
  rotation('neck', (t) => turnX(0.05 * Math.sin(t * TWO_PI * 2)));
  rotation('head', (t) => turnX(-0.04 * Math.sin(t * TWO_PI * 2)));
  rotation('tail1', (t) => turnY(0.1 * Math.sin(t * TWO_PI)));
  rotation('tail2', (t) => turnY(0.14 * Math.sin(t * TWO_PI - 0.7)));
  rotation('tail3', (t) => turnY(0.18 * Math.sin(t * TWO_PI - 1.4)));
  tracks.push({
    joint: 'body',
    path: 'translation',
    ...sampled(seconds, (t) => [
      rest.body[0],
      rest.body[1] + bob * Math.sin(t * TWO_PI * 2),
      rest.body[2],
    ]),
  });
  return { name, seconds, loop: true, strideMetres, tracks };
}

export function idleClip({ seconds }) {
  const tracks = [];
  const rotation = (joint, at) => tracks.push({ joint, path: 'rotation', ...sampled(seconds, at) });
  const look = (t) => Math.sin(t * TWO_PI) * Math.max(0, Math.sin(t * Math.PI)) ** 2;
  rotation('neck', (t) => turnY(0.22 * look(t)));
  rotation('head', (t) =>
    multiplyQuaternions(turnY(0.3 * look(t)), turnX(0.06 * Math.sin(t * TWO_PI))),
  );
  rotation('tail1', (t) => turnY(0.2 * Math.sin(t * TWO_PI * 2)));
  rotation('tail2', (t) => turnY(0.28 * Math.sin(t * TWO_PI * 2 - 0.8)));
  rotation('tail3', (t) => turnY(0.36 * Math.sin(t * TWO_PI * 2 - 1.6)));
  return { name: 'idle', seconds, loop: true, tracks };
}

export function jumpClip({ seconds }, rest) {
  const tracks = [];
  const rotation = (joint, at) => tracks.push({ joint, path: 'rotation', ...sampled(seconds, at) });
  const reach = (t) => Math.sin(Math.min(1, t * 1.25) * Math.PI);
  const tuck = (t) => Math.sin(t * Math.PI) ** 2;
  for (const { name: leg, front } of LEGS) {
    rotation(`${leg}Upper`, (t) =>
      turnX((front ? 0.9 : -0.8) * reach(t) - (front ? 0.2 : -0.3) * tuck(t)),
    );
    rotation(`${leg}Lower`, (t) => turnX((front ? -0.5 : 0.9) * tuck(t)));
  }
  rotation('neck', (t) => turnX(-0.2 * reach(t)));
  rotation('head', (t) => turnX(0.15 * reach(t)));
  rotation('tail1', (t) => turnX(-0.5 * reach(t)));
  rotation('tail2', (t) => turnX(-0.3 * reach(t)));
  tracks.push({
    joint: 'body',
    path: 'translation',
    ...sampled(seconds, (t) => [rest.body[0], rest.body[1] - 0.02 * tuck(t), rest.body[2]]),
  });
  return { name: 'jump', seconds, loop: false, tracks };
}

export function quadrupedClips(rig, skeleton) {
  const body = skeleton.joints.find((joint) => joint.name === 'body');
  const rest = { body: body.position };
  return [walkClip(rig.walk, rest), idleClip(rig.idle), jumpClip(rig.jump, rest)];
}
