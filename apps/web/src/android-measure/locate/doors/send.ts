import type { LiveDoorObservation } from '@my-home/shared/live';
import { observeLiveDoor } from '../../../api/live';
import { attempt } from '../../../save';
import { createScope } from '../../../scope/scope';
import type { DoorSend } from './watch';

export type Observe = (
  homeId: string,
  openingId: string,
  body: LiveDoorObservation,
) => Promise<unknown>;

export interface DoorSender {
  send(door: DoorSend): void;
  stop(): void;
  readonly sent: number;
  readonly failed: number;
}

export function doorSender(
  homeId: string,
  onFailed: (openingId: string) => void,
  observe: Observe = observeLiveDoor,
): DoorSender {
  const waiting = new Map<string, LiveDoorObservation>();
  let busy = false;
  const scope = createScope();
  let sent = 0;
  let failed = 0;
  const next = async () => {
    const first = waiting.entries().next();
    if (busy || scope.ended || first.done) return;
    const [openingId, body] = first.value;
    waiting.delete(openingId);
    busy = true;
    const made = await attempt(() => observe(homeId, openingId, body));
    busy = false;
    if (made.failure) {
      failed++;
      onFailed(openingId);
    } else sent++;
    void next();
  };
  return {
    send({ openingId, angle, confidence }) {
      waiting.set(openingId, { angle, confidence });
      void next();
    },
    stop() {
      scope.end();
      waiting.clear();
    },
    get sent() {
      return sent;
    },
    get failed() {
      return failed;
    },
  };
}
