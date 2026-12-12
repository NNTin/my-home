alter table media.generated_images add column if not exists version integer not null default 1;
