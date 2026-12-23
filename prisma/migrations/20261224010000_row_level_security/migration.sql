-- A second lock behind the app's own filter. With DATABASE_RLS=on the app runs each query as deltapro_app,
-- which only sees rows of the organization named in app.org_id. The owner (migrations, scheduled jobs) is unaffected.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'deltapro_app') THEN CREATE ROLE deltapro_app NOLOGIN; END IF;
END $$;
GRANT deltapro_app TO CURRENT_USER;
DO $$ BEGIN EXECUTE format('GRANT USAGE ON SCHEMA %I TO deltapro_app', current_schema()); END $$;

DO $$ DECLARE t text; BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = current_schema() AND tablename <> '_prisma_migrations' LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO deltapro_app', t);
  END LOOP;
  FOR t IN SELECT c.table_name FROM information_schema.columns c JOIN pg_tables p ON p.schemaname = c.table_schema AND p.tablename = c.table_name
           WHERE c.table_schema = current_schema() AND c.column_name = 'organizationId' LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant ON %I TO deltapro_app USING ("organizationId" = current_setting(''app.org_id'', true)) WITH CHECK ("organizationId" = current_setting(''app.org_id'', true))', t);
  END LOOP;
END $$;
