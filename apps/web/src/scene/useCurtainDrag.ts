import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useEffectEvent, useMemo, useRef, type RefObject } from 'react';
import { Vector3, type Group, type Object3D, type Vector2 } from 'three';
import type { Part } from '../catalog/types';
import { curtainStore, type CurtainOf } from '../curtains/curtainState';
import type { Vec2, Vec3 } from '../geom/types';
import { inScope } from '../scope/scope';
import { alongRod, slidTo, travelNear, travelsOf, type Travel } from './curtainDrag';
import { curtainPanels, type CurtainUse } from './curtainParts';
import { holdOrbit } from './orbitHold';

export const SLIDE_CURSOR = 'ew-resize';

export interface CurtainPointer {
  pointerId: number;
  button: number;
  isPrimary: boolean;
}

export interface PointerCapture {
  setPointerCapture(pointerId: number): void;
  hasPointerCapture(pointerId: number): boolean;
  releasePointerCapture(pointerId: number): void;
}

export interface SlideEvent {
  pointerId: number;
  target: PointerCapture;
  eventObject: Object3D;
  point: Vector3;
  pointer: Vector2;
  intersections: readonly { object: Object3D }[];
  nativeEvent: CurtainPointer & { target: EventTarget | null };
  stopPropagation(): void;
}

export const startsSlide = (selected: boolean, e: CurtainPointer): boolean =>
  selected && e.button === 0 && e.isPrimary;

interface Slide {
  pointerId: number;
  travel: Travel;
  target: PointerCapture;
  grabbed: number;
  use: CurtainUse;
}

const drawn = (object: Object3D) => {
  for (let o: Object3D | null = object; o; o = o.parent) if (!o.visible) return false;
  return true;
};

export function inFront(e: Pick<SlideEvent, 'intersections' | 'eventObject'>): boolean {
  const piece = e.eventObject.parent ?? e.eventObject;
  const first = e.intersections.find((hit) => 'isMesh' in hit.object && drawn(hit.object));
  for (let o: Object3D | null = first?.object ?? null; o; o = o.parent)
    if (o === piece) return true;
  return false;
}

export function pressPoint(travel: Travel, front: Part): Vec3 {
  const low = front.center[0] - front.size[0] / 2;
  const high = front.center[0] + front.size[0] / 2;
  const lead = Math.abs(low - travel.end) > Math.abs(high - travel.end) ? low : high;
  return [lead + (travel.end - lead) / 4, front.center[1], front.center[2]];
}

type Screen = (object: Object3D, at: Vec3) => Vec2;

const round = ([x, y]: Vec2) => `${Math.round(x)},${Math.round(y)}`;

function usePublishedPanel(
  selected: boolean,
  travel: Travel | undefined,
  parts: readonly Part[],
  group: RefObject<Group | null>,
  screen: Screen,
) {
  const get = useThree((s) => s.get);
  useFrame(() => {
    const element = get().gl.domElement;
    const front = parts[0];
    const object = group.current;
    if (!selected || !travel || !front || !object) return;
    const shown = [travel.open, travel.closed, pressPoint(travel, front)]
      .map((at) => round(screen(object, at)))
      .join(' ');
    if (element.dataset.curtain !== shown) element.dataset.curtain = shown;
  });
  useEffect(() => {
    const element = get().gl.domElement;
    if (!selected) delete element.dataset.curtain;
    return () => void delete element.dataset.curtain;
  }, [selected, get]);
}

export function useCurtainDrag(
  curtain: CurtainOf,
  use: CurtainUse,
  selected: boolean,
  parts: readonly Part[],
  shown: number,
) {
  const get = useThree((s) => s.get);
  const group = useRef<Group>(null);
  const travels = useMemo(() => travelsOf(curtainPanels(use, 0), curtainPanels(use, 1)), [use]);
  const slide = useRef<Slide | undefined>(undefined);
  const lock = (locked: boolean) => holdOrbit(curtain.id, locked);
  const cursor = (shown: string) => {
    get().gl.domElement.style.cursor = shown;
  };
  const screen: Screen = (object, [x, y, z]) => {
    const { camera, size } = get();
    const at = object.localToWorld(new Vector3(x, y, z)).project(camera);
    return [((at.x + 1) * size.width) / 2, ((1 - at.y) * size.height) / 2];
  };
  const along = (e: SlideEvent, travel: Travel) => {
    const { size } = get();
    const pointer: Vec2 = [
      ((e.pointer.x + 1) * size.width) / 2,
      ((1 - e.pointer.y) * size.height) / 2,
    ];
    return alongRod(
      pointer,
      screen(e.eventObject, travel.open),
      screen(e.eventObject, travel.closed),
    );
  };
  const stop = () => {
    const now = slide.current;
    if (!now) return;
    slide.current = undefined;
    if (now.target.hasPointerCapture(now.pointerId))
      now.target.releasePointerCapture(now.pointerId);
    lock(false);
    curtainStore.set(curtain, curtainStore.of(curtain), 'spring');
  };
  const another = useEffectEvent((e: PointerEvent) => {
    if (slide.current && e.pointerId !== slide.current.pointerId) stop();
  });
  const mine = useEffectEvent((e: PointerEvent) => {
    if (e.pointerId === slide.current?.pointerId) stop();
  });
  const drop = useEffectEvent(() => {
    if (slide.current) curtainStore.set(curtain, curtainStore.of(curtain), 'spring');
    slide.current = undefined;
    lock(false);
  });
  const left = useEffectEvent(() => {
    const now = slide.current;
    if (now && (!selected || now.use !== use)) stop();
  });
  useEffect(
    () =>
      inScope((scope) => {
        scope.listen(window, 'pointerdown', (e: PointerEvent) => another(e));
        scope.listen(window, 'pointerup', (e: PointerEvent) => mine(e));
        scope.listen(window, 'pointercancel', (e: PointerEvent) => mine(e));
        scope.onEnd(() => drop());
      }),
    [],
  );
  useEffect(() => left(), [selected, use]);
  useEffect(() => {
    const style = get().gl.domElement.style;
    if (!selected && style.cursor === SLIDE_CURSOR) style.cursor = '';
  }, [selected, get]);
  usePublishedPanel(selected, travels[0], parts, group, screen);
  if (!selected || travels.length === 0) return { ref: group };
  return {
    ref: group,
    onPointerOver: () => cursor(SLIDE_CURSOR),
    onPointerOut: () => cursor(''),
    onPointerDown: (e: SlideEvent) => {
      const { target } = e;
      if (!startsSlide(selected, e.nativeEvent)) return;
      if (!(e.nativeEvent.target instanceof HTMLCanvasElement) || !inFront(e)) return;
      const x = e.eventObject.worldToLocal(e.point.clone()).x;
      const travel = travels[travelNear(x, travels, shown)];
      if (!travel) return;
      e.stopPropagation();
      target.setPointerCapture(e.pointerId);
      lock(true);
      const grabbed = shown - along(e, travel);
      slide.current = { pointerId: e.pointerId, travel, target, grabbed, use };
      curtainStore.set(curtain, shown, 'follow');
    },
    onPointerMove: (e: SlideEvent) => {
      const now = slide.current;
      if (!now || now.pointerId !== e.pointerId) return;
      e.stopPropagation();
      curtainStore.set(curtain, slidTo(along(e, now.travel), now.grabbed), 'follow');
    },
    onPointerUp: (e: SlideEvent) => {
      if (slide.current?.pointerId !== e.pointerId) return;
      e.stopPropagation();
      stop();
    },
    onPointerCancel: () => stop(),
  };
}
