import type { HomeId, SpotActivity } from '@my-home/shared';
import { allocateSpots, type ActivitySpot } from '@my-home/shared/activity-spots';
import {
  LIVE_LIFECYCLE,
  type AgentSlot,
  type LiveAgent,
  type LivePose,
} from '@my-home/shared/live';
import type { LiveClock, LiveFeed } from './feed';

export const SYNTHETIC_ROUND = ['code', 'meet', 'idle'] as const satisfies readonly SpotActivity[];
export const SYNTHETIC_MOVE_MS = 30_000;
export const SYNTHETIC_OWNER = 'api:synthetic';
const SLOT: AgentSlot = 1;

export interface SyntheticDeps {
  feed: LiveFeed;
  clock: LiveClock;
  homes(): Promise<readonly HomeId[]>;
  spots(homeId: HomeId): Promise<readonly ActivitySpot[]>;
  failed(why: unknown): void;
}

interface Walking {
  leaseId: string;
  secret: string;
  entityId: string;
  seq: number;
  turn: number;
  spotId: string;
  pose: LivePose;
  agent: LiveAgent;
}

const poseAt = (spot: ActivitySpot): LivePose => ({
  position: { x: spot.at.x, y: spot.elevation, z: spot.at.z },
  yaw: spot.yaw,
  levelId: spot.levelId,
});

export function syntheticAgents({ feed, clock, homes, spots, failed }: SyntheticDeps) {
  const walking = new Map<HomeId, Walking>();
  const timers: (() => void)[] = [];
  let stopped = false;
  let ticking = false;

  const caller = (agent: Walking) => ({ owner: SYNTHETIC_OWNER, secret: agent.secret });

  const realAgentsIn = (homeId: HomeId) =>
    feed
      .snapshot(homeId)
      .some(({ category, source }) => category === 'agent' && source === 'agent-activity');

  const lease = (homeId: HomeId, pose: LivePose, agent: LiveAgent) => {
    const made = feed.lease(homeId, SYNTHETIC_OWNER, {
      entities: [{ category: 'agent', source: 'synthetic', pose, agent }],
    });
    return { leaseId: made.leaseId, secret: made.secret, entityId: made.entityIds[0] ?? '' };
  };

  const write = (homeId: HomeId, held: Walking, posed: boolean) => {
    held.seq += 1;
    const { outcome } = feed.publish(homeId, held.leaseId, caller(held), {
      seq: held.seq,
      poses: posed ? [{ entityId: held.entityId, pose: held.pose, agent: held.agent }] : [],
    });
    if (outcome === 'expired')
      Object.assign(held, lease(homeId, held.pose, held.agent), { seq: -1 });
  };

  const leave = (homeId: HomeId) => {
    const held = walking.get(homeId);
    if (!held) return;
    walking.delete(homeId);
    feed.remove(homeId, held.leaseId, caller(held));
  };

  const move = async (homeId: HomeId) => {
    const all = await spots(homeId);
    if (stopped) return;
    if (realAgentsIn(homeId)) return leave(homeId);
    const held = walking.get(homeId);
    if (!SYNTHETIC_ROUND.every((activity) => all.some((spot) => spot.activity === activity)))
      return leave(homeId);
    const turn = held ? (held.turn + 1) % SYNTHETIC_ROUND.length : 0;
    const activity = SYNTHETIC_ROUND[turn] ?? 'code';
    const previous = new Map<AgentSlot, string>(held ? [[SLOT, held.spotId]] : []);
    const spotId = allocateSpots(all, [{ slot: SLOT, activity }], previous).get(SLOT);
    const spot = all.find(({ id }) => id === spotId);
    if (!spot) return leave(homeId);
    const pose = poseAt(spot);
    const agent: LiveAgent = { slot: SLOT, role: 'worker', activity, spotId: spot.id };
    if (!held) {
      walking.set(homeId, {
        ...lease(homeId, pose, agent),
        seq: -1,
        turn,
        spotId: spot.id,
        pose,
        agent,
      });
      return;
    }
    Object.assign(held, { turn, spotId: spot.id, pose, agent });
    write(homeId, held, true);
  };

  const tick = async () => {
    if (ticking) return;
    ticking = true;
    try {
      const ids = await homes();
      if (stopped) return;
      for (const homeId of walking.keys()) if (!ids.includes(homeId)) leave(homeId);
      for (const homeId of ids)
        try {
          await move(homeId);
        } catch (error) {
          failed(error);
        }
    } catch (error) {
      failed(error);
    } finally {
      ticking = false;
    }
  };

  const every = (ms: number, run: () => void) => {
    const series = timers.length;
    const again = () => {
      if (stopped) return;
      timers[series] = clock.after(ms, again);
      run();
    };
    timers[series] = clock.after(ms, again);
  };

  return {
    tick,
    start() {
      void tick();
      every(SYNTHETIC_MOVE_MS, () => void tick());
      every(LIVE_LIFECYCLE.keepaliveMs, () => {
        for (const [homeId, held] of walking)
          try {
            if (realAgentsIn(homeId)) leave(homeId);
            else write(homeId, held, false);
          } catch (error) {
            failed(error);
          }
      });
    },
    stop() {
      stopped = true;
      for (const cancel of timers.splice(0)) cancel();
      for (const homeId of [...walking.keys()]) leave(homeId);
    },
  };
}
