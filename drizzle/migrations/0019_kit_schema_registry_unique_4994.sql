CREATE UNIQUE INDEX IF NOT EXISTS schema_migrations_filename_unique_idx
  ON public.schema_migrations(filename);