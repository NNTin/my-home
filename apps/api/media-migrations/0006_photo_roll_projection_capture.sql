-- A photo's roll, the projection its overlay uses, and where the capture came from (docs/photos.md § Roll,
-- projection and provenance). Expand-only: an older api neither reads nor writes the new columns, and its rows
-- get the defaults: no roll, the symmetric projection, no provenance.
alter table media.photos add column if not exists pose_roll double precision not null default 0;
--> statement-breakpoint
alter table media.photos add column if not exists pose_projection_mode text not null default 'symmetric';
--> statement-breakpoint
alter table media.photos add column if not exists capture jsonb;
--> statement-breakpoint
-- Null in a pose change written by an older api: that change says nothing about roll or projection.
alter table media.photo_pose_changes add column if not exists roll_before double precision;
--> statement-breakpoint
alter table media.photo_pose_changes add column if not exists roll_after double precision;
--> statement-breakpoint
alter table media.photo_pose_changes add column if not exists projection_before text;
--> statement-breakpoint
alter table media.photo_pose_changes add column if not exists projection_after text;
