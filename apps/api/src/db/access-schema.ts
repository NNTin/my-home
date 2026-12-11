import { Actor } from '@my-home/shared';
import { ClientRegistration, GrantKind, ScopeName } from '@my-home/shared/access';
import { bigint, index, pgSchema, text, timestamp } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { columnsOf } from './columns';

export const ACCESS_SCHEMA = 'access';
export const access = pgSchema(ACCESS_SCHEMA);

const timestamptz = (name: string) => timestamp(name, { withTimezone: true });

const Scopes = z.array(ScopeName);
const GrantedAs = z.enum(['owner', 'agent']);

const clientColumns = columnsOf('access.clients');

export const clients = access.table('clients', {
  clientId: text('client_id').primaryKey(),
  name: text('name').notNull(),
  uri: text('uri'),
  logoUri: text('logo_uri'),
  redirectUris: clientColumns.jsonbOf('redirect_uris', z.array(z.string())).notNull(),
  registration: clientColumns.textOf('registration', ClientRegistration).notNull(),
  createdAt: timestamptz('created_at').notNull().defaultNow(),
  lastUsedAt: timestamptz('last_used_at'),
});
export type ClientRow = typeof clients.$inferSelect;

const grantColumns = columnsOf('access.grants');

export const grants = access.table(
  'grants',
  {
    id: text('id').primaryKey(),
    kind: grantColumns.textOf('kind', GrantKind).notNull(),
    name: text('name').notNull(),
    clientId: text('client_id'),
    keyPrefix: text('key_prefix'),
    grantedBy: text('granted_by'),
    grantedAs: grantColumns.textOf('granted_as', GrantedAs).notNull(),
    scopes: grantColumns.jsonbOf('scopes', Scopes).notNull(),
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

export const TokenKind = z.enum(['access', 'refresh', 'key']);
export type TokenKind = z.infer<typeof TokenKind>;

const tokenColumns = columnsOf('access.tokens');

export const tokens = access.table(
  'tokens',
  {
    hash: text('hash').primaryKey(),
    grantId: text('grant_id')
      .notNull()
      .references(() => grants.id, { onDelete: 'cascade' }),
    kind: tokenColumns.textOf('kind', TokenKind).notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    expiresAt: timestamptz('expires_at'),
    replacedBy: text('replaced_by'),
  },
  (t) => [index('tokens_grant_idx').on(t.grantId)],
);
export type TokenRow = typeof tokens.$inferSelect;

const pendingColumns = columnsOf('access.pending');

export const pending = access.table(
  'pending',
  {
    id: text('id').primaryKey(),
    kind: pendingColumns.textOf('kind', z.enum(['request', 'code'])).notNull(),
    clientId: text('client_id').notNull(),
    redirectUri: text('redirect_uri').notNull(),
    codeChallenge: text('code_challenge').notNull(),
    scopes: pendingColumns.jsonbOf('scopes', Scopes).notNull(),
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

const eventColumns = columnsOf('access.events');

export const events = access.table(
  'events',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    grantId: text('grant_id').notNull(),
    action: eventColumns.textOf('action', z.enum(['created', 'revoked', 'deleted'])).notNull(),
    kind: eventColumns.textOf('kind', GrantKind).notNull(),
    name: text('name').notNull(),
    by: text('by'),
    actor: eventColumns.textOf('actor', Actor).notNull(),
    at: timestamptz('at').notNull().defaultNow(),
  },
  (t) => [index('events_grant_idx').on(t.grantId)],
);
export type EventRow = typeof events.$inferSelect;
