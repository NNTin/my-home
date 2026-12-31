import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useEffectEvent, useRef, type RefObject } from 'react';
import {
  Box3,
  Raycaster,
  Vector2,
  Vector3,
  type Camera,
  type Group,
  type Intersection,
  type Material,
  type Object3D,
  type Plane,
} from 'three';
import type { Part } from '../catalog/types';
import { SECTION_PLANES } from '../finishes/planes';
import type { Vec2, Vec3 } from '../geom/types';
import { STATE_PREFIX, type StateName } from '../published/states';
import { pressPoint, type Travel } from './curtainDrag';
import { drawn, within } from './frontmost';

export const NEVER_REACHED = 'never reached the panel: it missed, or a nearer piece took it';

export type Screen = (object: Object3D, at: Vec3) => Vec2;

export interface Aim {
  shown: string;
  frame: number;
  camera: string;
}

export interface PressTrack {
  frame: number;
  cameraMoved: number;
  panelChanged: number;
  aims: Aim[];
}

const AIMS_KEPT = 240;
const SETTLING: readonly StateName[] = ['boot', 'view', 'models', 'nav', 'curtains', 'tier'];
const DEGREES = 180 / Math.PI;

const fixed = (value: number) => value.toFixed(2);
const at = ({ x, y, z }: Vector3) => `${fixed(x)},${fixed(y)},${fixed(z)}`;
const round = ([x, y]: Vec2) => `${Math.round(x)},${Math.round(y)}`;

export function cameraPose(camera: Camera): string {
  camera.updateMatrixWorld();
  const look = camera.getWorldDirection(new Vector3());
  const heading = Math.atan2(look.x, -look.z) * DEGREES;
  const pitch = Math.asin(Math.max(-1, Math.min(1, look.y))) * DEGREES;
  return `${at(camera.getWorldPosition(new Vector3()))} heading ${heading.toFixed(1)}° pitch ${pitch.toFixed(1)}°`;
}

export const cutAway = (point: Vector3, planes: readonly Plane[] = SECTION_PLANES): boolean =>
  planes.some((plane) => plane.distanceToPoint(point) < 0);

export function firstSeen(
  hits: readonly Intersection[],
  planes: readonly Plane[] = SECTION_PLANES,
): Intersection | undefined {
  return hits.find((h) => 'isMesh' in h.object && drawn(h.object) && !cutAway(h.point, planes));
}

const finishOf = (object: Object3D) => {
  const material = (object as Object3D & { material?: Material | Material[] }).material;
  const first = Array.isArray(material) ? material[0] : material;
  return first?.name ?? '';
};

export function hitLabel(object: Object3D): string {
  let named = '';
  for (let o: Object3D | null = object; o && !named; o = o.parent) named = o.name;
  const what = object.userData.cover === false ? 'merged furniture' : named || 'an unnamed mesh';
  const finish = finishOf(object);
  return finish ? `${what} (${finish})` : what;
}

export function published(travel: Travel, front: Part, object: Object3D, screen: Screen): string {
  return [travel.open, travel.closed, pressPoint(travel, front)]
    .map((point) => round(screen(object, point)))
    .join(' ');
}

export function remember(track: PressTrack, shown: string, camera: string): void {
  track.aims = [...track.aims.slice(1 - AIMS_KEPT), { shown, frame: track.frame, camera }];
}

export interface Miss {
  hits: readonly Intersection[];
  panel: Object3D;
  closed: number;
  pointer: Vec2;
  camera: string;
  track: PressTrack;
  aimed: string | undefined;
  current: string | undefined;
  states: string;
  planes?: readonly Plane[];
}

function aimOf({ track, aimed, current }: Miss): string {
  const aim = aimed
    ? track.aims.findLast((a) => a.shown === aimed)
    : track.aims[track.aims.length - 1];
  const moved =
    aimed === undefined || current === undefined
      ? ''
      : aimed === current
        ? 'the panel did not move since the aim'
        : `the panel moved since the aim, now ${current}`;
  const then = aim
    ? `aimed ${track.frame - aim.frame} frames ago at ${aim.shown}, camera then ${aim.camera}`
    : `aimed at ${aimed ?? 'nothing'}, which this page never showed`;
  return [then, moved].filter(Boolean).join('; ');
}

export function missReadout(miss: Miss): string {
  const { hits, panel, closed, pointer, camera, track, states, planes } = miss;
  const seen = firstSeen(hits, planes);
  const onPanel = hits.find((h) => within(h.object, panel));
  const bounds = new Box3().setFromObject(panel);
  const cut = hits.filter((h) => cutAway(h.point, planes)).length;
  return [
    NEVER_REACHED,
    seen
      ? `first seen ${within(seen.object, panel) ? 'the panel' : hitLabel(seen.object)} ${fixed(seen.distance)} m away at ${at(seen.point)}`
      : 'nothing drawn under the pointer',
    `${cut} cut-away hits`,
    onPanel
      ? `the ray meets the panel ${fixed(onPanel.distance)} m away at ${at(onPanel.point)}`
      : 'the ray misses the panel',
    `panel ${at(bounds.min)} to ${at(bounds.max)}, ${fixed(closed)} closed`,
    `pressed at ${round(pointer)}`,
    `camera ${camera}, still for ${track.frame - track.cameraMoved} frames`,
    `panel unchanged for ${track.frame - track.panelChanged} frames`,
    aimOf(miss),
    states,
  ].join('; ');
}

export function settling(root: Element | undefined = document.documentElement): string {
  return SETTLING.map(
    (name) => `${name} ${root?.getAttribute(`${STATE_PREFIX}${name}`) ?? '-'}`,
  ).join(', ');
}

export function usePublishedPanel(
  selected: boolean,
  travel: Travel | undefined,
  parts: readonly Part[],
  { shown: closed, goal }: { shown: number; goal: number },
  group: RefObject<Group | null>,
  screen: Screen,
) {
  const get = useThree((s) => s.get);
  const track = useRef<PressTrack>({ frame: 0, cameraMoved: 0, panelChanged: 0, aims: [] });
  const last = useRef<{ camera: string; parts: readonly Part[] | undefined }>({
    camera: '',
    parts: undefined,
  });
  const now = () => {
    const front = parts[0];
    const object = group.current;
    return travel && front && object ? published(travel, front, object, screen) : undefined;
  };
  useFrame(() => {
    if (!selected) return;
    const t = track.current;
    t.frame += 1;
    const camera = cameraPose(get().camera);
    if (camera !== last.current.camera) [last.current.camera, t.cameraMoved] = [camera, t.frame];
    if (parts !== last.current.parts) [last.current.parts, t.panelChanged] = [parts, t.frame];
    const element = get().gl.domElement;
    const shown = closed === goal ? now() : undefined;
    if (shown === undefined) {
      delete element.dataset.curtain;
      delete element.dataset.curtainAt;
      return;
    }
    if (element.dataset.curtain === shown) return;
    element.dataset.curtain = shown;
    element.dataset.curtainAt = String(closed);
    remember(t, shown, camera);
  });
  const miss = useEffectEvent((e: PointerEvent): string => {
    const { camera, scene, size, gl } = get();
    const box = gl.domElement.getBoundingClientRect();
    const pointer: Vec2 = [e.clientX - box.left, e.clientY - box.top];
    const ndc = new Vector2((pointer[0] / size.width) * 2 - 1, 1 - (pointer[1] / size.height) * 2);
    const raycaster = new Raycaster();
    raycaster.setFromCamera(ndc, camera);
    const panel = group.current;
    return panel
      ? missReadout({
          hits: raycaster.intersectObject(scene, true),
          panel,
          closed,
          pointer,
          camera: cameraPose(camera),
          track: track.current,
          aimed: gl.domElement.dataset.curtainAimed,
          current: now(),
          states: settling(),
        })
      : NEVER_REACHED;
  });
  useEffect(() => {
    const element = get().gl.domElement;
    if (!selected) {
      delete element.dataset.curtain;
      delete element.dataset.curtainAt;
      return;
    }
    const pressed = (e: PointerEvent) => {
      element.dataset.curtainPress = miss(e);
    };
    element.addEventListener('pointerdown', pressed);
    return () => {
      element.removeEventListener('pointerdown', pressed);
      delete element.dataset.curtain;
      delete element.dataset.curtainAt;
      delete element.dataset.curtainPress;
    };
  }, [selected, get]);
}
