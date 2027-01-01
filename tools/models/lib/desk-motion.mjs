import { multiplyQuaternions as mulQ } from './mat.mjs';
import {
  aroundAxis,
  blendPoses,
  conjugate,
  forward,
  normalizeQ,
  reach,
  rotate,
  turnWorld,
  vec,
} from './humanoid.mjs';

export const DESK = 0.75;
export const CHAIR_SEAT = 0.46;
export const DAYBED = 0.5;
export const KEYBOARD_ABOVE_DESK = 0.03;

const smooth = (x) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

const arm = (side) => [`upperarm_${side}`, `lowerarm_${side}`, `hand_${side}`];
const outward = (side) => (side === 'l' ? -1 : 1);

function sampled(seconds, fps, at) {
  const count = Math.max(2, Math.round(seconds * fps) + 1);
  return Array.from({ length: count }, (_, i) => {
    const t = (i / (count - 1)) * seconds;
    return { t, pose: at(t) };
  });
}

function bow(skeleton, pose, radians, share = [0.4, 0.6]) {
  const a = turnWorld(skeleton, pose, 'neck_01', aroundAxis([1, 0, 0], -radians * share[0]));
  return turnWorld(skeleton, a, 'Head', aroundAxis([1, 0, 0], -radians * share[1]));
}

function jointAt(skeleton, pose, name) {
  return forward(skeleton, pose)[skeleton.index.get(name)];
}

function hands(skeleton, pose, targetOf) {
  let out = pose;
  for (const side of ['l', 'r']) {
    const pole = [outward(side) * 0.45, -1, 0.7];
    out = reach(skeleton, out, arm(side), targetOf(side), pole);
  }
  return out;
}

export function typeClip({ skeleton, seated, seatMetres }) {
  const seconds = 0.8;
  const keyboard = DESK + KEYBOARD_ABOVE_DESK - (CHAIR_SEAT - seatMetres);
  const shoulder = jointAt(skeleton, seated, 'upperarm_l').position;
  const base = bow(skeleton, seated, (10 * Math.PI) / 180);
  const frames = sampled(seconds, 10, (t) =>
    hands(skeleton, base, (side) => {
      const phase = side === 'l' ? 0 : Math.PI;
      const tap = 0.012 * Math.max(0, Math.sin((2 * Math.PI * t) / seconds + phase));
      return [outward(side) * 0.15, keyboard + tap, shoulder[2] - 0.36];
    }),
  );
  return { name: 'type', loop: true, seconds, frames, keyboardMetres: keyboard };
}

export function readClip({ skeleton, seated }) {
  const seconds = 4;
  const shoulder = jointAt(skeleton, seated, 'upperarm_l').position;
  const held = hands(skeleton, seated, (side) => [
    outward(side) * 0.1,
    shoulder[1] - 0.3,
    shoulder[2] - 0.3,
  ]);
  const frames = sampled(seconds, 10, (t) => {
    const sway = ((4 * Math.PI) / 180) * Math.sin((2 * Math.PI * t) / seconds);
    const bowed = bow(skeleton, held, (18 * Math.PI) / 180);
    return turnWorld(skeleton, bowed, 'Head', aroundAxis([0, 1, 0], sway));
  });
  return { name: 'read', loop: true, seconds, frames };
}

export function nodClip({ skeleton, seated }) {
  const seconds = 2.4;
  const frames = sampled(seconds, 10, (t) => {
    const angle = t < 1.6 ? ((12 * Math.PI) / 180) * Math.sin((Math.PI * t) / 0.8) ** 2 : 0;
    return bow(skeleton, seated, angle);
  });
  return { name: 'nod', loop: true, seconds, frames };
}

export function waveClip({ skeleton, standing }) {
  const seconds = 1.6;
  const shoulder = jointAt(skeleton, standing, 'upperarm_r').position;
  const head = jointAt(skeleton, standing, 'Head').position;
  const raisedAt = (dx) =>
    reach(
      skeleton,
      standing,
      arm('r'),
      [shoulder[0] + 0.2 + dx, head[1] + 0.06, shoulder[2] - 0.06],
      [1, -0.6, 0.5],
    );
  const frames = sampled(seconds, 15, (t) => {
    const up = smooth(t / 0.4) * (1 - smooth((t - 1.2) / 0.4));
    const wave = t > 0.4 && t < 1.2 ? 0.07 * Math.sin((2 * Math.PI * 2 * (t - 0.4)) / 0.8) : 0;
    return blendPoses(standing, raisedAt(wave), up);
  });
  return { name: 'wave', loop: false, seconds, frames };
}

function setPelvis(skeleton, pose, rotation, position) {
  const root = jointAt(skeleton, pose, 'root');
  return {
    ...pose,
    pelvis: {
      rotation: normalizeQ(mulQ(conjugate(root.rotation), rotation)),
      translation: rotate(conjugate(root.rotation), vec.sub(position, root.position)),
    },
  };
}

const LEGS = ['thigh', 'calf', 'foot', 'ball'].flatMap((joint) => [`${joint}_l`, `${joint}_r`]);

function straightLegs(skeleton, pose) {
  const out = { ...pose };
  for (const name of LEGS)
    out[name] = { rotation: skeleton.joints[skeleton.index.get(name)].rotation };
  out.pelvis = { ...pose.pelvis, rotation: skeleton.joints[skeleton.index.get('pelvis')].rotation };
  return out;
}

export function lieDownClip({ skeleton, standing, seated, seatMetres, lowestY }) {
  const seconds = 2;
  const flat = straightLegs(skeleton, standing);
  const idlePelvis = jointAt(skeleton, standing, 'pelvis');
  const sitPelvis = jointAt(skeleton, seated, 'pelvis');
  const sitAt = [
    -sitPelvis.position[0],
    sitPelvis.position[1] + (DAYBED - seatMetres),
    -sitPelvis.position[2],
  ];
  const yaw = aroundAxis([0, 1, 0], Math.PI);
  const backwards = aroundAxis([1, 0, 0], -Math.PI / 2);
  const lying = (height) =>
    setPelvis(
      skeleton,
      flat,
      mulQ(backwards, mulQ(yaw, jointAt(skeleton, flat, 'pelvis').rotation)),
      [0, height, -0.7],
    );
  const guess = DAYBED + 0.12;
  const lieHeight = guess + (DAYBED - lowestY(lying(guess)));
  const lieAt = [0, lieHeight, -0.7];
  const at = (t) => {
    const [turn, sit, lie] = [smooth(t / 0.6), smooth((t - 0.6) / 0.6), smooth((t - 1.2) / 0.8)];
    const body = blendPoses(blendPoses(standing, seated, sit), flat, lie);
    const base = jointAt(skeleton, body, 'pelvis').rotation;
    const turned = mulQ(aroundAxis([0, 1, 0], Math.PI * turn), base);
    const rotation = mulQ(aroundAxis([1, 0, 0], (-Math.PI / 2) * lie), turned);
    const place = vec.add(
      vec.scale(vec.add(vec.scale(idlePelvis.position, 1 - sit), vec.scale(sitAt, sit)), 1 - lie),
      vec.scale(lieAt, lie),
    );
    return setPelvis(skeleton, body, rotation, place);
  };
  return {
    name: 'lie-down',
    loop: false,
    seconds,
    frames: sampled(seconds, 15, at),
    seatMetres: DAYBED,
  };
}
