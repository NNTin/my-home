import { useThree } from '@react-three/fiber';
import { useEffect, useEffectEvent, useMemo, useRef } from 'react';
import { Vector3, type Camera, type Group, type Object3D, type Ray, type Vector2 } from 'three';
import type { Part } from '../catalog/types';
import { curtainStore, type CurtainOf } from '../curtains/curtainState';
import type { Vec2 } from '../geom/types';
import { inScope } from '../scope/scope';
import { alongRod, slidTo, travelNear, travelsOf, type Travel } from './curtainDrag';
import { curtainPanels, type CurtainUse } from './curtainParts';
import { usePublishedPanel, type Screen } from './curtainPressReadout';
import { frontHit, within } from './frontmost';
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
  ray: Ray;
  camera: Camera;
  nativeEvent: CurtainPointer & { target: EventTarget | null };
  stopPropagation(): void;
}

export const startsSlide = (selected: boolean, e: CurtainPointer): boolean =>
  selected && e.button === 0 && e.isPrimary;

export function covering(
  hit: { object: Object3D; distance: number } | undefined,
  panel: number,
): string {
  if (!hit) return 'covered: nothing drawn under the pointer';
  const what = hit.object.userData.cover === false ? 'merged furniture' : hit.object.type;
  const name = hit.object.name ? ` ${hit.object.name}` : '';
  return `covered by ${what}${name} ${(panel - hit.distance).toFixed(2)} m in front of the panel`;
}

interface Slide {
  pointerId: number;
  travel: Travel;
  target: PointerCapture;
  grabbed: number;
  use: CurtainUse;
}

export function useCurtainDrag(
  curtain: CurtainOf,
  use: CurtainUse,
  selected: boolean,
  parts: readonly Part[],
  shown: number,
  goal: number,
) {
  const get = useThree((s) => s.get);
  const group = useRef<Group>(null);
  const travels = useMemo(() => travelsOf(curtainPanels(use, 0), curtainPanels(use, 1)), [use]);
  const slide = useRef<Slide | undefined>(undefined);
  const lock = (locked: boolean) => holdOrbit(curtain.id, locked);
  const cursor = (shown: string) => {
    get().gl.domElement.style.cursor = shown;
  };
  const pressed = (outcome: string) => {
    get().gl.domElement.dataset.curtainPress = outcome;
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
    if (e.pointerId !== slide.current?.pointerId) return;
    if (e.type === 'pointercancel') pressed('cancelled by the browser');
    stop();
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
  usePublishedPanel(selected, travels[0], parts, { shown, goal }, group, screen);
  if (!selected || travels.length === 0) return { ref: group };
  return {
    ref: group,
    onPointerOver: () => cursor(SLIDE_CURSOR),
    onPointerOut: () => cursor(''),
    onPointerDown: (e: SlideEvent) => {
      const { target } = e;
      if (!startsSlide(selected, e.nativeEvent)) return pressed('not a primary press');
      if (!(e.nativeEvent.target instanceof HTMLCanvasElement)) return pressed('not on the canvas');
      const hit = frontHit(get().scene, e);
      if (!within(hit?.object, e.eventObject.parent ?? e.eventObject))
        return pressed(covering(hit, e.ray.origin.distanceTo(e.point)));
      const x = e.eventObject.worldToLocal(e.point.clone()).x;
      const travel = travels[travelNear(x, travels, shown)];
      if (!travel) return pressed('no travel near the press');
      pressed('slid the panel');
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
    onPointerCancel: () => {
      if (slide.current) pressed('cancelled by the browser');
      stop();
    },
  };
}
