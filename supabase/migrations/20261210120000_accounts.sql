-- Accounts (#42). A 6-digit email code creates the account. Until Open to
-- others, only the owner's email can create one: the owner is named by the
-- server-side setting below, which the repository never holds (it is set in
-- each database: by the tests locally, by hand in production).

-- The owner: one row, read only by the server (the secret key) and by the
-- functions below. No one signed in or anonymous can read or write it.
create table public.owner (
  only_row boolean primary key default true check (only_row),
  email text not null check (email = lower(email) and email like '_%@_%')
);

alter table public.owner enable row level security;
revoke all on public.owner from public, anon, authenticated;

-- Whether this address may hold an account. Lifting the sign-up limit at Open
-- to others is one change here.
create function public.account_allowed(address text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.owner where email = lower(trim(address)));
$$;

revoke execute on function public.account_allowed(text) from public, anon, authenticated;
grant execute on function public.account_allowed(text) to supabase_auth_admin, service_role;

-- Supabase Auth asks before it creates any user. Anonymous identities (for
-- Alerts) are for anyone; an account only for an allowed address. Refused,
-- no user is made and no code is sent.
create function public.hook_before_user_created(event jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  person jsonb := event -> 'user';
begin
  if (coalesce((person ->> 'is_anonymous')::boolean, false) and coalesce(person ->> 'email', '') = '')
     or public.account_allowed(person ->> 'email') then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object(
    'error', jsonb_build_object('http_code', 403, 'message', 'Flowtime isn’t open for new accounts yet.')
  );
end;
$$;

revoke execute on function public.hook_before_user_created(jsonb) from public, anon, authenticated;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;

-- An anonymous identity could otherwise become an account by changing its
-- email, which doesn't create a user and so skips the hook. Setting an email,
-- or asking to change to one, is refused for an address that may not hold an
-- account. Refused, the change isn't saved and no email is sent.
create function public.guard_account_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (new.email is distinct from old.email and coalesce(new.email, '') <> '' and not public.account_allowed(new.email))
     or (new.email_change is distinct from old.email_change and coalesce(new.email_change, '') <> ''
         and not public.account_allowed(new.email_change)) then
    raise exception 'Flowtime isn’t open for new accounts yet.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke execute on function public.guard_account_email() from public, anon, authenticated;

create trigger guard_account_email
  before update of email, email_change on auth.users
  for each row execute function public.guard_account_email();

-- Signing in on a device that holds an anonymous identity joins it to the
-- account: its push subscriptions move to the account (one per endpoint, the
-- account's own copy replaced), and its scheduled Alerts are cancelled, since
-- their runs send only to the identity that scheduled them; the device asks
-- for them again as the account. Returns the cancelled runs, for the server
-- to stop. Endpoint locks as in register_subscription, taken in one order.
create function public.join_account(anonymous uuid, account uuid)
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

revoke execute on function public.join_account(uuid, uuid) from public, anon, authenticated;
grant execute on function public.join_account(uuid, uuid) to service_role;
