import type { LiveCategory, LiveEntity } from '@my-home/shared/live';
import { useFrame, useThree } from '@react-three/fiber';
import {
  createElement,
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  Color,
  Float32BufferAttribute,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type BufferGeometry,
  type Group,
} from 'three';
import { chunkLoaded, publisher } from '../published/states';
import { liveFeed, useLiveEntities } from '../live-feed/feed';
import { followLiveFeed } from './follow';
import {
  colourOf,
  GLIDE_MS,
  gliding,
  retarget,
  sample,
  shownOf,
  type Glide,
  type Shown,
} from '../live-feed/glide';
import './live.css';

chunkLoaded('live-layer');

export interface LevelView {
  readonly levels: readonly { id: string; index: number }[];
  readonly maxLevelIndex: number;
  readonly hiddenLevels: readonly string[];
}

export interface FrameSource {
  setMoving(source: string, moving: boolean): void;
}

const BODY_HEIGHT = 1.7;
const BODY_RADIUS = 0.22;
const ROSTER_MS = 100;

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

export interface MarkerMaterials {
  readonly ring: MeshBasicMaterial;
  readonly body: MeshStandardMaterial;
  readonly cone: MeshStandardMaterial;
}

export const markerMaterials = (): MarkerMaterials => ({
  ring: new MeshBasicMaterial({ vertexColors: true }),
  body: new MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.85 }),
  cone: new MeshStandardMaterial({ vertexColors: true }),
});

const PALE = new Color('#c9ccd1');
const PALE_SHARE = 0.65;

const tint = (colour: string, pale: boolean) => (geometry: BufferGeometry) => {
  const { r, g, b } = pale ? new Color(colour).lerp(PALE, PALE_SHARE) : new Color(colour);
  const count = geometry.getAttribute('position').count;
  const rgb = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) rgb.set([r, g, b], i * 3);
  geometry.setAttribute('color', new Float32BufferAttribute(rgb, 3));
};

interface BodyProps {
  colour: string;
  facing: boolean;
  pale: boolean;
  materials: MarkerMaterials;
}

function Person({ colour, facing, pale, materials }: BodyProps) {
  const body = BODY_HEIGHT - 2 * BODY_RADIUS;
  return (
    <>
      <mesh position={[0, BODY_RADIUS + body / 2, 0]} material={materials.body}>
        <capsuleGeometry args={[BODY_RADIUS, body, 6, 16]} onUpdate={tint(colour, pale)} />
      </mesh>
      {facing && (
        <mesh
          position={[0, 1.45, -BODY_RADIUS - 0.12]}
          rotation={[-Math.PI / 2, 0, 0]}
          material={materials.cone}
        >
          <coneGeometry args={[0.1, 0.3, 12]} onUpdate={tint(colour, pale)} />
        </mesh>
      )}
    </>
  );
}

function Generic({ colour, facing, pale, materials }: BodyProps) {
  return (
    <>
      <mesh position={[0, 0.2, 0]} material={materials.body}>
        <cylinderGeometry args={[0.25, 0.25, 0.4, 20]} onUpdate={tint(colour, pale)} />
      </mesh>
      {facing && (
        <mesh position={[0, 0.25, -0.4]} rotation={[-Math.PI / 2, 0, 0]} material={materials.cone}>
          <coneGeometry args={[0.1, 0.25, 12]} onUpdate={tint(colour, pale)} />
        </mesh>
      )}
    </>
  );
}

const RENDERERS: Partial<Record<LiveCategory, typeof Person>> = { person: Person };

export function markerBody(category: LiveCategory) {
  return RENDERERS[category] ?? Generic;
}

export function markerStyle(quality: LiveEntity['quality']) {
  return { tracked: quality !== undefined, limited: quality?.state === 'limited' };
}

function Marker({
  entity,
  materials,
  group,
}: {
  entity: LiveEntity;
  materials: MarkerMaterials;
  group(node: Group | null): void;
}) {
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
        {createElement(markerBody(entity.category), {
          colour,
          facing: entity.pose.yaw !== undefined,
          pale: limited,
          materials,
        })}
      </Fragment>
    </group>
  );
}

const ROSTER_TEXT = {
  walking: 'Someone is walking here',
  tracked: 'Someone is here',
  limited: 'Someone is here, position uncertain',
};

export function rosterText({ category, quality }: Pick<LiveEntity, 'category' | 'quality'>) {
  if (category !== 'person') return 'Something is moving here';
  const { tracked, limited } = markerStyle(quality);
  return ROSTER_TEXT[limited ? 'limited' : tracked ? 'tracked' : 'walking'];
}

export function LiveMarkers({
  homeId,
  levels,
  visibility,
  frame,
}: {
  homeId: string | undefined;
  levels: LevelView['levels'];
  visibility?: Pick<LevelView, 'maxLevelIndex' | 'hiddenLevels'> | undefined;
  frame?: FrameSource | undefined;
}) {
  const entities = useLiveEntities();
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
      for (const material of [materials.ring, materials.body, materials.cone]) material.dispose();
    },
    [materials],
  );
  const glides = useRef(new Map<string, Glide>());
  const groups = useRef(new Map<string, Group>());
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
    <group userData={{ overlay: true }}>
      {entities.map((entity) => (
        <Marker
          key={entity.entityId}
          entity={entity}
          materials={materials}
          group={(node) => {
            if (node) groups.current.set(entity.entityId, node);
            else groups.current.delete(entity.entityId);
          }}
        />
      ))}
    </group>
  );
}

const fixed = (value: number | undefined, digits: number) =>
  value === undefined ? '' : value.toFixed(digits);

export function LiveRoster(): ReactNode {
  const entities = useLiveEntities();
  useSyncExternalStore(roster.subscribe, roster.version);
  return (
    <ul
      className="live-roster"
      data-testid="live-roster"
      data-received={liveFeed.received()}
      aria-label="People sharing their position"
    >
      {entities.map(({ entityId, category, pose, quality }) => {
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
            {rosterText({ category, quality })}
          </li>
        );
      })}
    </ul>
  );
}

function headingCone(x: number, z: number, yaw: number, length: number): string {
  const side = (turn: number) =>
    `${(x - Math.sin(yaw + turn) * length).toFixed(2)} ${(z - Math.cos(yaw + turn) * length).toFixed(2)}`;
  return `M${x.toFixed(2)} ${z.toFixed(2)}L${side(0.5)}L${side(-0.5)}Z`;
}

export function MapLive({
  levelId,
  groundLevelId,
  metre,
}: {
  levelId: string;
  groundLevelId: string | undefined;
  metre: number;
}) {
  const entities = useLiveEntities();
  return entities
    .filter(({ pose }) => (pose.levelId ?? groundLevelId) === levelId)
    .map(({ entityId, pose, quality }) => {
      const { x, z } = pose.position;
      const colour = colourOf(entityId);
      const { tracked, limited } = markerStyle(quality);
      return (
        <g
          key={entityId}
          className="map-live"
          data-entity={entityId}
          style={{ fill: colour }}
          opacity={limited ? 0.4 : 1}
        >
          {pose.yaw !== undefined && <path d={headingCone(x, z, pose.yaw, 1.2)} opacity={0.5} />}
          <circle cx={x} cy={z} r={3 * metre} />
          {tracked && (
            <circle cx={x} cy={z} r={5 * metre} fill="none" stroke={colour} strokeWidth={metre} />
          )}
        </g>
      );
    });
}
