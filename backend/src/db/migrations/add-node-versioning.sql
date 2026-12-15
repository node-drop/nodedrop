-- Migration: Add Node Versioning and Package Management
-- This migration adds support for version-aware shared node storage
-- Allows multiple workspaces to install the same node with different versions

BEGIN;

-- Step 1: Create node_packages table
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

-- Step 4: Create composite unique constraint
-- This allows same node name in different workspaces
CREATE UNIQUE INDEX IF NOT EXISTS nodes_name_workspace_unique 
  ON nodes (name, workspace_id);

-- Step 5: Create index on package_id
CREATE INDEX IF NOT EXISTS nodes_package_id_idx ON nodes(package_id);

-- Step 6: Add comments for documentation
COMMENT ON TABLE node_packages IS 'Physical node packages on disk. Each version stored separately and shared across workspaces.';
COMMENT ON COLUMN node_packages.install_count IS 'Number of workspaces using this package version';
COMMENT ON COLUMN nodes.package_version IS 'Semantic version of the installed package (e.g., 1.2.0)';
COMMENT ON COLUMN nodes.package_id IS 'Reference to physical package in node_packages table';
COMMENT ON INDEX nodes_name_workspace_unique IS 'Allows same node name in different workspaces for multi-tenancy';

COMMIT;
