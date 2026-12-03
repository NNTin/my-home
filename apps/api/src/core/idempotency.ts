import { IDEMPOTENCY_HEADER } from '@my-home/shared/android';
import { createHash } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import { principalOf, resolveActor } from './actor';
import type { Config } from './config';
import { refused } from './errors';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export interface Idempotency {
  principalId: string;
  key: string;
}

export const sha256 = (data: string | Buffer): string =>
  createHash('sha256').update(data).digest('hex');

export function idempotencyOf(
  headers: IncomingHttpHeaders,
  config: Pick<Config, 'agentUsernames' | 'androidPrincipalHeader'>,
): Idempotency | undefined {
  const raw = headers[IDEMPOTENCY_HEADER];
  if (raw === undefined) return undefined;
  const key = Array.isArray(raw) ? raw[0] : raw;
  if (key === undefined || !UUID.test(key)) {
    throw refused('invalid', 'Idempotency-Key is a lowercase UUID');
  }
  const principalId = principalOf(headers, config);
  if (resolveActor(headers, config).source !== 'identity' || principalId === undefined) {
    throw refused('forbidden', 'An idempotent write needs a signed-in principal');
  }
  return { principalId, key };
}
