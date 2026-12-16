import { axisAngle, multiplyQuaternions } from './mat.mjs';
import { LEGS, smooth } from './rig.mjs';

const TAU = 2 * Math.PI;

const pitch = (angle) => axisAngle('x', angle);
const yaw = (angle) => axisAngle('y', angle);
const turn = (x, y) => multiplyQuaternions(yaw(y), pitch(x));
const offset = ([x, y, z], dy, dz) => [x, y + dy, z + dz];
const direction = (a, b) => Math.atan2(a[2] - b[2], a[1] - b[1]);
const span = (a, b) => Math.hypot(b[1] - a[1], b[2] - a[2]);

function hinge(a, b, upper, lower, front) {
  const reach = Math.max(1e-6, span(a, b));
  const along = (reach * reach + upper * upper - lower * lower) / (2 * reach);
  const bend =
    (front ? 1 : -1) * Math.min(0.049, Math.sqrt(Math.max(0, upper * upper - along * along)));
  const y = (b[1] - a[1]) / reach;
  const z = (b[2] - a[2]) / reach;
  const knee = offset(a, along * y + bend * z, along * z - bend * y);
  knee[1] = Math.max(0.055, knee[1]);
  return knee;
}

function solveLeg(
  rest,
  { name, front },
  hip,
  { lift = 0, travel = 0, roll = 0, tuck = 0, lowerElbow = 0 },
) {
  const [a, b, c] = ['Upper', 'Lower', 'Paw'].map((suffix) => rest[name + suffix]);
  const paw = offset(c, lift, travel);
  const middle = hinge(hip, paw, span(a, b), span(b, c), front);
  middle[1] += (hip[1] - 0.086 - middle[1]) * tuck - lowerElbow;
  middle[2] += (hip[2] + 0.012 - middle[2]) * tuck;
  return {
    [name + 'Upper']: {
      translation: hip,
      rotation: pitch(direction(hip, middle) - direction(a, b)),
    },
    [name + 'Lower']: {
      translation: middle,
      rotation: pitch(direction(middle, paw) - direction(b, c)),
    },
    [name + 'Paw']: { translation: paw, rotation: pitch(roll) },
  };
}

function pose(rest, motion) {
  const {
    rise = 0,
    shift = 0,
    back = 0,
    tilt = 0,
    look = 0,
    nod = 0,
    tail = 0,
    sway = 0,
    flick = 0,
    ear = 0,
    step,
  } = motion;
  const body = offset(rest.body, rise, back);
  body[0] += shift;
  const joints = {
    body: { translation: body, rotation: pitch(tilt) },
    neck: { rotation: turn(-tilt * 0.46 + nod * 0.5, look * 0.4) },
    head: { rotation: turn(-tilt * 0.54 + nod * 0.5, look * 0.6) },
    leftEar: { rotation: axisAngle('z', ear) },
    rightEar: { rotation: axisAngle('z', -ear * 0.35) },
    tail1: { rotation: turn(-tail - tilt, sway) },
    tail2: { rotation: turn(-tail * 0.15, flick) },
    tail3: { rotation: turn(tail * 0.2, flick * 0.8) },
  };
  for (const leg of LEGS) {
    const foot = step?.(leg) ?? {};
    const top = rest[leg.name + 'Upper'];
    const y = top[1] - rest.body[1],
      z = top[2] - rest.body[2];
    const hip = [
      top[0] + shift,
      body[1] + y * Math.cos(tilt) - z * Math.sin(tilt),
      body[2] + y * Math.sin(tilt) + z * Math.cos(tilt) + (foot.shoulder ?? 0),
    ];
    Object.assign(joints, solveLeg(rest, leg, hip, foot));
  }
  return joints;
}

function clip(skeleton, name, { seconds, strideMetres }, motion) {
  const rest = Object.fromEntries(skeleton.joints.map((joint) => [joint.name, joint.position]));
  const keys = name === 'walk' || name === 'run' || name === 'groom' ? 48 : 32;
  const times = Array.from({ length: keys + 1 }, (_, k) => (seconds * k) / keys);
  const frames = times.map((_, k) => pose(rest, motion(k / keys)));
  const tracks = [];
  for (const [joint, channels] of Object.entries(frames[0])) {
    for (const path of Object.keys(channels)) {
      const values = frames.flatMap((frame) => frame[joint][path]);
      tracks.push({ joint, path, times, values });
    }
  }
  return {
    name,
    seconds,
    loop: name === 'walk' || name === 'run' || name === 'idle' || name === 'turn',
    strideMetres,
    tracks,
  };
}

function walk({ strideMetres, lift, bob }, t) {
  const angle = t * TAU;
  return {
    rise: -0.009 - bob * Math.cos(2 * angle),
    tilt: 0.022 * Math.sin(2 * angle),
    nod: 0.028 * Math.sin(2 * angle - 0.4),
    look: 0.038 * Math.sin(angle),
    tail: 0.59 + 0.055 * Math.sin(2 * angle - 0.8),
    sway: 0.18 * Math.sin(angle),
    flick: 0.14 * Math.sin(angle - 1.1),
    step: ({ phase, front }) => {
      const cycle = (t + 1 - phase) % 1;
      const stance = 7 / 12;
      const swing = Math.max(0, (cycle - stance) / (1 - stance));
      const travel = strideMetres * (cycle - stance / 2 - smooth(0, 1, swing));
      const arc = Math.sin(Math.PI * swing) ** 2;
      return {
        travel,
        lift: lift * arc,
        shoulder: travel * (front ? 0.32 : 0.22),
        roll: -0.32 * arc * Math.cos(Math.PI * swing),
      };
    },
  };
}

const GALLOP = { hindLeft: 0, hindRight: 0.12, frontLeft: 0.5, frontRight: 0.62 };
const GALLOP_STANCE = 0.3;

function run({ strideMetres, lift, bob }, t) {
  const angle = t * TAU;
  return {
    rise: -0.006 + bob * Math.cos(2 * TAU * (t - 0.46)),
    tilt: 0.07 * Math.sin(angle - 1.2),
    nod: -0.05 * Math.sin(angle - 1.2),
    tail: 0.32 + 0.08 * Math.sin(angle - 2),
    sway: 0.06 * Math.sin(angle),
    flick: 0.2 * Math.sin(angle - 1.4),
    ear: -0.12,
    step: ({ name, front }) => {
      const cycle = (t + 1 - GALLOP[name]) % 1;
      const swing = Math.max(0, (cycle - GALLOP_STANCE) / (1 - GALLOP_STANCE));
      const travel = strideMetres * (cycle - GALLOP_STANCE / 2 - smooth(0, 1, swing));
      const arc = Math.sin(Math.PI * swing) ** 2;
      return {
        travel,
        lift: lift * arc,
        shoulder: travel * (front ? 0.35 : 0.25),
        roll: -0.5 * arc * Math.cos(Math.PI * swing),
        tuck: front ? 0.35 * arc : 0,
      };
    },
  };
}

function pivot(t) {
  return {
    rise: -0.006,
    tail: 0.43,
    sway: 0.18 * Math.sin(t * TAU),
    step: ({ phase }) => ({
      lift: 0.022 * Math.max(0, Math.sin((t - phase) * TAU)) ** 2,
    }),
  };
}

function idle(t) {
  const angle = t * TAU;
  return {
    rise: 0.0015 * Math.sin(2 * angle),
    nod: 0.045 * Math.sin(angle),
    look: 0.52 * Math.sin(angle) * Math.sin(t * Math.PI) ** 2,
    tail: 0.19 + 0.09 * Math.sin(angle),
    sway: 0.23 * Math.sin(2 * angle),
    flick: 0.31 * Math.sin(2 * angle - 0.8),
    ear: 0.3 * Math.sin(Math.PI * smooth(0.28, 0.36, t)) ** 2,
  };
}

function restPose(t, sitting) {
  const ease = smooth(0, 1, t);
  const fold = smooth(0, 0.8, t);
  return {
    back: (sitting ? 0.052 : 0.008) * fold,
    tilt: sitting ? 0.63 * fold : 0.07 * Math.sin(Math.PI * ease),
    rise: sitting ? -0.009 * ease : -0.089 * ease,
    nod: sitting ? 0.15 * ease : -0.33 * ease,
    tail: 0.19 + (sitting ? 0.77 : 0.66) * fold,
    sway: 0.83 * ease,
    flick: 0.72 * ease,
    step: ({ front }) => {
      const shift = front ? smooth(0.36, 0.95, t) : smooth(0, 0.36, t);
      return {
        travel: (front ? (sitting ? 0.026 : -0.018) : -0.038) * shift,
        lift: 0.012 * Math.sin(Math.PI * shift) ** 2,
      };
    },
  };
}

function fold(t) {
  const sit = restPose(1, true);
  const lie = restPose(1, false);
  const ease = smooth(0, 1, t);
  const between = (from, to) => from + (to - from) * ease;
  return {
    ...lie,
    tilt: between(sit.tilt, lie.tilt),
    rise: between(sit.rise, lie.rise),
    back: between(sit.back, lie.back),
    tail: between(sit.tail, lie.tail),
    nod: between(sit.nod, lie.nod) - 0.16 * Math.sin(Math.PI * ease),
    step: (leg) => {
      if (!leg.front) return sit.step(leg);
      const reach = leg.side < 0 ? smooth(0, 0.5, t) : smooth(0.42, 0.92, t);
      const start = sit.step(leg).travel;
      return {
        travel: start + (lie.step(leg).travel - start) * reach,
        lift: 0.014 * Math.sin(Math.PI * reach) ** 2,
      };
    },
  };
}

function lounge(t) {
  const lie = restPose(1, false);
  const reach = smooth(0.1, 0.85, t);
  const lift = Math.sin(Math.PI * reach);
  return {
    ...lie,
    shift: 0.008 * lift,
    look: -0.26 * reach,
    nod: lie.nod + 0.16 * reach - 0.1 * lift,
    sway: lie.sway + 0.12 * reach,
    step: (leg) => {
      const foot = lie.step(leg);
      if (leg.name !== 'frontLeft') return foot;
      return {
        travel: foot.travel - 0.096 * reach,
        shoulder: -0.024 * reach,
        lowerElbow: 0.024 * reach,
        lift: 0.015 * lift ** 2,
      };
    },
  };
}

function groom(t) {
  const sit = restPose(1, true);
  const weight = smooth(0, 0.16, t) * (1 - smooth(0.85, 1, t));
  const reach = smooth(0.125, 0.375, t) * (1 - smooth(0.67, 0.92, t));
  const lick = Math.sin(TAU * smooth(0.34, 0.7, t)) ** 2;
  const bow = smooth(0.12, 0.37, t) * (1 - smooth(0.69, 0.94, t));
  return {
    ...sit,
    shift: 0.012 * weight,
    tilt: sit.tilt - 0.19 * bow,
    back: sit.back - 0.023 * bow,
    nod: sit.nod - 0.91 * bow - 0.13 * lick,
    look: 0.57 * bow,
    ear: 0.18 * Math.sin(Math.PI * smooth(0.03, 0.3, t)) ** 2,
    flick: sit.flick + 0.21 * Math.sin(TAU * t),
    step: (leg) => {
      const foot = sit.step(leg);
      if (leg.name !== 'frontLeft') return foot;
      return {
        travel: foot.travel - 0.083 * reach,
        lift: 0.152 * reach + 0.001 * lick,
        roll: 1.48 * reach,
        shoulder: -0.015 * reach,
        tuck: 0.62 * reach,
      };
    },
  };
}

function jump(t, up) {
  const flight = smooth(0.2, 0.8, t);
  const air = Math.sin(Math.PI * flight);
  const dip =
    Math.sin(Math.PI * smooth(0, 0.25, t)) ** 2 + Math.sin(Math.PI * smooth(0.75, 1, t)) ** 2;
  const tilt = (up ? 0.36 : -0.32) * air;
  return {
    rise: -0.034 * dip + 0.016 * air,
    tilt,
    tail: 0.22 + 0.55 * air,
    sway: 0.1 * air,
    nod: -tilt * 0.45,
    step: ({ front }) => ({
      travel: (front ? -0.11 : 0.105) * air,
      lift: (front ? 0.08 : 0.066) * air,
      roll: (front ? 0.28 : -0.3) * air,
      shoulder: (front ? -0.024 : 0.018) * air,
    }),
  };
}

export function quadrupedClips(rig, skeleton) {
  return [
    clip(skeleton, 'walk', rig.walk, (t) => walk(rig.walk, t)),
    clip(skeleton, 'run', rig.run, (t) => run(rig.run, t)),
    clip(skeleton, 'turn', rig.turn, pivot),
    clip(skeleton, 'idle', rig.idle, idle),
    clip(skeleton, 'jump-up', rig.jump, (t) => jump(t, true)),
    clip(skeleton, 'jump-down', rig.jump, (t) => jump(t, false)),
    clip(skeleton, 'sit', rig.rest, (t) => restPose(t, true)),
    clip(skeleton, 'lie', rig.rest, (t) => restPose(t, false)),
    clip(skeleton, 'fold', rig.fold, fold),
    clip(skeleton, 'lounge', rig.lounge, lounge),
    clip(skeleton, 'groom', rig.groom, groom),
  ];
}
