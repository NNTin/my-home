import type { ParamValues } from './params';

export const SPOT_POSTURES = ['stand', 'sit', 'lie'] as const;
export type SpotPosture = (typeof SPOT_POSTURES)[number];

export const SPOT_ACTIVITIES = [
  'code',
  'type',
  'browse',
  'cook',
  'eat',
  'meet',
  'read',
  'build',
  'idle',
  'wait',
  'operate',
  'monitor',
  'arrive',
] as const;
export type SpotActivity = (typeof SPOT_ACTIVITIES)[number];

export interface AgentSpot {
  at: [number, number];
  yaw: number;
  posture: SpotPosture;
  activity: SpotActivity;
}

export type SpotsOf = (values: ParamValues) => AgentSpot[];

export const SPOT_REACH = 0.35;
export const SEAT_PITCH = 0.6;
export const FACING_THE_PIECE = 0;
export const FACING_ITS_FRONT = Math.PI;

const numberOf = (values: ParamValues, key: string, fallback = 0) => {
  const value = values[key];
  return typeof value === 'number' ? value : fallback;
};

export const sizeOfSpots = (values: ParamValues) => {
  const diameter = numberOf(values, 'diameter');
  return {
    width: numberOf(values, 'width', diameter),
    depth: numberOf(values, 'depth', numberOf(values, 'length', diameter)),
  };
};

export const inFront =
  (posture: SpotPosture, activity: SpotActivity, reach = SPOT_REACH): SpotsOf =>
  (values) => [
    {
      at: [0, sizeOfSpots(values).depth / 2 + reach],
      yaw: FACING_THE_PIECE,
      posture,
      activity,
    },
  ];

export const onTheSeat =
  (activity: SpotActivity, posture: SpotPosture = 'sit'): SpotsOf =>
  () => [{ at: [0, 0], yaw: FACING_ITS_FRONT, posture, activity }];

export const seatsAlong = (length: number, pitch = SEAT_PITCH) =>
  Math.max(1, Math.floor(length / pitch));

const offsets = (count: number, length: number) =>
  Array.from({ length: count }, (_, i) => -length / 2 + (length / count) * (i + 0.5));

export const seatsAround =
  (activity: SpotActivity, reach = SPOT_REACH, pitch = SEAT_PITCH): SpotsOf =>
  (values) => {
    const { width, depth } = sizeOfSpots(values);
    const long = seatsAlong(width, pitch);
    const short = depth >= 2 * pitch ? seatsAlong(depth, pitch) : depth >= pitch ? 1 : 0;
    const front = offsets(long, width).map((x): AgentSpot => ({
      at: [x, depth / 2 + reach],
      yaw: 0,
      posture: 'sit',
      activity,
    }));
    const back = offsets(long, width).map((x): AgentSpot => ({
      at: [x, -depth / 2 - reach],
      yaw: Math.PI,
      posture: 'sit',
      activity,
    }));
    const ends = offsets(short, depth).flatMap((z): AgentSpot[] => [
      { at: [width / 2 + reach, z], yaw: Math.PI / 2, posture: 'sit', activity },
      { at: [-width / 2 - reach, z], yaw: -Math.PI / 2, posture: 'sit', activity },
    ]);
    return [...front, ...back, ...ends];
  };

export const seatsOnIt =
  (activity: SpotActivity, arms = 0.15): SpotsOf =>
  (values) => {
    const { width, depth } = sizeOfSpots(values);
    const seat = width - 2 * arms;
    return offsets(seatsAlong(seat), seat).map((x) => ({
      at: [x, depth / 6],
      yaw: FACING_ITS_FRONT,
      posture: 'sit',
      activity,
    }));
  };
