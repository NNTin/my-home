import { useThree, type RootState } from '@react-three/fiber';
import { Vector3, type EventDispatcher } from 'three';

export interface OrbitControls {
  target: Vector3;
  enableDamping: boolean;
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
  'getAzimuthalAngle' in value &&
  typeof value.getAzimuthalAngle === 'function' &&
  'update' in value &&
  typeof value.update === 'function';

export function orbitControls(controls: RootState['controls']): OrbitControls | null {
  if (controls === null) return null;
  if (!isOrbitControls(controls))
    throw new Error(
      'The default controls are not orbit controls: render <OrbitControls /> of controls/OrbitControls.tsx, ' +
        'or extend OrbitControls in controls/orbit.ts with what the new controls offer.',
    );
  return controls;
}

export const useOrbitControls = (): OrbitControls | null =>
  orbitControls(useThree((s) => s.controls));
