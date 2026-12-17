-- Better Auth maps accessTokenExpiresAt to the existing accounts.expires_at.
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS refresh_token_expires_at timestamp;
--> statement-breakpoint
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS scope text;
--> statement-breakpoint
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS impersonated_by text;
