import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  IDLE_AFTER_MS,
  TOKEN_PREFIX,
  type AccessStatus,
  type ClientRegistration,
  type Grant,
  type OAuthErrorCode,
  type ScopeName,
} from '@my-home/shared/access';
import { and, desc, eq, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { notFound, refused } from '../core/errors';
import type { Principal } from '../core/principal';
import { atomically, insertIfAbsent, lockRows, type TxOf } from '../write';
import {
  clients,
  events,
  grants,
  pending,
  tokens,
  type ClientRow,
  type GrantRow,
  type PendingRow,
  type TokenKind,
} from './access-schema';
import { grantOf, pendingOf, stateOf, stored, toGrant, type StoredGrant } from './access-rows';
import type { Db } from './types';

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
export const REQUEST_LIFETIME_MS = 5 * MINUTE_MS;
export const CODE_LIFETIME_MS = MINUTE_MS;
export const ACCESS_TOKEN_LIFETIME_MS = 60 * MINUTE_MS;
export const CLIENT_UNUSED_DAYS = 30;
const TOUCH_EVERY_MS = MINUTE_MS;

export interface AccessOptions {
  resource: string;
  retentionDays: number;
  now?: () => Date;
  warn?: (message: string) => void;
}

export interface Caller {
  username: string | null;
  actor: 'owner' | 'agent';
}

export interface ClientInput {
  name: string;
  redirectUris: string[];
  uri?: string | undefined;
  logoUri?: string | undefined;
}

export interface RequestInput {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  scopes: ScopeName[];
  state: string | undefined;
  username: string | null;
}

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  scopes: ScopeName[];
}

export type TokenResult =
  { ok: true; tokens: IssuedTokens } | { ok: false; error: OAuthErrorCode; description: string };

type Tx = TxOf<Db>;

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

const newToken = (kind: TokenKind) =>
  `${TOKEN_PREFIX[kind]}${randomBytes(32).toString('base64url')}`;

export const pkceChallenge = (verifier: string) =>
  createHash('sha256').update(verifier).digest('base64url');

const invalidGrant = (description: string): TokenResult => ({
  ok: false,
  error: 'invalid_grant',
  description,
});

export function accessStore(db: Db, options: AccessOptions) {
  const now = options.now ?? (() => new Date());

  const record = (
    tx: Db | Tx,
    grant: Pick<GrantRow, 'id' | 'name'> & { kind: string },
    action: 'created' | 'revoked' | 'deleted',
    by: Caller | 'system',
    at: Date,
  ) =>
    tx.insert(events).values({
      grantId: grant.id,
      action,
      kind: sql`${grant.kind}`,
      name: grant.name,
      by: by === 'system' ? null : by.username,
      actor: by === 'system' ? 'system' : by.actor,
      at,
    });

  const revokeIn = async (tx: Db | Tx, id: string, by: Caller | 'system', at: Date) => {
    const [row] = await tx
      .update(grants)
      .set({ revokedAt: at, revokedBy: by === 'system' ? 'system' : (by.username ?? by.actor) })
      .where(and(eq(grants.id, id), isNull(grants.revokedAt)))
      .returning();
    if (row) await record(tx, row, 'revoked', by, at);
    return row;
  };

  const issue = async (
    tx: Tx,
    { row: grant, scopes }: StoredGrant,
    at: Date,
  ): Promise<IssuedTokens> => {
    const ends = grant.expiresAt?.getTime() ?? Infinity;
    const accessEnds = Math.min(at.getTime() + ACCESS_TOKEN_LIFETIME_MS, ends);
    const accessToken = newToken('access');
    const refreshToken = newToken('refresh');
    await tx.insert(tokens).values([
      {
        hash: hashToken(accessToken),
        grantId: grant.id,
        kind: 'access',
        createdAt: at,
        expiresAt: new Date(accessEnds),
      },
      {
        hash: hashToken(refreshToken),
        grantId: grant.id,
        kind: 'refresh',
        createdAt: at,
        expiresAt: grant.expiresAt,
      },
    ]);
    return {
      accessToken,
      refreshToken,
      expiresIn: Math.max(0, Math.floor((accessEnds - at.getTime()) / 1000)),
      scopes,
    };
  };

  const clientOf = async (tx: Db | Tx, clientId: string) => {
    const [row] = await tx.select().from(clients).where(eq(clients.clientId, clientId));
    return row;
  };

  const store = {
    async registerClient(input: ClientInput): Promise<ClientRow> {
      const at = now();
      await store.purge();
      const [row] = await db
        .insert(clients)
        .values({
          clientId: `mhc_${randomBytes(16).toString('base64url')}`,
          name: input.name,
          uri: input.uri ?? null,
          logoUri: input.logoUri ?? null,
          redirectUris: input.redirectUris,
          registration: 'dynamic',
          createdAt: at,
        })
        .returning();
      return row!;
    },

    async saveMetadataClient(clientId: string, input: ClientInput): Promise<ClientRow> {
      const values = {
        name: input.name,
        uri: input.uri ?? null,
        logoUri: input.logoUri ?? null,
        redirectUris: input.redirectUris,
        registration: 'metadata' as ClientRegistration,
      };
      return atomically(db, async (tx) => {
        const [created] = await insertIfAbsent(tx, clients, {
          clientId,
          ...values,
          createdAt: now(),
        });
        if (created) return created;
        const [updated] = await tx
          .update(clients)
          .set(values)
          .where(eq(clients.clientId, clientId))
          .returning();
        return updated!;
      });
    },

    client: (clientId: string) => clientOf(db, clientId),

    async createRequest(input: RequestInput): Promise<PendingRow> {
      const at = now();
      await db.delete(pending).where(lt(pending.expiresAt, at));
      const [row] = await db
        .insert(pending)
        .values({
          id: randomBytes(24).toString('base64url'),
          kind: 'request',
          clientId: input.clientId,
          redirectUri: input.redirectUri,
          codeChallenge: input.codeChallenge,
          scopes: input.scopes,
          state: input.state ?? null,
          username: input.username,
          createdAt: at,
          expiresAt: new Date(at.getTime() + REQUEST_LIFETIME_MS),
        })
        .returning();
      return row!;
    },

    async request(
      id: string,
      caller: Caller,
    ): Promise<{ request: PendingRow & { scopes: ScopeName[] }; client: ClientRow } | undefined> {
      const [row] = await db
        .select()
        .from(pending)
        .where(and(eq(pending.id, id), eq(pending.kind, 'request')));
      const request = row && pendingOf(row);
      if (request?.kind !== 'request' || request.expiresAt.getTime() <= now().getTime())
        return undefined;
      if (request.username !== caller.username) return undefined;
      const client = await clientOf(db, request.clientId);
      return client && { request, client };
    },

    async allow(
      id: string,
      caller: Caller,
      choice: { scopes: ScopeName[]; expiresAt: Date | null },
    ): Promise<{ redirectUri: string; state: string | null; code: string } | undefined> {
      const at = now();
      return atomically(db, async (tx) => {
        const [locked] = await lockRows(
          tx,
          pending,
          and(eq(pending.id, id), eq(pending.kind, 'request')),
        );
        const row = locked && pendingOf(locked);
        if (row?.kind !== 'request' || row.expiresAt.getTime() <= at.getTime()) return undefined;
        if (row.username !== caller.username) return undefined;
        const client = await clientOf(tx, row.clientId);
        if (!client) return undefined;
        await tx.delete(pending).where(eq(pending.id, row.id));
        const [grant] = await tx
          .insert(grants)
          .values({
            id: randomUUID(),
            kind: 'connection',
            name: client.name,
            clientId: client.clientId,
            grantedBy: caller.username,
            grantedAs: caller.actor,
            scopes: choice.scopes,
            resource: options.resource,
            createdAt: at,
            expiresAt: choice.expiresAt,
          })
          .returning();
        await record(tx, grant!, 'created', caller, at);
        const code = randomBytes(32).toString('base64url');
        await tx.insert(pending).values({
          id: hashToken(code),
          kind: 'code',
          clientId: row.clientId,
          redirectUri: row.redirectUri,
          codeChallenge: row.codeChallenge,
          scopes: choice.scopes,
          state: row.state,
          username: caller.username,
          grantId: grant!.id,
          createdAt: at,
          expiresAt: new Date(at.getTime() + CODE_LIFETIME_MS),
        });
        return { redirectUri: row.redirectUri, state: row.state, code };
      });
    },

    async deny(
      id: string,
      caller: Caller,
    ): Promise<{ redirectUri: string; state: string | null } | undefined> {
      const found = await store.request(id, caller);
      if (!found) return undefined;
      await db.delete(pending).where(eq(pending.id, id));
      return { redirectUri: found.request.redirectUri, state: found.request.state };
    },

    async exchangeCode(input: {
      code: string;
      verifier: string;
      redirectUri: string;
      clientId: string;
    }): Promise<TokenResult> {
      const at = now();
      return atomically(db, async (tx) => {
        const [locked] = await lockRows(
          tx,
          pending,
          and(eq(pending.id, hashToken(input.code)), eq(pending.kind, 'code')),
        );
        const row = locked && pendingOf(locked);
        if (row?.kind !== 'code') return invalidGrant('The code is not known');
        if (row.usedAt !== null) {
          await revokeIn(tx, row.grantId, 'system', at);
          return invalidGrant('The code was used already: the grant is revoked');
        }
        if (row.expiresAt.getTime() <= at.getTime()) return invalidGrant('The code has expired');
        if (row.clientId !== input.clientId) {
          return invalidGrant('The code was issued to another client');
        }
        if (row.redirectUri !== input.redirectUri) {
          return invalidGrant('The redirect_uri is not the one the code was issued for');
        }
        if (pkceChallenge(input.verifier) !== row.codeChallenge) {
          return invalidGrant('The code_verifier does not match the challenge');
        }
        const [lockedGrant] = await lockRows(tx, grants, eq(grants.id, row.grantId));
        const grant = lockedGrant && grantOf(lockedGrant);
        if (!grant || stateOf(grant.row, at) !== 'active') {
          return invalidGrant('The grant is revoked or has expired');
        }
        await tx.update(pending).set({ usedAt: at }).where(eq(pending.id, row.id));
        await tx.update(clients).set({ lastUsedAt: at }).where(eq(clients.clientId, row.clientId));
        return { ok: true, tokens: await issue(tx, grant, at) };
      });
    },

    async refresh(input: { refreshToken: string; clientId: string }): Promise<TokenResult> {
      const at = now();
      return atomically(db, async (tx) => {
        const [token] = await lockRows(
          tx,
          tokens,
          and(eq(tokens.hash, hashToken(input.refreshToken)), eq(tokens.kind, 'refresh')),
        );
        if (!token) return invalidGrant('The refresh token is not known');
        const [locked] = await lockRows(tx, grants, eq(grants.id, token.grantId));
        const grant = locked && grantOf(locked);
        if (!grant) return invalidGrant('The refresh token is not known');
        if (token.replacedBy !== null) {
          await revokeIn(tx, grant.row.id, 'system', at);
          return invalidGrant('The refresh token was used already: the grant is revoked');
        }
        if (stateOf(grant.row, at) !== 'active') {
          return invalidGrant('The grant is revoked or has expired');
        }
        if (grant.identity.kind !== 'connection' || grant.identity.clientId !== input.clientId) {
          return invalidGrant('The refresh token was issued to another client');
        }
        const issued = await issue(tx, grant, at);
        await tx
          .update(tokens)
          .set({ replacedBy: hashToken(issued.refreshToken) })
          .where(eq(tokens.hash, token.hash));
        await tx
          .update(clients)
          .set({ lastUsedAt: at })
          .where(eq(clients.clientId, input.clientId));
        return { ok: true, tokens: issued };
      });
    },

    async createKey(
      caller: Caller,
      input: { name: string; scopes: ScopeName[]; expiresAt: Date | null },
    ): Promise<{ grant: Grant; key: string }> {
      const at = now();
      if (input.expiresAt !== null && input.expiresAt.getTime() <= at.getTime()) {
        throw refused('invalid', 'The expiry is in the past', [
          { path: 'expiresAt', message: 'Must be in the future' },
        ]);
      }
      const key = newToken('key');
      const row = await atomically(db, async (tx) => {
        const [grant] = await tx
          .insert(grants)
          .values({
            id: randomUUID(),
            kind: 'key',
            name: input.name,
            keyPrefix: key.slice(0, TOKEN_PREFIX.key.length + 4),
            grantedBy: caller.username,
            grantedAs: caller.actor,
            scopes: input.scopes,
            resource: options.resource,
            createdAt: at,
            expiresAt: input.expiresAt,
          })
          .returning();
        await tx.insert(tokens).values({
          hash: hashToken(key),
          grantId: grant!.id,
          kind: 'key',
          createdAt: at,
          expiresAt: input.expiresAt,
        });
        await record(tx, grant!, 'created', caller, at);
        return grant!;
      });
      return { grant: toGrant(stored(row), undefined, caller, at), key };
    },

    async list(caller: Caller): Promise<Grant[]> {
      const at = now();
      await store.purge();
      const rows = await db
        .select({ grant: grants, client: clients })
        .from(grants)
        .leftJoin(clients, eq(clients.clientId, grants.clientId))
        .orderBy(desc(grants.createdAt), desc(grants.id));
      return rows.flatMap((r) => {
        const grant = grantOf(r.grant);
        if (grant) return [toGrant(grant, r.client ?? undefined, caller, at)];
        options.warn?.(`Grant "${r.grant.id}" is stored in a shape this api cannot read: left out`);
        return [];
      });
    },

    async revoke(id: string, caller: Caller): Promise<Grant> {
      const at = now();
      await revokeIn(db, id, caller, at);
      const [row] = await db.select().from(grants).where(eq(grants.id, id));
      if (!row) throw notFound('Grant', id);
      const grant = stored(row);
      const client =
        grant.identity.kind === 'connection'
          ? await clientOf(db, grant.identity.clientId)
          : undefined;
      return toGrant(grant, client, caller, at);
    },

    async remove(id: string, caller: Caller): Promise<void> {
      const at = now();
      await atomically(db, async (tx) => {
        const [row] = await lockRows(tx, grants, eq(grants.id, id));
        if (!row) throw notFound('Grant', id);
        if (stateOf(row, at) === 'active') {
          throw refused(
            'invalid',
            'Only a revoked or expired grant can be deleted: revoke it first',
          );
        }
        await tx.delete(grants).where(eq(grants.id, id));
        await record(tx, row, 'deleted', caller, at);
      });
    },

    async status(caller: Caller): Promise<AccessStatus> {
      const at = now();
      const rows = await db
        .select()
        .from(grants)
        .where(
          and(
            caller.username === null
              ? isNull(grants.grantedBy)
              : eq(grants.grantedBy, caller.username),
            isNull(grants.revokedAt),
          ),
        );
      const active = rows.filter((r) => stateOf(r, at) === 'active');
      const last = Math.max(0, ...active.map((r) => r.lastAccessAt?.getTime() ?? 0));
      return {
        enabled: true,
        connections: active.length,
        lastAccessAt: last === 0 ? null : new Date(last).toISOString(),
        recent: last !== 0 && at.getTime() - last <= IDLE_AFTER_MS,
      };
    },

    async purge(): Promise<{ grants: number; clients: number }> {
      const at = now();
      const cutoff = new Date(at.getTime() - options.retentionDays * DAY_MS);
      return atomically(db, async (tx) => {
        const gone = await tx
          .delete(grants)
          .where(or(lt(grants.revokedAt, cutoff), lt(grants.expiresAt, cutoff)))
          .returning({ id: grants.id, kind: sql<string>`${grants.kind}`, name: grants.name });
        for (const grant of gone) await record(tx, grant, 'deleted', 'system', at);
        await tx.delete(pending).where(lt(pending.expiresAt, at));
        await tx.delete(tokens).where(and(lt(tokens.expiresAt, at), eq(tokens.kind, 'access')));
        await tx
          .delete(tokens)
          .where(
            and(
              lt(tokens.createdAt, cutoff),
              sql`exists (select 1 from access.tokens newer where newer.hash = access.tokens.replaced_by and newer.replaced_by is not null)`,
            ),
          );
        const unused = new Date(at.getTime() - CLIENT_UNUSED_DAYS * DAY_MS);
        const inUse = tx
          .select({ id: grants.clientId })
          .from(grants)
          .where(isNotNull(grants.clientId));
        const removed = await tx
          .delete(clients)
          .where(
            and(
              lt(sql`coalesce(${clients.lastUsedAt}, ${clients.createdAt})`, unused),
              sql`${clients.clientId} not in ${inUse}`,
            ),
          )
          .returning({ id: clients.clientId });
        return { grants: gone.length, clients: removed.length };
      });
    },

    async authenticate(token: string): Promise<Principal | undefined> {
      const at = now();
      const [row] = await db
        .select({ token: tokens, grant: grants })
        .from(tokens)
        .innerJoin(grants, eq(grants.id, tokens.grantId))
        .where(and(eq(tokens.hash, hashToken(token)), inArray(tokens.kind, ['access', 'key'])));
      if (!row) return undefined;
      if (row.token.expiresAt !== null && row.token.expiresAt.getTime() <= at.getTime()) {
        return undefined;
      }
      if (stateOf(row.grant, at) !== 'active' || row.grant.resource !== options.resource) {
        return undefined;
      }
      const grant = grantOf(row.grant);
      if (!grant) {
        options.warn?.(`Grant "${row.grant.id}" is stored in a shape this api cannot read`);
        return undefined;
      }
      if (grant.unknownScopes.length)
        options.warn?.(
          `Grant "${grant.row.id}" has scopes this api does not know, left out: ${grant.unknownScopes.join(', ')}`,
        );
      return {
        grantId: grant.row.id,
        grantKind: grant.identity.kind,
        name: grant.row.name,
        username: grant.row.grantedBy,
        actor: grant.row.grantedAs,
        scopes: grant.scopes,
        expiresAt: grant.row.expiresAt,
      };
    },

    async touch(grantId: string, tool: string | null): Promise<boolean> {
      const at = now();
      const rows = await db
        .update(grants)
        .set({ lastAccessAt: at, ...(tool === null ? {} : { lastTool: tool }) })
        .where(
          and(
            eq(grants.id, grantId),
            or(
              isNull(grants.lastAccessAt),
              lt(grants.lastAccessAt, new Date(at.getTime() - TOUCH_EVERY_MS)),
            ),
          ),
        )
        .returning({ id: grants.id });
      return rows.length > 0;
    },
  };
  return store;
}
export type AccessStore = ReturnType<typeof accessStore>;
export type { ClientRow } from './access-schema';
