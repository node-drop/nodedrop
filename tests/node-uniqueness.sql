BEGIN;
DO $$
DECLARE
  a text := (SELECT id FROM workspaces ORDER BY id LIMIT 1);
  b text := (SELECT id FROM workspaces ORDER BY id OFFSET 1 LIMIT 1);
  label text := 'check-' || gen_random_uuid()::text;
BEGIN
  IF a IS NULL OR b IS NULL THEN RAISE EXCEPTION 'Two synthetic workspaces required'; END IF;
  INSERT INTO nodes (name,display_name,description,workspace_id) VALUES
    (label,'A','check',a),(label,'B','check',b),(label,'Global','check',NULL);
  BEGIN
    INSERT INTO nodes (name,display_name,description,workspace_id) VALUES (label,'A2','check',a);
    RAISE EXCEPTION 'Duplicate in workspace accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO nodes (name,display_name,description,workspace_id) VALUES (label,'G2','check',NULL);
    RAISE EXCEPTION 'Duplicate global accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
END $$;
ROLLBACK;
