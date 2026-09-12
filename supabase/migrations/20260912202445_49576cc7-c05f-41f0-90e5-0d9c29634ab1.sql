CREATE TABLE public.telegram_point_gifts (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  code text NOT NULL UNIQUE,
  chat_id bigint NOT NULL,
  message_id bigint,
  points integer NOT NULL,
  created_by_tg_id bigint,
  created_by_username text,
  status text NOT NULL DEFAULT 'open',
  claimed_by_user_id uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  claimed_by_username text,
  claimed_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.telegram_point_gifts TO service_role;

ALTER TABLE public.telegram_point_gifts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny all telegram_point_gifts" ON public.telegram_point_gifts AS RESTRICTIVE FOR ALL USING (false) WITH CHECK (false);

CREATE INDEX idx_tg_point_gifts_status ON public.telegram_point_gifts (status, expires_at);

CREATE OR REPLACE FUNCTION public.claim_telegram_point_gift(_code text, _user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  g public.telegram_point_gifts%ROWTYPE;
  u public.app_users%ROWTYPE;
  new_balance numeric;
BEGIN
  SELECT * INTO g FROM public.telegram_point_gifts WHERE code = _code FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'result', 'not_found');
  END IF;

  IF g.status = 'claimed' THEN
    RETURN jsonb_build_object('ok', false, 'result', 'already_claimed', 'points', g.points,
      'claimed_by_me', g.claimed_by_user_id = _user_id);
  END IF;

  IF g.expires_at < now() THEN
    UPDATE public.telegram_point_gifts SET status = 'expired' WHERE id = g.id;
    RETURN jsonb_build_object('ok', false, 'result', 'expired', 'points', g.points);
  END IF;

  SELECT * INTO u FROM public.app_users WHERE id = _user_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'result', 'not_found_user');
  END IF;

  new_balance := COALESCE(u.points_balance, 0) + g.points;

  UPDATE public.app_users SET points_balance = new_balance WHERE id = _user_id;

  UPDATE public.telegram_point_gifts
     SET status = 'claimed',
         claimed_by_user_id = _user_id,
         claimed_by_username = u.username,
         claimed_at = now()
   WHERE id = g.id;

  INSERT INTO public.balance_adjustments (user_id, admin_id, kind, delta, balance_after, reason)
  VALUES (_user_id, NULL, 'points', g.points, new_balance, 'Cadeau Telegram /gift_points');

  RETURN jsonb_build_object('ok', true, 'result', 'claimed', 'points', g.points,
    'balance', new_balance, 'username', u.username);
END;
$$;