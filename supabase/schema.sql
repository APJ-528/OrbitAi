-- Run this entire file in Supabase → SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'New conversation',
  messages jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists conversations_user_updated_idx
  on public.conversations (user_id, updated_at desc);

alter table public.conversations enable row level security;

drop policy if exists "Users can read own conversations" on public.conversations;
create policy "Users can read own conversations"
  on public.conversations for select
  using (auth.uid() = user_id);

drop policy if exists "Users can create own conversations" on public.conversations;
create policy "Users can create own conversations"
  on public.conversations for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own conversations" on public.conversations;
create policy "Users can update own conversations"
  on public.conversations for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own conversations" on public.conversations;
create policy "Users can delete own conversations"
  on public.conversations for delete
  using (auth.uid() = user_id);

-- Create a private bucket for generated images.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('orbit-images', 'orbit-images', false, 10485760, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
set public = false, file_size_limit = 10485760,
    allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp'];

-- Storage objects are private; access is scoped to the authenticated user's folder.
drop policy if exists "Users can read own Orbit images" on storage.objects;
create policy "Users can read own Orbit images"
  on storage.objects for select to authenticated
  using (bucket_id = 'orbit-images' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Users can upload own Orbit images" on storage.objects;
create policy "Users can upload own Orbit images"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'orbit-images' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Users can delete own Orbit images" on storage.objects;
create policy "Users can delete own Orbit images"
  on storage.objects for delete to authenticated
  using (bucket_id = 'orbit-images' and (storage.foldername(name))[1] = auth.uid()::text);
