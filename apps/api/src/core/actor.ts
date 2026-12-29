import type { ActorSource } from '@my-home/shared';
import type { IncomingHttpHeaders } from 'node:http';
import type { Config } from './config';
import { refused } from './errors';

export interface ResolvedActor {
  actor: 'owner' | 'agent';
  source: ActorSource;
  username: string | null;
}

const header = (headers: IncomingHttpHeaders, name: string): string | undefined => {
  const value = headers[name];
  const first = (Array.isArray(value) ? value[0] : value)?.trim();
  return first ? first : undefined;
};

const PRINCIPAL_HEADER = { username: 'x-authentik-username', uid: 'x-authentik-uid' } as const;

export const principalOf = (
  headers: IncomingHttpHeaders,
  config: Pick<Config, 'androidPrincipalHeader'>,
): string | undefined => header(headers, PRINCIPAL_HEADER[config.androidPrincipalHeader]);

export function resolveActor(
  headers: IncomingHttpHeaders,
  config: Pick<Config, 'agentUsernames'>,
): ResolvedActor {
  const username = header(headers, 'x-authentik-username');
  if (username !== undefined) {
    const actor = config.agentUsernames.includes(username) ? 'agent' : 'owner';
    return { actor, source: 'identity', username };
  }
  const declared = header(headers, 'x-my-home-actor')?.toLowerCase();
  if (declared === 'owner' || declared === 'agent') {
    return { actor: declared, source: 'declared', username: null };
  }
  return { actor: 'owner', source: 'default', username: null };
}

export const groupsOf = (headers: IncomingHttpHeaders): string[] =>
  (header(headers, 'x-authentik-groups') ?? '')
    .split('|')
    .map((group) => group.trim())
    .filter((group) => group !== '');

export function signedIn(
  headers: IncomingHttpHeaders,
  config: Pick<Config, 'agentUsernames' | 'env'>,
  what: string,
): string {
  const actor = resolveActor(headers, config);
  if (actor.source !== 'identity' && config.env === 'production')
    throw refused('forbidden', `${what} need a signed-in identity`);
  return actor.username ?? `${actor.source}:${actor.actor}`;
}
