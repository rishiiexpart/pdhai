create table if not exists public.student_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  exam_profile jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.student_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  exam_scope text not null,
  progress jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, exam_scope)
);

create table if not exists public.student_dpp_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  dpp_id text not null,
  title text not null default '',
  question_count integer not null default 0 check (question_count >= 0),
  created_at timestamptz not null default now(),
  unique (user_id, dpp_id)
);

create table if not exists public.student_test_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  exam_scope text not null,
  subject text not null default '',
  chapter text not null default '',
  score integer not null default 0 check (score >= 0),
  total integer not null default 0 check (total >= 0 and score <= total),
  attempted_at timestamptz not null,
  unique (user_id, exam_scope, attempted_at)
);

alter table public.student_profiles enable row level security;
alter table public.student_progress enable row level security;
alter table public.student_dpp_history enable row level security;
alter table public.student_test_attempts enable row level security;

drop policy if exists "Students read own profile" on public.student_profiles;
create policy "Students read own profile" on public.student_profiles for select to authenticated using (auth.uid() = user_id);
drop policy if exists "Students insert own profile" on public.student_profiles;
create policy "Students insert own profile" on public.student_profiles for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Students update own profile" on public.student_profiles;
create policy "Students update own profile" on public.student_profiles for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Students read own progress" on public.student_progress;
create policy "Students read own progress" on public.student_progress for select to authenticated using (auth.uid() = user_id);
drop policy if exists "Students insert own progress" on public.student_progress;
create policy "Students insert own progress" on public.student_progress for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Students update own progress" on public.student_progress;
create policy "Students update own progress" on public.student_progress for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Students read own DPP history" on public.student_dpp_history;
create policy "Students read own DPP history" on public.student_dpp_history for select to authenticated using (auth.uid() = user_id);
drop policy if exists "Students insert own DPP history" on public.student_dpp_history;
create policy "Students insert own DPP history" on public.student_dpp_history for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Students update own DPP history" on public.student_dpp_history;
create policy "Students update own DPP history" on public.student_dpp_history for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Students delete own DPP history" on public.student_dpp_history;
create policy "Students delete own DPP history" on public.student_dpp_history for delete to authenticated using (auth.uid() = user_id);

drop policy if exists "Students read own test attempts" on public.student_test_attempts;
create policy "Students read own test attempts" on public.student_test_attempts for select to authenticated using (auth.uid() = user_id);
drop policy if exists "Students insert own test attempts" on public.student_test_attempts;
create policy "Students insert own test attempts" on public.student_test_attempts for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Students update own test attempts" on public.student_test_attempts;
create policy "Students update own test attempts" on public.student_test_attempts for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

grant select, insert, update, delete on public.student_profiles to authenticated;
grant select, insert, update, delete on public.student_progress to authenticated;
grant select, insert, update, delete on public.student_dpp_history to authenticated;
grant select, insert, update, delete on public.student_test_attempts to authenticated;
