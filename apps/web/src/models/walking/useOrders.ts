import { useThree } from '@react-three/fiber';
import { useEffect, useSyncExternalStore, type RefObject } from 'react';
import { Raycaster, Vector2 } from 'three';
import { actorStore } from '../../actors/store';
import { DRAG_PIXELS } from '../stroke';
import { inScope } from '../../scope/scope';
import type { Nav } from './nav';
import { pickNode } from './pick';

export function useOrders(
  nav: RefObject<Nav | undefined>,
  shown: (levelId: string | undefined) => boolean,
) {
  const selected = useSyncExternalStore(actorStore.subscribe, actorStore.selected);
  const gl = useThree((s) => s.gl);
  const get = useThree((s) => s.get);
  useEffect(
    () =>
      inScope((scope) => {
        if (selected === undefined) return;
        const canvas = gl.domElement;
        let pressed: [number, number] | undefined;
        scope.listen(
          canvas,
          'pointerdown',
          (event) => void (pressed = [event.clientX, event.clientY]),
          true,
        );
        scope.listen(
          canvas,
          'click',
          (event) => {
            const moved = pressed
              ? Math.hypot(event.clientX - pressed[0], event.clientY - pressed[1])
              : 0;
            if (event.button !== 0 || moved > DRAG_PIXELS || !nav.current) return;
            event.stopImmediatePropagation();
            const box = canvas.getBoundingClientRect();
            const at = new Vector2(
              ((event.clientX - box.left) / box.width) * 2 - 1,
              1 - ((event.clientY - box.top) / box.height) * 2,
            );
            const caster = new Raycaster();
            caster.setFromCamera(at, get().camera);
            const { origin, direction } = caster.ray;
            const ray = { origin: origin.toArray(), direction: direction.toArray() };
            const node = pickNode(nav.current, ray, shown);
            if (node !== undefined) actorStore.ask(selected, { kind: 'goto', node });
            actorStore.select(undefined);
          },
          true,
        );
        scope.listen(window, 'keydown', (event) => {
          if (event.key === 'Escape') actorStore.select(undefined);
        });
      }),
    [selected, gl, get, nav, shown],
  );
  return selected;
}
