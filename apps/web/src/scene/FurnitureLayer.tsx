import { Html } from '@react-three/drei';
import { useThree, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { useRuns } from '../scope/useRuns';
import {
  DoubleSide,
  MeshBasicMaterial,
  Plane,
  Vector3,
  type Camera,
  type Object3D,
  type Ray,
} from 'three';
import type { Vec2, Vec3 } from '../geom/types';
import type { ItemSize } from '../catalog/furniture';
import { transform } from '../builder/drawList';
import type { Batch } from './batches';
import { furnitureMerger, mergeable, type FurnitureMerger } from './furnitureBatches';
import { BatchMeshes, MergedMeshes, partBatches, SELECTION_COLOR } from './PartsMesh';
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
  mounting?: 'wall' | 'ceiling';
  loose?: LooseView;
  selected: boolean;
  colliding: boolean;
}

export interface LooseView {
  center: Vec2;
  rotationY: number;
  radius: number;
}

export interface FurnitureHandlers {
  onSelect(id: string | undefined): void;
  onMoveStart(id: string): void;
  onMove(id: string, target: Vec2): void;
  onRotateStart(id: string): void;
  onRotate(id: string, from: Vec2, to: Vec2): void;
  onDragEnd(): void;
  onLongPress?(id: string): void;
  onPieceMove?(id: string, target: Vec2): void;
  onPieceTurn?(id: string, from: Vec2, to: Vec2): void;
}

const LONG_PRESS_MS = 450;
const LONG_PRESS_SLOP = 10;

const RING_WIDTH = 0.12;
const TOUCH_RING_WIDTH = 0.34;

const RING_MATERIAL = new MeshBasicMaterial({
  color: SELECTION_COLOR,
  side: DoubleSide,
  transparent: true,
  opacity: 0.8,
});

const splits = new WeakMap<readonly Part[], readonly [Part[], Part[]]>();

function splitLoose(parts: Part[]): readonly [Part[], Part[]] {
  let split = splits.get(parts);
  if (!split) {
    split = [parts.filter((p) => !p.loose), parts.filter((p) => p.loose)];
    splits.set(parts, split);
  }
  return split;
}

const NO_PARTS: Part[] = [];
const pieces = new WeakMap<readonly Part[], Batch[]>();

function pieceBatches(parts: readonly Part[]): Batch[] {
  let batches = pieces.get(parts);
  if (!batches) {
    batches = partBatches(parts);
    pieces.set(parts, batches);
  }
  return batches;
}

export interface FurnitureDraw {
  item: FurnitureView;
  fixed: Batch[];
  moving: Batch[];
  merged: boolean;
}

export function furnitureDraws(
  items: readonly FurnitureView[],
  merger: FurnitureMerger,
): { draws: FurnitureDraw[]; merged: readonly Batch[] } {
  const draws = items.map((item): FurnitureDraw => {
    const [fixed, moving] = item.loose ? splitLoose(item.parts) : [item.parts, NO_PARTS];
    return {
      item,
      fixed: pieceBatches(fixed),
      moving: pieceBatches(moving),
      merged: !item.selected && !item.colliding,
    };
  });
  const placed = draws.flatMap((d) => {
    if (!d.merged) return [];
    const matrix = transform(d.item.position, d.item.rotationY);
    return [...d.fixed, ...d.moving].filter(mergeable).map((batch) => ({ batch, matrix }));
  });
  return { draws, merged: merger.of(placed) };
}

const TOOLBAR_HALF_WIDTH = 160;
const TOOLBAR_HEIGHT = 48;
const TOOLBAR_LIFT = 44;
export const HUD_ROW_HEIGHT = 64;

export function toolbarPosition(
  anchor: [number, number],
  size: { width: number; height: number },
): [number, number] {
  const clamp = (value: number, min: number, max: number) =>
    max < min ? (min + max) / 2 : Math.max(min, Math.min(max, value));
  return [
    clamp(anchor[0], TOOLBAR_HALF_WIDTH + 4, size.width - TOOLBAR_HALF_WIDTH - 4),
    clamp(
      anchor[1] - TOOLBAR_LIFT,
      TOOLBAR_HEIGHT / 2 + 4,
      size.height - HUD_ROW_HEIGHT - TOOLBAR_HEIGHT / 2,
    ),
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
  kind: 'move' | 'rotate' | 'piece' | 'turn';
  pointerId: number;
  offset: Vec2;
  from: Vec2;
}

export function looseCenter(item: Pick<FurnitureView, 'position' | 'rotationY' | 'loose'>): Vec2 {
  const [x, z] = item.loose?.center ?? [0, 0];
  const [c, s] = [Math.cos(item.rotationY), Math.sin(item.rotationY)];
  return [item.position[0] + x * c + z * s, item.position[2] - x * s + z * c];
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
  const hold = useRef<{ x: number; y: number } | undefined>(undefined);
  const holds = useRuns();
  const lock = useControlsLock();
  const elevation = item.position[1];
  const { onLongPress } = handlers;

  const release = () => {
    holds.end();
    hold.current = undefined;
  };

  const start = (kind: Drag['kind']) => (e: ThreeEvent<PointerEvent>) => {
    if (e.button !== 0 || !onCanvas(e.nativeEvent)) return;
    e.stopPropagation();
    const hit = hitFloor(e.ray, elevation);
    if (!hit) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    lock(true);
    const [x, z] = kind === 'piece' ? looseCenter(item) : [item.position[0], item.position[2]];
    drag.current = {
      kind,
      pointerId: e.pointerId,
      offset: [x - hit[0], z - hit[1]],
      from: hit,
    };
    if (kind === 'move' || kind === 'piece') handlers.onMoveStart(item.id);
    else handlers.onRotateStart(item.id);
    release();
    if (kind === 'move' && onLongPress) {
      holds.start().after(LONG_PRESS_MS, () => {
        hold.current = undefined;
        swallowNextClick();
        onLongPress(item.id);
      });
      hold.current = { x: e.nativeEvent.clientX, y: e.nativeEvent.clientY };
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
    const target: Vec2 = [hit[0] + d.offset[0], hit[1] + d.offset[1]];
    if (d.kind === 'move') handlers.onMove(item.id, target);
    else if (d.kind === 'piece') handlers.onPieceMove?.(item.id, target);
    else if (d.kind === 'turn') handlers.onPieceTurn?.(item.id, d.from, hit);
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
  draw,
  handlers,
  touch,
  toolbar,
  editable,
}: {
  draw: FurnitureDraw;
  handlers: FurnitureHandlers;
  touch: boolean;
  toolbar: FurnitureToolbarProps | undefined;
  editable: boolean;
}) {
  const { item, fixed, moving, merged } = draw;
  const { start, move, end } = useDrag(item, handlers);
  useEffect(() => () => fixed.forEach((m) => m.geometry.dispose()), [fixed]);
  useEffect(() => () => moving.forEach((m) => m.geometry.dispose()), [moving]);
  const { size, loose } = item;
  const state = { selected: item.selected, colliding: item.colliding };
  const ring = Math.max(size.width, size.depth) / 2 + 0.2;
  const ringWidth = touch ? TOUCH_RING_WIDTH : RING_WIDTH;
  const pointer = (kind: Drag['kind']) =>
    editable
      ? {
          onPointerDown: start(kind),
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
        };
  const ringMesh = (radius: number, kind: 'rotate' | 'turn') => (
    <mesh
      rotation={[-Math.PI / 2, 0, 0]}
      position={[0, 0.02, 0]}
      material={RING_MATERIAL}
      userData={{ overlay: true }}
      onPointerDown={start(kind)}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <ringGeometry args={[radius, radius + ringWidth, 48]} />
    </mesh>
  );
  return (
    <group position={item.position} rotation={[0, item.rotationY, 0]}>
      <group {...pointer('move')}>
        <BatchMeshes meshes={fixed} state={state} merged={merged} />
      </group>
      {moving.length > 0 && (
        <group {...pointer('piece')}>
          <BatchMeshes meshes={moving} state={state} merged={merged} />
        </group>
      )}
      {editable && item.selected && loose && (
        <group position={[loose.center[0], 0, loose.center[1]]}>
          {ringMesh(loose.radius + 0.1, 'turn')}
        </group>
      )}
      {editable && item.selected && ringMesh(ring, 'rotate')}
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
  const kinds = items.map((i) => i.id).join('|');
  useEffect(() => frame?.castersChanged(), [frame, casters]);
  useEffect(() => frame?.materialsChanged(), [frame, kinds]);
  const merger = useMemo(() => furnitureMerger(), []);
  const { draws, merged } = furnitureDraws(items, merger);
  useEffect(() => merger.sweep(), [merger, merged]);
  useEffect(() => () => merger.dispose(), [merger]);
  return (
    <group>
      <MergedMeshes meshes={merged} />
      {draws.map((draw) => (
        <FurnitureItem
          key={draw.item.id}
          draw={draw}
          handlers={handlers}
          touch={touch}
          toolbar={toolbar}
          editable={editable}
        />
      ))}
    </group>
  );
}
