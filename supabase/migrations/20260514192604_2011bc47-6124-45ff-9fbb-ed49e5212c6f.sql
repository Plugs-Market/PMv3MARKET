
CREATE TABLE public.telegram_contact_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL,
  telegram_url text NOT NULL,
  category_ids uuid[] NOT NULL DEFAULT '{}',
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.telegram_contact_links ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read telegram_contact_links"
  ON public.telegram_contact_links FOR SELECT
  TO anon, authenticated
  USING (is_active = true);

CREATE POLICY "deny_write_telegram_contact_links"
  ON public.telegram_contact_links AS RESTRICTIVE FOR INSERT
  TO anon, authenticated
  WITH CHECK (false);

CREATE POLICY "deny_update_telegram_contact_links"
  ON public.telegram_contact_links AS RESTRICTIVE FOR UPDATE
  TO anon, authenticated
  USING (false) WITH CHECK (false);

CREATE POLICY "deny_delete_telegram_contact_links"
  ON public.telegram_contact_links AS RESTRICTIVE FOR DELETE
  TO anon, authenticated
  USING (false);

CREATE TRIGGER trg_telegram_contact_links_updated
BEFORE UPDATE ON public.telegram_contact_links
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
