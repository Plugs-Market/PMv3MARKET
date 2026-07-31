CREATE TABLE public.ticket_participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  role text NOT NULL DEFAULT 'support',
  added_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ticket_id, user_id)
);

CREATE INDEX idx_ticket_participants_ticket_id ON public.ticket_participants(ticket_id);
CREATE INDEX idx_ticket_participants_user_id ON public.ticket_participants(user_id);

GRANT ALL ON public.ticket_participants TO service_role;

ALTER TABLE public.ticket_participants ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_ticket_participants" ON public.ticket_participants
  AS RESTRICTIVE TO anon, authenticated
  USING (false) WITH CHECK (false);