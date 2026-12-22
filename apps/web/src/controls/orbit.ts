import { useFrame, useThree, type RootState } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { Vector3, type EventDispatcher } from 'three';

export interface OrbitControls {
  target: Vector3;
  enableDamping: boolean;
  dampingFactor: number;
  getAzimuthalAngle(): number;
  update(): boolean;
  addEventListener(type: 'change', listener: () => void): void;
  removeEventListener(type: 'change', listener: () => void): void;
}

const isOrbitControls = (value: EventDispatcher): value is EventDispatcher & OrbitControls =>
  'target' in value &&
  value.target instanceof Vector3 &&
  'enableDamping' in value &&
  typeof value.enableDamping === 'boolean' &&
  'dampingFactor' in value &&
  typeof value.dampingFactor === 'number' &&
  'getAzimuthalAngle' in value &&
  typeof value.getAzimuthalAngle === 'function' &&
  'update' in value &&
  typeof value.update === 'function';

export function orbitControls(controls: RootState['controls']): OrbitControls | null {
  if (controls === null) return null;
  if (!isOrbitControls(controls))
    throw new Error(
      "The default controls are not drei's OrbitControls: render <OrbitControls makeDefault />, " +
        'or extend OrbitControls in controls/orbit.ts with what the new controls offer.',
    );
  return controls;
}

export const useOrbitControls = (): OrbitControls | null =>
  orbitControls(useThree((s) => s.controls));

export const DAMPING_AT_60_FPS = 0.05;
const MIN_DAMPING = 0.01;

export const dampingFor = (deltaS: number): number =>
  Math.min(1, Math.max(MIN_DAMPING, 1 - Math.pow(1 - DAMPING_AT_60_FPS, deltaS * 60)));

export class FrameDamping {
  private steady = 1 / 60;
  private moving = false;
  private moved = false;

  before(deltaS: number): number {
    if (this.moving) this.steady = deltaS;
    this.moved = false;
    return dampingFor(this.steady);
  }

  changed(): void {
    this.moved = true;
  }

  after(): void {
    this.moving = this.moved;
  }
}

const BEFORE_CONTROLS = -2;
const AFTER_CONTROLS = 0;

export function useTimedDamping(): void {
  const damping = useMemo(() => new FrameDamping(), []);
  const controls = useOrbitControls();
  useEffect(() => {
    if (!controls) return;
    const changed = () => damping.changed();
    controls.addEventListener('change', changed);
    return () => controls.removeEventListener('change', changed);
  }, [controls, damping]);
  useFrame((state, delta) => {
    const orbit = orbitControls(state.controls);
    if (orbit) orbit.dampingFactor = damping.before(delta);
  }, BEFORE_CONTROLS);
  useFrame(() => damping.after(), AFTER_CONTROLS);
}
