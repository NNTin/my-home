import type { SpotActivity } from '@my-home/shared';
import { AGENT_SLOTS, type AgentSlot } from '@my-home/shared/live';
import type { Observed } from './sessions';

const ENDED_STATUS = new Set(['done', 'merged', 'terminated', 'killed', 'cleanup', 'errored']);
const ENDED_ACTIVITY = new Set(['exited']);
const WAITING_STATUS = new Set(['needs_input', 'needs-input', 'stuck']);
const WAITING_ACTIVITY = new Set(['waiting_input', 'blocked']);

export const IDLE_AFTER_MS = 60_000;

const activeNow = ({ activity, idleMs }: Observed) =>
  activity === 'active' || (activity === 'idle' && idleMs !== null && idleMs < IDLE_AFTER_MS);

export function activityOf(session: Observed): SpotActivity | null {
  if (
    session.terminated ||
    ENDED_STATUS.has(session.status) ||
    ENDED_ACTIVITY.has(session.activity)
  )
    return null;
  if (WAITING_STATUS.has(session.status) || WAITING_ACTIVITY.has(session.activity)) return 'wait';
  if (session.heavy) return 'build';
  const active = activeNow(session);
  if (session.role === 'orchestrator') return active ? 'meet' : 'idle';
  if (active) return 'code';
  if (session.reviewed) return 'read';
  if (session.ciPending) return 'monitor';
  return 'idle';
}

export function assignSlots(
  previous: ReadonlyMap<string, AgentSlot>,
  present: readonly string[],
): Map<string, AgentSlot> {
  const here = new Set(present);
  const kept = new Map([...previous].filter(([id]) => here.has(id)));
  const busy = new Set(previous.values());
  const taken = new Map(kept);
  for (const id of present) {
    if (taken.has(id)) continue;
    let slot: AgentSlot | undefined;
    for (let n = 1; n <= AGENT_SLOTS; n += 1)
      if (!busy.has(n)) {
        slot = n;
        break;
      }
    if (slot === undefined) continue;
    busy.add(slot);
    taken.set(id, slot);
  }
  return taken;
}
