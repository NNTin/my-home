import type { LevelId, SpotPosture } from '@my-home/shared';
import { rosterName, type LiveEntity } from '@my-home/shared/live';
import { pathBetween, type AgentNav } from './nav';
import { planWalk, walkAt, type Rest, type Step, type Walk } from './walk';

export interface Track {
  entityId: string;
  name: string;
  spotId: string;
  rest: Rest;
  walk?: Walk;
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

export function stepOf(track: Track, now: number): Step {
  return track.walk ? walkAt(track.walk, now).at : track.rest;
}

const placed = ({ x, z, levelId }: Pick<Step, 'x' | 'z' | 'levelId'>) => ({
  levelId: (levelId ?? '') as LevelId,
  at: { x, z },
});

export function followAgents(
  before: ReadonlyMap<string, Track>,
  entities: readonly LiveEntity[],
  { nav, placeAll, postureOf, now }: FollowOptions,
): Followed {
  const tracks = new Map<string, Track>();
  let wantsNav = false;
  for (const entity of entities) {
    const { agent, entityId } = entity;
    if (!agent) continue;
    const rest = restOf(entity, postureOf);
    const name = rosterName(agent.slot);
    const known = before.get(entityId);
    const track: Track = { entityId, name, spotId: agent.spotId, rest };
    tracks.set(entityId, track);
    if (!known || placeAll) continue;
    if (known.spotId === agent.spotId) {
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
  return { tracks, wantsNav };
}

export function settle(tracks: Map<string, Track>, now: number): boolean {
  let walking = false;
  for (const track of tracks.values()) {
    if (!track.walk) continue;
    if (walkAt(track.walk, now).done) delete track.walk;
    else walking = true;
  }
  return walking;
}
