import { length, sub, type HomeModel } from '@my-home/shared';
import type { LayoutOperation } from '@my-home/shared/layout';
import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { dragOpening, dragRoomEdge, type Check, type DragOperation } from './dragGeometry';
import { drawPlan, pickPlan, planGeometry, planProjection, type Projection } from './layoutPlan';
import { usePlanZoom, zoomed } from './planZoom';

type PlanPointer = PointerEvent<HTMLCanvasElement>;
const MOUSE_REACH = 14;
const TOUCH_REACH = 22;
type Size = { width: number; height: number };

function usePlanSize() {
  const ref = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<Size>();
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => {
      const { width, height } = node.getBoundingClientRect();
      if (width > 0 && height > 0) setSize({ width, height });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return { ref, size };
}

function position(event: PlanPointer, projection: Projection) {
  const { left, top } = event.currentTarget.getBoundingClientRect();
  return projection.unproject([event.clientX - left, event.clientY - top]);
}

interface Props {
  model: HomeModel;
  framing: HomeModel;
  floor: string;
  selected: string;
  disabled: boolean;
  check: Check;
  onSelect(key: string): void;
  onPreview(operation: LayoutOperation | undefined): void;
  onCommit(operation: LayoutOperation): void;
}

interface Drag {
  pointer: number;
  projection: Projection;
  origin: ReturnType<typeof position>;
  change: DragOperation;
  last?: LayoutOperation;
}

function usePlanDrag(props: Props, plan: ReturnType<typeof planGeometry>, projection?: Projection) {
  const { disabled, model, selected, check, onSelect, onPreview, onCommit } = props;
  const drag = useRef<Drag | undefined>(undefined);
  const [notice, setNotice] = useState<string>();
  useLayoutEffect(() => () => onPreview(undefined), [onPreview]);

  function start(event: PlanPointer) {
    if (!projection || disabled || event.button !== 0 || drag.current) return;
    setNotice(undefined);
    const origin = position(event, projection);
    const touch = event.pointerType === 'touch';
    const reach = (touch ? TOUCH_REACH : MOUSE_REACH) / projection.pixelsPerMetre;
    const picked = pickPlan(plan, selected, origin, reach);
    onSelect(picked.selected);
    if (touch && picked.selected !== selected) return;
    const target = picked.drag;
    if (!target) return;
    const change =
      target.kind === 'edge'
        ? dragRoomEdge(model, target.edge, check)
        : dragOpening(target.mark.wall, target.mark.opening, target.handle, check);
    if (typeof change === 'string') return setNotice(change);
    drag.current = { pointer: event.pointerId, projection, origin, change };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function move(event: PlanPointer) {
    const active = drag.current;
    if (!active || active.pointer !== event.pointerId) return;
    const movement = sub(position(event, active.projection), active.origin);
    if (!active.last && length(movement) * active.projection.pixelsPerMetre < 3) return;
    const step = active.change(movement);
    setNotice(step.limit);
    if (step.operation) active.last = step.operation;
    else delete active.last;
    onPreview(step.operation);
  }

  function finish(event: PlanPointer, commit: boolean) {
    const active = drag.current;
    if (!active || active.pointer !== event.pointerId) return;
    drag.current = undefined;
    onPreview(undefined);
    if (commit && active.last) onCommit(active.last);
  }

  function cancel() {
    if (!drag.current) return;
    drag.current = undefined;
    onPreview(undefined);
  }

  return { start, move, finish, cancel, notice };
}

export function LayoutPlan(props: Props) {
  const { model, framing, floor, selected } = props;
  const { ref, size } = usePlanSize();
  const plan = useMemo(() => planGeometry(model, floor), [model, floor]);
  const zoom = usePlanZoom();
  const whole = useMemo(
    () => size && planProjection(framing, floor, size.width, size.height),
    [framing, floor, size],
  );
  const projection = useMemo(() => whole && zoomed(whole, zoom.view), [whole, zoom.view]);
  const drag = usePlanDrag(props, plan, projection);
  useLayoutEffect(() => {
    const node = ref.current;
    if (node && projection && size)
      drawPlan(node, plan, projection, selected, size.width, size.height);
  }, [plan, projection, ref, selected, size]);

  return (
    <div className="layout-plan">
      <p className="layout-plan-help" role="status">
        {drag.notice ??
          'Select a room and drag a square to resize it. Drag a door or window to move it, or drag an end to resize it. On a touch screen, tap first to select, and pinch or use two fingers to zoom and pan.'}
      </p>
      <canvas
        ref={ref}
        className="layout-plan-surface"
        aria-label="Floor plan editing surface"
        onPointerDown={(event) => (zoom.down(event) ? drag.cancel() : drag.start(event))}
        onPointerMove={(event) => zoom.move(event) || drag.move(event)}
        onPointerUp={(event) => {
          zoom.up(event);
          drag.finish(event, true);
        }}
        onPointerCancel={(event) => {
          zoom.up(event);
          drag.finish(event, false);
        }}
        onLostPointerCapture={(event) => drag.finish(event, false)}
      />
    </div>
  );
}
