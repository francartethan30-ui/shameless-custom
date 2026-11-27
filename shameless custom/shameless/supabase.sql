-- SHAMELESS : à coller une fois dans Supabase > SQL Editor > Run

create table if not exists public.libraries (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.libraries enable row level security;
drop policy if exists "own library" on public.libraries;
create policy "own library" on public.libraries for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create table if not exists public.shares (
  token text primary key,
  owner uuid not null references auth.users(id) on delete cascade,
  data jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.shares enable row level security;
drop policy if exists "own shares" on public.shares;
create policy "own shares" on public.shares for all to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());

create or replace function public.get_share(t text) returns jsonb
  language sql security definer set search_path = public stable
  as $$ select data from public.shares where token = t $$;
grant execute on function public.get_share(text) to anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit)
values ('music', 'music', true, 52428800)
on conflict (id) do update set public = true, file_size_limit = 52428800;

drop policy if exists "upload own folder" on storage.objects;
create policy "upload own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'music' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "delete own files" on storage.objects;
create policy "delete own files" on storage.objects for delete to authenticated
  using (bucket_id = 'music' and (storage.foldername(name))[1] = auth.uid()::text);
