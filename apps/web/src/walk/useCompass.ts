import type { PhotoSensors } from '@my-home/shared';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { inScope } from '../scope/scope';
import type { Figure } from './figure';
import {
  bearingOfYaw,
  calibrationOffset,
  clampPitch,
  degrees180,
  followTarget,
  sensorReading,
  tiltReading,
  type CompassSettings,
  type FollowTarget,
  type OrientationSample,
  type SensorReading,
} from './orientation';
import { storedIfPossible } from '../storage/storedIfPossible';

export type CameraMode = 'manual' | 'sensors';

export type FollowStatus = 'off' | 'waiting' | 'on' | 'paused';

export type Refusal = 'denied' | 'unavailable' | 'no-events';

export interface CompassState {
  supported: boolean;
  mode: CameraMode;
  heading: FollowStatus;
  tilt: FollowStatus;
  held: boolean;
  refusal: Refusal | undefined;
  accuracy: number | undefined;
  calibration: number;
  setMode(mode: CameraMode): void;
  calibrateTo(yaw: number): boolean;
  resetCalibration(): void;
  snapshot(): PhotoSensors;
}

export const NO_EVENTS_MS = 2000;
export const CALIBRATION_KEY = 'my-home.compass.calibration';
export const CAMERA_MODE_KEY = 'my-home.walk.cameraMode';

type PermissionRequest = { requestPermission(): Promise<'granted' | 'denied'> };

const asksPermission = (event: object): event is PermissionRequest =>
  'requestPermission' in event && typeof event.requestPermission === 'function';

const permissionRequest = () => {
  if (typeof DeviceOrientationEvent === 'undefined' || !asksPermission(DeviceOrientationEvent))
    return undefined;
  const event = DeviceOrientationEvent;
  return () => event.requestPermission();
};

export const needsPermission = () => permissionRequest() !== undefined;

export function storedCameraMode(): CameraMode {
  try {
    return localStorage.getItem(CAMERA_MODE_KEY) === 'sensors' ? 'sensors' : 'manual';
  } catch {
    return 'manual';
  }
}

function storeCameraMode(mode: CameraMode) {
  storedIfPossible(() => {
    if (mode === 'manual') localStorage.removeItem(CAMERA_MODE_KEY);
    else localStorage.setItem(CAMERA_MODE_KEY, mode);
  });
}

export function screenAngle(): number {
  const modern = typeof screen !== 'undefined' ? screen.orientation?.angle : undefined;
  if (typeof modern === 'number') return modern;
  const legacy: unknown = window.orientation;
  return typeof legacy === 'number' ? (legacy + 360) % 360 : 0;
}

function storedCalibration(): number {
  try {
    const value = Number(localStorage.getItem(CALIBRATION_KEY));
    return Number.isFinite(value) ? degrees180(value) : 0;
  } catch {
    return 0;
  }
}

function storeCalibration(value: number) {
  storedIfPossible(() => {
    if (value === 0) localStorage.removeItem(CALIBRATION_KEY);
    else localStorage.setItem(CALIBRATION_KEY, String(value));
  });
}

interface Last {
  compass?: { sample: OrientationSample; reading: SensorReading; screenAngle: number };
  tilt?: { sample: OrientationSample; pitch: number; roll: number; screenAngle: number };
}

interface Options {
  northBearing: number;
  declination: number;
  setFollow(target: FollowTarget | undefined): void;
  getFigure(): Figure;
  held?: boolean;
  initialMode?: CameraMode;
}

type Heard = 'waiting' | 'on';
const statusOf = (wanted: boolean, paused: boolean, heard: Heard): FollowStatus =>
  !wanted ? 'off' : paused ? 'paused' : heard;

export function useCompass({
  northBearing,
  declination,
  setFollow,
  getFigure,
  held = false,
  initialMode = 'manual',
}: Options): CompassState {
  const supported = typeof DeviceOrientationEvent !== 'undefined';
  const [wanted, setWanted] = useState(
    () => initialMode === 'sensors' && supported && !needsPermission(),
  );
  const [refusal, setRefusal] = useState<Refusal>();
  const [heardCompass, setHeardCompass] = useState<Heard>('waiting');
  const [heardTilt, setHeardTilt] = useState<Heard>('waiting');
  const [accuracy, setAccuracy] = useState<number>();
  const [calibration, setCalibrationState] = useState(storedCalibration);
  const [paused, setPaused] = useState(false);

  const last = useRef<Last>({});
  const live = useRef(false);
  const settings = useRef<CompassSettings>({ northBearing, declination, calibration });

  const chosen = useRef(false);
  const startsWithSensors = useEffectEvent(
    () => initialMode === 'sensors' && supported && needsPermission(),
  );
  useEffect(() => {
    if (!startsWithSensors()) return;
    return inScope(async (scope) => {
      const request = permissionRequest();
      if (request === undefined) return;
      await Promise.resolve();
      let result: string;
      try {
        result = await request();
      } catch {
        return;
      }
      if (!scope.ended && !chosen.current && result === 'granted') setWanted(true);
    });
  }, []);

  const apply = useCallback(() => {
    const { compass, tilt } = last.current;
    const yaw =
      live.current && compass ? followTarget(compass.reading, settings.current).yaw : undefined;
    const pitch = live.current && tilt ? clampPitch(tilt.pitch) : undefined;
    setFollow(yaw === undefined && pitch === undefined ? undefined : { yaw, pitch });
  }, [setFollow]);
  useEffect(() => {
    settings.current = { northBearing, declination, calibration };
    if (live.current) apply();
  }, [northBearing, declination, calibration, apply]);

  useEffect(() => {
    if (!held) return;
    return () => {
      last.current = {};
      setHeardCompass('waiting');
      setHeardTilt('waiting');
    };
  }, [held]);

  useEffect(() => {
    if (!wanted) return;
    const update = () => {
      const away = document.visibilityState === 'hidden' || !document.hasFocus();
      if (away) last.current = {};
      setPaused(away);
      setHeardCompass('waiting');
      setHeardTilt('waiting');
    };
    return inScope((scope) => {
      scope.listen(document, 'visibilitychange', update);
      scope.listen(window, 'blur', update);
      scope.listen(window, 'focus', update);
    });
  }, [wanted]);

  useEffect(() => {
    if (!wanted || paused || held) return;
    live.current = true;
    apply();
    const heard = { compass: false, tilt: false };
    const silent = () => {
      if (heard.compass && heard.tilt) return;
      storeCameraMode('manual');
      setRefusal('no-events');
      setWanted(false);
    };
    const onOrientation = (event: Event) => {
      const e = event as DeviceOrientationEvent & {
        webkitCompassHeading?: number;
        webkitCompassAccuracy?: number;
      };
      const sample: OrientationSample = {
        alpha: e.alpha ?? null,
        beta: e.beta ?? null,
        gamma: e.gamma ?? null,
        absolute: e.absolute === true,
        webkitCompassHeading: e.webkitCompassHeading,
        webkitCompassAccuracy: e.webkitCompassAccuracy,
      };
      const angle = screenAngle();
      const tilt = tiltReading(sample, angle);
      if (tilt) {
        last.current.tilt = { sample, ...tilt, screenAngle: angle };
        if (!heard.tilt) setHeardTilt('on');
        heard.tilt = true;
      }
      const reading = sensorReading(sample, angle);
      if (reading) {
        last.current.compass = { sample, reading, screenAngle: angle };
        if (!heard.compass) setHeardCompass('on');
        heard.compass = true;
        setAccuracy(reading.accuracy === undefined ? undefined : Math.round(reading.accuracy));
      }
      apply();
    };
    return inScope((scope) => {
      scope.after(NO_EVENTS_MS, silent);
      scope.listen(window, 'deviceorientationabsolute', onOrientation);
      scope.listen(window, 'deviceorientation', onOrientation);
      scope.onEnd(() => {
        live.current = false;
        setFollow(undefined);
      });
    });
  }, [wanted, paused, held, apply, setFollow]);

  const setMode = useCallback(
    (mode: CameraMode) => {
      chosen.current = true;
      if (mode === 'manual') {
        storeCameraMode('manual');
        setRefusal(undefined);
        setWanted(false);
        setPaused(false);
        last.current = {};
        return;
      }
      if (wanted || !supported) return;
      const start = () => {
        storeCameraMode('sensors');
        setRefusal(undefined);
        setHeardCompass('waiting');
        setHeardTilt('waiting');
        setWanted(true);
      };
      const request = permissionRequest();
      if (!request) return start();
      const asked = request();
      const answer = async () => {
        let result: string;
        try {
          result = await asked;
        } catch {
          return setRefusal('unavailable');
        }
        if (result === 'granted') start();
        else setRefusal('denied');
      };
      void answer();
    },
    [wanted, supported],
  );

  const setCalibration = useCallback((value: number) => {
    const rounded = Math.round(degrees180(value) * 10) / 10;
    storeCalibration(rounded);
    settings.current = { ...settings.current, calibration: rounded };
    setCalibrationState(rounded);
  }, []);
  const calibrateTo = useCallback(
    (yaw: number) => {
      const compass = live.current ? last.current.compass : undefined;
      if (!compass) return false;
      setCalibration(calibrationOffset(yaw, compass.reading.magneticBearing, settings.current));
      apply();
      return true;
    },
    [apply, setCalibration],
  );
  const resetCalibration = useCallback(() => {
    setCalibration(0);
    apply();
  }, [apply, setCalibration]);

  const snapshot = useCallback((): PhotoSensors => {
    const figure = getFigure();
    const capturedAt = new Date().toISOString();
    const compass = live.current ? last.current.compass : undefined;
    const tilt = live.current ? last.current.tilt : undefined;
    const used = compass ?? tilt;
    if (!used) return { source: 'manual', yaw: figure.yaw, pitch: figure.pitch, capturedAt };
    const { sample } = used;
    const { declination: applied, calibration: offset, northBearing: north } = settings.current;
    return {
      source: compass ? 'sensor' : 'manual',
      alpha: sample.alpha,
      beta: sample.beta,
      gamma: sample.gamma,
      absolute: sample.absolute,
      ...(sample.webkitCompassHeading !== undefined && {
        compassHeading: sample.webkitCompassHeading,
      }),
      ...(sample.webkitCompassAccuracy !== undefined && {
        compassAccuracy: sample.webkitCompassAccuracy,
      }),
      screenAngle: used.screenAngle,
      tilt: tilt !== undefined,
      ...(compass && {
        magneticBearing: compass.reading.magneticBearing,
        declination: applied,
        calibrationOffset: offset,
        trueBearing: bearingOfYaw(figure.yaw, north),
      }),
      yaw: figure.yaw,
      pitch: figure.pitch,
      ...((tilt ?? compass?.reading)?.roll !== undefined && {
        roll: (tilt ?? compass?.reading)?.roll,
      }),
      capturedAt,
    };
  }, [getFigure]);

  return {
    supported,
    mode: wanted ? 'sensors' : 'manual',
    heading: statusOf(wanted, paused || held, heardCompass),
    tilt: statusOf(wanted, paused || held, heardTilt),
    held,
    refusal,
    accuracy,
    calibration,
    setMode,
    calibrateTo,
    resetCalibration,
    snapshot,
  };
}

export function compassStatusText(
  state: Pick<CompassState, 'heading' | 'tilt' | 'refusal'> & { held?: boolean },
): string {
  if (state.held) return '';
  if (state.refusal === 'denied') {
    return 'The phone did not allow its motion sensors: the view is turned by hand. Drag the view to look around.';
  }
  if (state.refusal === 'unavailable') {
    return 'The motion sensors are not available: the view is turned by hand. Drag the view to look around.';
  }
  if (state.refusal === 'no-events') {
    return 'No motion sensor data from this device: the view is turned by hand again. Drag the view to look around.';
  }
  if (state.heading === 'paused' || state.tilt === 'paused') {
    return 'Sensors paused while the page is in the background.';
  }
  if (state.heading === 'waiting' || state.tilt === 'waiting') return 'Waiting for the sensors…';
  return '';
}
