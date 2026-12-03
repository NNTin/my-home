-- Receipts of idempotent photo uploads (docs/android.md § Receipts). Expand-only: a new table that older builds
-- neither read nor write; nothing in media.photos changes. No foreign key: a receipt outlives its photo.
create table if not exists media.photo_ingests (
  principal_id text not null,
  key text not null,                         -- the capture's UUID, the upload's Idempotency-Key
  request_hash text not null,
  result jsonb,                              -- null only inside the transaction that claims the key
  created_at timestamp with time zone not null default now(),
  primary key (principal_id, key)
);
