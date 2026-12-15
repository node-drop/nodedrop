-- This step may be replayed after the old out-of-order journal. PostgreSQL
-- removes the column's backing constraint and index when dropping the column.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = current_schema() AND table_name = 'nodes' AND column_name = 'identifier') THEN
    -- Legacy core names were camelCase, while persisted workflow types and
    -- current built-ins use their kebab-case identifiers. Keep custom names.
    UPDATE nodes SET name = identifier
      WHERE (name IS NULL OR name = '' OR (is_core AND workspace_id IS NULL))
        AND identifier IS NOT NULL AND identifier <> '';
    ALTER TABLE nodes DROP COLUMN identifier;
  END IF;
  IF EXISTS (SELECT 1 FROM nodes WHERE name IS NULL OR name = '') THEN
    RAISE EXCEPTION 'A node has no name. Repair it before upgrading.';
  END IF;
  ALTER TABLE nodes ALTER COLUMN name SET NOT NULL;
END $$;
