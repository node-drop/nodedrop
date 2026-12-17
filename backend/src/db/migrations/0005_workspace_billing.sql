CREATE TABLE IF NOT EXISTS "workspace_billing" (
  "workspace_id" text PRIMARY KEY REFERENCES "workspaces"("id") ON DELETE RESTRICT,
  "customer_id" text NOT NULL UNIQUE,
  "subscription_id" text UNIQUE,
  "status" text,
  "interval" text,
  "period_end" timestamp,
  "cancel_at" timestamp,
  "checkout_id" text,
  "updated_at" timestamp NOT NULL DEFAULT now()
);
