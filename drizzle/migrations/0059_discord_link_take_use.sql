-- Kit 4.150.0 (audit de sécurité F6) : une utilisation d'un lien de vérification Discord est
-- réservée en une seule requête (date d'expiration et nombre maximal compris), sans lecture puis
-- écriture séparées. Renvoie false quand le lien est désactivé, expiré ou épuisé.
CREATE OR REPLACE FUNCTION public.discord_link_take_use(p_link_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.discord_verification_links
     SET uses_count = uses_count + 1,
         last_used_at = now()
   WHERE id = p_link_id
     AND is_active = true
     AND (expires_at IS NULL OR expires_at > now())
     AND (max_uses IS NULL OR uses_count < max_uses);
  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION public.discord_link_release_use(p_link_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.discord_verification_links SET uses_count = GREATEST(uses_count - 1, 0) WHERE id = p_link_id;
$$;

REVOKE ALL ON FUNCTION public.discord_link_take_use(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.discord_link_take_use(uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.discord_link_take_use(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.discord_link_release_use(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.discord_link_release_use(uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.discord_link_release_use(uuid) TO service_role;
