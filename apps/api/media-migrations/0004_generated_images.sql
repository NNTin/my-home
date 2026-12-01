-- AI-generated images made from photos (docs/photos.md § Generated images). Expand-only: new tables that older
-- builds neither read nor write; nothing in media.photos changes. Sources are soft references.
create table if not exists media.generated_images (
  id text primary key,                      -- ai-<uuid>
  home_id text not null,
  kind text not null,                       -- geometry | perspective | cleanup | texture | model-render
  status text not null default 'pending',   -- pending | approved | rejected
  generator text not null,                  -- codex | my-home
  prompt text not null default '',
  template text,                            -- e.g. cleanup@1
  model text,
  generator_version text,
  params jsonb not null default '{}'::jsonb,
  actor text not null,                      -- owner | agent
  actor_name text,
  note text not null default '',
  tags jsonb not null default '[]'::jsonb,
  supersedes_id text,                       -- the image this one retries
  content_type text not null,
  width integer not null,
  height integer not null,
  byte_size integer not null,
  thumbnail_content_type text not null,
  thumbnail_width integer not null,
  thumbnail_height integer not null,
  thumbnail_byte_size integer not null,
  sha256 text not null,
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now(),
  deleted_at timestamp with time zone
);
--> statement-breakpoint
create index if not exists generated_images_home_created_idx on media.generated_images (home_id, created_at);
--> statement-breakpoint
create table if not exists media.generated_image_blobs (
  generated_image_id text primary key references media.generated_images (id) on delete cascade,
  data bytea not null
);
--> statement-breakpoint
create table if not exists media.generated_image_thumbnails (
  generated_image_id text primary key references media.generated_images (id) on delete cascade,
  data bytea not null
);
--> statement-breakpoint
create table if not exists media.generated_image_sources (
  generated_image_id text not null references media.generated_images (id) on delete cascade,
  ordinal integer not null,
  source_kind text not null,                -- photo | generated
  source_id text not null,                  -- soft reference
  role text not null,                       -- base | reference | geometry | mask
  primary key (generated_image_id, ordinal)
);
--> statement-breakpoint
create index if not exists generated_image_sources_source_idx on media.generated_image_sources (source_kind, source_id);
--> statement-breakpoint
create table if not exists media.generated_image_subjects (
  generated_image_id text not null references media.generated_images (id) on delete cascade,
  subject_kind text not null,
  subject_id text not null,
  created_at timestamp with time zone not null default now(),
  primary key (generated_image_id, subject_kind, subject_id)
);
--> statement-breakpoint
create index if not exists generated_image_subjects_subject_idx on media.generated_image_subjects (subject_kind, subject_id);
--> statement-breakpoint
create table if not exists media.image_generation_limit (
  provider text primary key,                -- codex
  blocked_until timestamp with time zone not null,
  estimated boolean not null default false,
  message text not null default '',
  recorded_by text not null,
  recorded_at timestamp with time zone not null default now()
);
--> statement-breakpoint
create table if not exists media.image_generation_attempts (
  id text primary key,                      -- uuid
  provider text not null,
  skill text not null,                      -- geometry | perspectives | cleanup | texture
  outcome text not null,                    -- ok | rate_limited | refused | error | rejected-by-check
  generated_image_id text,                  -- soft reference
  actor text not null,
  at timestamp with time zone not null default now()
);
--> statement-breakpoint
create index if not exists image_generation_attempts_at_idx on media.image_generation_attempts (provider, at);
