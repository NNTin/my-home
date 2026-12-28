import type { LevelId, SpotActivity, SpotPosture } from '@my-home/shared';
import { rosterName, type LiveEntity } from '@my-home/shared/live';
import { figureState, type FigureState } from './figure';
import { pathBetween, type AgentNav } from './nav';
import { planWalk, walkAt, type Rest, type Step, type Walk } from './walk';

export const FADE_MS = 800;

export interface Track {
  entityId: string;
  name: string;
  spotId: string;
  activity: SpotActivity | undefined;
  rest: Rest;
  walk?: Walk;
  leave?: { fadeAt?: number };
}

export interface Followed {
  tracks: Map<string, Track>;
  wantsNav: boolean;
}

export interface FollowOptions {
  nav: AgentNav | undefined;
  placeAll: boolean;
  postureOf(spotId: string): SpotPosture | undefined;
  now: number;
  departed?: readonly LiveEntity[] | undefined;
  exit?: Rest | undefined;
}

export function restOf(
  { pose, agent }: Pick<LiveEntity, 'pose' | 'agent'>,
  postureOf: FollowOptions['postureOf'],
): Rest {
  return {
    ...pose.position,
    yaw: pose.yaw ?? 0,
    levelId: pose.levelId,
    posture: (agent && postureOf(agent.spotId)) ?? 'stand',
  };
}

const restKey = ({ x, y, z, yaw, levelId, posture }: Rest) =>
  `${x} ${y} ${z} ${yaw} ${levelId ?? ''} ${posture}`;

export function shownKey(tracks: Iterable<Track>): string {
  const keys: string[] = [];
  for (const { entityId, name, spotId, activity, rest, walk, leave } of tracks)
    keys.push(
      [
        entityId,
        name,
        spotId,
        activity ?? '',
        restKey(rest),
        walk ? `${walk.start} ${restKey(walk.to)}` : '',
        leave ? `leave ${leave.fadeAt ?? ''}` : '',
      ].join('|'),
    );
  return keys.join('\n');
}

export function stepOf(track: Track, now: number): Step {
  return track.walk ? walkAt(track.walk, now).at : track.rest;
}

export function walkedOf(track: Track, now: number): number | undefined {
  return track.walk ? walkAt(track.walk, now).walked : undefined;
}

export function stateOf(track: Track): FigureState {
  return figureState({
    posture: track.rest.posture,
    activity: track.activity,
    walking: track.walk !== undefined,
    leaving: track.leave !== undefined,
  });
}

export const fading = (track: Track) => track.leave?.fadeAt !== undefined;

export function opacityOf(track: Track, now: number): number {
  const fadeAt = track.leave?.fadeAt;
  if (fadeAt === undefined) return 1;
  return Math.min(1, Math.max(0, 1 - (now - fadeAt) / FADE_MS));
}

const placed = ({ x, z, levelId }: Pick<Step, 'x' | 'z' | 'levelId'>) => ({
  levelId: (levelId ?? '') as LevelId,
  at: { x, z },
});

const samePlace = (a: Rest, b: Rest) =>
  a.levelId === b.levelId && Math.hypot(a.x - b.x, a.z - b.z) < 0.01;

function leaving(
  known: Track,
  { nav, exit, now }: FollowOptions,
): { track: Track; wantsNav: boolean } {
  const from = stepOf(known, now);
  const rest: Track = { ...known };
  delete rest.walk;
  const path =
    nav && exit?.levelId !== undefined ? pathBetween(nav, placed(from), placed(exit)) : undefined;
  if (exit && path) {
    return {
      track: { ...rest, rest: exit, leave: {}, walk: planWalk(from, exit, path, now) },
      wantsNav: false,
    };
  }
  return {
    track: { ...rest, rest: { ...from, posture: 'stand' }, leave: { fadeAt: now } },
    wantsNav: !nav && exit !== undefined,
  };
}

export function followAgents(
  before: ReadonlyMap<string, Track>,
  entities: readonly LiveEntity[],
  options: FollowOptions,
): Followed {
  const { nav, placeAll, postureOf, now, departed = [] } = options;
  const tracks = new Map<string, Track>();
  let wantsNav = false;
  for (const entity of entities) {
    const { agent, entityId } = entity;
    if (!agent) continue;
    const rest = restOf(entity, postureOf);
    const name = rosterName(agent.slot);
    const known = before.get(entityId);
    const track: Track = { entityId, name, spotId: agent.spotId, activity: agent.activity, rest };
    tracks.set(entityId, track);
    if (!known || placeAll || known.leave) continue;
    if (known.spotId === agent.spotId && samePlace(known.rest, rest)) {
      if (known.walk) track.walk = { ...known.walk, to: rest };
      continue;
    }
    if (!nav) {
      wantsNav = true;
      continue;
    }
    const from = stepOf(known, now);
    const path =
      rest.levelId === undefined ? undefined : pathBetween(nav, placed(from), placed(rest));
    if (path) track.walk = planWalk(from, rest, path, now);
  }
  if (placeAll) return { tracks, wantsNav };
  for (const { entityId } of departed) {
    const known = before.get(entityId);
    if (!known || tracks.has(entityId)) continue;
    if (known.leave) {
      tracks.set(entityId, known);
      continue;
    }
    const left = leaving(known, options);
    tracks.set(entityId, left.track);
    wantsNav ||= left.wantsNav;
  }
  return { tracks, wantsNav };
}

export function settle(tracks: Map<string, Track>, now: number): boolean {
  let moving = false;
  for (const [id, track] of tracks) {
    if (track.walk) {
      if (!walkAt(track.walk, now).done) {
        moving = true;
        continue;
      }
      delete track.walk;
      if (track.leave) track.leave.fadeAt = now;
    }
    if (!track.leave || track.leave.fadeAt === undefined) continue;
    if (now - track.leave.fadeAt >= FADE_MS) tracks.delete(id);
    else moving = true;
  }
  return moving;
}
