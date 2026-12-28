import {
  worstState,
  type LiveStatus,
  type LiveStatusState,
  type ProbedServiceStatus,
  type ServiceStatus,
} from '@my-home/shared/live';
import type { LiveClock } from './clock';

export function statusBook(clock: LiveClock, tell: (changed: LiveStatus[]) => void) {
  const shown = new Map<string, LiveStatus>();
  const stale = new Map<string, () => void>();
  const services = new Map<string, LiveStatusState>();
  let derived: readonly ServiceStatus[] = [];

  const set = (statusIds: readonly string[], state: LiveStatusState, observedAt?: string) => {
    const changed: LiveStatus[] = [];
    for (const statusId of statusIds) {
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
    const changed = set(statusIds, state, at);
    const worst = worstState(services.values());
    if (worst !== undefined)
      changed.push(
        ...set(
          derived.flatMap(({ statusIds: ids }) => ids),
          worst,
          new Date(clock.now()).toISOString(),
        ),
      );
    if (changed.length > 0) tell(changed);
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

    stop() {
      for (const cancel of stale.values()) cancel();
      stale.clear();
    },
  };
}
