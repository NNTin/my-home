import { LiveMessage } from '@my-home/shared/live';
import { liveStreamUrl } from '../api/live';
import { session } from '../api/session';
import { applyLiveMessage, liveFeed } from '../live-feed/feed';
import { publisher } from '../published/states';
import { createScope, type Clock, realClock } from '../scope/scope';
import { applyLiveStatus, clearLiveStatus } from './status-store';

export interface LiveSource extends EventTarget {
  readonly readyState: number;
  close(): void;
}

export type OpenStream = (url: string) => LiveSource | undefined;

const CLOSED = 2;
const RETRY_MS = 5000;
const MAX_RETRY_MS = 60_000;

function readMessage(data: unknown): LiveMessage | undefined {
  if (typeof data !== 'string') return undefined;
  try {
    const parsed = LiveMessage.safeParse(JSON.parse(data));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

const openEventSource: OpenStream = (url) =>
  typeof EventSource === 'undefined' ? undefined : new EventSource(url);

export function followLiveFeed(
  homeId: string,
  open: OpenStream = openEventSource,
  clock: Clock = realClock,
): () => void {
  const scope = createScope(clock);
  const state = publisher('feed');
  scope.onEnd(() => state.clear());
  let wait = RETRY_MS;
  const connect = () => {
    if (scope.ended) return;
    if (session.signedOut) return void scope.after(wait, connect);
    const source = open(liveStreamUrl(homeId));
    if (!source) return;
    const run = scope.child();
    run.onEnd(() => source.close());
    state.set('connecting');
    run.listen(source, 'open', () => state.set('open'));
    run.listen(source, 'message', (event) => {
      const message = readMessage((event as MessageEvent<unknown>).data);
      if (!message) return;
      wait = RETRY_MS;
      applyLiveMessage(message);
      applyLiveStatus(message);
    });
    run.listen(source, 'error', () => {
      liveFeed.clear();
      clearLiveStatus();
      state.set(source.readyState === CLOSED ? 'closed' : 'connecting');
      if (source.readyState !== CLOSED) return;
      run.end();
      scope.after(wait, connect);
      wait = Math.min(MAX_RETRY_MS, wait * 2);
    });
  };
  connect();
  scope.onEnd(() => {
    liveFeed.clear();
    clearLiveStatus();
  });
  return () => scope.end();
}
