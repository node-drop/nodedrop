CREATE TABLE IF NOT EXISTS workspace_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id text NOT NULL,
  actor_id text NOT NULL,
  action text NOT NULL,
  resource_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS workspace_audit_recent ON workspace_audit (workspace_id, id DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS workspace_audit_expiry ON workspace_audit (created_at);
