-- ============================================================
-- English Daily — database schema, policies and triggers
-- Paste this whole file into Supabase → SQL Editor → Run.
-- Safe to run more than once.
-- ============================================================

create extension if not exists pgcrypto;

-- ---------- tables ----------

create table if not exists public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  email        text,
  display_name text,
  role         text not null default 'student' check (role in ('student','admin')),
  start_date   date not null default current_date,
  day_number   int  not null default 1,
  last_active  timestamptz not null default now(),
  created_at   timestamptz not null default now()
);

create table if not exists public.progress (
  user_id    uuid not null references auth.users(id) on delete cascade,
  day        int  not null,
  item_key   text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, day, item_key)
);

create table if not exists public.quiz_attempts (
  id       uuid primary key default gen_random_uuid(),
  user_id  uuid not null references auth.users(id) on delete cascade,
  day      int  not null,
  score    int  not null,
  total    int  not null,
  taken_at timestamptz not null default now()
);

create table if not exists public.review_items (
  user_id    uuid not null references auth.users(id) on delete cascade,
  item_key   text not null,
  word       text not null,
  ar         text,
  syn        text,
  ant        text,
  ex         text,
  kind       text,
  created_at timestamptz not null default now(),
  primary key (user_id, item_key)
);

create index if not exists quiz_attempts_user_day on public.quiz_attempts (user_id, day desc);
create index if not exists progress_user_day on public.progress (user_id, day);
create index if not exists profiles_role on public.profiles (role);

-- ---------- helpers ----------

-- Is the caller an admin? SECURITY DEFINER so it can read profiles without RLS recursion.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin'
  );
$$;

-- A profile row for every new account. Always starts as a student.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name, role)
  values (
    new.id,
    new.email,
    coalesce(nullif(new.raw_user_meta_data->>'display_name',''), split_part(coalesce(new.email,''), '@', 1)),
    'student'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Role guard.
--   * Requests coming through the API always carry auth.uid(); those callers can
--     never set or change a role unless they are already an admin.
--   * Owner-side sessions (SQL editor, service role) have no auth.uid(), so the
--     person who owns the project can promote an account with plain SQL.
create or replace function public.guard_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if tg_op = 'INSERT' then
      new.role := 'student';
    else
      new.role := old.role;
    end if;
  end if;

  if tg_op = 'UPDATE' and new.id is distinct from old.id then
    new.id := old.id;
  end if;

  return new;
end;
$$;

drop trigger if exists profiles_role_guard on public.profiles;
create trigger profiles_role_guard
  before insert or update on public.profiles
  for each row execute function public.guard_profile_role();

-- ---------- row level security ----------

alter table public.profiles      enable row level security;
alter table public.progress      enable row level security;
alter table public.quiz_attempts enable row level security;
alter table public.review_items  enable row level security;

-- profiles: read your own row, admins read every row
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.is_admin());

-- a user may only create their own row, only as a student, only starting today
drop policy if exists profiles_insert on public.profiles;
create policy profiles_insert on public.profiles
  for insert to authenticated
  with check (
    id = auth.uid()
    and role = 'student'
    and start_date = current_date
  );

-- a user may only edit their own row (the role guard above keeps role fixed)
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- progress: own rows only; admins read all
drop policy if exists progress_select on public.progress;
create policy progress_select on public.progress
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists progress_insert on public.progress;
create policy progress_insert on public.progress
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists progress_update on public.progress;
create policy progress_update on public.progress
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists progress_delete on public.progress;
create policy progress_delete on public.progress
  for delete to authenticated
  using (user_id = auth.uid());

-- quiz attempts: own rows only; admins read all
drop policy if exists quiz_select on public.quiz_attempts;
create policy quiz_select on public.quiz_attempts
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists quiz_insert on public.quiz_attempts;
create policy quiz_insert on public.quiz_attempts
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists quiz_delete on public.quiz_attempts;
create policy quiz_delete on public.quiz_attempts
  for delete to authenticated
  using (user_id = auth.uid());

-- review list: own rows only; admins read all
drop policy if exists review_select on public.review_items;
create policy review_select on public.review_items
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists review_insert on public.review_items;
create policy review_insert on public.review_items
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists review_update on public.review_items;
create policy review_update on public.review_items
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists review_delete on public.review_items;
create policy review_delete on public.review_items
  for delete to authenticated
  using (user_id = auth.uid());

-- ---------- privileges ----------

grant usage on schema public to anon, authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.progress to authenticated;
grant select, insert, delete on public.quiz_attempts to authenticated;
grant select, insert, update, delete on public.review_items to authenticated;
grant execute on function public.is_admin() to authenticated;

-- ============================================================
-- Make an account the admin.
-- Run this AFTER that account exists (sign up in the app first).
-- Replace the email, then run this on its own:
--
--   update public.profiles set role = 'admin' where email = 'you@example.com';
--
-- It should answer "1 row". Check who is admin:
--
--   select email, role, start_date, last_active from public.profiles order by created_at;
-- ============================================================

-- ============================================================
-- Additions for the lesson-based platform (v2).
-- Run this block too; it is safe to run more than once.
-- ============================================================

create table if not exists public.submissions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  lesson     int  not null,
  kind       text not null check (kind in ('writing','speaking')),
  body       text,
  amount     int  default 0,
  audio      text,
  created_at timestamptz not null default now()
);

create index if not exists submissions_user on public.submissions (user_id, created_at desc);

alter table public.submissions enable row level security;

drop policy if exists submissions_select on public.submissions;
create policy submissions_select on public.submissions
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists submissions_insert on public.submissions;
create policy submissions_insert on public.submissions
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists submissions_delete on public.submissions;
create policy submissions_delete on public.submissions
  for delete to authenticated
  using (user_id = auth.uid());

grant select, insert, delete on public.submissions to authenticated;

-- ---------- round 3: leaderboard, feedback, exams ----------
alter table public.profiles add column if not exists xp int not null default 0;

create table if not exists public.feedback (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  kind       text not null check (kind in ('suggestion','problem')),
  body       text not null,
  created_at timestamptz not null default now()
);
create index if not exists feedback_created on public.feedback (created_at desc);
alter table public.feedback enable row level security;
drop policy if exists feedback_insert on public.feedback;
create policy feedback_insert on public.feedback
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists feedback_select on public.feedback;
create policy feedback_select on public.feedback
  for select to authenticated using (public.is_admin());
grant select, insert on public.feedback to authenticated;

create table if not exists public.exam_attempts (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  exam       text not null,
  score      int not null default 0,
  total      int not null default 0,
  passed     boolean not null default false,
  taken_at   timestamptz not null default now()
);
alter table public.exam_attempts enable row level security;
drop policy if exists exam_select on public.exam_attempts;
create policy exam_select on public.exam_attempts
  for select to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists exam_insert on public.exam_attempts;
create policy exam_insert on public.exam_attempts
  for insert to authenticated with check (user_id = auth.uid());
grant select, insert on public.exam_attempts to authenticated;

-- leaderboard: names and XP only, never email
create or replace function public.leaderboard()
returns table (display_name text, xp int)
language sql
security definer
set search_path = public
as $$
  select coalesce(nullif(p.display_name,''), 'Student') as display_name, coalesce(p.xp,0) as xp
  from public.profiles p
  order by coalesce(p.xp,0) desc
  limit 50;
$$;
grant execute on function public.leaderboard() to authenticated;

-- ============================================================
-- v3: progress restore across devices + speaking audio in Storage
-- (applied to the live project on 19 Dec 2026)
-- ============================================================

-- the whole client state per user, restored before the first render
alter table public.profiles add column if not exists state jsonb;

-- path of the recording object, instead of the audio itself in a text column
alter table public.submissions add column if not exists audio_path text;

-- private bucket: one object per speaking take, under <user id>/
insert into storage.buckets (id, name, public) values ('recordings','recordings', false)
on conflict (id) do nothing;

drop policy if exists "rec read own or admin" on storage.objects;
create policy "rec read own or admin" on storage.objects for select to authenticated
  using (bucket_id = 'recordings' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

drop policy if exists "rec insert own" on storage.objects;
create policy "rec insert own" on storage.objects for insert to authenticated
  with check (bucket_id = 'recordings' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "rec delete own" on storage.objects;
create policy "rec delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'recordings' and (storage.foldername(name))[1] = auth.uid()::text);
