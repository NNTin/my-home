create table if not exists access.clients (
  client_id text primary key,
  name text not null,
  uri text,
  logo_uri text,
  redirect_uris jsonb not null,
  registration text not null,
  created_at timestamp with time zone not null default now(),
  last_used_at timestamp with time zone
);
--> statement-breakpoint
create table if not exists access.grants (
  id text primary key,
  kind text not null,
  name text not null,
  client_id text,
  key_prefix text,
  granted_by text,
  granted_as text not null,
  scopes jsonb not null,
  resource text not null,
  created_at timestamp with time zone not null default now(),
  expires_at timestamp with time zone,
  last_access_at timestamp with time zone,
  last_tool text,
  revoked_at timestamp with time zone,
  revoked_by text
);
--> statement-breakpoint
create index if not exists grants_created_idx on access.grants (created_at desc);
--> statement-breakpoint
create table if not exists access.tokens (
  hash text primary key,
  grant_id text not null references access.grants (id) on delete cascade,
  kind text not null,
  created_at timestamp with time zone not null default now(),
  expires_at timestamp with time zone,
  replaced_by text
);
--> statement-breakpoint
create index if not exists tokens_grant_idx on access.tokens (grant_id);
--> statement-breakpoint
create table if not exists access.pending (
  id text primary key,
  kind text not null,
  client_id text not null,
  redirect_uri text not null,
  code_challenge text not null,
  scopes jsonb not null,
  state text,
  username text,
  grant_id text,
  created_at timestamp with time zone not null default now(),
  expires_at timestamp with time zone not null,
  used_at timestamp with time zone
);
--> statement-breakpoint
create index if not exists pending_expires_idx on access.pending (expires_at);
--> statement-breakpoint
create table if not exists access.events (
  id bigint generated always as identity primary key,
  grant_id text not null,
  action text not null,
  kind text not null,
  name text not null,
  by text,
  actor text not null,
  at timestamp with time zone not null default now()
);
--> statement-breakpoint
create index if not exists events_grant_idx on access.events (grant_id);
