-- Bolt Yards GST Reconciliation: accounts and plans.
-- Run once in Supabase → SQL Editor. Safe to re-run.

create table if not exists public.profiles (
  user_id                  uuid primary key references auth.users (id) on delete cascade,
  email                    text,
  trial_ends_at            timestamptz not null default (now() + interval '14 days'),
  plan                     text,          -- 'monthly' | 'yearly'
  plan_status              text,          -- Razorpay subscription status: created, authenticated, active, pending, halted, cancelled, completed, paused
  current_period_end       timestamptz,   -- paid access runs until here
  razorpay_subscription_id text unique,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);

-- Users may read their own row; only the server (service role) writes.
alter table public.profiles enable row level security;
drop policy if exists "read own profile" on public.profiles;
create policy "read own profile" on public.profiles for select using (auth.uid() = user_id);

-- Every new sign-up gets a profile with a 14-day trial.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (user_id, email) values (new.id, new.email) on conflict (user_id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute procedure public.handle_new_user();
