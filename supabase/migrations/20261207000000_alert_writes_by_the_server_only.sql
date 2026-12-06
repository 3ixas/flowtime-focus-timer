-- Alerts (#38), tightened again: Alerts are written only by the server.
--
-- Scheduling starts a Workflow run, and runs share the month's free events:
-- the schedule route admits at most 40 an hour per person and replaces the
-- earlier one. Written straight through the API, Alert rows would skip that
-- check. A person can still read their own; the routes schedule and cancel.
drop policy "Own alerts: schedule" on public.alerts;
drop policy "Own alerts: cancel" on public.alerts;
revoke insert, update, delete on public.alerts from authenticated;

-- A device's subscription belongs to the identity that registered it last: a
-- device that had to start a new identity takes it along, so it isn't alerted
-- twice. Only the same subscription (endpoint and keys) moves. One lock per
-- endpoint: two identities registering it at once leave it with exactly one.
create function public.register_subscription(person uuid, push_endpoint text, push_p256dh text, push_auth text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(push_endpoint, 0));
  delete from public.push_subscriptions
    where endpoint = push_endpoint and p256dh = push_p256dh and auth = push_auth and user_id <> person;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, created_at, dead_at)
    values (person, push_endpoint, push_p256dh, push_auth, now(), null)
    on conflict (user_id, endpoint) do update
      set p256dh = excluded.p256dh, auth = excluded.auth, created_at = excluded.created_at, dead_at = null;
end;
$$;

revoke execute on function public.register_subscription(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.register_subscription(uuid, text, text, text) to service_role;
