import {
  isMetadataClientId,
  ScopeName,
  type Grant,
  type GrantClient,
  type GrantState,
} from '@my-home/shared/access';
import { z } from 'zod';
import type { ClientRow, GrantRow, PendingRow } from './access-schema';

interface Caller {
  username: string | null;
}

const Identity = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('connection'), clientId: z.string(), keyPrefix: z.null() }),
  z.object({ kind: z.literal('key'), clientId: z.null(), keyPrefix: z.string() }),
]);

const Revocation = z.union([
  z.object({ revokedAt: z.null(), revokedBy: z.null() }).transform(() => null),
  z
    .object({ revokedAt: z.date(), revokedBy: z.string() })
    .transform(({ revokedAt, revokedBy }) => ({ at: revokedAt, by: revokedBy })),
]);

export type GrantIdentity = z.infer<typeof Identity>;

export interface StoredGrant {
  row: GrantRow;
  identity: GrantIdentity;
  revoked: { at: Date; by: string } | null;
  scopes: ScopeName[];
  unknownScopes: string[];
}

const known = (name: string): name is ScopeName => ScopeName.safeParse(name).success;

export function grantOf(row: GrantRow): StoredGrant | undefined {
  const identity = Identity.safeParse(row);
  const revoked = Revocation.safeParse(row);
  if (!identity.success || !revoked.success) return undefined;
  return {
    row,
    identity: identity.data,
    revoked: revoked.data,
    scopes: row.scopes.filter(known),
    unknownScopes: row.scopes.filter((name) => !known(name)),
  };
}

const Pending = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('request'), grantId: z.null(), usedAt: z.null() }),
  z.object({ kind: z.literal('code'), grantId: z.string(), usedAt: z.date().nullable() }),
]);

export type StoredPending =
  | (PendingRow & { kind: 'request'; grantId: null; usedAt: null; scopes: ScopeName[] })
  | (PendingRow & { kind: 'code'; grantId: string; usedAt: Date | null; scopes: ScopeName[] });

export function pendingOf(row: PendingRow): StoredPending | undefined {
  const parsed = Pending.safeParse(row);
  if (!parsed.success) return undefined;
  return { ...row, ...parsed.data, scopes: row.scopes.filter(known) };
}

export const stateOf = (row: GrantRow, at: Date): GrantState =>
  row.revokedAt !== null
    ? 'revoked'
    : row.expiresAt !== null && row.expiresAt.getTime() <= at.getTime()
      ? 'expired'
      : 'active';

const iso = (date: Date | null) => (date ? date.toISOString() : null);

const grantClient = (clientId: string, name: string, client: ClientRow | undefined): GrantClient =>
  client
    ? {
        id: client.clientId,
        name: client.name,
        uri: client.uri,
        registration: client.registration,
      }
    : {
        id: clientId,
        name,
        uri: null,
        registration: isMetadataClientId(clientId) ? 'metadata' : 'dynamic',
      };

export const toGrant = (
  { row, identity, revoked, scopes }: StoredGrant,
  client: ClientRow | undefined,
  caller: Caller,
  at: Date,
): Grant => {
  const fields = {
    id: row.id,
    name: row.name,
    grantedBy: { username: row.grantedBy, actor: row.grantedAs },
    mine: caller.username !== null && row.grantedBy === caller.username,
    scopes,
    createdAt: row.createdAt.toISOString(),
    expiresAt: iso(row.expiresAt),
    lastAccessAt: iso(row.lastAccessAt),
    lastTool: row.lastTool,
    state: stateOf(row, at),
    revoked: revoked && { at: revoked.at.toISOString(), by: revoked.by },
  };
  return identity.kind === 'connection'
    ? { ...fields, kind: 'connection', client: grantClient(identity.clientId, row.name, client) }
    : { ...fields, kind: 'key', keyPrefix: identity.keyPrefix };
};

export const stored = (row: GrantRow): StoredGrant => {
  const grant = grantOf(row);
  if (!grant) throw new Error(`Grant "${row.id}" is stored in a shape this api cannot read`);
  return grant;
};
