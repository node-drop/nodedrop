CREATE TABLE IF NOT EXISTS dispatch_receipts (
  key_hash text PRIMARY KEY,
  payload_hash text NOT NULL,
  execution_id text,
  accepted_status text,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS dispatch_expiry ON dispatch_receipts (created_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS failure_subscriptions (
  workspace_id text NOT NULL,
  user_id text NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  changed_at timestamptz NOT NULL DEFAULT now(),
  last_attempt timestamptz,
  last_success timestamptz,
  PRIMARY KEY(workspace_id,user_id)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS failure_scan ON executions (finished_at) WHERE status IN ('ERROR','TIMEOUT');
