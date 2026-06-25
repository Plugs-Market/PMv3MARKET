-- Table de stockage des tokens d'API tiers chiffrés en AES-GCM
CREATE TABLE public.api_credentials (
  provider TEXT PRIMARY KEY,
  token_encrypted TEXT NOT NULL,
  last_imported_from_env BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID
);

-- Aucun GRANT à anon/authenticated : table sensible accessible uniquement via service_role
GRANT ALL ON public.api_credentials TO service_role;

ALTER TABLE public.api_credentials ENABLE ROW LEVEL SECURITY;

-- Policy RESTRICTIVE : interdit toute lecture/écriture via PostgREST (anon, authenticated)
CREATE POLICY "deny_all_client_access"
  ON public.api_credentials
  AS RESTRICTIVE
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

-- Trigger updated_at
CREATE TRIGGER api_credentials_set_updated_at
  BEFORE UPDATE ON public.api_credentials
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();