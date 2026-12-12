alter table userdata.layout_proposals add column if not exists status text;
--> statement-breakpoint
alter table userdata.layout_proposals add column if not exists outcome jsonb;
