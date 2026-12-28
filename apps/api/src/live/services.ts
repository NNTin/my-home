import {
  derivedServices,
  LIVE_STATUS,
  PROBED_SERVICES,
  probedService,
  type Environment,
  type ProbedService,
} from '@my-home/shared/live';
import type { LiveClock } from './clock';
import type { LiveFeed } from './feed';
import { probeEvery } from './probe';

export interface ServiceTargets {
  environment: Environment;
  database: { ping(): Promise<void> };
  webUrl: string | undefined;
  renderUrl: string | undefined;
  masksUrl: string | undefined;
  fetch?: typeof fetch;
  failed?: (service: ProbedService, error: unknown) => void;
}

export const answers = (url: string, send: typeof fetch = fetch) =>
  async function ping(): Promise<void> {
    const response = await send(url, { signal: AbortSignal.timeout(LIVE_STATUS.probeTimeoutMs) });
    await response.body?.cancel();
    if (!response.ok) throw new Error(`answered ${response.status}`);
  };

export function servicePings({
  database,
  webUrl,
  renderUrl,
  masksUrl,
  fetch: send = fetch,
}: ServiceTargets): Partial<Record<ProbedService, () => Promise<void>>> {
  return {
    api: () => Promise.resolve(),
    database: () => database.ping(),
    ...(webUrl !== undefined && { web: answers(`${webUrl}/commit.txt`, send) }),
    ...(renderUrl !== undefined && { render: answers(`${renderUrl}/health`, send) }),
    ...(masksUrl !== undefined && { masks: answers(`${masksUrl}/health`, send) }),
  };
}

export function probeServices(clock: LiveClock, live: LiveFeed, targets: ServiceTargets) {
  live.deriveStatus(derivedServices(targets.environment));
  const pings = servicePings(targets);
  const stops = PROBED_SERVICES.flatMap((name) => {
    const ping = pings[name];
    const service = probedService(name);
    if (!service || !ping) return [];
    return [
      probeEvery(clock, {
        ping,
        observe: (state) => live.observeStatus(service, state),
        failed: (error) => targets.failed?.(service.service, error),
      }),
    ];
  });
  return () => {
    for (const stop of stops) stop();
  };
}
