import type { LiveStatus, LiveStatusState, ServiceStatus } from '@my-home/shared/live';
import type { LiveClock } from './clock';

export function statusBook(clock: LiveClock, tell: (changed: LiveStatus[]) => void) {
  const shown = new Map<string, LiveStatus>();
  const stale = new Map<string, () => void>();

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
    if (changed.length > 0) tell(changed);
  };

  return {
    list: (): LiveStatus[] => [...shown.values()],
    count: () => shown.size,

    observe({ service, statusIds, staleAfterMs }: ServiceStatus, state: LiveStatusState) {
      set(statusIds, state, new Date(clock.now()).toISOString());
      stale.get(service)?.();
      stale.set(
        service,
        clock.after(staleAfterMs, () => {
          stale.delete(service);
          set(statusIds, 'unknown');
        }),
      );
    },

    stop() {
      for (const cancel of stale.values()) cancel();
      stale.clear();
    },
  };
}
