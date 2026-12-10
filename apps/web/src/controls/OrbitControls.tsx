import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useEffectEvent, useLayoutEffect, useMemo } from 'react';
import { OrbitControls as Controls } from 'three/addons/controls/OrbitControls.js';

export interface OrbitControlsProps {
  target?: readonly [number, number, number];
  domElement?: HTMLElement;
  maxPolarAngle?: number;
  enabled?: boolean;
  enableDamping?: boolean;
  onStart?(): void;
  onChange?(): void;
  onEnd?(): void;
}

interface Settings {
  maxPolarAngle: number;
  enabled: boolean;
  enableDamping: boolean;
}

function configure(controls: Controls, settings: Settings) {
  Object.assign(controls, settings);
}

export function OrbitControls({
  target,
  domElement,
  maxPolarAngle = Math.PI,
  enabled = true,
  enableDamping = true,
  onStart,
  onChange,
  onEnd,
}: OrbitControlsProps) {
  const camera = useThree((s) => s.camera);
  const connected = useThree(
    (s): HTMLElement => (s.events.connected as HTMLElement | undefined) ?? s.gl.domElement,
  );
  const element = domElement ?? connected;
  const set = useThree((s) => s.set);
  const get = useThree((s) => s.get);
  const invalidate = useThree((s) => s.invalidate);
  const controls = useMemo(() => new Controls(camera), [camera]);

  useLayoutEffect(
    () => configure(controls, { maxPolarAngle, enabled, enableDamping }),
    [controls, maxPolarAngle, enabled, enableDamping],
  );

  const [x, y, z] = target ?? [];
  useLayoutEffect(() => {
    if (x === undefined || y === undefined || z === undefined) return;
    controls.target.set(x, y, z);
    controls.update();
  }, [controls, x, y, z]);

  useEffect(() => {
    controls.connect(element);
    return () => controls.disconnect();
  }, [controls, element]);

  const started = useEffectEvent(() => onStart?.());
  const changed = useEffectEvent(() => {
    invalidate();
    onChange?.();
  });
  const ended = useEffectEvent(() => onEnd?.());
  useEffect(() => {
    controls.addEventListener('start', started);
    controls.addEventListener('change', changed);
    controls.addEventListener('end', ended);
    return () => {
      controls.removeEventListener('start', started);
      controls.removeEventListener('change', changed);
      controls.removeEventListener('end', ended);
    };
  }, [controls]);

  useEffect(() => {
    const before = get().controls;
    set({ controls });
    return () => set({ controls: before });
  }, [controls, get, set]);

  useEffect(() => () => controls.dispose(), [controls]);

  useFrame(() => {
    if (controls.enabled) controls.update();
  }, -1);

  return null;
}
