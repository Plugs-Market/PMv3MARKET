
CREATE TABLE public.points_rewards_config (
  rule_key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  points INTEGER NOT NULL DEFAULT 0,
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT ON public.points_rewards_config TO anon, authenticated;
GRANT ALL ON public.points_rewards_config TO service_role;
ALTER TABLE public.points_rewards_config ENABLE ROW LEVEL SECURITY;
CREATE POLICY "config readable by all" ON public.points_rewards_config FOR SELECT USING (true);

CREATE TRIGGER points_rewards_config_updated_at
BEFORE UPDATE ON public.points_rewards_config
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.points_rewards_pending (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE,
  rule_key TEXT NOT NULL,
  points INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  claimed_at TIMESTAMPTZ,
  UNIQUE (user_id, rule_key)
);

GRANT ALL ON public.points_rewards_pending TO service_role;
ALTER TABLE public.points_rewards_pending ENABLE ROW LEVEL SECURITY;

CREATE INDEX idx_points_rewards_pending_user ON public.points_rewards_pending(user_id) WHERE claimed_at IS NULL;

-- Default rule: signup
INSERT INTO public.points_rewards_config (rule_key, label, points, enabled)
VALUES ('signup', 'Nouvelle inscription', 100, true)
ON CONFLICT (rule_key) DO NOTHING;

-- Retroactive: grant signup reward to existing users
INSERT INTO public.points_rewards_pending (user_id, rule_key, points)
SELECT u.id, 'signup', 100
FROM public.app_users u
ON CONFLICT (user_id, rule_key) DO NOTHING;
