import { HomeModel, HomeSeed } from '@my-home/shared';
import { activitySpots, spotPlace, type ActivitySpot } from '@my-home/shared/activity-spots';
import type { LiveEntity } from '@my-home/shared/live';
import { describe, expect, it } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import realSeedJson from '../../../../data/homes/home.seed.json';
import { buildAgentNav } from './nav';
import { buildHome } from '../builder/buildHome';
import { furniture } from '../catalog/furniture';
import { createContext } from '../editor/operations';
import { seedItem } from '../test/fixtures';
import { exitOf } from './figure-layout';
import {
  FADE_MS,
  followAgents,
  opacityOf,
  settle,
  shownKey,
  stateOf,
  stepOf,
  type Track,
} from './live-tracks';
import { headingOf, planWalk, turnTowards, walkAt, walkMs, WALK_SPEED } from './walk';

const home = HomeModel.parse(structuredClone(realHomeJson));
const placements = HomeSeed.parse(realSeedJson).placements;
const nav = buildAgentNav(
  home,
  buildHome(home),
  createContext(home, furniture),
  placements.map(seedItem),
);
const spots = new Map(activitySpots(home, placements).map((spot) => [spot.id, spot]));
const postureOf = (spotId: string) => spots.get(spotId)?.posture;
const exit = exitOf([...spots.values()]);

const at = (spotId: string, slot = 1): LiveEntity => {
  const spot = spots.get(spotId) as ActivitySpot;
  return {
    entityId: `agent-entity-${slot}`,
    category: 'agent',
    source: 'synthetic',
    pose: {
      position: { x: spot.at.x, y: spot.elevation, z: spot.at.z },
      yaw: spot.yaw,
      levelId: spot.levelId,
    },
    agent: { slot: 1, role: 'worker', activity: spot.activity, spotId },
    updatedAt: '2026-12-28T10:00:00.000Z',
  };
};

const known = <T>(value: T | undefined): T => {
  if (value === undefined) throw new Error('expected a value');
  return value;
};

const follow = (
  before: ReadonlyMap<string, Track>,
  entities: LiveEntity[],
  options: Partial<Parameters<typeof followAgents>[2]> = {},
) => followAgents(before, entities, { nav, placeAll: false, postureOf, now: 0, ...options });

const DESK = 'ground-floor-desk-1:1';
const CHAIR = 'ground-floor-conference-table-1:1';
const CONSOLE = 'first-floor-desk-1:1';

describe('the walk of a live agent', () => {
  it('places an agent it sees for the first time, seated at its desk as Ada', () => {
    const { tracks, wantsNav } = follow(new Map(), [at(DESK)]);
    const track = tracks.get('agent-entity-1');
    expect(track).toMatchObject({ name: 'Ada', spotId: DESK, rest: { posture: 'sit' } });
    expect(track?.walk).toBeUndefined();
    expect(wantsNav).toBe(false);
  });

  it('walks to the new spot along the nav at 1.2 m/s, standing, and sits there', () => {
    const first = follow(new Map(), [at(DESK)]).tracks;
    const { tracks } = follow(first, [at(CHAIR)], { now: 1000 });
    const track = tracks.get('agent-entity-1') as Track;
    const walk = known(track.walk);
    const chair = known(spots.get(CHAIR));
    const desk = known(spots.get(DESK));
    const straight = Math.hypot(chair.at.x - desk.at.x, chair.at.z - desk.at.z);
    expect(walk.length).toBeGreaterThanOrEqual(straight);
    expect(walk.length).toBeLessThan(straight * 2);
    expect(walkMs(walk)).toBeCloseTo((walk.length / WALK_SPEED) * 1000);
    const start = stepOf(track, 1000);
    expect(start.x).toBeCloseTo(desk.at.x);
    const half = stepOf(track, 1000 + walkMs(walk) / 2);
    expect(Math.hypot(half.x - desk.at.x, half.z - desk.at.z)).toBeGreaterThan(0.5);
    expect(settle(tracks, 1000 + walkMs(walk) / 2)).toBe(true);
    expect(settle(tracks, 1000 + walkMs(walk) + 1)).toBe(false);
    expect(track.walk).toBeUndefined();
    expect(stepOf(track, 1e9)).toMatchObject({ x: chair.at.x, z: chair.at.z, yaw: chair.yaw });
    expect(track.rest.posture).toBe('sit');
  });

  it('walks up to the front of a queue when the one before it leaves', () => {
    const wait = known(spots.get('ground-floor-reception-wait'));
    const second = at(wait.id);
    second.pose = { ...second.pose, position: { ...spotPlace(wait, 1), y: wait.elevation } };
    const first = follow(new Map(), [second]).tracks;
    expect(stepOf(known(first.get('agent-entity-1')), 0).z).toBeCloseTo(wait.at.z + 0.6);
    const { tracks } = follow(first, [at(wait.id)], { now: 1000 });
    const track = known(tracks.get('agent-entity-1'));
    const walk = known(track.walk);
    expect(walk.length).toBeGreaterThanOrEqual(0.6 - 1e-6);
    expect(walk.length).toBeLessThan(1.2);
    expect(stepOf(track, 1000 + walkMs(walk) + 1)).toMatchObject({ x: wait.at.x, z: wait.at.z });
    const still = follow(tracks, [at(wait.id)], { now: 1500 }).tracks;
    expect(known(still.get('agent-entity-1')).walk?.start).toBe(1000);
  });

  it('walks up the stair to a spot on the attic, on both levels on the way', () => {
    const first = follow(new Map(), [at(DESK)]).tracks;
    const track = follow(first, [at(CONSOLE)]).tracks.get('agent-entity-1') as Track;
    const walk = known(track.walk);
    const levels = new Set(walk.legs.map(({ to }) => to.levelId));
    expect(levels).toEqual(new Set(['ground-floor', 'first-floor']));
    const ys = walk.legs.map(({ to }) => to.y);
    expect(Math.max(...ys)).toBeCloseTo(2.75, 1);
  });

  it('snaps and asks for the nav when it is not built, and snaps when there is no path', () => {
    const first = follow(new Map(), [at(DESK)]).tracks;
    const unbuilt = follow(first, [at(CHAIR)], { nav: undefined });
    expect(unbuilt.wantsNav).toBe(true);
    expect(unbuilt.tracks.get('agent-entity-1')?.walk).toBeUndefined();
    const nowhere = at(CHAIR);
    nowhere.pose = { ...nowhere.pose, position: { x: 50, y: 0, z: 50 } };
    const lost = follow(first, [nowhere]).tracks.get('agent-entity-1');
    expect(lost?.walk).toBeUndefined();
    expect(lost?.rest).toMatchObject({ x: 50, z: 50 });
  });

  it('places every agent of a snapshot without walking, and forgets one that is gone', () => {
    const first = follow(new Map(), [at(DESK)]).tracks;
    expect(follow(first, [at(CHAIR)], { placeAll: true }).tracks.get('agent-entity-1')?.walk).toBe(
      undefined,
    );
    expect(follow(first, []).tracks.size).toBe(0);
  });

  it('starts a new walk from where the figure is when the spot changes on the way', () => {
    const first = follow(new Map(), [at(DESK)]).tracks;
    const walking = follow(first, [at(CHAIR)]).tracks;
    const midway = stepOf(known(walking.get('agent-entity-1')), 2000);
    const turned = follow(walking, [at('ground-floor-sofa-1:1')], { now: 2000 }).tracks;
    const again = known(turned.get('agent-entity-1'));
    expect(stepOf(again, 2000).x).toBeCloseTo(midway.x, 1);
    expect(stepOf(again, 2000).z).toBeCloseTo(midway.z, 1);
  });
});

describe('what the figures show, so a keepalive asks for no frame', () => {
  const key = (tracks: ReadonlyMap<string, Track>) => shownKey(tracks.values());

  it('is the same for a keepalive that repeats the pose, and for another entity of the feed', () => {
    const first = follow(new Map(), [at(DESK)]).tracks;
    const again = { ...at(DESK), updatedAt: '2026-12-28T10:00:01.000Z' };
    expect(key(follow(first, [again], { now: 1000 }).tracks)).toBe(key(first));
    const walking = follow(first, [at(CHAIR)], { now: 1000 }).tracks;
    expect(key(follow(walking, [{ ...at(CHAIR), updatedAt: 'later' }], { now: 2000 }).tracks)).toBe(
      key(walking),
    );
  });

  it('changes with a new spot, an activity, a walk and a leave', () => {
    const first = follow(new Map(), [at(DESK)]).tracks;
    const walking = follow(first, [at(CHAIR)], { now: 1000 }).tracks;
    expect(key(walking)).not.toBe(key(first));
    const desk = at(DESK);
    const meeting = { ...desk, agent: { ...known(desk.agent), activity: 'meet' as const } };
    expect(key(follow(first, [meeting]).tracks)).not.toBe(key(first));
    const gone = follow(first, [], { departed: [at(DESK)], exit, now: 1000 }).tracks;
    expect(key(gone)).not.toBe(key(first));
  });
});

describe('a live agent that leaves', () => {
  const leave = (
    before: ReadonlyMap<string, Track>,
    now: number,
    options: Partial<Parameters<typeof followAgents>[2]> = {},
  ) => follow(before, [], { departed: [at(DESK)], exit, now, ...options });

  it("leaves through the Reception's arrive spot on the ground floor", () => {
    expect(exit).toMatchObject({ levelId: 'ground-floor', posture: 'stand' });
    const reception = [...spots.values()].find(
      (spot) => spot.activity === 'arrive' && spot.levelId === 'ground-floor',
    );
    expect(exit).toMatchObject({ x: reception?.at.x, z: reception?.at.z });
  });

  it('types at its desk, walks out when gone, and fades at the Reception', () => {
    const first = follow(new Map(), [at(DESK)]).tracks;
    expect(stateOf(known(first.get('agent-entity-1')))).toBe('type');
    const { tracks } = leave(first, 1000);
    const track = known(tracks.get('agent-entity-1'));
    const walk = known(track.walk);
    expect(stateOf(track)).toBe('leave');
    expect(walk.to).toMatchObject({ x: exit?.x, z: exit?.z });
    expect(stepOf(track, 1000).x).toBeCloseTo(known(spots.get(DESK)).at.x);
    const end = Math.ceil(1000 + walkMs(walk));
    expect(opacityOf(track, end - 1)).toBe(1);
    expect(settle(tracks, end + 1)).toBe(true);
    expect(track.leave?.fadeAt).toBe(end + 1);
    expect(stepOf(track, end + 1)).toMatchObject({ x: exit?.x, z: exit?.z });
    expect(opacityOf(track, end + 1 + FADE_MS / 2)).toBeCloseTo(0.5);
    expect(leave(tracks, end + 2).tracks.get('agent-entity-1')).toBe(track);
    expect(settle(tracks, end + 1 + FADE_MS)).toBe(false);
    expect(tracks.size).toBe(0);
  });

  it('fades where it is while the nav is not built, and asks for it', () => {
    const first = follow(new Map(), [at(DESK)]).tracks;
    const { tracks, wantsNav } = leave(first, 0, { nav: undefined });
    expect(wantsNav).toBe(true);
    const track = known(tracks.get('agent-entity-1'));
    expect(track.walk).toBeUndefined();
    expect(track.leave?.fadeAt).toBe(0);
    expect(track.rest).toMatchObject({ x: known(spots.get(DESK)).at.x, posture: 'stand' });
  });

  it('ignores one it never drew, a snapshot, and appears again when posed once more', () => {
    expect(leave(new Map(), 0).tracks.size).toBe(0);
    const first = follow(new Map(), [at(DESK)]).tracks;
    expect(follow(first, [], { departed: [at(DESK)], exit, placeAll: true }).tracks.size).toBe(0);
    const gone = leave(first, 0).tracks;
    const back = known(follow(gone, [at(CHAIR)]).tracks.get('agent-entity-1'));
    expect(back.leave).toBeUndefined();
    expect(back.walk).toBeUndefined();
    expect(back.spotId).toBe(CHAIR);
  });
});

describe('walking along a path', () => {
  const rest = { x: 0, y: 0, z: -2, yaw: Math.PI / 2, levelId: 'l', posture: 'sit' as const };
  const walk = planWalk({ x: 0, y: 0, z: 0, levelId: 'l' }, rest, { points: [] }, 0);

  it('faces the way it walks, zero facing -z', () => {
    expect(headingOf(0, -1)).toBeCloseTo(0);
    expect(headingOf(-1, 0)).toBeCloseTo(Math.PI / 2);
    expect(walkAt(walk, 500).at.yaw).toBeCloseTo(0);
    expect(walkAt(walk, 500).at.z).toBeCloseTo(-0.6);
  });

  it("turns to the spot's yaw on the last 0.3 m, the short way round", () => {
    const end = walkMs(walk);
    const nearly = walkAt(walk, end - (0.15 / WALK_SPEED) * 1000).at.yaw;
    expect(nearly).toBeGreaterThan(0.1);
    expect(nearly).toBeLessThan(Math.PI / 2);
    expect(walkAt(walk, end + 1)).toMatchObject({ done: true, at: { yaw: Math.PI / 2 } });
    expect(turnTowards(3, -3, 1)).toBeCloseTo(-3 + 2 * Math.PI);
  });
});
