import type { DoorSwing } from '@my-home/shared';
import type { LiveEntity } from '@my-home/shared/live';
import { useFrame, useThree } from '@react-three/fiber';
import {
  createElement,
  Fragment,
  lazy,
  memo,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ComponentProps,
  type ReactNode,
} from 'react';
import type { Group } from 'three';
import { chunkLoaded, publisher } from '../published/states';
import { liveFeed, useLiveEntities } from '../live-feed/feed';
import { followLiveFeed } from './follow';
import { useSeenInStore } from './seen-cats';
import { useLiveStatus } from './status-store';
import {
  colourOf,
  GLIDE_MS,
  gliding,
  retarget,
  samePlace,
  sample,
  shownOf,
  type Glide,
  type Shown,
} from '../live-feed/glide';
import { figureKind, type FigureKind } from '../live-feed/figures';
import { markerBody, markerMaterials, placePhone, tint, type MarkerMaterials } from './figures';
import './live.css';

import { MapDoors } from './live-doors';

export { LiveDoorList, LiveDoors } from './live-doors';

chunkLoaded('live-layer');

const statusChunk = () => import('./live-status');
const StatusLights = lazy(async () => ({ default: (await statusChunk()).LiveStatusLights }));
const StatusList = lazy(async () => ({ default: (await statusChunk()).LiveStatusList }));

type StatusPlacements = ComponentProps<typeof StatusLights>['placements'];
type Agents = typeof import('../agents/agent-layer');
const LiveAgents = lazy(async () => ({
  default: (await import('../agents/agent-layer')).LiveAgents,
}));

export interface LevelView {
  readonly levels: readonly { id: string; index: number }[];
  readonly maxLevelIndex: number;
  readonly hiddenLevels: readonly string[];
}

export interface FrameSource {
  setMoving(source: string, moving: boolean): void;
}

const ROSTER_MS = 100;
const OVERLAY = { overlay: true };
const NO_SWINGS: readonly DoorSwing[] = [];

export function levelShown(levelId: string | undefined, view: LevelView): boolean {
  if (levelId === undefined) return true;
  if (view.hiddenLevels.includes(levelId)) return false;
  const level = view.levels.find(({ id }) => id === levelId);
  return level === undefined || level.index <= view.maxLevelIndex;
}

type Drawn = Shown & { shown: boolean };

const drawn = new Map<string, Drawn>();
const listeners = new Set<() => void>();
let rosterVersion = 0;
const roster = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  version: () => rosterVersion,
  tell() {
    rosterVersion++;
    for (const listener of [...listeners]) listener();
  },
};

export function markerStyle(quality: LiveEntity['quality']) {
  return {
    tracked: quality !== undefined,
    limited: quality?.state === 'limited',
  };
}

const NO_ENTITIES: readonly LiveEntity[] = [];

function useAgents(): readonly LiveEntity[] {
  const entities = useLiveEntities();
  return useMemo(() => {
    const agents = entities.filter(({ category }) => category === 'agent');
    return agents.length ? agents : NO_ENTITIES;
  }, [entities]);
}

function useFigures(): readonly LiveEntity[] {
  const entities = useLiveEntities();
  return useMemo(() => {
    const figures = entities.filter(({ category }) => category !== 'pet' && category !== 'agent');
    return figures.length ? figures : NO_ENTITIES;
  }, [entities]);
}

function useMarked(): readonly LiveEntity[] {
  const entities = useLiveEntities();
  return useMemo(() => {
    const marked = entities.filter(({ category }) => category !== 'pet');
    return marked.length ? marked : NO_ENTITIES;
  }, [entities]);
}

interface MarkerProps {
  entity: LiveEntity;
  materials: MarkerMaterials;
  group(node: Group | null): void;
  phone(node: Group | null): void;
}

function looksTheSame(before: MarkerProps, after: MarkerProps): boolean {
  const [a, b] = [before.entity, after.entity];
  const [styleBefore, style] = [markerStyle(a.quality), markerStyle(b.quality)];
  return (
    before.materials === after.materials &&
    a.entityId === b.entityId &&
    figureKind(a) === figureKind(b) &&
    (a.pose.yaw === undefined) === (b.pose.yaw === undefined) &&
    styleBefore.tracked === style.tracked &&
    styleBefore.limited === style.limited
  );
}

const Marker = memo(function Marker({ entity, materials, group, phone }: MarkerProps) {
  const colour = colourOf(entity.entityId);
  const { tracked, limited } = markerStyle(entity.quality);
  return (
    <group ref={group}>
      <Fragment key={limited ? 'limited' : 'clear'}>
        <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]} material={materials.ring}>
          <ringGeometry args={[0.3, 0.4, 24]} onUpdate={tint(colour, limited)} />
        </mesh>
        {tracked && (
          <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]} material={materials.ring}>
            <ringGeometry args={[0.5, 0.55, 32]} onUpdate={tint(colour, limited)} />
          </mesh>
        )}
        {createElement(markerBody(entity), {
          colour,
          facing: entity.pose.yaw !== undefined,
          pale: limited,
          materials,
          phone,
        })}
      </Fragment>
    </group>
  );
}, looksTheSame);

const ROSTER_TEXT = {
  agent: 'An agent is working here',
  walking: 'Someone is walking here',
  tracked: 'Someone is here',
  limited: 'Someone is here, position uncertain',
};

export function rosterText({ category, quality }: Pick<LiveEntity, 'category' | 'quality'>) {
  const { tracked, limited } = markerStyle(quality);
  if (category === 'agent') return ROSTER_TEXT.agent;
  if (category !== 'person') return 'Something is moving here';
  return ROSTER_TEXT[limited ? 'limited' : tracked ? 'tracked' : 'walking'];
}

export function LiveAgentsSlot(
  props: Omit<ComponentProps<Agents['LiveAgents']>, 'entities' | 'snapshot'>,
) {
  const agents = useAgents();
  const snapshot = useSyncExternalStore(liveFeed.subscribe, liveFeed.snapshots);
  if (!agents.length) return null;
  return (
    <Suspense fallback={null}>
      <LiveAgents entities={agents} snapshot={snapshot} {...props} />
    </Suspense>
  );
}

export function LiveMarkers({
  homeId,
  levels,
  visibility,
  frame,
  placements,
}: {
  homeId: string | undefined;
  levels: LevelView['levels'];
  visibility?: Pick<LevelView, 'maxLevelIndex' | 'hiddenLevels'> | undefined;
  frame?: FrameSource | undefined;
  placements?: StatusPlacements;
}) {
  const entities = useFigures();
  const lit = useLiveStatus().length > 0;
  useSeenInStore();
  useEffect(() => (homeId === undefined ? undefined : followLiveFeed(homeId)), [homeId]);
  const view: LevelView = useMemo(
    () => ({
      levels,
      maxLevelIndex: visibility?.maxLevelIndex ?? levels.length,
      hiddenLevels: visibility?.hiddenLevels ?? [],
    }),
    [levels, visibility],
  );
  const invalidate = useThree((s) => s.invalidate);
  const materials = useMemo(() => markerMaterials(), []);
  useEffect(
    () => () => {
      for (const material of Object.values(materials)) material.dispose();
    },
    [materials],
  );
  const glides = useRef(new Map<string, Glide>());
  const groups = useRef(new Map<string, Group>());
  const phones = useRef(new Map<string, Group>());
  const moving = useRef(false);
  const told = useRef(0);
  const state = useRef(publisher('live'));

  useEffect(() => {
    const now = performance.now();
    const known = new Set(entities.map(({ entityId }) => entityId));
    if (!known.size && !glides.current.size) return;
    for (const id of [...glides.current.keys()]) if (!known.has(id)) glides.current.delete(id);
    for (const id of [...drawn.keys()]) if (!known.has(id)) drawn.delete(id);
    let drawAgain = glides.current.size !== known.size;
    for (const entity of entities) {
      const to = shownOf(entity);
      const before = glides.current.get(entity.entityId);
      const shown = drawn.get(entity.entityId)?.shown;
      if (before && samePlace(before.to, to) && shown === levelShown(to.levelId, view)) continue;
      const seen = before !== undefined && levelShown(sample(before, now).levelId, view);
      if (seen || levelShown(to.levelId, view)) {
        glides.current.set(entity.entityId, retarget(before, to, now));
        drawAgain = true;
      } else {
        glides.current.set(entity.entityId, { from: to, to, start: now - GLIDE_MS });
        drawn.set(entity.entityId, { ...to, shown: false });
        const node = groups.current.get(entity.entityId);
        if (node) {
          node.visible = false;
          node.position.set(to.x, to.y, to.z);
        }
      }
    }
    roster.tell();
    if (drawAgain) invalidate();
  }, [entities, invalidate, view]);

  useEffect(() => {
    const live = state.current;
    return () => {
      frame?.setMoving('live', false);
      live.clear();
      drawn.clear();
      roster.tell();
    };
  }, [frame]);

  useFrame(() => {
    const now = performance.now();
    if (!glides.current.size) {
      if (moving.current) frame?.setMoving('live', (moving.current = false));
      return state.current.clear();
    }
    let still = true;
    for (const [id, glide] of glides.current) {
      const at = sample(glide, now);
      const shown = levelShown(at.levelId, view);
      const node = groups.current.get(id);
      if (node) {
        node.visible = shown;
        node.position.set(at.x, at.y, at.z);
        node.rotation.y = at.yaw ?? 0;
      }
      const phone = phones.current.get(id);
      if (phone) placePhone(phone, at.device);
      drawn.set(id, { ...at, shown });
      if (gliding(glide, now)) still = false;
    }
    if (!still) invalidate();
    const turned = moving.current === still;
    if (turned) {
      moving.current = !still;
      frame?.setMoving('live', !still);
    }
    state.current.set(still ? 'still' : 'moving');
    if (turned || now - told.current >= ROSTER_MS) {
      told.current = now;
      roster.tell();
    }
  });

  return (
    <group userData={OVERLAY}>
      {lit && (
        <Suspense fallback={null}>
          <StatusLights placements={placements} levels={levels} visibility={visibility} />
        </Suspense>
      )}
      {entities.map((entity) => (
        <Marker
          key={entity.entityId}
          entity={entity}
          materials={materials}
          group={(node) => {
            if (node) groups.current.set(entity.entityId, node);
            else groups.current.delete(entity.entityId);
          }}
          phone={(node) => {
            if (node) phones.current.set(entity.entityId, node);
            else phones.current.delete(entity.entityId);
          }}
        />
      ))}
    </group>
  );
}

const fixed = (value: number | undefined, digits: number) =>
  value === undefined ? '' : value.toFixed(digits);

export function LiveRoster(): ReactNode {
  const entities = useMarked();
  const lit = useLiveStatus().length > 0;
  useSyncExternalStore(roster.subscribe, roster.version);
  return (
    <>
      {lit && (
        <Suspense fallback={null}>
          <StatusList />
        </Suspense>
      )}
      <ul
        className="live-roster"
        data-testid="live-roster"
        data-received={liveFeed.received()}
        aria-label="People sharing their position"
      >
        {entities.map((entity) => {
          const { entityId, category, pose, quality } = entity;
          const at = drawn.get(entityId);
          const to = [pose.position.x.toFixed(2), pose.position.z.toFixed(2), fixed(pose.yaw, 3)];
          return (
            <li
              key={entityId}
              data-entity={entityId}
              data-category={category}
              data-quality={quality?.state ?? ''}
              data-x={fixed(at?.x, 2)}
              data-y={fixed(at?.y, 2)}
              data-z={fixed(at?.z, 2)}
              data-yaw={fixed(at?.yaw, 3)}
              data-level={at?.levelId ?? ''}
              data-shown={at ? String(at.shown) : ''}
              data-to={to.join(' ')}
            >
              {rosterText(entity)}
            </li>
          );
        })}
      </ul>
    </>
  );
}

function headingCone(x: number, z: number, yaw: number, length: number): string {
  const side = (turn: number) =>
    `${(x - Math.sin(yaw + turn) * length).toFixed(2)} ${(z - Math.cos(yaw + turn) * length).toFixed(2)}`;
  return `M${x.toFixed(2)} ${z.toFixed(2)}L${side(0.5)}L${side(-0.5)}Z`;
}

const MAP_ICON: Record<FigureKind, (x: number, z: number, metre: number) => ReactNode> = {
  'phone-holder': (x, z, metre) => (
    <rect x={x - 2 * metre} y={z - 3.4 * metre} width={4 * metre} height={6.8 * metre} rx={metre} />
  ),
  walker: (x, z, metre) => (
    <>
      <ellipse cx={x - 1.7 * metre} cy={z - 0.9 * metre} rx={1.3 * metre} ry={2.6 * metre} />
      <ellipse cx={x + 1.7 * metre} cy={z + 0.9 * metre} rx={1.3 * metre} ry={2.6 * metre} />
    </>
  ),
  person: (x, z, metre) => <circle cx={x} cy={z} r={3 * metre} />,
  thing: (x, z, metre) => <circle cx={x} cy={z} r={3 * metre} />,
};

export function MapLive({
  levelId,
  groundLevelId,
  metre,
  swings = NO_SWINGS,
}: {
  levelId: string;
  groundLevelId: string | undefined;
  metre: number;
  swings?: readonly DoorSwing[];
}) {
  const entities = useMarked();
  const marks = entities
    .filter(({ pose }) => (pose.levelId ?? groundLevelId) === levelId)
    .map((entity) => {
      const { entityId, pose, quality } = entity;
      const { x, z } = pose.position;
      const colour = colourOf(entityId);
      const { tracked, limited } = markerStyle(quality);
      const kind = figureKind(entity);
      const turn = pose.yaw === undefined ? 0 : (-pose.yaw * 180) / Math.PI;
      return (
        <g
          key={entityId}
          className="map-live"
          data-entity={entityId}
          data-figure={kind}
          style={{ fill: colour }}
          opacity={limited ? 0.4 : 1}
        >
          {pose.yaw !== undefined && <path d={headingCone(x, z, pose.yaw, 1.2)} opacity={0.5} />}
          <g transform={`rotate(${turn.toFixed(1)} ${x.toFixed(2)} ${z.toFixed(2)})`}>
            {MAP_ICON[kind](x, z, metre)}
          </g>
          {tracked && (
            <circle cx={x} cy={z} r={5 * metre} fill="none" stroke={colour} strokeWidth={metre} />
          )}
        </g>
      );
    });
  return (
    <>
      <MapDoors levelId={levelId} swings={swings} metre={metre} />
      {marks}
    </>
  );
}
