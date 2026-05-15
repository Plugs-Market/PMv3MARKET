-- Table de configuration dynamique du casino (singleton id=1)
CREATE TABLE IF NOT EXISTS public.casino_config (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  tokens_per_eur integer NOT NULL DEFAULT 250,
  min_convert_tokens integer NOT NULL DEFAULT 1250,
  daily_bonus_winnings integer NOT NULL DEFAULT 50,
  max_plays_per_day integer NOT NULL DEFAULT 10,
  payouts_3 jsonb NOT NULL DEFAULT '{"🍒":20,"🍋":30,"🍇":50,"🔔":250,"⭐":1000,"💎":10000,"7️⃣":50000}'::jsonb,
  payouts_2 jsonb NOT NULL DEFAULT '{"🍒":5,"🍋":8,"🍇":12,"🔔":20,"⭐":40,"💎":80,"7️⃣":150}'::jsonb,
  play_packs jsonb NOT NULL DEFAULT '{"pack_10":{"plays":10,"price_eur":5},"pack_50":{"plays":50,"price_eur":10},"pack_250":{"plays":250,"price_eur":20}}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.casino_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.casino_config ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_casino_config" ON public.casino_config
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);
