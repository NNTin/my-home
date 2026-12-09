import type { LiveCategory, LiveEntity } from '@my-home/shared/live';
import { useFrame, useThree } from '@react-three/fiber';
import {
  createElement,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, RingGeometry } from 'three';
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

export function markerKeeper() {
  const geometry = new RingGeometry(0.3, 0.4, 8);
  const materials = [
    new MeshBasicMaterial(),
    new MeshStandardMaterial({ transparent: true, opacity: 0.85 }),
    new MeshStandardMaterial(),
  ];
  const group = new Group();
  for (const material of materials) group.add(new Mesh(geometry, material));
  return {
    group,
    dispose() {
      geometry.dispose();
      for (const material of materials) material.dispose();
    },
  };
}

function Facing({ colour }: { colour: string }) {
  return (
    <mesh position={[0, 1.45, -BODY_RADIUS - 0.12]} rotation={[-Math.PI / 2, 0, 0]}>
      <coneGeometry args={[0.1, 0.3, 12]} />
      <meshStandardMaterial color={colour} />
    </mesh>
  );
}

function Person({ colour, facing }: { colour: string; facing: boolean }) {
  const body = BODY_HEIGHT - 2 * BODY_RADIUS;
  return (
    <>
      <mesh position={[0, BODY_RADIUS + body / 2, 0]}>
        <capsuleGeometry args={[BODY_RADIUS, body, 6, 16]} />
        <meshStandardMaterial color={colour} transparent opacity={0.85} />
      </mesh>
      {facing && <Facing colour={colour} />}
    </>
  );
}

function Generic({ colour, facing }: { colour: string; facing: boolean }) {
  return (
    <>
      <mesh position={[0, 0.2, 0]}>
        <cylinderGeometry args={[0.25, 0.25, 0.4, 20]} />
        <meshStandardMaterial color={colour} transparent opacity={0.85} />
      </mesh>
      {facing && (
        <mesh position={[0, 0.25, -0.4]} rotation={[-Math.PI / 2, 0, 0]}>
          <coneGeometry args={[0.1, 0.25, 12]} />
          <meshStandardMaterial color={colour} />
        </mesh>
      )}
    </>
  );
}

const RENDERERS: Partial<Record<LiveCategory, typeof Person>> = { person: Person };

export function markerBody(category: LiveCategory) {
  return RENDERERS[category] ?? Generic;
}

function Marker({ entity, group }: { entity: LiveEntity; group(node: Group | null): void }) {
  const colour = colourOf(entity.entityId);
  return (
    <group ref={group}>
      <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.3, 0.4, 24]} />
        <meshBasicMaterial color={colour} />
      </mesh>
      {createElement(markerBody(entity.category), {
        colour,
        facing: entity.pose.yaw !== undefined,
      })}
    </group>
  );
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
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const get = useThree((s) => s.get);
  useEffect(() => {
    const keeper = markerKeeper();
    gl.compile(keeper.group, get().camera, scene);
    return () => keeper.dispose();
  }, [gl, scene, get]);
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
      {entities.map(({ entityId, category, pose }) => {
        const at = drawn.get(entityId);
        const to = [pose.position.x.toFixed(2), pose.position.z.toFixed(2), fixed(pose.yaw, 3)];
        return (
          <li
            key={entityId}
            data-entity={entityId}
            data-category={category}
            data-x={fixed(at?.x, 2)}
            data-y={fixed(at?.y, 2)}
            data-z={fixed(at?.z, 2)}
            data-yaw={fixed(at?.yaw, 3)}
            data-level={at?.levelId ?? ''}
            data-shown={at ? String(at.shown) : ''}
            data-to={to.join(' ')}
          >
            {category === 'person' ? 'Someone is walking here' : 'Something is moving here'}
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
    .map(({ entityId, pose }) => {
      const { x, z } = pose.position;
      const colour = colourOf(entityId);
      return (
        <g key={entityId} className="map-live" data-entity={entityId} style={{ fill: colour }}>
          {pose.yaw !== undefined && <path d={headingCone(x, z, pose.yaw, 1.2)} opacity={0.5} />}
          <circle cx={x} cy={z} r={3 * metre} />
        </g>
      );
    });
}
