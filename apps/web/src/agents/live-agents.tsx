import type { HomeModel } from '@my-home/shared';
import { activitySpots } from '@my-home/shared/activity-spots';
import { AGENT_SLOTS, type LiveEntity } from '@my-home/shared/live';
import { useFrame, useThree } from '@react-three/fiber';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LevelView } from '../actors/levels';
import { agentBlockers, AGENT, type AgentNav } from './nav';
import type { HomeScene } from '../builder/buildHome';
import type { EditorItem } from '../editor/item';
import type { EditorContext } from '../editor/operations';
import { buildNavSteps } from '../models/walking/nav';
import { createScope, type Scope } from '../scope/scope';
import { buildWalkWorld } from '../walk/world';
import {
  FadingFigure,
  FigureMeshes,
  InstancedFigures,
  useFigureGeometries,
  useFigureMaterials,
} from './AgentFigures';
import { useLoopFrames, useNameTags } from './agent-frames';
import { createFigureDrawer } from './figure-drawer';
import { exitOf, figureLayout, type FigureLayout } from './figure-layout';
import { fading, followAgents, settle, shownKey, type Track } from './live-tracks';

export interface AgentNavInputs {
  model: HomeModel;
  ctx: EditorContext;
  items: readonly EditorItem[];
}

const SLICE_MS = 6;
const NO_TRACKS: ReadonlyMap<string, Track> = new Map();
const NO_ENTITIES: readonly LiveEntity[] = [];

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

interface LiveAgentsProps {
  entities: readonly LiveEntity[];
  departed?: readonly LiveEntity[] | undefined;
  snapshot: number;
  inputs: AgentNavInputs;
  scene: HomeScene;
  visibility?: Pick<LevelView, 'maxLevelIndex' | 'hiddenLevels'> | undefined;
  frame?: { setMoving(source: string, moving: boolean): void; ambientFrame?(): void } | undefined;
  named?: boolean | undefined;
}

function useFollowed(
  { entities, departed = NO_ENTITIES, snapshot, inputs, scene }: LiveAgentsProps,
  lay: (tracks: Iterable<Track>) => void,
) {
  const invalidate = useThree((s) => s.invalidate);
  const { postures, exit } = useMemo(() => {
    const spots = activitySpots(inputs.model, inputs.items);
    return {
      postures: new Map(spots.map((spot) => [spot.id, spot.posture])),
      exit: exitOf(spots),
    };
  }, [inputs.model, inputs.items]);
  const { nav, build } = useAgentNav(inputs, scene);
  const tracks = useRef<ReadonlyMap<string, Track>>(NO_TRACKS);
  const seen = useRef(snapshot);
  const drawnKey = useRef<string | undefined>(undefined);
  useEffect(() => {
    const followed = followAgents(tracks.current, entities, {
      nav: nav.current,
      placeAll: seen.current !== snapshot,
      postureOf: (spotId) => postures.get(spotId),
      now: performance.now(),
      departed,
      exit,
    });
    seen.current = snapshot;
    tracks.current = followed.tracks;
    lay(followed.tracks.values());
    if (followed.wantsNav) build(invalidate);
    const key = shownKey(followed.tracks.values());
    if (key === drawnKey.current) return;
    drawnKey.current = key;
    invalidate();
  }, [entities, departed, snapshot, postures, exit, nav, build, invalidate, lay]);
  return tracks;
}

export function LiveAgents(props: LiveAgentsProps) {
  const { visibility, frame, named = false, scene } = props;
  const materials = useFigureMaterials();
  const geometries = useFigureGeometries();
  const invalidate = useThree((s) => s.invalidate);
  const [drawer] = useState(createFigureDrawer);
  const [layout, setLayout] = useState<FigureLayout>(() => figureLayout([]));
  const lay = useCallback(
    (all: Iterable<Track>) => {
      const next = figureLayout(all);
      if (!drawer.relaid(next.key)) return;
      drawer.keep(new Set(next.plain.map(({ entityId }) => entityId)));
      setLayout(next);
    },
    [drawer],
  );
  const tracks = useFollowed(props, lay);
  const moving = useRef(false);
  const ambient = useCallback(() => frame?.ambientFrame?.(), [frame]);
  const wake = useLoopFrames(invalidate, ambient);
  useNameTags(named, layout, drawer.tags);
  const view: LevelView = {
    levels: scene.levels,
    maxLevelIndex: visibility?.maxLevelIndex ?? scene.levels.length,
    hiddenLevels: visibility?.hiddenLevels ?? [],
  };

  useEffect(
    () => () => {
      if (moving.current) frame?.setMoving('agents', false);
    },
    [frame],
  );

  useFrame(({ camera, size }) => {
    const now = performance.now();
    const all = tracks.current as Map<string, Track>;
    const busy = settle(all, now);
    const { looping } = drawer.draw(all.values(), now, { view, camera, size });
    lay(all.values());
    if (busy) invalidate();
    else if (looping) wake();
    if (moving.current !== busy) frame?.setMoving('agents', (moving.current = busy));
  });

  const capacity = Math.max(AGENT_SLOTS, layout.instanced.length);
  return (
    <group name="live-agents" userData={{ overlay: true }}>
      {layout.plain.map((track) => (
        <group
          key={track.entityId + (fading(track) ? ':fading' : '')}
          name={track.name}
          userData={{ agent: track.entityId, overlay: true }}
          ref={(node) => {
            if (node) drawer.groups.set(track.entityId, node);
            else drawer.groups.delete(track.entityId);
          }}
        >
          {fading(track) ? (
            <FadingFigure
              materials={materials}
              geometries={geometries}
              meshes={drawer.meshesOf(track.entityId)}
              faded={(m) => {
                if (m) drawer.fades.set(track.entityId, m);
                else drawer.fades.delete(track.entityId);
              }}
            />
          ) : (
            <FigureMeshes
              materials={materials}
              geometries={geometries}
              meshes={drawer.meshesOf(track.entityId)}
            />
          )}
        </group>
      ))}
      {layout.instanced.length > 0 && (
        <InstancedFigures
          key={capacity}
          capacity={capacity}
          materials={materials}
          geometries={geometries}
          instances={drawer.instances}
        />
      )}
    </group>
  );
}
