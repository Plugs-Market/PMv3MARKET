
-- Conversations
CREATE TABLE public.ai_conversations (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  title TEXT NOT NULL DEFAULT 'Nouvelle conversation',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT ALL ON public.ai_conversations TO service_role;
ALTER TABLE public.ai_conversations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all ai_conversations" ON public.ai_conversations FOR ALL USING (false) WITH CHECK (false);

CREATE INDEX idx_ai_conv_user ON public.ai_conversations(user_id, updated_at DESC);

-- Messages
CREATE TABLE public.ai_messages (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  conversation_id UUID NOT NULL REFERENCES public.ai_conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user','assistant','system')),
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT ALL ON public.ai_messages TO service_role;
ALTER TABLE public.ai_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all ai_messages" ON public.ai_messages FOR ALL USING (false) WITH CHECK (false);

CREATE INDEX idx_ai_msg_conv ON public.ai_messages(conversation_id, created_at);

-- Rate limit log (1 row per AI call)
CREATE TABLE public.ai_rate_limit (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT ALL ON public.ai_rate_limit TO service_role;
ALTER TABLE public.ai_rate_limit ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny all ai_rate_limit" ON public.ai_rate_limit FOR ALL USING (false) WITH CHECK (false);

CREATE INDEX idx_ai_rl_user_time ON public.ai_rate_limit(user_id, created_at DESC);

-- Updated_at trigger on conversations
CREATE TRIGGER trg_ai_conv_updated
BEFORE UPDATE ON public.ai_conversations
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
