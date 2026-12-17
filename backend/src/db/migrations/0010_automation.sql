CREATE TABLE IF NOT EXISTS automation_records (
  workspace text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  collection text NOT NULL,
  key text NOT NULL,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace,collection,key)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS automation_jobs (
  id text PRIMARY KEY REFERENCES scheduled_waits(id) ON DELETE CASCADE,
  workspace text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  kind text NOT NULL,
  profile text NOT NULL,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  actor text,
  result jsonb,
  lease text,
  lease_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS automation_claim ON automation_jobs(workspace,profile,status,created_at);
