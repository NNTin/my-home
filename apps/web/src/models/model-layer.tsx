import type { DeviceClass } from '@my-home/shared';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { Group } from 'three';
import { inScope } from '../scope/scope';
import { useRuns } from '../scope/useRuns';
import { SkButton } from '../hud/SkButton';
import { SkToggle } from '../hud/SkToggle';
import { beginStroke, DRAG_PIXELS, strokeSampler } from './stroke';
import type { Actor } from '../actors/actor';
import { actorLevel, type LevelView } from '../actors/levels';
import { actorStore } from '../actors/store';
import { chunkLoaded, publisher } from '../published/states';
import { PetLabel, seenText, useFollowSeen, useSeenCats } from './seen-cats';
import { useActorShapes, useDrawn, type ModelsOutcome } from './useDrawn';
import type { NavWorld } from './walking/nav';
import { useOrders } from './walking/useOrders';
import { useWalking } from './walking/useWalking';
import { useWalkProbe } from './walking/useWalkProbe';
import './models.css';
import { useFrameRequest } from '../graphics/frameRequests';
import type { PerfGroup } from '@my-home/shared/perf-measure';

const ACTORS = { overlay: true, perfGroup: 'models' satisfies PerfGroup } as const;

export type { ModelsOutcome } from './useDrawn';
export { PieceModels, type PlacedModel } from './piece-models';

chunkLoaded('model-layer');

export interface ActorFrame {
  setMoving(source: string, moving: boolean): void;
  materialsChanged(): void;
  device: DeviceClass;
}

const SHADOW_LIFT = 0.006;
const PICK_SPREAD = 1.4;

function useActorClock() {
  const invalidate = useFrameRequest('model-layer');
  const paused = useRef(0);
  useEffect(
    () =>
      inScope((scope) => {
        let hiddenAt = document.hidden ? performance.now() : undefined;
        scope.listen(document, 'visibilitychange', () => {
          if (document.hidden) hiddenAt = performance.now();
          else if (hiddenAt !== undefined) {
            paused.current += performance.now() - hiddenAt;
            hiddenAt = undefined;
            invalidate();
          }
        });
      }),
    [invalidate],
  );
  return useCallback(() => {
    const frameTime = performance.now();
    return { frameTime, now: frameTime - paused.current };
  }, []);
}

function ActorGround({
  shapes,
  radius,
  selected,
}: {
  shapes: ReturnType<typeof useActorShapes>;
  radius: number;
  selected: boolean;
}) {
  return (
    <>
      <mesh
        geometry={shapes.shadow}
        material={shapes.shadowMaterial}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, SHADOW_LIFT, 0]}
        scale={[radius * 1.2, radius * 2.2, 1]}
      />
      <mesh
        visible={selected}
        geometry={shapes.ring}
        material={shapes.ringMaterial}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 2 * SHADOW_LIFT, 0]}
        scale={radius}
      />
    </>
  );
}

export function ActorModels({
  actors,
  levels,
  visibility,
  frame,
  world,
  onCanvas,
  swallowNextClick,
  onSettled,
  labels = true,
}: {
  actors: readonly Actor[];
  levels: LevelView['levels'];
  visibility?: Pick<LevelView, 'maxLevelIndex' | 'hiddenLevels'> | undefined;
  frame?: ActorFrame | undefined;
  world?: NavWorld | undefined;
  onCanvas(event: Event): boolean;
  swallowNextClick(): void;
  onSettled(outcome: ModelsOutcome): void;
  labels?: boolean;
}) {
  const invalidate = useFrameRequest('model-layer');
  const view: LevelView = useMemo(
    () => ({
      levels,
      maxLevelIndex: visibility?.maxLevelIndex ?? levels.length,
      hiddenLevels: visibility?.hiddenLevels ?? [],
    }),
    [levels, visibility],
  );
  const shownLevel = useCallback(
    (levelId: string | undefined) => levelId === undefined || actorLevel(levelId, view).shown,
    [view],
  );
  const { drawn, warmed } = useDrawn(actors, frame?.materialsChanged, onSettled, frame?.device);
  const shapes = useActorShapes();
  const walking = useWalking(actors, world, levels);
  const { seen, now } = useSeenCats();
  useFollowSeen(actors, seen, walking.follow);
  const selected = useOrders(walking.nav, shownLevel);
  const strokes = useRuns();
  const get = useThree((s) => s.get);
  const groups = useRef(new Map<string, Group>());
  const readClock = useActorClock();
  const last = useRef<number | undefined>(undefined);
  const moving = useRef(false);
  const state = useRef(publisher('actors'));

  useEffect(() => () => strokes.end(), [drawn, selected, shownLevel, strokes]);

  const hold = (id: string, event: ThreeEvent<PointerEvent>) => {
    const down = event.nativeEvent;
    if (!down.isPrimary || down.button !== 0 || !onCanvas(down) || selected !== undefined) return;
    const node = groups.current.get(id);
    if (!node?.visible) return;
    if (
      event.intersections.some(
        (hit) => hit.distance < event.distance && !node.getObjectById(hit.object.id),
      )
    )
      return;
    const { gl, camera } = get();
    const canvas = gl.domElement;
    const sample = strokeSampler(node, event.object, camera, canvas);
    const contact = (x: number, y: number) => {
      const shown = actorStore.shown().find((actor) => actor.id === id);
      if (shown?.state === 'sit' || shown?.state === 'lie') return sample(x, y);
    };
    beginStroke(strokes.start(), canvas, down, contact, swallowNextClick, (command) =>
      actorStore.ask(id, command),
    );
  };

  useEffect(() => actorStore.subscribe(() => invalidate()), [invalidate]);
  useEffect(() => {
    const actorsState = state.current;
    return () => {
      frame?.setMoving('actors', false);
      actorsState.clear();
    };
  }, [frame]);

  useFrame(() => {
    if (!drawn.length || document.hidden) return;
    const { frameTime, now } = readClock();
    const seconds = last.current === undefined ? 0 : (now - last.current) / 1000;
    last.current = now;
    const poses = walking.tick(now);
    for (const { actor, instance } of drawn) {
      const pose = poses.find(({ id }) => id === actor.id);
      const node = groups.current.get(actor.id);
      if (!pose || !node) continue;
      node.visible = shownLevel(pose.levelId);
      node.position.set(pose.x, pose.y, pose.z);
      node.rotation.y = pose.yaw;
      instance.set(pose);
      instance.advance(seconds);
    }
    warmed(frameTime);
    const busy = poses.some((pose) => pose.moving);
    if (busy) invalidate();
    if (busy !== moving.current) {
      moving.current = busy;
      frame?.setMoving('actors', busy);
    }
    state.current.set(busy ? 'moving' : 'still');
  });

  return (
    <group userData={ACTORS}>
      {drawn.map(({ actor, instance, model }) => {
        const { radius, height } = model.row.collision;
        return (
          <group
            key={actor.id}
            ref={(node) =>
              void (node ? groups.current.set(actor.id, node) : groups.current.delete(actor.id))
            }
          >
            {labels && (
              <PetLabel actor={actor} seen={seen.get(actor.id)} now={now} height={height} />
            )}
            <primitive
              object={instance.root}
              onPointerDown={(event: ThreeEvent<PointerEvent>) => hold(actor.id, event)}
            />
            <ActorGround shapes={shapes} radius={radius} selected={selected === actor.id} />
            <mesh
              geometry={shapes.pick}
              material={shapes.pickMaterial}
              position={[0, height / 2, 0]}
              scale={[radius * PICK_SPREAD, height, radius * PICK_SPREAD]}
              onClick={(event: ThreeEvent<MouseEvent>) => {
                if (event.button !== 0 || !onCanvas(event.nativeEvent)) return;
                event.stopPropagation();
                if (event.delta > DRAG_PIXELS || seen.has(actor.id)) return;
                actorStore.select(actor.id);
              }}
            />
          </group>
        );
      })}
    </group>
  );
}

const fixed = (value: number, digits: number) => value.toFixed(digits);

export function ActorRoster({ probe = false }: { probe?: boolean }): ReactNode {
  useWalkProbe(probe);
  const shown = useSyncExternalStore(actorStore.subscribe, actorStore.shown);
  const selected = useSyncExternalStore(actorStore.subscribe, actorStore.selected);
  const wander = useSyncExternalStore(actorStore.subscribe, actorStore.wander);
  const { seen, now } = useSeenCats();
  if (!shown.length) return null;
  const listening = shown.find(({ id }) => id === selected);
  return (
    <div
      className={listening ? 'actor-roster listening' : 'actor-roster'}
      data-testid="actor-roster"
      role="group"
      aria-label="Pets"
    >
      <p role="status">
        {listening ? `${listening.name} is listening: click where to go, or press Escape` : ''}
      </p>
      <ul>
        {shown.map(({ id, name, x, z, yaw, state, levelId, moving }) => {
          const seenAt = seen.get(id);
          return (
            <li
              key={id}
              data-actor={id}
              data-x={fixed(x, 2)}
              data-z={fixed(z, 2)}
              data-yaw={fixed(yaw, 3)}
              data-state={state}
              data-level={levelId ?? ''}
              data-seen={seenAt ? (seenAt.resting ? 'last-known' : 'live') : ''}
            >
              {seenAt && <span>{seenText(name, seenAt, now)}</span>}
              <SkButton
                size="compact"
                variant="secondary"
                disabled={moving || seenAt !== undefined}
                onClick={() => actorStore.ask(id, { kind: 'trip' })}
              >
                {name}: go for a walk
              </SkButton>
              <SkButton
                size="compact"
                variant="secondary"
                disabled={seenAt !== undefined}
                pressed={selected === id}
                onClick={() => actorStore.select(selected === id ? undefined : id)}
              >
                {name}: send somewhere
              </SkButton>
              <SkButton
                size="compact"
                variant="secondary"
                disabled={state !== 'sit' && state !== 'lie'}
                onClick={() => {
                  actorStore.select(undefined);
                  actorStore.ask(id, { kind: 'pet' });
                }}
              >
                Pet {name}
              </SkButton>
            </li>
          );
        })}
      </ul>
      <SkToggle
        label="Pets wander by themselves"
        size="compact"
        checked={wander}
        onChange={(on) => actorStore.setWander(on)}
      >
        Pets wander by themselves
      </SkToggle>
    </div>
  );
}
