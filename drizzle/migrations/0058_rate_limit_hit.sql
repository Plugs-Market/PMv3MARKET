-- Kit 4.150.0 (audit de sécurité F7 / F10) : compteur anti-abus atomique.
-- Avant : lecture puis insertion sans verrou → deux requêtes simultanées créaient deux lignes pour
-- la même clé, puis chaque lecture (une seule ligne attendue) échouait et la limite ne jouait plus.
-- Un verrou par clé (pg_advisory_xact_lock) sérialise les appels ; les anciennes lignes en double
-- sont additionnées. Renvoie true quand la limite est atteinte (la tentative est alors refusée).
-- p_cost : poids de la tentative (1 par défaut ; ex. taille en Ko pour un quota d'envoi).
-- p_cost négatif : rend une part déjà comptée (ex. quota d'envoi réservé puis taille réelle plus petite).
CREATE OR REPLACE FUNCTION public.rate_limit_hit(p_key text, p_max integer, p_window_seconds integer, p_cost integer DEFAULT 1)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_start timestamptz := now() - make_interval(secs => GREATEST(p_window_seconds, 1));
  v_total integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('rate_limits:' || p_key));
  DELETE FROM public.rate_limits WHERE key = p_key AND window_start < v_start;
  IF p_cost < 0 THEN
    UPDATE public.rate_limits SET attempts = GREATEST(attempts + p_cost, 0)
     WHERE id = (SELECT id FROM public.rate_limits WHERE key = p_key ORDER BY window_start DESC LIMIT 1);
    RETURN false;
  END IF;
  SELECT COALESCE(SUM(attempts), 0) INTO v_total FROM public.rate_limits WHERE key = p_key;
  IF v_total + GREATEST(p_cost, 1) > p_max THEN
    RETURN true;
  END IF;
  UPDATE public.rate_limits SET attempts = attempts + GREATEST(p_cost, 1)
   WHERE id = (SELECT id FROM public.rate_limits WHERE key = p_key ORDER BY window_start LIMIT 1);
  IF NOT FOUND THEN
    INSERT INTO public.rate_limits (key, attempts, window_start) VALUES (p_key, GREATEST(p_cost, 1), now());
  END IF;
  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.rate_limit_hit(text, integer, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rate_limit_hit(text, integer, integer, integer) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rate_limit_hit(text, integer, integer, integer) TO service_role;
