import type { HomeModel } from '@my-home/shared';
import { activitySpots } from '@my-home/shared/activity-spots';
import type { LiveEntity } from '@my-home/shared/live';
import { useFrame, useThree } from '@react-three/fiber';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Group } from 'three';
import { actorLevel, type LevelView } from '../actors/levels';
import { agentBlockers, AGENT, type AgentNav } from './nav';
import type { HomeScene } from '../builder/buildHome';
import type { EditorItem } from '../editor/item';
import type { EditorContext } from '../editor/operations';
import { buildNavSteps } from '../models/walking/nav';
import { chunkLoaded } from '../published/states';
import { createScope, type Scope } from '../scope/scope';
import { buildWalkWorld } from '../walk/world';
import { FigureBody, useFigureMaterials } from './AgentFigures';
import { followAgents, settle, stepOf, type Track } from './live-tracks';

chunkLoaded('live-agents');

export interface AgentNavInputs {
  model: HomeModel;
  ctx: EditorContext;
  items: readonly EditorItem[];
}

const SLICE_MS = 6;
const NO_TRACKS: ReadonlyMap<string, Track> = new Map();

function useAgentNav(inputs: AgentNavInputs, scene: HomeScene) {
  const nav = useRef<AgentNav | undefined>(undefined);
  const scope = useRef<Scope | undefined>(undefined);
  const latest = useRef({ inputs, scene });
  latest.current = { inputs, scene };
  useEffect(() => () => scope.current?.end(), []);
  const build = useCallback((ready: () => void) => {
    if (nav.current || scope.current) return;
    const own = createScope();
    scope.current = own;
    const {
      inputs: { model, ctx, items },
      scene: built,
    } = latest.current;
    let steps: ReturnType<typeof buildNavSteps> | undefined;
    const floorOf = new Map(built.levels.map((level) => [level.id, level.elevation]));
    const slice = () => {
      const until = performance.now() + SLICE_MS;
      steps ??= buildNavSteps(buildWalkWorld(model, built, agentBlockers(ctx, items)), AGENT);
      for (;;) {
        const step = steps.next();
        if (step.done) {
          nav.current = { nav: step.value, floorOf };
          return ready();
        }
        if (performance.now() >= until) return void own.idle(slice, SLICE_MS);
      }
    };
    own.idle(slice, SLICE_MS);
  }, []);
  return { nav, build };
}

export default function LiveAgents({
  entities,
  snapshot,
  inputs,
  scene,
  visibility,
  frame,
}: {
  entities: readonly LiveEntity[];
  snapshot: number;
  inputs: AgentNavInputs;
  scene: HomeScene;
  visibility?: Pick<LevelView, 'maxLevelIndex' | 'hiddenLevels'> | undefined;
  frame?: { setMoving(source: string, moving: boolean): void } | undefined;
}) {
  const materials = useFigureMaterials();
  const invalidate = useThree((s) => s.invalidate);
  const postures = useMemo(() => {
    const spots = activitySpots(inputs.model, inputs.items);
    return new Map(spots.map((spot) => [spot.id, spot.posture]));
  }, [inputs.model, inputs.items]);
  const { nav, build } = useAgentNav(inputs, scene);
  const tracks = useRef<ReadonlyMap<string, Track>>(NO_TRACKS);
  const seen = useRef(snapshot);
  const groups = useRef(new Map<string, Group>());
  const moving = useRef(false);
  const [shown, setShown] = useState<readonly Track[]>([]);
  const view: LevelView = {
    levels: scene.levels,
    maxLevelIndex: visibility?.maxLevelIndex ?? scene.levels.length,
    hiddenLevels: visibility?.hiddenLevels ?? [],
  };

  useEffect(() => {
    const followed = followAgents(tracks.current, entities, {
      nav: nav.current,
      placeAll: seen.current !== snapshot,
      postureOf: (spotId) => postures.get(spotId),
      now: performance.now(),
    });
    seen.current = snapshot;
    tracks.current = followed.tracks;
    setShown([...followed.tracks.values()]);
    if (followed.wantsNav) build(invalidate);
    invalidate();
  }, [entities, snapshot, postures, nav, build, invalidate]);

  useEffect(
    () => () => {
      if (moving.current) frame?.setMoving('agents', false);
    },
    [frame],
  );

  useFrame(() => {
    const now = performance.now();
    const all = tracks.current as Map<string, Track>;
    const walked = [...all.values()].some((track) => track.walk);
    const walking = settle(all, now);
    for (const track of all.values()) {
      const node = groups.current.get(track.entityId);
      if (!node) continue;
      const at = stepOf(track, now);
      node.position.set(at.x, at.y, at.z);
      node.rotation.y = at.yaw;
      node.visible = at.levelId === undefined || actorLevel(at.levelId, view).shown;
    }
    if (walking) invalidate();
    if (walked && !walking) setShown([...all.values()]);
    if (moving.current !== walking) frame?.setMoving('agents', (moving.current = walking));
  });

  return (
    <group name="live-agents" userData={{ overlay: true }}>
      {shown.map((track) => (
        <group
          key={track.entityId}
          name={track.name}
          userData={{ agent: track.entityId, overlay: true }}
          ref={(node) => {
            if (node) groups.current.set(track.entityId, node);
            else groups.current.delete(track.entityId);
          }}
        >
          <FigureBody posture={track.walk ? 'stand' : track.rest.posture} materials={materials} />
        </group>
      ))}
    </group>
  );
}
