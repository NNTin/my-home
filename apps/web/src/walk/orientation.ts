import { normalizeAngle } from '../geom/geometry';
import { MAX_PITCH, yawFromCompass } from './figure';

const RAD = Math.PI / 180;

export interface DeviceAngles {
  alpha: number;
  beta: number;
  gamma: number;
}

export interface CameraOrientation {
  bearing: number;
  pitch: number;
  roll: number;
}

export const degrees360 = (deg: number) => ((deg % 360) + 360) % 360;
export const degrees180 = (deg: number) => {
  const d = degrees360(deg);
  return d > 180 ? d - 360 : d;
};

export function cameraOrientation(angles: DeviceAngles, screenAngle = 0): CameraOrientation {
  const [a, b, g] = [angles.alpha * RAD, angles.beta * RAD, angles.gamma * RAD];
  const [ca, sa, cb, sb, cg, sg] = [
    Math.cos(a),
    Math.sin(a),
    Math.cos(b),
    Math.sin(b),
    Math.cos(g),
    Math.sin(g),
  ];
  const x = [ca * cg - sa * sb * sg, sa * cg + ca * sb * sg, -cb * sg] as const;
  const y = [-sa * cb, ca * cb, sb] as const;
  const z = [ca * sg + sa * sb * cg, sa * sg - ca * sb * cg, cb * cg] as const;
  const view = [-z[0], -z[1], -z[2]] as const;
  const t = screenAngle * RAD;
  const top = [0, 1, 2].map((i) => Math.sin(t) * x[i]! + Math.cos(t) * y[i]!) as [
    number,
    number,
    number,
  ];

  const pitch = Math.asin(Math.max(-1, Math.min(1, view[2])));
  const flat = Math.hypot(view[0], view[1]) < 0.2;
  const [east, north] = flat ? [top[0], top[1]] : [view[0], view[1]];
  const bearing = degrees360(Math.atan2(east, north) / RAD);

  const right = [Math.cos(bearing * RAD), -Math.sin(bearing * RAD), 0] as const;
  const up = [
    -Math.sin(pitch) * Math.sin(bearing * RAD),
    -Math.sin(pitch) * Math.cos(bearing * RAD),
    Math.cos(pitch),
  ] as const;
  const dot = (p: readonly number[], q: readonly number[]) =>
    p[0]! * q[0]! + p[1]! * q[1]! + p[2]! * q[2]!;
  const roll = flat ? 0 : Math.atan2(dot(top, right), dot(top, up));
  return { bearing, pitch, roll: Object.is(roll, -0) ? 0 : roll };
}

export interface OrientationSample {
  alpha: number | null;
  beta: number | null;
  gamma: number | null;
  absolute: boolean;
  webkitCompassHeading?: number | undefined;
  webkitCompassAccuracy?: number | undefined;
}

export interface SensorReading {
  magneticBearing: number;
  pitch: number | undefined;
  roll: number | undefined;
  accuracy: number | undefined;
}

export function sensorReading(
  sample: OrientationSample,
  screenAngle = 0,
): SensorReading | undefined {
  const tilt =
    sample.beta !== null && sample.gamma !== null
      ? cameraOrientation(
          { alpha: sample.alpha ?? 0, beta: sample.beta, gamma: sample.gamma },
          screenAngle,
        )
      : undefined;
  if (typeof sample.webkitCompassHeading === 'number' && sample.webkitCompassHeading >= 0) {
    return {
      magneticBearing: degrees360(sample.webkitCompassHeading + screenAngle),
      pitch: tilt?.pitch,
      roll: tilt?.roll,
      accuracy: sample.webkitCompassAccuracy,
    };
  }
  if (!sample.absolute || sample.alpha === null) return undefined;
  return {
    magneticBearing: tilt?.bearing ?? degrees360(360 - sample.alpha - screenAngle),
    pitch: tilt?.pitch,
    roll: tilt?.roll,
    accuracy: undefined,
  };
}

export interface CompassSettings {
  northBearing: number;
  declination: number;
  calibration: number;
}

export const trueBearing = (
  magneticBearing: number,
  s: Pick<CompassSettings, 'declination' | 'calibration'>,
) => degrees360(magneticBearing + s.declination + s.calibration);

export interface FollowTarget {
  yaw: number | undefined;
  pitch: number | undefined;
}

export const clampPitch = (pitch: number) => Math.max(-MAX_PITCH, Math.min(MAX_PITCH, pitch));

export function tiltReading(
  sample: Pick<OrientationSample, 'alpha' | 'beta' | 'gamma'>,
  screenAngle = 0,
): { pitch: number; roll: number } | undefined {
  if (sample.beta === null || sample.gamma === null) return undefined;
  const { pitch, roll } = cameraOrientation(
    { alpha: sample.alpha ?? 0, beta: sample.beta, gamma: sample.gamma },
    screenAngle,
  );
  return { pitch, roll };
}

export function followTarget(
  reading: SensorReading,
  settings: CompassSettings,
): FollowTarget & { yaw: number } {
  return {
    yaw: yawFromCompass(trueBearing(reading.magneticBearing, settings), settings.northBearing),
    pitch: reading.pitch === undefined ? undefined : clampPitch(reading.pitch),
  };
}

export const bearingOfYaw = (yaw: number, northBearing: number) =>
  degrees360((-yaw * 180) / Math.PI - northBearing);

export function calibrationOffset(
  modelYaw: number,
  magneticBearing: number,
  settings: Pick<CompassSettings, 'northBearing' | 'declination'>,
): number {
  const wanted = bearingOfYaw(modelYaw, settings.northBearing);
  return degrees180(wanted - magneticBearing - settings.declination);
}

export const SMOOTHING_SECONDS = 0.075;
export const DEAD_BAND = 1.5 * RAD;
export const REST_BAND = 0.2 * RAD;

export interface Eased {
  value: number;
  moving: boolean;
}

export function easeAngle(
  current: number,
  target: number,
  dt: number,
  moving: boolean,
  seconds = SMOOTHING_SECONDS,
): Eased {
  const diff = normalizeAngle(target - current);
  if (!moving && Math.abs(diff) <= DEAD_BAND) return { value: current, moving: false };
  const value = normalizeAngle(current + diff * (1 - Math.exp(-dt / seconds)));
  return { value, moving: Math.abs(normalizeAngle(target - value)) > REST_BAND };
}

export function accuracyLabel(accuracy: number | undefined): { text: string; poor: boolean } {
  if (accuracy === undefined) return { text: 'accuracy unknown', poor: false };
  if (accuracy < 0) return { text: 'compass unreliable', poor: true };
  return { text: `±${Math.round(accuracy)}°`, poor: accuracy > 20 };
}
