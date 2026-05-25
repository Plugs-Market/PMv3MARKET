
create table public.group_message_reactions (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null,
  user_key text not null,
  encrypted_username text not null,
  emoji text not null,
  created_at timestamptz not null default now(),
  unique (message_id, user_key, emoji)
);

create index idx_gmr_message on public.group_message_reactions(message_id);

alter table public.group_message_reactions enable row level security;

create policy "deny_all_group_message_reactions"
on public.group_message_reactions
as restrictive
for all
to anon, authenticated
using (false)
with check (false);
