-- =============================================================================
-- In-app feedback / support messages. Users can send and read their own;
-- administrators read and manage all of them through server routes (service
-- role). Additive and safe to run twice.
-- =============================================================================
create table if not exists public.support_messages (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles (id) on delete cascade,
  category     text not null default 'question' check (category in ('question', 'bug', 'idea', 'other')),
  body         text not null check (char_length(body) between 1 and 4000),
  page         text check (page is null or char_length(page) <= 200),
  user_agent   text check (user_agent is null or char_length(user_agent) <= 300),
  status       text not null default 'unread' check (status in ('unread', 'read', 'resolved')),
  created_at   timestamptz not null default now(),
  read_at      timestamptz,
  resolved_at  timestamptz
);
create index if not exists support_messages_status_created on public.support_messages (status, created_at desc);
create index if not exists support_messages_user on public.support_messages (user_id, created_at desc);
alter table public.support_messages enable row level security;
drop policy if exists "support messages: own read" on public.support_messages;
create policy "support messages: own read" on public.support_messages
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "support messages: own insert" on public.support_messages;
create policy "support messages: own insert" on public.support_messages
  for insert to authenticated with check (user_id = (select auth.uid()) and status = 'unread');
