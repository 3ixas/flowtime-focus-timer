-- Delete account (#46). One step removes an identity and everything the
-- server holds for it: an account (Delete account) or a device's anonymous
-- identity (Alerts turned off without an account).
--
-- Every table of Flowtime's own (records, push_subscriptions, alerts) and
-- Supabase Auth's (identities, sessions and their refresh tokens, passkeys,
-- one-time tokens) goes with the auth.users row, by cascade. Deleting it
-- ends every session: no device can refresh its token again. Scheduled
-- Alerts are cancelled first, so the server can stop their runs (the runs
-- already send nothing once their row is gone).
--
-- An account's devices hear 'deleted' on its records topic, sent only once
-- the deletion commits, and sign out at once. An access token stays valid
-- until it expires, so devices closed meanwhile ask Supabase Auth
-- (GET /auth/v1/user) when they open. Returns the cancelled runs, for the
-- server to stop.
create function public.delete_identity(person uuid)
returns setof text
language plpgsql
security definer
set search_path = ''
as $$
declare
  account boolean;
  runs text[];
begin
  -- The account's push lock first, as push_records takes it: no push lands
  -- between the delete and the announcement.
  perform pg_advisory_xact_lock(hashtextextended('records:' || person::text, 0));
  select not is_anonymous into account from auth.users where id = person for update;
  if not found then
    return;
  end if;
  with cancelled as (
    update public.alerts set status = 'cancelled'
      where user_id = person and status = 'scheduled'
      returning run_id
  )
  select coalesce(array_agg(run_id) filter (where run_id is not null), '{}') into runs from cancelled;
  delete from auth.users where id = person;
  if account then
    perform realtime.send('{}'::jsonb, 'deleted', 'records:' || person::text, true);
  end if;
  return query select unnest(runs);
end;
$$;

revoke execute on function public.delete_identity(uuid) from public, anon, authenticated;
grant execute on function public.delete_identity(uuid) to service_role;

-- Joining a device to an account (#42) takes both identities' rows before
-- the subscription and Alert rows it changes, in delete_identity's order: a
-- join and a deletion of either at the same moment can't deadlock.
create or replace function public.join_account(anonymous uuid, account uuid)
returns setof text
language plpgsql
security definer
set search_path = ''
as $$
declare
  endpoint_lock text;
begin
  if anonymous = account
     or not exists (select 1 from auth.users where id = anonymous and is_anonymous)
     or not exists (select 1 from auth.users where id = account and not is_anonymous) then
    raise exception 'Only an anonymous identity joins an account' using errcode = '22023';
  end if;
  -- Both identities' rows first, as delete_identity takes them: a deletion
  -- of either under way finishes before the join moves anything.
  perform 1 from auth.users where id in (anonymous, account) for key share;
  if (select count(*) from auth.users where id in (anonymous, account)) < 2 then
    raise exception 'Only an anonymous identity joins an account' using errcode = '22023';
  end if;
  for endpoint_lock in
    select distinct endpoint from public.push_subscriptions where user_id = anonymous order by endpoint
  loop
    perform pg_advisory_xact_lock(hashtextextended(endpoint_lock, 0));
  end loop;
  delete from public.push_subscriptions kept
    using public.push_subscriptions moving
    where moving.user_id = anonymous and kept.user_id = account and kept.endpoint = moving.endpoint;
  update public.push_subscriptions set user_id = account, created_at = now() where user_id = anonymous;
  return query
    update public.alerts set status = 'cancelled'
      where user_id = anonymous and status = 'scheduled'
      returning run_id;
end;
$$;
