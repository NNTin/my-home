import type { AccessStatus } from '@my-home/shared/access-status';
import { useEffect, useState } from 'react';
import { accessStatusApi } from '../api';
import { HudIcon } from '../hud/HudIcon';
import { SkBadge } from '../hud/SkBadge';
import { SkButton } from '../hud/SkButton';
import { href, keptQuery } from '../routing';
import { inScope } from '../scope/scope';

export function accessLabel(status: AccessStatus): string {
  const n = status.connections;
  if (n === 0) return 'Connect AI, not connected';
  const connected = `Connect AI, ${n} connected`;
  return status.recent ? connected : `${connected}, no access for over 10 minutes`;
}

export function ConnectAiButton() {
  const [status, setStatus] = useState<AccessStatus>();
  useEffect(
    () =>
      inScope(async (scope) => {
        try {
          const answered = await accessStatusApi.get(scope.signal);
          if (!scope.ended) setStatus(answered);
        } catch {
          if (!scope.ended) setStatus(undefined);
        }
      }),
    [],
  );
  if (!status?.enabled) return null;
  const idle = status.connections > 0 && !status.recent;
  return (
    <SkButton
      size="compact"
      variant="secondary"
      aria-label={accessLabel(status)}
      href={href({ page: 'connect' }, keptQuery())}
    >
      <HudIcon name="tools" /> Connect AI
      <SkBadge
        className={idle ? 'topbar-count idle' : 'topbar-count'}
        shown={status.connections > 0}
        count={status.connections}
      />
    </SkButton>
  );
}
