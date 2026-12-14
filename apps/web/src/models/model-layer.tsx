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
import type { Actor } from '../actors/actor';
import { actorLevel, type LevelView } from '../actors/levels';
import { actorStore } from '../actors/store';
import { chunkLoaded, publisher } from '../published/states';
import { useActorShapes, useDrawn, type ModelsOutcome } from './useDrawn';
import type { NavWorld } from './walking/nav';
import { useOrders } from './walking/useOrders';
import { useWalking } from './walking/useWalking';
import './models.css';

export type { ModelsOutcome } from './useDrawn';

chunkLoaded('model-layer');

export interface ActorFrame {
  setMoving(source: string, moving: boolean): void;
  materialsChanged(): void;
}

const MAX_STEP_SECONDS = 0.1;
const SHADOW_LIFT = 0.006;
const SHADOW_SPREAD = 1.5;
const PICK_SPREAD = 1.4;

export function ActorModels({
  actors,
  levels,
  visibility,
  frame,
  world,
  onCanvas,
  onSettled,
}: {
  actors: readonly Actor[];
  levels: LevelView['levels'];
  visibility?: Pick<LevelView, 'maxLevelIndex' | 'hiddenLevels'> | undefined;
  frame?: ActorFrame | undefined;
  world?: NavWorld | undefined;
  onCanvas(event: Event): boolean;
  onSettled(outcome: ModelsOutcome): void;
}) {
  const invalidate = useThree((s) => s.invalidate);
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
  const { drawn, warmed } = useDrawn(actors, frame?.materialsChanged, onSettled);
  const shapes = useActorShapes();
  const walking = useWalking(actors, world, levels);
  const selected = useOrders(walking.nav, shownLevel);
  const groups = useRef(new Map<string, Group>());
  const last = useRef<number | undefined>(undefined);
  const moving = useRef(false);
  const state = useRef(publisher('actors'));

  useEffect(() => actorStore.subscribe(() => invalidate()), [invalidate]);
  useEffect(() => {
    const actorsState = state.current;
    return () => {
      frame?.setMoving('actors', false);
      actorsState.clear();
    };
  }, [frame]);

  useFrame(() => {
    if (!drawn.length) return;
    const now = performance.now();
    const seconds =
      last.current === undefined ? 0 : Math.min(MAX_STEP_SECONDS, (now - last.current) / 1000);
    last.current = now;
    const poses = walking.tick(now);
    for (const { actor, instance } of drawn) {
      const pose = poses.find(({ id }) => id === actor.id);
      const node = groups.current.get(actor.id);
      if (!pose || !node) continue;
      node.visible = shownLevel(pose.levelId);
      node.position.set(pose.x, pose.y, pose.z);
      node.rotation.y = pose.yaw;
      instance.set(pose.state, pose.speed);
      instance.advance(seconds);
    }
    warmed(now);
    const busy = poses.some((pose) => pose.moving);
    if (busy) invalidate();
    if (busy !== moving.current) {
      moving.current = busy;
      frame?.setMoving('actors', busy);
    }
    state.current.set(busy ? 'moving' : 'still');
  });

  return (
    <group userData={{ overlay: true }}>
      {drawn.map(({ actor, instance, model }) => {
        const { radius, height } = model.row.collision;
        return (
          <group
            key={actor.id}
            ref={(node) => {
              if (node) groups.current.set(actor.id, node);
              else groups.current.delete(actor.id);
            }}
          >
            <primitive object={instance.root} />
            <mesh
              geometry={shapes.shadow}
              material={shapes.shadowMaterial}
              rotation={[-Math.PI / 2, 0, 0]}
              position={[0, SHADOW_LIFT, 0]}
              scale={radius * SHADOW_SPREAD}
            />
            <mesh
              geometry={shapes.pick}
              material={shapes.pickMaterial}
              position={[0, height / 2, 0]}
              scale={[radius * PICK_SPREAD, height, radius * PICK_SPREAD]}
              onClick={(event: ThreeEvent<MouseEvent>) => {
                if (event.button !== 0 || !onCanvas(event.nativeEvent)) return;
                event.stopPropagation();
                actorStore.select(actor.id);
              }}
            />
            <mesh
              visible={selected === actor.id}
              geometry={shapes.ring}
              material={shapes.ringMaterial}
              rotation={[-Math.PI / 2, 0, 0]}
              position={[0, 2 * SHADOW_LIFT, 0]}
              scale={radius}
            />
          </group>
        );
      })}
    </group>
  );
}

const fixed = (value: number, digits: number) => value.toFixed(digits);

export function ActorRoster(): ReactNode {
  const shown = useSyncExternalStore(actorStore.subscribe, actorStore.shown);
  const selected = useSyncExternalStore(actorStore.subscribe, actorStore.selected);
  const wander = useSyncExternalStore(actorStore.subscribe, actorStore.wander);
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
        {shown.map(({ id, name, x, z, yaw, state, levelId, moving }) => (
          <li
            key={id}
            data-actor={id}
            data-x={fixed(x, 2)}
            data-z={fixed(z, 2)}
            data-yaw={fixed(yaw, 3)}
            data-state={state}
            data-level={levelId ?? ''}
          >
            <button
              type="button"
              disabled={moving}
              onClick={() => actorStore.ask(id, { kind: 'trip' })}
            >
              {name}: go for a walk
            </button>
            <button
              type="button"
              aria-pressed={selected === id}
              onClick={() => actorStore.select(selected === id ? undefined : id)}
            >
              {name}: send somewhere
            </button>
          </li>
        ))}
      </ul>
      <label>
        <input
          type="checkbox"
          checked={wander}
          onChange={(event) => actorStore.setWander(event.currentTarget.checked)}
        />
        Pets wander by themselves
      </label>
    </div>
  );
}
