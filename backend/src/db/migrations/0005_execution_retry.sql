-- One accepted retry per source run, including simultaneous API requests.
ALTER TABLE executions ADD COLUMN IF NOT EXISTS retry_of text;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS executions_retry_of_idx ON executions (retry_of);
