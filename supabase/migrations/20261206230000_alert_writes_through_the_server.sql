-- Alerts (#38), tightened: what a person can write straight through the API.
--
-- Subscriptions are written only by the subscription route, which checks the
-- endpoint is a browser's push service and keeps at most 10 live per person:
-- a row written directly would make the server send wherever, as often, as it
-- says. A person can still read and remove their own.
drop policy "Own subscriptions: add" on public.push_subscriptions;
drop policy "Own subscriptions: change" on public.push_subscriptions;
revoke insert, update on public.push_subscriptions from authenticated;

-- An Alert's run is recorded by the server, never the person: it is what the
-- server cancels. A person schedules with only the Session and the time, and
-- can only cancel.
revoke insert, update on public.alerts from authenticated;
grant insert (kind, session_id, target_at) on public.alerts to authenticated;
grant update (status) on public.alerts to authenticated;

comment on policy "Own alerts: cancel" on public.alerts is
  'A person can only cancel their own scheduled Alerts; sends and runs are recorded by the server.';
