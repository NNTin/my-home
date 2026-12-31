import type { LiveEntity } from '@my-home/shared/live';
import { useFrame } from '@react-three/fiber';
import {
  createElement,
  Fragment,
  memo,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { Group } from 'three';
import { chunkLoaded, publisher } from '../published/states';
import { liveFeed, useLiveEntities } from '../live-feed/feed';
import { followLiveFeed } from './follow';
import { useSeenInStore } from './seen-cats';
import { StatusLightsSlot, StatusListSlot, type StatusPlacements } from './status-slots';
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
import { figureKind } from '../live-feed/figures';
import { markerBody, markerMaterials, placePhone, tint, type MarkerMaterials } from './figures';
import './live.css';

import { markerStyle, rosterText, useMarked } from './map-live';
import { useFrameRequest } from '../graphics/frameRequests';

export { LiveDoorList, LiveDoors } from './live-doors';
export { LiveAgentsSlot } from './agents-slot';
export { agentName, MapLive, markerStyle, rosterText } from './map-live';

chunkLoaded('live-layer');

export interface LevelView {
  readonly levels: readonly { id: string; index: number }[];
  readonly maxLevelIndex: number;
  readonly hiddenLevels: readonly string[];
}

export interface FrameSource {
  setMoving(source: string, moving: boolean): void;
  ambientFrame?(): void;
}

const ROSTER_MS = 100;
const OVERLAY = { overlay: true };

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

const NO_ENTITIES: readonly LiveEntity[] = [];

function useFigures(): readonly LiveEntity[] {
  const entities = useLiveEntities();
  return useMemo(() => {
    const figures = entities.filter(({ category }) => category !== 'pet' && category !== 'agent');
    return figures.length ? figures : NO_ENTITIES;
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
  const invalidate = useFrameRequest('live-layer');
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
      <StatusLightsSlot placements={placements} levels={levels} visibility={visibility} />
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
  useSyncExternalStore(roster.subscribe, roster.version);
  return (
    <>
      <StatusListSlot />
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
