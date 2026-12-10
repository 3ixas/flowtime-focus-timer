-- Alert limits and the monthly ceiling (#48). Every Alert run spends Vercel
-- Workflow events, and the Hobby allowance (50,000 a month) pauses every
-- workflow once spent, the owner's too. So:
--
-- - each person schedules at most 40 Alerts an hour, and saves at most 40
--   cancel records an hour, counted apart so a cancel never takes a
--   schedule's place or the other way round;
-- - the month's Alerts stop at a ceiling of 5,000 (a sent Alert is 7 events,
--   measured in #38: 35,000 events, 70% of the allowance); past it, other
--   people's Alerts pause until the next month starts (UTC), and the owner's
--   go on.
--
-- Both are counted and the row inserted in one step, under the person's lock
-- and the month's row lock: requests at once can't each pass the count.
--
-- A daily clean-up deletes anonymous identities unused for 30 days.

-- A cancel record: the id of an Alert the server never had, saved cancelled
-- so its schedule can't land after the cancel (#39). Never sent, no run.
alter table public.alerts add column record boolean not null default false;

-- The month's Alerts that start a run, everyone's (the owner's included: they
-- spend the same events). Kept apart from the alerts table, whose rows go
-- with a deleted identity.
create table public.alert_months (
  month date primary key check (month = date_trunc('month', month)),
  alerts integer not null default 0 check (alerts >= 0)
);

alter table public.alert_months enable row level security;
revoke all on public.alert_months from public, anon, authenticated;
grant select, insert, update on public.alert_months to service_role;

-- Whether this identity is the owner's account: confirmed, not anonymous, with
-- the owner's address (as `isOwnerAccount` in src/server/owner.ts).
create function public.is_owner(person uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from auth.users u join public.owner o on o.email = lower(trim(u.email))
    where u.id = person and not u.is_anonymous and u.email_confirmed_at is not null
  );
$$;

revoke execute on function public.is_owner(uuid) from public, anon, authenticated;
grant execute on function public.is_owner(uuid) to service_role;

-- Saves an Alert row for the person, or says why not:
-- {"id", "created_at"} once saved, {"refused": "limited"} past the hour's
-- limit, {"refused": "paused", "until": "2027-01-01"} past the month's
-- ceiling. A row with the id taken raises unique_violation (23505), as an
-- insert does; the month's count goes back with it.
create function public.claim_alert(
  person uuid,
  alert_kind text,
  session uuid,
  target timestamptz,
  alert_id uuid default null,
  is_record boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  per_hour constant integer := 40;
  ceiling constant integer := 5000;
  this_month date := date_trunc('month', now() at time zone 'utc')::date;
  spent integer;
  saved public.alerts;
begin
  perform pg_advisory_xact_lock(hashtextextended('alerts:' || person::text, 0));
  if (
    select count(*) from public.alerts
    where user_id = person and record = is_record and created_at >= now() - interval '1 hour'
  ) >= per_hour then
    return jsonb_build_object('refused', 'limited');
  end if;
  if not is_record then
    insert into public.alert_months (month) values (this_month) on conflict do nothing;
    select alerts into spent from public.alert_months where month = this_month for update;
    if spent >= ceiling and not public.is_owner(person) then
      return jsonb_build_object('refused', 'paused', 'until', (this_month + interval '1 month')::date);
    end if;
    update public.alert_months set alerts = alerts + 1 where month = this_month;
  end if;
  insert into public.alerts (id, user_id, kind, session_id, target_at, status, record)
    values (
      coalesce(alert_id, gen_random_uuid()), person, alert_kind, session, target,
      case when is_record then 'cancelled' else 'scheduled' end, is_record
    )
    returning * into saved;
  return jsonb_build_object('id', saved.id, 'created_at', saved.created_at);
end;
$$;

revoke execute on function public.claim_alert(uuid, text, uuid, timestamptz, uuid, boolean) from public, anon, authenticated;
grant execute on function public.claim_alert(uuid, text, uuid, timestamptz, uuid, boolean) to service_role;

-- When an anonymous identity was last used: its sign-in, token refreshes and
-- Alerts (Supabase Auth keeps `refreshed_at` without a zone, in UTC).
create function public.last_used(person uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(
    u.created_at,
    u.last_sign_in_at,
    (select max(greatest(s.created_at, s.updated_at, s.refreshed_at at time zone 'utc')) from auth.sessions s where s.user_id = u.id),
    (select max(a.created_at) from public.alerts a where a.user_id = u.id)
  )
  from auth.users u where u.id = person;
$$;

revoke execute on function public.last_used(uuid) from public, anon, authenticated;

-- Anonymous identities unused for `days`, the oldest first, at most `most`.
create function public.unused_identities(days integer, most integer)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select u.id from auth.users u
  where u.is_anonymous and public.last_used(u.id) < now() - make_interval(days => days)
  order by u.created_at
  limit most;
$$;

revoke execute on function public.unused_identities(integer, integer) from public, anon, authenticated;
grant execute on function public.unused_identities(integer, integer) to service_role;

-- Deletes the anonymous identity if it is still unused for `days`, checked
-- under claim_alert's lock: one that came back since it was listed (and is
-- scheduling an Alert now) stays. {"deleted": true, "runs": [its cancelled
-- runs, for the server to stop]}, or {"deleted": false}.
create function public.delete_unused_identity(person uuid, days integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  runs text[];
begin
  perform pg_advisory_xact_lock(hashtextextended('alerts:' || person::text, 0));
  if not exists (select 1 from auth.users where id = person and is_anonymous)
     or public.last_used(person) >= now() - make_interval(days => days) then
    return jsonb_build_object('deleted', false);
  end if;
  select coalesce(array_agg(run), '{}') into runs from public.delete_identity(person) run;
  return jsonb_build_object('deleted', true, 'runs', to_jsonb(runs));
end;
$$;

revoke execute on function public.delete_unused_identity(uuid, integer) from public, anon, authenticated;
grant execute on function public.delete_unused_identity(uuid, integer) to service_role;
