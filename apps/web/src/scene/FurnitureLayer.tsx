import { Html } from '@react-three/drei';
import { useThree, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { DoubleSide, Plane, Vector3, type Camera, type Object3D, type Ray } from 'three';
import type { Vec2, Vec3 } from '../geom/types';
import type { ItemSize } from '../catalog/furniture';
import { PartsMesh, SELECTION_COLOR } from './PartsMesh';
import type { Part, PieceEmitter } from '../catalog/types';
import { FurnitureToolbar, type FurnitureToolbarProps } from '../overlay/FurnitureToolbar';
import { onCanvas, swallowNextClick } from './canvasEvent';
import { useFrameControl } from './Frame';

export interface FurnitureView {
  id: string;
  position: Vec3;
  rotationY: number;
  size: ItemSize;
  parts: Part[];
  emitters?: PieceEmitter[];
  roomId?: string;
  selected: boolean;
  colliding: boolean;
}

export interface FurnitureHandlers {
  onSelect(id: string | undefined): void;
  onMoveStart(id: string): void;
  onMove(id: string, target: Vec2): void;
  onRotateStart(id: string): void;
  onRotate(id: string, from: Vec2, to: Vec2): void;
  onDragEnd(): void;
  onLongPress?(id: string): void;
}

const LONG_PRESS_MS = 450;
const LONG_PRESS_SLOP = 10;

const RING_WIDTH = 0.12;
const TOUCH_RING_WIDTH = 0.34;

const TOOLBAR_HALF_WIDTH = 160;
const TOOLBAR_HEIGHT = 48;
const TOOLBAR_LIFT = 44;

export function toolbarPosition(
  anchor: [number, number],
  size: { width: number; height: number },
): [number, number] {
  const clamp = (value: number, min: number, max: number) =>
    max < min ? (min + max) / 2 : Math.max(min, Math.min(max, value));
  return [
    clamp(anchor[0], TOOLBAR_HALF_WIDTH + 4, size.width - TOOLBAR_HALF_WIDTH - 4),
    clamp(anchor[1] - TOOLBAR_LIFT, TOOLBAR_HEIGHT / 2 + 4, size.height - TOOLBAR_HEIGHT / 2 - 4),
  ];
}

export const toolbarInView = (ndc: { x: number; y: number; z: number }) =>
  ndc.z < 1 && Math.abs(ndc.x) <= TOOLBAR_VIEW_MARGIN && Math.abs(ndc.y) <= TOOLBAR_VIEW_MARGIN;
const TOOLBAR_VIEW_MARGIN = 1.15;
const OUT_OF_VIEW: [number, number] = [-10000, -10000];

const projected = new Vector3();
const placeToolbar = (
  anchor: Object3D,
  camera: Camera,
  size: { width: number; height: number },
) => {
  projected.setFromMatrixPosition(anchor.matrixWorld).project(camera);
  if (!toolbarInView(projected)) return OUT_OF_VIEW;
  return toolbarPosition(
    [(projected.x + 1) * (size.width / 2), (1 - projected.y) * (size.height / 2)],
    size,
  );
};

const hitFloor = (ray: Ray, elevation: number): Vec2 | undefined => {
  const hit = ray.intersectPlane(new Plane(new Vector3(0, 1, 0), -elevation), new Vector3());
  return hit ? [hit.x, hit.z] : undefined;
};

interface Drag {
  kind: 'move' | 'rotate';
  pointerId: number;
  offset: Vec2;
  from: Vec2;
}

function useControlsLock() {
  const get = useThree((s) => s.get);
  return (locked: boolean) => {
    const controls = get().controls as { enabled: boolean } | null;
    if (controls) controls.enabled = !locked;
  };
}

function useDrag(item: FurnitureView, handlers: FurnitureHandlers) {
  const drag = useRef<Drag>(undefined);
  const hold = useRef<{ timer: number; x: number; y: number } | undefined>(undefined);
  const lock = useControlsLock();
  const elevation = item.position[1];
  const { onLongPress } = handlers;

  const release = () => {
    if (hold.current) window.clearTimeout(hold.current.timer);
    hold.current = undefined;
  };
  useEffect(() => release, []);

  const start = (kind: Drag['kind']) => (e: ThreeEvent<PointerEvent>) => {
    if (e.button !== 0 || !onCanvas(e.nativeEvent)) return;
    e.stopPropagation();
    const hit = hitFloor(e.ray, elevation);
    if (!hit) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    lock(true);
    drag.current = {
      kind,
      pointerId: e.pointerId,
      offset: [item.position[0] - hit[0], item.position[2] - hit[1]],
      from: hit,
    };
    if (kind === 'move') handlers.onMoveStart(item.id);
    else handlers.onRotateStart(item.id);
    release();
    if (kind === 'move' && onLongPress) {
      hold.current = {
        timer: window.setTimeout(() => {
          hold.current = undefined;
          swallowNextClick();
          onLongPress(item.id);
        }, LONG_PRESS_MS),
        x: e.nativeEvent.clientX,
        y: e.nativeEvent.clientY,
      };
    }
  };

  const move = (e: ThreeEvent<PointerEvent>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const h = hold.current;
    if (h && Math.hypot(e.nativeEvent.clientX - h.x, e.nativeEvent.clientY - h.y) > LONG_PRESS_SLOP)
      release();
    const hit = hitFloor(e.ray, elevation);
    if (!hit) return;
    if (d.kind === 'move') handlers.onMove(item.id, [hit[0] + d.offset[0], hit[1] + d.offset[1]]);
    else handlers.onRotate(item.id, d.from, hit);
  };

  const end = (e: ThreeEvent<PointerEvent>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    e.stopPropagation();
    (e.target as Element).releasePointerCapture(e.pointerId);
    drag.current = undefined;
    release();
    lock(false);
    handlers.onDragEnd();
  };

  return { start, move, end };
}

function FurnitureItem({
  item,
  handlers,
  touch,
  toolbar,
  editable,
}: {
  item: FurnitureView;
  handlers: FurnitureHandlers;
  touch: boolean;
  toolbar: FurnitureToolbarProps | undefined;
  editable: boolean;
}) {
  const { start, move, end } = useDrag(item, handlers);
  const { size } = item;
  const state = { selected: item.selected, colliding: item.colliding };
  const ring = Math.max(size.width, size.depth) / 2 + 0.2;
  const ringWidth = touch ? TOUCH_RING_WIDTH : RING_WIDTH;
  return (
    <group position={item.position} rotation={[0, item.rotationY, 0]}>
      <group
        {...(editable
          ? {
              onPointerDown: start('move'),
              onPointerMove: move,
              onPointerUp: end,
              onPointerCancel: end,
            }
          : {
              onClick: (e: ThreeEvent<MouseEvent>) => {
                if (e.button !== 0 || !onCanvas(e.nativeEvent)) return;
                e.stopPropagation();
                handlers.onSelect(item.id);
              },
            })}
      >
        <PartsMesh parts={item.parts} state={state} />
      </group>
      {editable && item.selected && (
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0.02, 0]}
          userData={{ overlay: true }}
          onPointerDown={start('rotate')}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
        >
          <ringGeometry args={[ring, ring + ringWidth, 48]} />
          <meshBasicMaterial color={SELECTION_COLOR} side={DoubleSide} transparent opacity={0.8} />
        </mesh>
      )}
      {editable && item.selected && toolbar && (
        <Html
          position={[0, size.height, 0]}
          center
          zIndexRange={[9, 6]}
          calculatePosition={placeToolbar}
        >
          <FurnitureToolbar {...toolbar} />
        </Html>
      )}
    </group>
  );
}

export function FurnitureLayer({
  items,
  handlers,
  touch = false,
  toolbar,
  editable = true,
}: {
  items: FurnitureView[];
  handlers: FurnitureHandlers;
  touch?: boolean;
  toolbar?: FurnitureToolbarProps | undefined;
  editable?: boolean;
}) {
  const frame = useFrameControl();
  const casters = items.map((i) => `${i.id}:${i.position.join(',')}:${i.rotationY}`).join('|');
  const glows = items.map((i) => (i.colliding ? 'c' : i.selected ? 's' : '')).join('');
  useEffect(() => frame?.castersChanged(), [frame, casters]);
  useEffect(() => frame?.materialsChanged(), [frame, glows, items.length]);
  return (
    <group>
      {items.map((item) => (
        <FurnitureItem
          key={item.id}
          item={item}
          handlers={handlers}
          touch={touch}
          toolbar={toolbar}
          editable={editable}
        />
      ))}
    </group>
  );
}
