import { normalizeAngle, rotate } from '@my-home/shared';

export interface PlanTransform {
  yaw: number;
  tx: number;
  tz: number;
  ty: number;
}

export interface Correction {
  dx: number;
  dz: number;
  dyaw: number;
  pivotX: number;
  pivotZ: number;
}

export const IDENTITY: PlanTransform = { yaw: 0, tx: 0, tz: 0, ty: 0 };

export function toHome(t: PlanTransform, x: number, y: number, z: number) {
  const [rx, rz] = rotate([x, z], t.yaw);
  return { x: rx + t.tx, y: y + t.ty, z: rz + t.tz };
}

export function toXr(t: PlanTransform, x: number, y: number, z: number) {
  const [rx, rz] = rotate([x - t.tx, z - t.tz], -t.yaw);
  return { x: rx, y: y - t.ty, z: rz };
}

export const headingOf = (forwardX: number, forwardZ: number) => Math.atan2(-forwardX, -forwardZ);

export function priorFrom(
  figure: { x: number; z: number; y: number; yaw: number },
  camera: { x: number; z: number; forwardX: number; forwardZ: number },
  floorY: number,
): PlanTransform {
  const yaw = normalizeAngle(figure.yaw - headingOf(camera.forwardX, camera.forwardZ));
  const [rx, rz] = rotate([camera.x, camera.z], yaw);
  return { yaw, tx: figure.x - rx, tz: figure.z - rz, ty: figure.y - floorY };
}

export function corrected(t: PlanTransform, c: Correction): PlanTransform {
  const [rx, rz] = rotate([t.tx - c.pivotX, t.tz - c.pivotZ], c.dyaw);
  return {
    yaw: normalizeAngle(t.yaw + c.dyaw),
    tx: rx + c.pivotX + c.dx,
    tz: rz + c.pivotZ + c.dz,
    ty: t.ty,
  };
}

export function applyCorrection(c: Correction, x: number, z: number) {
  const [rx, rz] = rotate([x - c.pivotX, z - c.pivotZ], c.dyaw);
  return { x: rx + c.pivotX + c.dx, z: rz + c.pivotZ + c.dz };
}

export const scaled = (c: Correction, f: number): Correction => ({
  dx: c.dx * f,
  dz: c.dz * f,
  dyaw: c.dyaw * f,
  pivotX: c.pivotX,
  pivotZ: c.pivotZ,
});

export function between(a: PlanTransform, b: PlanTransform, x: number, z: number) {
  const pa = toHome(a, x, 0, z);
  const pb = toHome(b, x, 0, z);
  return {
    moveM: Math.hypot(pb.x - pa.x, pb.z - pa.z),
    turnRad: Math.abs(normalizeAngle(b.yaw - a.yaw)),
  };
}

export function afterReset(
  t: PlanTransform,
  origin: { x: number; y: number; z: number; yaw: number },
): PlanTransform {
  const [rx, rz] = rotate([origin.x, origin.z], t.yaw);
  return {
    yaw: normalizeAngle(t.yaw + origin.yaw),
    tx: t.tx + rx,
    tz: t.tz + rz,
    ty: t.ty + origin.y,
  };
}
