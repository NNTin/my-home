import { useThree } from '@react-three/fiber';
import { createElement, useEffect, useMemo, useRef, type RefObject } from 'react';
import { useHost } from '../hud/useElement';
import { hint, useBindings } from '../keys/bindings';
import { CanvasTexture, SRGBColorSpace, type Vector3 } from 'three';
import type { Vec3 } from '../geom/types';
import { compassRotation, northUpPosition, type CompassMarker } from './compass';

export function CompassRose({
  roseRef,
  onNorthUp,
  compact = false,
  clear = false,
}: {
  roseRef: RefObject<HTMLElement | null>;
  onNorthUp(): void;
  compact?: boolean;
  clear?: boolean;
}) {
  useBindings();
  const latest = useRef(onNorthUp);
  useEffect(() => {
    latest.current = onNorthUp;
  });
  const [host, setHost] = useHost<HTMLElement>();
  useEffect(() => {
    roseRef.current = host;
    if (!host) return;
    const click = () => latest.current();
    host.addEventListener('click', click);
    return () => {
      host.removeEventListener('click', click);
      if (roseRef.current === host) roseRef.current = null;
    };
  }, [host, roseRef]);
  return createElement('sakuga-compass', {
    ref: setHost,
    className: 'compass',
    size: compact ? 'compact' : undefined,
    appearance: clear ? 'clear' : undefined,
    label: 'Compass: turn the view north-up',
    title: `Turn the view north-up${hint('north')}`,
  });
}

export interface RoseTarget {
  ref: RefObject<HTMLElement | null>;
  northBearing: number;
}

export function turnRose(rose: RoseTarget, yaw: number) {
  const value = `${compassRotation(rose.northBearing, yaw)}deg`;
  const style = rose.ref.current?.style;
  if (style && style.getPropertyValue('--rose') !== value) style.setProperty('--rose', value);
}

interface Controls {
  target: Vector3;
  getAzimuthalAngle(): number;
  update(): void;
  addEventListener(type: 'change', listener: () => void): void;
  removeEventListener(type: 'change', listener: () => void): void;
}

export function CompassTracker({
  northBearing,
  roseRef,
  northUpRef,
}: {
  northBearing: number;
  roseRef: RefObject<HTMLElement | null>;
  northUpRef: RefObject<(() => void) | undefined>;
}) {
  const controls = useThree((s) => s.controls) as unknown as Controls | null;
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    if (!controls) return;
    const update = () => {
      const deg = compassRotation(northBearing, controls.getAzimuthalAngle());
      roseRef.current?.style.setProperty('--rose', `${deg}deg`);
    };
    update();
    controls.addEventListener('change', update);
    northUpRef.current = () => {
      const [x, y, z] = northUpPosition(
        camera.position.toArray() as Vec3,
        controls.target.toArray() as Vec3,
        northBearing,
      );
      camera.position.set(x, y, z);
      controls.update();
    };
    return () => {
      controls.removeEventListener('change', update);
      northUpRef.current = undefined;
    };
  }, [controls, camera, northBearing, roseRef, northUpRef]);
  return null;
}

function MarkerSprite({ marker }: { marker: CompassMarker }) {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = 'rgba(20, 24, 30, 0.55)';
      ctx.beginPath();
      ctx.arc(64, 64, 60, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = marker.label === 'N' ? '#ff8a80' : '#f1f3f4';
      ctx.font = 'bold 76px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(marker.label, 64, 68);
    }
    const t = new CanvasTexture(canvas);
    t.colorSpace = SRGBColorSpace;
    return t;
  }, [marker.label]);
  const [x, y, z] = marker.position;
  return (
    <sprite position={[x, y + 0.6, z]} scale={[1.1, 1.1, 1]}>
      <spriteMaterial map={texture} transparent opacity={0.85} depthWrite={false} />
    </sprite>
  );
}

export function CompassMarkers({
  markers,
  hidden = false,
}: {
  markers: CompassMarker[];
  hidden?: boolean;
}) {
  return (
    <group visible={!hidden} userData={{ overlay: true }}>
      {markers.map((m) => (
        <MarkerSprite key={m.label} marker={m} />
      ))}
    </group>
  );
}
