import { multiplyQuaternions as mulQ, nlerp } from './mat.mjs';

export const SIDES = ['l', 'r'];

export const HOUSE_RIG = [
  'root',
  'pelvis',
  'spine_01',
  'spine_02',
  'spine_03',
  'neck_01',
  'Head',
  ...SIDES.flatMap((s) => [
    `clavicle_${s}`,
    `upperarm_${s}`,
    `lowerarm_${s}`,
    `hand_${s}`,
    `index_01_${s}`,
    `thumb_01_${s}`,
  ]),
  ...SIDES.flatMap((s) => [`thigh_${s}`, `calf_${s}`, `foot_${s}`, `ball_${s}`]),
];

const FINGER = /^(index|middle|ring|pinky)_\d+(_leaf)?_([lr])$/;
const THUMB = /^thumb_\d+(_leaf)?_([lr])$/;

export function keptJointOf(name, parentOf) {
  const finger = FINGER.exec(name);
  if (finger) return `index_01_${finger[3]}`;
  const thumb = THUMB.exec(name);
  if (thumb) return `thumb_01_${thumb[2]}`;
  let at = name;
  while (at !== undefined && !HOUSE_RIG.includes(at)) at = parentOf(at);
  if (at === undefined) throw new Error(`the joint ${name} has no kept ancestor`);
  return at;
}

export const conjugate = ([x, y, z, w]) => [-x, -y, -z, w];

export function normalizeQ(q) {
  const length = Math.hypot(...q) || 1;
  return q.map((value) => value / length);
}

export function rotate(q, [vx, vy, vz]) {
  const [x, y, z, w] = q;
  const [tx, ty, tz] = [2 * (y * vz - z * vy), 2 * (z * vx - x * vz), 2 * (x * vy - y * vx)];
  return [
    vx + w * tx + (y * tz - z * ty),
    vy + w * ty + (z * tx - x * tz),
    vz + w * tz + (x * ty - y * tx),
  ];
}

export function aroundAxis([ax, ay, az], radians) {
  const length = Math.hypot(ax, ay, az) || 1;
  const s = Math.sin(radians / 2) / length;
  return [ax * s, ay * s, az * s, Math.cos(radians / 2)];
}

const sub = (a, b) => a.map((value, i) => value - b[i]);
const add = (a, b) => a.map((value, i) => value + b[i]);
const scale = (a, k) => a.map((value) => value * k);
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const length3 = (a) => Math.hypot(...a);
const unit = (a) => scale(a, 1 / (length3(a) || 1));

export const vec = { sub, add, scale, dot: dot3, cross: cross3, length: length3, unit };

export function fromTo(a, b) {
  const [u, v] = [unit(a), unit(b)];
  const d = dot3(u, v);
  if (d < -0.999999) {
    const axis = Math.abs(u[0]) < 0.9 ? cross3(u, [1, 0, 0]) : cross3(u, [0, 1, 0]);
    return aroundAxis(axis, Math.PI);
  }
  const c = cross3(u, v);
  return normalizeQ([c[0], c[1], c[2], 1 + d]);
}

export function slerpish(a, b, t) {
  return nlerp(a, b, t);
}

export function skeletonOf(joints) {
  const index = new Map(joints.map((joint, i) => [joint.name, i]));
  return { joints, index };
}

export function forward(skeleton, pose = {}) {
  const worlds = [];
  skeleton.joints.forEach((joint, i) => {
    const local = pose[joint.name] ?? {};
    const rotation = local.rotation ?? joint.rotation;
    const translation = local.translation ?? joint.translation;
    const parent = joint.parent < 0 ? undefined : worlds[joint.parent];
    if (!parent) worlds[i] = { rotation: normalizeQ(rotation), position: [...translation] };
    else
      worlds[i] = {
        rotation: normalizeQ(mulQ(parent.rotation, rotation)),
        position: add(parent.position, rotate(parent.rotation, translation)),
      };
  });
  return worlds;
}

export function localFromWorld(skeleton, worldRotations) {
  return skeleton.joints.map((joint, i) =>
    joint.parent < 0
      ? worldRotations[i]
      : normalizeQ(mulQ(conjugate(worldRotations[joint.parent]), worldRotations[i])),
  );
}

export function poseFromLocals(skeleton, locals, pelvisTranslation) {
  const pose = {};
  skeleton.joints.forEach((joint, i) => {
    if (joint.parent < 0) return;
    pose[joint.name] = { rotation: locals[i] };
  });
  if (pelvisTranslation) pose.pelvis = { ...pose.pelvis, translation: pelvisTranslation };
  return pose;
}

export function turnWorld(skeleton, pose, name, turn) {
  const worlds = forward(skeleton, pose);
  const i = skeleton.index.get(name);
  const joint = skeleton.joints[i];
  const parent = worlds[joint.parent].rotation;
  const wanted = mulQ(turn, worlds[i].rotation);
  return {
    ...pose,
    [name]: { ...pose[name], rotation: normalizeQ(mulQ(conjugate(parent), wanted)) },
  };
}

export function placeJoint(skeleton, pose, name, worldPosition) {
  const worlds = forward(skeleton, pose);
  const i = skeleton.index.get(name);
  const parent = worlds[skeleton.joints[i].parent];
  const local = rotate(conjugate(parent.rotation), sub(worldPosition, parent.position));
  return { ...pose, [name]: { ...pose[name], translation: local } };
}

export function reach(skeleton, pose, [upper, lower, end], target, pole) {
  const worlds = forward(skeleton, pose);
  const [iu, il, ie] = [upper, lower, end].map((name) => skeleton.index.get(name));
  const [S, E, H] = [worlds[iu].position, worlds[il].position, worlds[ie].position];
  const [a, b] = [length3(sub(E, S)), length3(sub(H, E))];
  const toTarget = sub(target, S);
  const c = Math.min(Math.max(length3(toTarget), Math.abs(a - b) + 1e-4), a + b - 1e-4);
  const d = unit(toTarget);
  const cosA = (a * a + c * c - b * b) / (2 * a * c);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const side = unit(sub(pole, scale(d, dot3(pole, d))));
  const elbow = add(S, add(scale(d, a * cosA), scale(side, a * sinA)));
  const q1 = fromTo(sub(E, S), sub(elbow, S));
  const upperWorld = normalizeQ(mulQ(q1, worlds[iu].rotation));
  const handAfter = add(S, rotate(q1, sub(H, S)));
  const reached = add(S, scale(d, c));
  const q2 = fromTo(sub(handAfter, elbow), sub(reached, elbow));
  const lowerWorld = normalizeQ(mulQ(q2, mulQ(q1, worlds[il].rotation)));
  const endWorld = normalizeQ(mulQ(q2, mulQ(q1, worlds[ie].rotation)));
  const parentOfUpper = worlds[skeleton.joints[iu].parent].rotation;
  return {
    ...pose,
    [upper]: {
      ...pose[upper],
      rotation: normalizeQ(mulQ(conjugate(parentOfUpper), upperWorld)),
    },
    [lower]: { ...pose[lower], rotation: normalizeQ(mulQ(conjugate(upperWorld), lowerWorld)) },
    [end]: { ...pose[end], rotation: normalizeQ(mulQ(conjugate(lowerWorld), endWorld)) },
  };
}

export function blendPoses(a, b, t) {
  const out = {};
  for (const name of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const [x, y] = [a[name] ?? {}, b[name] ?? {}];
    const joint = {};
    if (x.rotation && y.rotation) joint.rotation = nlerp(x.rotation, y.rotation, t);
    else if (x.rotation || y.rotation) joint.rotation = x.rotation ?? y.rotation;
    if (x.translation && y.translation)
      joint.translation = x.translation.map((value, k) => value * (1 - t) + y.translation[k] * t);
    else if (x.translation || y.translation) joint.translation = x.translation ?? y.translation;
    out[name] = joint;
  }
  return out;
}

function sampleChannel(times, values, size, seconds) {
  const last = times.length - 1;
  if (seconds <= times[0]) return values.slice(0, size);
  if (seconds >= times[last]) return values.slice(last * size, last * size + size);
  let key = 0;
  while (key < last - 1 && times[key + 1] <= seconds) key++;
  const t = (seconds - times[key]) / (times[key + 1] - times[key]);
  const [a, b] = [
    values.slice(key * size, key * size + size),
    values.slice((key + 1) * size, (key + 1) * size + size),
  ];
  return size === 4 ? nlerp(a, b, t) : a.map((value, i) => value * (1 - t) + b[i] * t);
}

export function readClip(animation) {
  const channels = [];
  let duration = 0;
  let times = [];
  for (const channel of animation.listChannels()) {
    const sampler = channel.getSampler();
    const input = Array.from(sampler.getInput().getArray());
    const output = Array.from(sampler.getOutput().getArray());
    const path = channel.getTargetPath();
    if (input.length > times.length) times = input;
    duration = Math.max(duration, input[input.length - 1]);
    channels.push({
      joint: channel.getTargetNode().getName(),
      path,
      times: input,
      values: output,
      size: path === 'rotation' ? 4 : 3,
    });
  }
  return { name: animation.getName(), duration, times, channels };
}

export function sampleClip(clip, seconds) {
  const pose = {};
  for (const channel of clip.channels) {
    if (channel.path === 'scale') continue;
    pose[channel.joint] = {
      ...pose[channel.joint],
      [channel.path]: sampleChannel(channel.times, channel.values, channel.size, seconds),
    };
  }
  return pose;
}

export function retargetPose({ source, target, sourcePose, pelvisScale }) {
  const sourceRest = forward(source);
  const sourceNow = forward(source, sourcePose);
  const targetRest = forward(target);
  const worlds = target.joints.map((joint, i) => {
    if (joint.parent < 0) return targetRest[i].rotation;
    const s = source.index.get(joint.name);
    if (s === undefined) return undefined;
    const delta = mulQ(sourceNow[s].rotation, conjugate(sourceRest[s].rotation));
    return normalizeQ(mulQ(delta, targetRest[i].rotation));
  });
  target.joints.forEach((joint, i) => {
    if (worlds[i] === undefined) worlds[i] = normalizeQ(mulQ(worlds[joint.parent], joint.rotation));
  });
  const locals = localFromWorld(target, worlds);
  const pelvis =
    sourcePose.pelvis?.translation ?? source.joints[source.index.get('pelvis')].translation;
  return poseFromLocals(target, locals, scale(pelvis, pelvisScale));
}
