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

-- Dec 2026: when the user asked to cancel at the end of the paid period. Razorpay keeps such a
-- subscription "active" until then and does not say it is cancelling, so we keep it here.
alter table public.profiles add column if not exists cancel_requested_at timestamptz;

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

-- Dec 2026: browsers signed in at once. One row per sign-in (Supabase session).
-- Monthly and the trial allow 1 browser at a time, Yearly 3; the server signs out the
-- browser used least recently (revoked_at) when a new sign-in goes over the limit.
create table if not exists public.devices (
  session_id  text primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  device_id   text,
  label       text,
  created_at  timestamptz not null default now(),
  last_seen   timestamptz not null default now(),
  revoked_at  timestamptz
);
create index if not exists devices_user_idx on public.devices (user_id, last_seen desc);
alter table public.devices enable row level security;   -- no policies: only the server reads or writes it
