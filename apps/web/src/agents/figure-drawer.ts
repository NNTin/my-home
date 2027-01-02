import { Matrix4, Quaternion, Vector3, type Camera, type Group, type Material } from 'three';
import { actorLevel, type LevelView } from '../actors/levels';
import { projectLabel } from '../geom/projectLabel';
import type { ModelRow } from '../models/assets';
import type { ModelInstance } from '../models/instance';
import type { Instances, Materials, PartMeshes } from './AgentFigures';
import { FIGURE_PARTS, figureParts, idleLoop, type FigurePart } from './figure';
import { opacityOf, stateOf, stepOf, walkedOf, type Track } from './live-tracks';
import {
  nextSince,
  personPlay,
  phaseOf,
  showPlay,
  type PersonPlay,
  type PlayInput,
  type StateSince,
} from './person-clips';
import type { Step } from './walk';

const NAME_ABOVE = 0.3;
const UP = new Vector3(0, 1, 0);
const ONE = new Vector3(1, 1, 1);

export interface DrawView {
  view: LevelView;
  camera: Camera;
  size: { width: number; height: number };
  nameLevel?: string | undefined;
  clips?: ModelRow['clips'] | undefined;
}

type Parts = Record<FigurePart, Matrix4>;

export interface FigureDrawer {
  readonly groups: Map<string, Group>;
  readonly fades: Map<string, Materials>;
  readonly instances: Instances;
  readonly tags: Map<string, HTMLDivElement>;
  readonly people: Map<string, ModelInstance>;
  readonly personFades: Map<string, Material>;
  relaid(key: string): boolean;
  meshesOf(entityId: string): PartMeshes;
  keep(entityIds: ReadonlySet<string>): void;
  draw(tracks: Iterable<Track>, now: number, at: DrawView): { looping: boolean; moving: boolean };
}

export function createFigureDrawer(): FigureDrawer {
  const meshes = new Map<string, PartMeshes>();
  const states = new Map<string, StateSince>();
  const root = new Matrix4();
  const part = new Matrix4();
  const turn = new Quaternion();
  const point = new Vector3();
  const label = new Vector3();
  let laidOut = '';

  const drawer: FigureDrawer = {
    groups: new Map(),
    fades: new Map(),
    instances: {},
    tags: new Map(),
    people: new Map(),
    personFades: new Map(),
    relaid(key) {
      if (key === laidOut) return false;
      laidOut = key;
      return true;
    },
    meshesOf(entityId) {
      const own = meshes.get(entityId) ?? {};
      meshes.set(entityId, own);
      return own;
    },
    keep(entityIds) {
      for (const id of meshes.keys()) if (!entityIds.has(id)) meshes.delete(id);
      for (const id of states.keys()) if (!entityIds.has(id)) states.delete(id);
    },
    draw(tracks, now, { view, camera, size, nameLevel, clips }) {
      let looping = false;
      let moving = false;
      let count = 0;
      for (const track of tracks) {
        const step = stepOf(track, now);
        const shown = step.levelId === undefined || actorLevel(step.levelId, view).shown;
        const state = stateOf(track);
        const since = nextSince(states.get(track.entityId), state, now);
        states.set(track.entityId, since);
        const loop = idleLoop(state, track.activity);
        const walked = walkedOf(track, now);
        const parts = figureParts(state, { walked, now, loop });
        const played = clips && playPerson(track, { state, walked, now, since, clips });
        looping ||= shown && (played ? played.looping : loop !== undefined);
        moving ||= shown && played !== undefined && played.moving;
        if (drawer.groups.has(track.entityId)) drawPlain(track, step, shown, parts, now);
        else if (shown && drawer.instances.body) drawInstance(count++, step, parts);
        const tag = drawer.tags.get(track.entityId);
        const named = shown && (nameLevel === undefined || step.levelId === nameLevel);
        if (tag) {
          tag.dataset.state = state;
          placeTag(tag, step, named && parts.head, camera, size);
        }
      }
      for (const name of FIGURE_PARTS) {
        const mesh = drawer.instances[name];
        if (!mesh) continue;
        mesh.count = count;
        mesh.instanceMatrix.needsUpdate = true;
      }
      return { looping, moving };
    },
  };

  function playPerson(
    track: Track,
    at: Omit<PlayInput, 'activity' | 'phase'> & { clips: ModelRow['clips'] },
  ): PersonPlay | undefined {
    const person = drawer.people.get(track.entityId);
    if (!person) return undefined;
    const { clips, ...input } = at;
    const play = personPlay(clips, {
      ...input,
      activity: track.activity,
      phase: phaseOf(track.entityId),
    });
    showPlay(person, play);
    return play;
  }

  function drawPlain(track: Track, step: Step, shown: boolean, parts: Parts, now: number) {
    const node = drawer.groups.get(track.entityId);
    if (!node) return;
    node.position.set(step.x, step.y, step.z);
    node.rotation.y = step.yaw;
    node.visible = shown;
    const own = meshes.get(track.entityId);
    for (const name of FIGURE_PARTS) own?.[name]?.matrix.copy(parts[name]);
    const faded = drawer.fades.get(track.entityId);
    if (faded)
      for (const material of Object.values(faded)) material.opacity = opacityOf(track, now);
    const personFade = drawer.personFades.get(track.entityId);
    if (personFade) personFade.opacity = opacityOf(track, now);
  }

  function drawInstance(index: number, step: Step, parts: Parts) {
    turn.setFromAxisAngle(UP, step.yaw);
    root.compose(point.set(step.x, step.y, step.z), turn, ONE);
    for (const name of FIGURE_PARTS) {
      part.multiplyMatrices(root, parts[name]);
      drawer.instances[name]?.setMatrixAt(index, part);
    }
  }

  function placeTag(
    tag: HTMLDivElement,
    step: Step,
    head: Matrix4 | false,
    camera: Camera,
    size: DrawView['size'],
  ) {
    const above =
      head && ([step.x, step.y + (head.elements[13] ?? 0) + NAME_ABOVE, step.z] as const);
    const p = above && projectLabel(above, camera, size.width, size.height, label);
    tag.style.visibility = p ? 'visible' : 'hidden';
    if (p) tag.style.transform = `translate3d(${p.x}px, ${p.y}px, 0) translate(-50%, -50%)`;
  }

  return drawer;
}
