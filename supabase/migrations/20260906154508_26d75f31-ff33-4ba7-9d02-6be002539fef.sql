-- ============ LOTERIES ============

CREATE TABLE IF NOT EXISTS public.lottery_giveaways (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text,
  image_url text,
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz NOT NULL,
  ticket_cost_points integer NOT NULL DEFAULT 1,
  is_active boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'open',
  drawn_at timestamptz,
  draw_seed text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.lottery_giveaways TO service_role;
ALTER TABLE public.lottery_giveaways ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "No client access to lottery_giveaways" ON public.lottery_giveaways;
CREATE POLICY "No client access to lottery_giveaways" ON public.lottery_giveaways
  AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE TABLE IF NOT EXISTS public.lottery_prizes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  giveaway_id uuid NOT NULL REFERENCES public.lottery_giveaways(id) ON DELETE CASCADE,
  product_id uuid NOT NULL,
  variant_id uuid,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lottery_prizes_giveaway ON public.lottery_prizes(giveaway_id);

GRANT ALL ON public.lottery_prizes TO service_role;
ALTER TABLE public.lottery_prizes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "No client access to lottery_prizes" ON public.lottery_prizes;
CREATE POLICY "No client access to lottery_prizes" ON public.lottery_prizes
  AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE TABLE IF NOT EXISTS public.lottery_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  giveaway_id uuid NOT NULL REFERENCES public.lottery_giveaways(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  tickets integer NOT NULL,
  points_spent integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lottery_tickets_giveaway ON public.lottery_tickets(giveaway_id);
CREATE INDEX IF NOT EXISTS idx_lottery_tickets_user ON public.lottery_tickets(user_id);

GRANT ALL ON public.lottery_tickets TO service_role;
ALTER TABLE public.lottery_tickets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "No client access to lottery_tickets" ON public.lottery_tickets;
CREATE POLICY "No client access to lottery_tickets" ON public.lottery_tickets
  AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

CREATE TABLE IF NOT EXISTS public.lottery_winners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  giveaway_id uuid NOT NULL REFERENCES public.lottery_giveaways(id) ON DELETE CASCADE,
  prize_id uuid NOT NULL REFERENCES public.lottery_prizes(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  tickets_held integer NOT NULL DEFAULT 0,
  redemption_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_lottery_winners_prize ON public.lottery_winners(prize_id);
CREATE INDEX IF NOT EXISTS idx_lottery_winners_user ON public.lottery_winners(user_id);

GRANT ALL ON public.lottery_winners TO service_role;
ALTER TABLE public.lottery_winners ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "No client access to lottery_winners" ON public.lottery_winners;
CREATE POLICY "No client access to lottery_winners" ON public.lottery_winners
  AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

DROP TRIGGER IF EXISTS trg_lottery_giveaways_updated_at ON public.lottery_giveaways;
CREATE TRIGGER trg_lottery_giveaways_updated_at
BEFORE UPDATE ON public.lottery_giveaways
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS trg_lottery_prizes_updated_at ON public.lottery_prizes;
CREATE TRIGGER trg_lottery_prizes_updated_at
BEFORE UPDATE ON public.lottery_prizes
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Lien entre un lot gagné et le cadeau à récupérer
ALTER TABLE public.gift_redemptions
  ADD COLUMN IF NOT EXISTS lottery_prize_id uuid;
CREATE UNIQUE INDEX IF NOT EXISTS idx_gift_redemptions_lottery_prize
  ON public.gift_redemptions(lottery_prize_id) WHERE lottery_prize_id IS NOT NULL;

-- Achat de tickets atomique
CREATE OR REPLACE FUNCTION public.lottery_buy_tickets(p_user uuid, p_giveaway uuid, p_tickets integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_g record;
  v_cost integer;
  v_balance integer;
BEGIN
  IF p_tickets IS NULL OR p_tickets < 1 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_tickets');
  END IF;

  SELECT * INTO v_g FROM public.lottery_giveaways WHERE id = p_giveaway FOR UPDATE;
  IF v_g IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found');
  END IF;
  IF NOT v_g.is_active OR v_g.status <> 'open' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'closed');
  END IF;
  IF now() < v_g.starts_at THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_started');
  END IF;
  IF now() >= v_g.ends_at THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ended');
  END IF;

  v_cost := GREATEST(v_g.ticket_cost_points, 1) * p_tickets;

  SELECT COALESCE(points_balance, 0) INTO v_balance
    FROM public.app_users WHERE id = p_user FOR UPDATE;
  IF v_balance IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'user_not_found');
  END IF;
  IF v_balance < v_cost THEN
    RETURN jsonb_build_object('ok', false, 'error', 'insufficient_points', 'balance', v_balance, 'cost', v_cost);
  END IF;

  UPDATE public.app_users SET points_balance = v_balance - v_cost WHERE id = p_user;

  INSERT INTO public.lottery_tickets (giveaway_id, user_id, tickets, points_spent)
  VALUES (p_giveaway, p_user, p_tickets, v_cost);

  RETURN jsonb_build_object('ok', true, 'tickets', p_tickets, 'points_spent', v_cost, 'balance', v_balance - v_cost);
END;
$function$;

REVOKE ALL ON FUNCTION public.lottery_buy_tickets(uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lottery_buy_tickets(uuid, uuid, integer) TO service_role;

-- Verrou du tirage : passe le concours en 'drawing' une seule fois
CREATE OR REPLACE FUNCTION public.lottery_lock_draw(p_giveaway uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_rows integer;
BEGIN
  UPDATE public.lottery_giveaways
     SET status = 'drawing'
   WHERE id = p_giveaway AND status = 'open';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows > 0;
END;
$function$;

REVOKE ALL ON FUNCTION public.lottery_lock_draw(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lottery_lock_draw(uuid) TO service_role;