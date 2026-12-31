import type { PieceModelId } from '@my-home/shared';
import type { PlacedCamera } from '../cameras/ptz-store';
import { useThree, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useRuns } from '../scope/useRuns';
import { DoubleSide, MeshBasicMaterial, Plane, Vector3, type Ray } from 'three';
import type { Vec2, Vec3 } from '../geom/types';
import type { ItemSize } from '../catalog/furniture';
import { transform } from '../builder/drawList';
import type { Batch } from './batches';
import { furnitureMerger, mergeable, type FurnitureMerger } from './furnitureBatches';
import { BatchMeshes, MergedMeshes, partBatches, SELECTION_COLOR } from './PartsMesh';
import { PERF_GROUP } from './perfGroups';
import type { Part, PieceEmitter } from '../catalog/types';
import { onCanvas, swallowNextClick } from './canvasEvent';
import { useFrameControl } from './Frame';
import { useModelledPieces } from './modelledPieces';
import { castsByProxy, proxyParts, shadowless } from './shadowProxies';

export type ItemToolbarSlot = (height: number) => ReactNode;

export interface FurnitureView {
  id: string;
  position: Vec3;
  rotationY: number;
  size: ItemSize;
  parts: Part[];
  shadow?: Part[];
  emitters?: PieceEmitter[];
  roomId?: string;
  mounting?: 'wall' | 'ceiling';
  loose?: LooseView;
  model?: PieceModelId;
  camera?: PlacedCamera;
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

interface PieceBatches {
  fixed: Batch[];
  moving: Batch[];
}

const proxied = new WeakMap<readonly Part[], PieceBatches>();

function byProxy(parts: Part[], shadow: Part[]): PieceBatches {
  let made = proxied.get(parts);
  if (!made) {
    const own = pieceBatches(parts);
    made = castsByProxy(own)
      ? {
          fixed: [...own.map(shadowless), ...pieceBatches(proxyParts(shadow))],
          moving: [],
        }
      : { fixed: own, moving: [] };
    proxied.set(parts, made);
  }
  return made;
}

export function pieceDraw(parts: Part[], loose: boolean, shadow?: Part[]): PieceBatches {
  if (shadow && !loose) return byProxy(parts, shadow);
  const [fixed, moving] = loose ? splitLoose(parts) : [parts, NO_PARTS];
  return { fixed: pieceBatches(fixed), moving: pieceBatches(moving) };
}

export interface FurnitureDraw {
  item: FurnitureView;
  fixed: Batch[];
  moving: Batch[];
  merged: boolean;
  modelled: boolean;
}

const NOT_MODELLED: ReadonlySet<string> = new Set();

export function furnitureDraws(
  items: readonly FurnitureView[],
  merger: FurnitureMerger,
  modelled: ReadonlySet<string> = NOT_MODELLED,
): { draws: FurnitureDraw[]; merged: readonly Batch[] } {
  const draws = items.map((item): FurnitureDraw => {
    const drawnModel = item.model !== undefined && modelled.has(item.id);
    return {
      item,
      ...pieceDraw(item.parts, item.loose !== undefined, item.shadow),
      merged: !item.selected && !item.colliding && !drawnModel,
      modelled: drawnModel && !item.selected && !item.colliding,
    };
  });
  const placed = draws.flatMap((d) => {
    if (!d.merged) return [];
    const matrix = transform(d.item.position, d.item.rotationY);
    return [...d.fixed, ...d.moving].filter(mergeable).map((batch) => ({ batch, matrix }));
  });
  return { draws, merged: merger.of(placed) };
}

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
  inert,
}: {
  draw: FurnitureDraw;
  handlers: FurnitureHandlers;
  touch: boolean;
  toolbar: ItemToolbarSlot | undefined;
  editable: boolean;
  inert: boolean;
}) {
  const { item, fixed, moving, merged, modelled } = draw;
  const { start, move, end } = useDrag(item, handlers);
  useEffect(() => () => fixed.forEach((m) => m.geometry.dispose()), [fixed]);
  useEffect(() => () => moving.forEach((m) => m.geometry.dispose()), [moving]);
  const { size, loose } = item;
  const state = { selected: item.selected, colliding: item.colliding };
  const ring = Math.max(size.width, size.depth) / 2 + 0.2;
  const ringWidth = touch ? TOUCH_RING_WIDTH : RING_WIDTH;
  const pointer = (kind: Drag['kind']) =>
    inert
      ? {}
      : editable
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
    <group name={item.id} position={item.position} rotation={[0, item.rotationY, 0]}>
      <group {...pointer('move')}>
        <BatchMeshes meshes={fixed} state={state} merged={merged} hidden={modelled} />
      </group>
      {moving.length > 0 && (
        <group {...pointer('piece')}>
          <BatchMeshes meshes={moving} state={state} merged={merged} hidden={modelled} />
        </group>
      )}
      {editable && item.selected && loose && (
        <group position={[loose.center[0], 0, loose.center[1]]}>
          {ringMesh(loose.radius + 0.1, 'turn')}
        </group>
      )}
      {editable && item.selected && ringMesh(ring, 'rotate')}
      {editable && item.selected && toolbar?.(size.height)}
    </group>
  );
}

export function FurnitureLayer({
  items,
  handlers,
  touch = false,
  toolbar,
  editable = true,
  inert = false,
}: {
  items: readonly FurnitureView[];
  handlers: FurnitureHandlers;
  touch?: boolean;
  toolbar?: ItemToolbarSlot | undefined;
  editable?: boolean;
  inert?: boolean;
}) {
  const frame = useFrameControl();
  const casters = items.map((i) => `${i.id}:${i.position.join(',')}:${i.rotationY}`).join('|');
  const kinds = items.map((i) => i.id).join('|');
  useEffect(() => frame?.castersChanged(), [frame, casters]);
  useEffect(() => frame?.materialsChanged(), [frame, kinds]);
  const merger = useMemo(() => furnitureMerger(), []);
  const modelled = useModelledPieces(useThree((s) => s.scene));
  const { draws, merged } = furnitureDraws(items, merger, modelled);
  useEffect(() => merger.sweep(), [merger, merged]);
  useEffect(() => () => merger.dispose(), [merger]);
  return (
    <group userData={PERF_GROUP.furniture}>
      <MergedMeshes meshes={merged} />
      {draws.map((draw) => (
        <FurnitureItem
          key={draw.item.id}
          draw={draw}
          handlers={handlers}
          touch={touch}
          toolbar={toolbar}
          editable={editable && !inert}
          inert={inert}
        />
      ))}
    </group>
  );
}
