import {
  BRIDGE_PROTOCOL,
  NativeResponse,
  type NativeErrorCode,
  type NativeMethod,
} from '@my-home/shared/android';
import type { Scope } from '../scope/scope';

export interface Port {
  post(text: string): boolean;
  lost(): void;
  onText(listener: (text: string) => void): () => void;
}

export class NativeFailure extends Error {
  constructor(
    readonly code: NativeErrorCode,
    message: string,
  ) {
    super(message);
  }
}

interface Shape<T> {
  safeParse(value: unknown): { success: true; data: T } | { success: false };
}

export interface NativeClient {
  request<T>(method: NativeMethod, params: unknown, result: Shape<T>, mostMs?: number): Promise<T>;
}

export function nativeClient(
  port: Port,
  scope: Scope,
  id: () => string = () => crypto.randomUUID(),
): NativeClient {
  const pageInstanceId = id();
  const waiting = new Map<string, (response: NativeResponse) => void>();
  scope.onEnd(
    port.onText((text) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        return;
      }
      const response = NativeResponse.safeParse(parsed);
      if (!response.success) return;
      waiting.get(response.data.id)?.(response.data);
    }),
  );
  return {
    request(method, params, result, mostMs = 5000) {
      return new Promise((resolve, reject) => {
        const requestId = id();
        const sent = port.post(
          JSON.stringify({
            protocol: BRIDGE_PROTOCOL,
            id: requestId,
            pageInstanceId,
            method,
            params,
          }),
        );
        if (!sent)
          return reject(new NativeFailure('channel-lost', 'the app has opened no channel'));
        const give = scope.after(mostMs, () => {
          waiting.delete(requestId);
          port.lost();
          reject(new NativeFailure('channel-lost', `${method} got no answer in ${mostMs} ms`));
        });
        waiting.set(requestId, (response) => {
          waiting.delete(requestId);
          give();
          if (!response.ok)
            return reject(new NativeFailure(response.error.code, response.error.message));
          const shaped = result.safeParse(response.result);
          if (shaped.success) resolve(shaped.data);
          else reject(new NativeFailure('invalid-request', `${method} answered another shape`));
        });
      });
    },
  };
}
