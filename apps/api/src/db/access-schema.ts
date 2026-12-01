import type { ClientRegistration, GrantKind, ScopeName } from '@my-home/shared/access';
import { bigint, index, jsonb, pgSchema, text, timestamp } from 'drizzle-orm/pg-core';

export const ACCESS_SCHEMA = 'access';
export const access = pgSchema(ACCESS_SCHEMA);

const timestamptz = (name: string) => timestamp(name, { withTimezone: true });

export const clients = access.table('clients', {
  clientId: text('client_id').primaryKey(),
  name: text('name').notNull(),
  uri: text('uri'),
  logoUri: text('logo_uri'),
  redirectUris: jsonb('redirect_uris').$type<string[]>().notNull(),
  registration: text('registration').$type<ClientRegistration>().notNull(),
  createdAt: timestamptz('created_at').notNull().defaultNow(),
  lastUsedAt: timestamptz('last_used_at'),
});
export type ClientRow = typeof clients.$inferSelect;

export const grants = access.table(
  'grants',
  {
    id: text('id').primaryKey(),
    kind: text('kind').$type<GrantKind>().notNull(),
    name: text('name').notNull(),
    clientId: text('client_id'),
    keyPrefix: text('key_prefix'),
    grantedBy: text('granted_by'),
    grantedAs: text('granted_as').$type<'owner' | 'agent'>().notNull(),
    scopes: jsonb('scopes').$type<ScopeName[]>().notNull(),
    resource: text('resource').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    expiresAt: timestamptz('expires_at'),
    lastAccessAt: timestamptz('last_access_at'),
    lastTool: text('last_tool'),
    revokedAt: timestamptz('revoked_at'),
    revokedBy: text('revoked_by'),
  },
  (t) => [index('grants_created_idx').on(t.createdAt.desc())],
);
export type GrantRow = typeof grants.$inferSelect;

export type TokenKind = 'access' | 'refresh' | 'key';

export const tokens = access.table(
  'tokens',
  {
    hash: text('hash').primaryKey(),
    grantId: text('grant_id')
      .notNull()
      .references(() => grants.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<TokenKind>().notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    expiresAt: timestamptz('expires_at'),
    replacedBy: text('replaced_by'),
  },
  (t) => [index('tokens_grant_idx').on(t.grantId)],
);
export type TokenRow = typeof tokens.$inferSelect;

export const pending = access.table(
  'pending',
  {
    id: text('id').primaryKey(),
    kind: text('kind').$type<'request' | 'code'>().notNull(),
    clientId: text('client_id').notNull(),
    redirectUri: text('redirect_uri').notNull(),
    codeChallenge: text('code_challenge').notNull(),
    scopes: jsonb('scopes').$type<ScopeName[]>().notNull(),
    state: text('state'),
    username: text('username'),
    grantId: text('grant_id'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    expiresAt: timestamptz('expires_at').notNull(),
    usedAt: timestamptz('used_at'),
  },
  (t) => [index('pending_expires_idx').on(t.expiresAt)],
);
export type PendingRow = typeof pending.$inferSelect;

export const events = access.table(
  'events',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    grantId: text('grant_id').notNull(),
    action: text('action').$type<'created' | 'revoked' | 'deleted'>().notNull(),
    kind: text('kind').$type<GrantKind>().notNull(),
    name: text('name').notNull(),
    by: text('by'),
    actor: text('actor').notNull(),
    at: timestamptz('at').notNull().defaultNow(),
  },
  (t) => [index('events_grant_idx').on(t.grantId)],
);
export type EventRow = typeof events.$inferSelect;
