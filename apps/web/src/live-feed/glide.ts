import type { LiveDevice, LiveEntity } from '@my-home/shared/live';

export interface Shown {
  x: number;
  y: number;
  z: number;
  yaw: number | undefined;
  levelId: string | undefined;
  device?: LiveDevice | undefined;
}

export interface Glide {
  from: Shown;
  to: Shown;
  start: number;
}

export const GLIDE_MS = 150;
export const SNAP_METRES = 1.5;

const TURN = Math.PI * 2;

export const shownOf = ({ pose }: LiveEntity): Shown => ({
  ...pose.position,
  yaw: pose.yaw,
  levelId: pose.levelId,
  device: pose.device,
});

export function turnBetween(from: number, to: number): number {
  const turn = (((to - from) % TURN) + TURN) % TURN;
  return turn > Math.PI ? turn - TURN : turn;
}

const sameDevice = (a: LiveDevice | undefined, b: LiveDevice | undefined) =>
  a?.height === b?.height && a?.pitch === b?.pitch && a?.roll === b?.roll;

export const samePlace = (a: Shown, b: Shown) =>
  a.x === b.x &&
  a.y === b.y &&
  a.z === b.z &&
  a.yaw === b.yaw &&
  a.levelId === b.levelId &&
  sameDevice(a.device, b.device);

const apart = (a: Shown, b: Shown) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

export function sample(glide: Glide, now: number): Shown {
  const t = Math.min(1, Math.max(0, (now - glide.start) / GLIDE_MS));
  if (t >= 1) return glide.to;
  const { from, to } = glide;
  const mix = (a: number, b: number) => a + (b - a) * t;
  return {
    x: mix(from.x, to.x),
    y: mix(from.y, to.y),
    z: mix(from.z, to.z),
    yaw:
      from.yaw === undefined || to.yaw === undefined
        ? to.yaw
        : from.yaw + turnBetween(from.yaw, to.yaw) * t,
    levelId: t < 0.5 ? from.levelId : to.levelId,
    device:
      from.device && to.device
        ? {
            height: mix(from.device.height, to.device.height),
            pitch: mix(from.device.pitch, to.device.pitch),
            roll: from.device.roll + turnBetween(from.device.roll, to.device.roll) * t,
          }
        : to.device,
  };
}

export function retarget(glide: Glide | undefined, to: Shown, now: number): Glide {
  const from = glide ? sample(glide, now) : to;
  if (apart(from, to) > SNAP_METRES) return { from: to, to, start: now };
  return { from, to, start: now };
}

export const gliding = (glide: Glide, now: number) => now - glide.start < GLIDE_MS;

export function hueOf(entityId: string): number {
  let hash = 0;
  for (const char of entityId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash % 360;
}

export const colourOf = (entityId: string) => `hsl(${hueOf(entityId)}, 70%, 50%)`;
