-- Keep this migration safe for installations that ran the standalone scripts.
CREATE TABLE IF NOT EXISTS node_packages (
  id TEXT PRIMARY KEY DEFAULT cuid(),
  name TEXT NOT NULL,
  version TEXT NOT NULL,
  package_path TEXT NOT NULL,
  display_name TEXT,
  description TEXT,
  author TEXT,
  install_count INTEGER DEFAULT 0,
  first_installed_at TIMESTAMP DEFAULT NOW(),
  last_installed_at TIMESTAMP DEFAULT NOW(),
  package_json JSON,
  checksum TEXT,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),

  -- Unique constraint: same name + version can only exist once
  CONSTRAINT node_packages_name_version_unique UNIQUE (name, version)
);

-- Create indexes for node_packages
CREATE INDEX IF NOT EXISTS node_packages_name_idx ON node_packages(name);
CREATE INDEX IF NOT EXISTS node_packages_package_path_idx ON node_packages(package_path);
CREATE INDEX IF NOT EXISTS node_packages_install_count_idx ON node_packages(install_count);

-- Step 2: Add new columns to nodes table
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS package_version TEXT DEFAULT '1.0.0';
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS package_id TEXT REFERENCES node_packages(id);

-- Step 3: Drop old unique constraint on name (if exists)
ALTER TABLE nodes DROP CONSTRAINT IF EXISTS nodes_name_unique;
ALTER TABLE nodes DROP CONSTRAINT IF EXISTS nodes_name_key;
DROP INDEX IF EXISTS nodes_name_unique;
--> statement-breakpoint
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS style json;
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS category text;
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS embedding vector(384);
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = current_schema() AND table_name = 'nodes' AND column_name = 'node_category') THEN
    UPDATE nodes SET category = node_category WHERE category IS NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM nodes GROUP BY name, workspace_id HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Duplicate node names within a workspace or the global registry. Reconcile them before upgrading.';
  END IF;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS nodes_name_workspace_unique ON nodes (name, workspace_id);
CREATE UNIQUE INDEX IF NOT EXISTS nodes_global_name_unique ON nodes (name) WHERE workspace_id IS NULL;
CREATE INDEX IF NOT EXISTS nodes_embedding_idx ON nodes USING hnsw (embedding vector_cosine_ops);
CREATE INDEX IF NOT EXISTS nodes_package_id_idx ON nodes(package_id);
CREATE INDEX IF NOT EXISTS nodes_workspace_id_idx ON nodes(workspace_id);
CREATE INDEX IF NOT EXISTS nodes_is_core_idx ON nodes(is_core);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_ai_settings" (
  "id" text PRIMARY KEY DEFAULT cuid(),
  "user_id" text NOT NULL UNIQUE,
  "provider" text DEFAULT 'openai' NOT NULL,
  "model" text DEFAULT 'gpt-4o' NOT NULL,
  "credential_id" text,
  "updated_at" timestamp DEFAULT now(),
  "created_at" timestamp DEFAULT now(),
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE cascade,
  FOREIGN KEY ("credential_id") REFERENCES "credentials"("id") ON DELETE set null
);
