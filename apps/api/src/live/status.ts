import {
  worstState,
  type LiveStatus,
  type LiveStatusState,
  type LiveStatusObservation,
  type ProbedServiceStatus,
  serviceStatus,
  type ServiceStatus,
} from '@my-home/shared/live';
import { refused } from '../core/errors';
import type { LiveClock } from './clock';

export interface StatusOf {
  readonly statusId: string;
  readonly state: LiveStatusState;
}

function publishedService({ service, status }: LiveStatusObservation): ServiceStatus & {
  readonly staleAfterMs: number;
} {
  const mapped = serviceStatus(service);
  if (mapped?.staleAfterMs === undefined)
    throw refused('invalid', `"${service}" maps to no status ids`);
  const given = new Set<string>();
  for (const { statusId } of status) {
    if (!mapped.statusIds.includes(statusId))
      throw refused('invalid', `"${statusId}" is no status id of ${service}`);
    if (given.has(statusId)) throw refused('invalid', `"${statusId}" is named twice`);
    given.add(statusId);
  }
  const missing = mapped.statusIds.find((statusId) => !given.has(statusId));
  if (missing) throw refused('invalid', `"${missing}" of ${service} has no state`);
  return { ...mapped, staleAfterMs: mapped.staleAfterMs };
}

const every = (statusIds: readonly string[], state: LiveStatusState): StatusOf[] =>
  statusIds.map((statusId) => ({ statusId, state }));

export function statusBook(clock: LiveClock, tell: (changed: LiveStatus[]) => void) {
  const shown = new Map<string, LiveStatus>();
  const stale = new Map<string, () => void>();
  const services = new Map<string, LiveStatusState>();
  let derived: readonly ServiceStatus[] = [];

  const set = (states: readonly StatusOf[], observedAt?: string) => {
    const changed: LiveStatus[] = [];
    for (const { statusId, state } of states) {
      const before = shown.get(statusId);
      const at = observedAt ?? before?.observedAt;
      if (at === undefined) continue;
      const status: LiveStatus = { statusId, state, observedAt: at };
      shown.set(statusId, status);
      if (before?.state !== state) changed.push(status);
    }
    return changed;
  };

  const record = (
    service: string,
    statusIds: readonly string[],
    state: LiveStatusState,
    at?: string,
  ) => {
    services.set(service, state);
    const changed = set(every(statusIds, state), at);
    const worst = worstState(services.values());
    if (worst !== undefined) {
      const screens = derived.flatMap(({ statusIds: ids }) => ids);
      changed.push(...set(every(screens, worst), new Date(clock.now()).toISOString()));
    }
    if (changed.length > 0) tell(changed);
  };

  const publish = (write: LiveStatusObservation): LiveStatus[] => {
    const { service, statusIds, staleAfterMs } = publishedService(write);
    const now = clock.now();
    const observed = Math.min(Date.parse(write.observedAt), now);
    const left = observed + staleAfterMs - now;
    stale.get(service)?.();
    stale.delete(service);
    const states = left > 0 ? write.status : every(statusIds, 'unknown');
    const changed = set(states, new Date(observed).toISOString());
    if (changed.length > 0) tell(changed);
    if (left > 0)
      stale.set(
        service,
        clock.after(left, () => {
          stale.delete(service);
          const gone = set(every(statusIds, 'unknown'));
          if (gone.length > 0) tell(gone);
        }),
      );
    return statusIds.flatMap((statusId) => shown.get(statusId) ?? []);
  };

  return {
    list: (): LiveStatus[] => [...shown.values()],
    count: () => shown.size,

    derive(shownAsWorst: readonly ServiceStatus[]) {
      derived = shownAsWorst;
    },

    observe({ service, statusIds, staleAfterMs }: ProbedServiceStatus, state: LiveStatusState) {
      record(service, statusIds, state, new Date(clock.now()).toISOString());
      stale.get(service)?.();
      stale.set(
        service,
        clock.after(staleAfterMs, () => {
          stale.delete(service);
          record(service, statusIds, 'unknown');
        }),
      );
    },

    publish,

    stop() {
      for (const cancel of stale.values()) cancel();
      stale.clear();
    },
  };
}
