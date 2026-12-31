import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { Actor } from '../../actors/actor';
import { actorStore } from '../../actors/store';
import { inScope } from '../../scope/scope';
import { useRuns } from '../../scope/useRuns';
import { createEngine } from './engine';
import type { Posed } from './walker';
import { buildNavSteps, type Nav, type NavWorld } from './nav';
import { useFrameRequest } from '../../graphics/frameRequests';

const NAV_DELAY_MS = 300;
const SLICE_MS = 6;

export function useWalking(
  actors: readonly Actor[],
  world: NavWorld | undefined,
  levels: readonly { id: string; elevation: number }[],
) {
  const invalidate = useFrameRequest('walking');
  const engine = useMemo(
    () =>
      createEngine({
        rng: Math.random,
        floorOf: (levelId) => levels.find(({ id }) => id === levelId)?.elevation ?? 0,
      }),
    [levels],
  );
  const nav = useRef<Nav | undefined>(undefined);
  const wakes = useRuns();
  const wander = useSyncExternalStore(actorStore.subscribe, actorStore.wander);

  useEffect(() => {
    engine.setActors(actors);
    if (nav.current) engine.setNav(nav.current);
  }, [engine, actors]);
  useEffect(() => {
    engine.setWander(wander);
    invalidate();
  }, [engine, wander, invalidate]);
  useEffect(
    () =>
      inScope((scope) => {
        if (!world) return;
        const steps = buildNavSteps(world);
        const slice = () => {
          const until = performance.now() + SLICE_MS;
          for (;;) {
            const step = steps.next();
            if (step.done) {
              nav.current = step.value;
              engine.setNav(step.value);
              if (actorStore.waiting || actorStore.wander() || engine.wakeAt() !== undefined)
                invalidate();
              return;
            }
            if (performance.now() >= until) return void scope.idle(slice, SLICE_MS);
          }
        };
        scope.after(nav.current ? NAV_DELAY_MS : 0, slice);
      }),
    [engine, world, invalidate],
  );

  const tick = (now: number): Posed[] => {
    const orders = nav.current || !world ? actorStore.takeCommands() : [];
    const poses = engine.tick(now, orders);
    actorStore.show(poses);
    const wake = engine.wakeAt();
    const run = wakes.start();
    if (wake !== undefined && !poses.some((pose) => pose.moving))
      run.after(Math.max(0, wake - now), invalidate);
    return poses;
  };
  return { tick, nav, follow: engine.follow };
}
