-- Money Tracking — Supabase setup
-- Paste this whole file into Supabase Dashboard > SQL Editor > New query > Run.

create table if not exists public.money_data (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.money_data enable row level security;

-- Only signed-in users may touch the table; RLS below limits them to own row.
revoke all on table public.money_data from anon;
grant select, insert, update, delete on table public.money_data to authenticated;

drop policy if exists "money_data_select_own" on public.money_data;
drop policy if exists "money_data_insert_own" on public.money_data;
drop policy if exists "money_data_update_own" on public.money_data;
drop policy if exists "money_data_delete_own" on public.money_data;

create policy "money_data_select_own"
  on public.money_data
  for select
  to authenticated
  using (id = auth.uid()::text);

create policy "money_data_insert_own"
  on public.money_data
  for insert
  to authenticated
  with check (id = auth.uid()::text);

create policy "money_data_update_own"
  on public.money_data
  for update
  to authenticated
  using (id = auth.uid()::text)
  with check (id = auth.uid()::text);

create policy "money_data_delete_own"
  on public.money_data
  for delete
  to authenticated
  using (id = auth.uid()::text);

create index if not exists money_data_updated_at_idx
  on public.money_data (updated_at desc);

-- Optional but recommended: live update on the other device without refresh.
-- Safe to run again; ignores "already in publication" state.
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'money_data'
  ) then
    alter publication supabase_realtime add table public.money_data;
  end if;
exception
  when undefined_object then
    -- Realtime publication is not present in this project; app still syncs
    -- on sign-in, page load and save.
    null;
end $$;
