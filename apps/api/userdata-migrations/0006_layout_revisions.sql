CREATE TABLE userdata.layout_heads (
  home_id text PRIMARY KEY,
  revision text NOT NULL,
  model jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE userdata.layout_proposals (
  home_id text NOT NULL,
  id text NOT NULL,
  version integer NOT NULL,
  input jsonb NOT NULL,
  snapshot jsonb NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY (home_id, id, version)
);
