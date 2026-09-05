CREATE UNIQUE INDEX IF NOT EXISTS rocket_bot_bets_round_username_idx
  ON public.rocket_bot_bets (round_id, username);

CREATE INDEX IF NOT EXISTS rocket_bot_bets_unresolved_idx
  ON public.rocket_bot_bets (round_id) WHERE cashout_multiplier IS NULL;