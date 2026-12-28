import {
  type ActivitySpot,
  allocateSpots,
  placeOrder,
  spotPlace,
} from '@my-home/shared/activity-spots';
import type { AgentSlot, LivePose } from '@my-home/shared/live';
import { activityOf, assignSlots } from './activity';
import type { Shown } from './lease';
import type { Observed } from './sessions';

export interface Plan {
  readonly slots: ReadonlyMap<string, AgentSlot>;
  readonly shown: ReadonlyMap<AgentSlot, Shown>;
}

export const NO_PLAN: Plan = { slots: new Map(), shown: new Map() };

export const poseAt = (spot: ActivitySpot, index = 0): LivePose => {
  const { x, z } = spotPlace(spot, index);
  return { position: { x, y: spot.elevation, z }, yaw: spot.yaw, levelId: spot.levelId };
};

export function plan(
  sessions: readonly Observed[],
  spots: readonly ActivitySpot[],
  before: Plan = NO_PLAN,
): Plan {
  const mapped = sessions.flatMap((session) => {
    const activity = activityOf(session);
    return activity ? [{ session, activity }] : [];
  });
  const slots = assignSlots(
    before.slots,
    mapped.map(({ session }) => session.id),
  );
  const agents = mapped.flatMap(({ session, activity }) => {
    const slot = slots.get(session.id);
    return slot === undefined ? [] : [{ slot, activity, role: session.role }];
  });
  const previous = new Map<AgentSlot, string>();
  for (const [id, slot] of slots) {
    const spotId = before.shown.get(slot)?.agent.spotId;
    if (spotId && before.slots.get(id) === slot) previous.set(slot, spotId);
  }
  const allocated = allocateSpots(spots, agents, previous);
  const byId = new Map(spots.map((spot) => [spot.id, spot]));
  const places = placeOrder(allocated);
  const shown = new Map<AgentSlot, Shown>();
  for (const { slot, activity, role } of agents) {
    const spot = byId.get(allocated.get(slot) ?? '');
    if (!spot) continue;
    shown.set(slot, {
      agent: { slot, role, activity, spotId: spot.id },
      pose: poseAt(spot, places.get(slot)),
    });
  }
  return { slots, shown };
}

export const describeShown = (shown: ReadonlyMap<AgentSlot, Shown>): string =>
  [...shown.values()]
    .sort((a, b) => a.agent.slot - b.agent.slot)
    .map(({ agent }) => `${agent.slot} ${agent.role} ${agent.activity} ${agent.spotId}`)
    .join(', ') || 'no agent';
