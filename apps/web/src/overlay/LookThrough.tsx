import { useEffect, useRef, type PointerEvent, type WheelEvent } from 'react';
import { draggedPtz, lookStore, wheelFactor, zoomedPtz, type LensView } from '../cameras/look';
import { ptzStore } from '../cameras/ptz-store';
import { SkClose } from '../hud/SkClose';
import { CameraInset } from './CameraInset';
import { PtzBar, type SelectedCamera } from './PtzPanel';

export interface Look {
  selected: SelectedCamera;
  view: LensView;
}

type Point = readonly [number, number];

const spread = (points: readonly Point[]) => {
  const [a, b] = points;
  return a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0;
};

function useGestures({ id, camera }: SelectedCamera) {
  const frame = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, Point>());
  const now = () => ptzStore.of(id, camera);
  const sizeOf = () => frame.current?.getBoundingClientRect() ?? { width: 1, height: 1 };
  const move = (event: PointerEvent) => {
    const before = pointers.current.get(event.pointerId);
    if (!before) return;
    const was = spread([...pointers.current.values()]);
    pointers.current.set(event.pointerId, [event.clientX, event.clientY]);
    if (pointers.current.size > 1) {
      const is = spread([...pointers.current.values()]);
      if (was > 0) ptzStore.set(id, zoomedPtz(now(), is / was, camera.capability), camera);
      return;
    }
    const by: Point = [event.clientX - before[0], event.clientY - before[1]];
    ptzStore.set(id, draggedPtz(now(), by, sizeOf(), camera.capability), camera);
  };
  const end = (event: PointerEvent) => void pointers.current.delete(event.pointerId);
  return {
    ref: frame,
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      if (pointers.current.size === 0) event.currentTarget.setPointerCapture?.(event.pointerId);
      pointers.current.set(event.pointerId, [event.clientX, event.clientY]);
    },
    onPointerMove: move,
    onPointerUp: end,
    onPointerCancel: end,
    onWheel(event: WheelEvent) {
      ptzStore.set(id, zoomedPtz(now(), wheelFactor(event.deltaY), camera.capability), camera);
    },
  };
}

interface LookProps {
  look: Look | undefined;
  compact: boolean;
  onCompact(): void;
}

export function LookThrough({ look, ...rest }: LookProps) {
  return look ? (
    <LookFrame key={look.selected.id} selected={look.selected} {...rest} />
  ) : (
    <CameraInset />
  );
}

function LookFrame({
  selected,
  compact,
  onCompact,
}: Omit<LookProps, 'look'> & { selected: SelectedCamera }) {
  const gestures = useGestures(selected);
  const collapse = useRef(onCompact);
  useEffect(() => {
    if (compact) collapse.current();
  }, [compact]);
  return (
    <div className="look-through" role="region" aria-label="The camera's view">
      <div className="look-frame" data-testid="look-frame" {...gestures} />
      <div className="look-close">
        <SkClose thing="camera view" onClose={lookStore.leave} />
      </div>
      {compact && (
        <div className="look-bar">
          <PtzBar selected={selected} />
        </div>
      )}
    </div>
  );
}
