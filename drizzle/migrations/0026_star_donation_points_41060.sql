ALTER TABLE public.telegram_star_donations ADD COLUMN IF NOT EXISTS points_eligible boolean NOT NULL DEFAULT false;
ALTER TABLE public.telegram_star_donations ADD COLUMN IF NOT EXISTS points_credited_user_id uuid;
ALTER TABLE public.telegram_star_donations ADD COLUMN IF NOT EXISTS points_credited_at timestamptz;
CREATE INDEX IF NOT EXISTS idx_star_donations_pending_points ON public.telegram_star_donations (chat_id) WHERE points_eligible AND points_credited_at IS NULL;

CREATE OR REPLACE FUNCTION public.credit_star_donation_points(p_chat_id bigint)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_user uuid; v_total integer;
BEGIN
  IF p_chat_id IS NULL THEN RETURN 0; END IF;
  SELECT id INTO v_user FROM app_users WHERE telegram_id = p_chat_id ORDER BY created_at LIMIT 1;
  IF v_user IS NULL THEN RETURN 0; END IF;
  WITH picked AS (
    SELECT id FROM telegram_star_donations
    WHERE chat_id = p_chat_id AND points_eligible AND points_credited_at IS NULL
    FOR UPDATE SKIP LOCKED
  ), upd AS (
    UPDATE telegram_star_donations d SET points_credited_at = now(), points_credited_user_id = v_user
    FROM picked WHERE d.id = picked.id RETURNING d.stars
  )
  SELECT COALESCE(SUM(stars),0)::int INTO v_total FROM upd;
  IF v_total > 0 THEN
    UPDATE app_users SET points_balance = points_balance + v_total, updated_at = now() WHERE id = v_user;
  END IF;
  RETURN v_total;
END $$;
REVOKE ALL ON FUNCTION public.credit_star_donation_points(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.credit_star_donation_points(bigint) TO service_role;

CREATE OR REPLACE FUNCTION public.trg_star_donation_credit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.points_eligible THEN PERFORM public.credit_star_donation_points(NEW.chat_id); END IF;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.trg_app_user_tg_link_credit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.telegram_id IS NOT NULL AND (TG_OP = 'INSERT' OR OLD.telegram_id IS DISTINCT FROM NEW.telegram_id) THEN
    PERFORM public.credit_star_donation_points(NEW.telegram_id);
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.trg_star_donation_credit() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_app_user_tg_link_credit() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS star_donation_credit_after_insert ON public.telegram_star_donations;
CREATE TRIGGER star_donation_credit_after_insert AFTER INSERT ON public.telegram_star_donations
  FOR EACH ROW EXECUTE FUNCTION public.trg_star_donation_credit();
DROP TRIGGER IF EXISTS app_user_tg_link_credit ON public.app_users;
CREATE TRIGGER app_user_tg_link_credit AFTER INSERT OR UPDATE OF telegram_id ON public.app_users
  FOR EACH ROW EXECUTE FUNCTION public.trg_app_user_tg_link_credit();