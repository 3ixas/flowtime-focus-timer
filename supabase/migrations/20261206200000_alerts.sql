-- Alerts (#38). An identity (anonymous until sign-in) holds only its devices'
-- push subscriptions and the Alerts scheduled for its running Session.
-- History stays on the device.
--
-- Row-level security on every table: a person reads and writes only their own
-- rows. The Alert workflow runs with the secret key, which bypasses it: it
-- reads the subscriptions and records each send.

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint text not null check (endpoint like 'https://%' and length(endpoint) <= 1024),
  p256dh text not null check (length(p256dh) <= 256),
  auth text not null check (length(auth) <= 64),
  created_at timestamptz not null default now(),
  -- Set when a send got 404 or 410: the push service dropped it.
  dead_at timestamptz,
  unique (user_id, endpoint)
);

alter table public.push_subscriptions enable row level security;

create policy "Own subscriptions: read"
  on public.push_subscriptions for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Own subscriptions: add"
  on public.push_subscriptions for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "Own subscriptions: change"
  on public.push_subscriptions for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "Own subscriptions: remove"
  on public.push_subscriptions for delete to authenticated
  using (user_id = (select auth.uid()));

-- One row per scheduled Alert. Its id is the per-Alert version token: the
-- workflow sends only while the row it was started for is still 'scheduled'.
create table public.alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('breakEnd', 'checkIn', 'test')),
  -- The running Session's client id and the time the Alert is for (the
  -- planned Break end).
  session_id uuid not null,
  target_at timestamptz not null,
  status text not null default 'scheduled'
    check (status in ('scheduled', 'cancelled', 'sent', 'failed')),
  run_id text,
  sent_at timestamptz,
  -- Each subscription's push-service response: [{ "subscription": id, "status": 201 }].
  results jsonb,
  created_at timestamptz not null default now()
);

create index alerts_scheduled on public.alerts (user_id, kind) where status = 'scheduled';

alter table public.alerts enable row level security;

create policy "Own alerts: read"
  on public.alerts for select to authenticated
  using (user_id = (select auth.uid()));

-- A person schedules their own Alerts...
create policy "Own alerts: schedule"
  on public.alerts for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'scheduled');

-- ...and can only cancel them, or record the workflow run they started.
-- Sends are recorded by the workflow.
create policy "Own alerts: cancel"
  on public.alerts for update to authenticated
  using (user_id = (select auth.uid()) and status = 'scheduled')
  with check (user_id = (select auth.uid()) and status in ('scheduled', 'cancelled') and sent_at is null and results is null);

-- Only the columns a person may set: the rest belong to the workflow.
revoke update on public.alerts from authenticated;
grant update (status, run_id) on public.alerts to authenticated;
revoke all on public.alerts from anon;
revoke all on public.push_subscriptions from anon;
