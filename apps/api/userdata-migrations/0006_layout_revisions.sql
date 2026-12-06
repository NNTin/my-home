create table if not exists userdata.layout_heads (
  home_id text primary key,
  revision text not null,
  model jsonb not null
);
--> statement-breakpoint
create table if not exists userdata.layout_proposals (
  home_id text not null,
  id text not null,
  version integer not null,
  input jsonb not null,
  snapshot jsonb not null,
  created_at timestamp with time zone not null default now(),
  primary key (home_id, id, version)
);
