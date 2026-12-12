import type { ModelId } from '@my-home/shared';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  CircleGeometry,
  CylinderGeometry,
  MeshBasicMaterial,
  type Group,
  type WebGLRenderer,
} from 'three';
import { actorLevel, type LevelView } from '../actors/levels';
import { modelsWarmed } from '../actors/report';
import { actorStore } from '../actors/store';
import type { Actor } from '../actors/stroll';
import { chunkLoaded, publisher } from '../published/states';
import { inScope } from '../scope/scope';
import { createInstance, type LoadedModel, type ModelInstance } from './instance';
import { loadModel } from './load';
import './models.css';

chunkLoaded('model-layer');

export interface ActorFrame {
  setMoving(source: string, moving: boolean): void;
  materialsChanged(): void;
}

const framesRendered = (gl: WebGLRenderer): number | undefined => gl.info?.render?.frame;

const MAX_STEP_SECONDS = 0.1;
const SHADOW_OPACITY = 0.22;
const SHADOW_LIFT = 0.006;
const SHADOW_SPREAD = 1.5;
const PICK_SPREAD = 1.4;

type Loaded = ReadonlyMap<ModelId, LoadedModel>;
const NONE: Loaded = new Map();

export type ModelsOutcome = 'ready' | 'failed';

function useModels(wanted: string, onSettled: (outcome: ModelsOutcome) => void): Loaded {
  const [loaded, setLoaded] = useState<Loaded>(NONE);
  useEffect(
    () =>
      inScope(async (scope) => {
        if (!wanted) return;
        const ids = wanted.split(' ') as ModelId[];
        const results = await Promise.allSettled(ids.map((id) => loadModel(id)));
        if (scope.ended) return;
        const next = new Map<ModelId, LoadedModel>();
        ids.forEach((id, i) => {
          const result = results[i];
          if (result?.status === 'fulfilled') next.set(id, result.value);
        });
        setLoaded(next);
        if (next.size < ids.length) onSettled('failed');
      }),
    [wanted, onSettled],
  );
  return loaded;
}

function useActorShapes() {
  const shapes = useMemo(
    () => ({
      shadow: new CircleGeometry(1, 24),
      pick: new CylinderGeometry(1, 1, 1, 12),
      shadowMaterial: new MeshBasicMaterial({
        color: '#000000',
        transparent: true,
        opacity: SHADOW_OPACITY,
        depthWrite: false,
        toneMapped: false,
      }),
      pickMaterial: new MeshBasicMaterial({ visible: false }),
    }),
    [],
  );
  useEffect(
    () => () => {
      shapes.shadow.dispose();
      shapes.pick.dispose();
      shapes.shadowMaterial.dispose();
      shapes.pickMaterial.dispose();
    },
    [shapes],
  );
  return shapes;
}

interface Drawn {
  actor: Actor;
  instance: ModelInstance;
  model: LoadedModel;
}

export function ActorModels({
  actors,
  levels,
  visibility,
  frame,
  onCanvas,
  onSettled,
}: {
  actors: readonly Actor[];
  levels: LevelView['levels'];
  visibility?: Pick<LevelView, 'maxLevelIndex' | 'hiddenLevels'> | undefined;
  frame?: ActorFrame | undefined;
  onCanvas(event: Event): boolean;
  onSettled(outcome: ModelsOutcome): void;
}) {
  const invalidate = useThree((s) => s.invalidate);
  const gl = useThree((s) => s.gl);
  const wanted = useMemo(
    () => [...new Set(actors.map(({ model }) => model))].sort().join(' '),
    [actors],
  );
  const loaded = useModels(wanted, onSettled);
  const view: LevelView = useMemo(
    () => ({
      levels,
      maxLevelIndex: visibility?.maxLevelIndex ?? levels.length,
      hiddenLevels: visibility?.hiddenLevels ?? [],
    }),
    [levels, visibility],
  );
  const drawn: readonly Drawn[] = useMemo(
    () =>
      actors.flatMap((actor) => {
        const model = loaded.get(actor.model);
        return model ? [{ actor, model, instance: createInstance(model) }] : [];
      }),
    [actors, loaded],
  );
  const shapes = useActorShapes();
  const groups = useRef(new Map<string, Group>());
  const last = useRef<number | undefined>(undefined);
  const moving = useRef(false);
  const state = useRef(publisher('actors'));

  const warming = useRef<{ since: number; frame: number | undefined } | undefined>(undefined);

  useEffect(() => {
    if (!drawn.length) return;
    for (const model of new Set(drawn.map((item) => item.model))) {
      if (model.texture) gl.initTexture(model.texture);
    }
    frame?.materialsChanged();
    warming.current = { since: performance.now(), frame: framesRendered(gl) };
    invalidate();
    return () => {
      for (const { instance } of drawn) instance.dispose();
    };
  }, [drawn, gl, frame, invalidate]);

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
    const walking = actorStore.tick(now);
    const shown = actorStore.shown();
    for (const { actor, instance } of drawn) {
      const pose = shown.find(({ id }) => id === actor.id);
      const node = groups.current.get(actor.id);
      if (!pose || !node) continue;
      const level = actorLevel(pose.levelId, view);
      node.visible = level.shown;
      node.position.set(pose.x, level.elevation, pose.z);
      node.rotation.y = pose.yaw;
      instance.set(pose.state, pose.speed);
      instance.advance(seconds);
    }
    const warm = warming.current;
    if (warm && framesRendered(gl) === warm.frame && warm.frame !== undefined) invalidate();
    else if (warm) {
      warming.current = undefined;
      modelsWarmed([...new Set(drawn.map(({ actor }) => actor.model))], now - warm.since);
      onSettled('ready');
    }
    if (walking) invalidate();
    if (walking !== moving.current) {
      moving.current = walking;
      frame?.setMoving('actors', walking);
    }
    state.current.set(walking ? 'moving' : 'still');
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
                actorStore.ask(actor.id);
              }}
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
  if (!shown.length) return null;
  return (
    <ul className="actor-roster" data-testid="actor-roster" aria-label="Pets">
      {shown.map(({ id, name, x, z, yaw, state, levelId, moving }) => (
        <li
          key={id}
          data-actor={id}
          data-x={fixed(x, 2)}
          data-z={fixed(z, 2)}
          data-yaw={fixed(yaw, 3)}
          data-state={state}
          data-level={levelId}
        >
          <button type="button" disabled={moving} onClick={() => actorStore.ask(id)}>
            {name}: go for a walk
          </button>
        </li>
      ))}
    </ul>
  );
}
