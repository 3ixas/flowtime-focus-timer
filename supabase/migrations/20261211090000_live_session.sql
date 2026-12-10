-- Live Session on every device (#45). A running Session now syncs like any
-- other: the account holds it as a record the moment it starts, so every
-- open device shows it. One Session runs per person: push_records refuses a
-- Session that would run while another of the account's runs, and says
-- which, so the device that synced second asks which one to keep. A partial
-- unique index holds the rule whatever writes the table.
--
-- A Session record may name the kind of device it started on (`startedOn`),
-- for "A Focus was already running on your Mac from 09:14". Optional, so a
-- device still on the earlier app (which neither sends nor knows it) syncs
-- as before.
--
-- Devices learn of the account's changes through Supabase Realtime: each
-- push is announced on a private Broadcast topic only the account can join.

-- A running Session: neither ended nor deleted.
create function public.record_running(kind text, fields jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select kind = 'session' and fields -> 'endedAt' = 'null'::jsonb and fields -> 'deletedAt' = 'null'::jsonb;
$$;

create unique index records_one_running on public.records (user_id)
  where kind = 'session' and fields -> 'endedAt' = 'null'::jsonb and fields -> 'deletedAt' = 'null'::jsonb;

-- As before (20261210160000_history_sync.sql), with a Session's optional `startedOn`.
create or replace function public.valid_record(kind text, fields jsonb, stamps jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  names text[];
  optional text[] := case kind when 'session' then array['startedOn'] else array[]::text[] end;
  name text;
begin
  if jsonb_typeof(fields) is distinct from 'object' or jsonb_typeof(stamps) is distinct from 'object' then
    return false;
  end if;
  names := case kind
    when 'session' then array['focusStart', 'focusEnd', 'breakRatio', 'breakStart', 'breakPlannedEnd', 'breakEnd',
      'endedAt', 'checkInAnsweredAt', 'intention', 'note', 'tagIds', 'origin', 'deletedAt']
    when 'tag' then array['name', 'deletedAt']
    when 'settings' then array['breakRatio', 'checkInMinutes', 'chime']
  end;
  if names is null
     or exists (select 1 from unnest(names) as required where not fields ? required)
     or exists (select 1 from jsonb_object_keys(fields) as key where key <> all (names || optional)) then
    return false;
  end if;
  for name in select jsonb_object_keys(stamps) loop
    if name <> all (names || optional) or not public.record_time(stamps -> name) then
      return false;
    end if;
  end loop;
  if kind = 'session' then
    return public.record_time(fields -> 'focusStart')
      and public.record_time_or_null(fields -> 'focusEnd')
      and public.record_time_or_null(fields -> 'breakStart')
      and public.record_time_or_null(fields -> 'breakPlannedEnd')
      and public.record_time_or_null(fields -> 'breakEnd')
      and public.record_time_or_null(fields -> 'endedAt')
      and public.record_time_or_null(fields -> 'checkInAnsweredAt')
      and public.record_time_or_null(fields -> 'deletedAt')
      and fields -> 'breakRatio' in ('3', '4', '5', '6')
      and public.record_text_or_null(fields -> 'intention', 200)
      and public.record_text_or_null(fields -> 'note', 200)
      and fields -> 'origin' in ('"timer"', '"added"')
      and (not fields ? 'startedOn' or fields -> 'startedOn' in ('null', '"iPhone"', '"iPad"', '"Mac"'))
      and jsonb_typeof(fields -> 'tagIds') = 'array'
      and jsonb_array_length(fields -> 'tagIds') <= 100
      and not exists (
        select 1 from jsonb_array_elements(fields -> 'tagIds') as tag
        where jsonb_typeof(tag) <> 'string'
          or (tag #>> '{}') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      );
  elsif kind = 'tag' then
    return jsonb_typeof(fields -> 'name') = 'string'
      and public.record_text_or_null(fields -> 'name', 40)
      and public.record_time_or_null(fields -> 'deletedAt');
  else
    return fields -> 'breakRatio' in ('3', '4', '5', '6')
      and fields -> 'checkInMinutes' in ('60', '90', '120', '180')
      and jsonb_typeof(fields -> 'chime') = 'boolean';
  end if;
end;
$$;

-- Merges one checked record onto the one held, as push_records did. Returns
-- false, writing nothing, when the merge would leave a second of the
-- person's Sessions running. Called only by push_records, under the
-- person's lock.
create function public.push_record(person uuid, change jsonb)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  record_kind text := change ->> 'kind';
  record_id uuid := (change ->> 'id')::uuid;
  held public.records;
  is_new boolean;
  merged_fields jsonb;
  merged_stamps jsonb;
  name text;
begin
  select * into held from public.records
    where user_id = person and kind = record_kind and id = record_id
    for update;
  is_new := not found;
  if is_new then
    merged_fields := change -> 'fields';
    merged_stamps := change -> 'stamps';
  else
    merged_fields := held.fields;
    merged_stamps := held.stamps;
    for name in select jsonb_object_keys(change -> 'fields') loop
      if public.record_field_replaces(held.fields, held.stamps, change -> 'fields', change -> 'stamps', name) then
        merged_fields := jsonb_set(merged_fields, array[name], change -> 'fields' -> name);
        merged_stamps := case when change -> 'stamps' ? name
          then jsonb_set(merged_stamps, array[name], change -> 'stamps' -> name)
          else merged_stamps - name end;
      end if;
    end loop;
    -- A merge that changes nothing keeps its place in the order.
    if merged_fields is not distinct from held.fields and merged_stamps is not distinct from held.stamps then
      return true;
    end if;
  end if;
  if public.record_running(record_kind, merged_fields) and exists (
    select 1 from public.records
    where user_id = person and kind = 'session' and id <> record_id
      and fields -> 'endedAt' = 'null'::jsonb and fields -> 'deletedAt' = 'null'::jsonb
  ) then
    return false;
  end if;
  if is_new then
    insert into public.records (user_id, kind, id, fields, stamps, seq)
      values (person, record_kind, record_id, merged_fields, merged_stamps, nextval('public.records_seq'));
  else
    update public.records
      set fields = merged_fields, stamps = merged_stamps, seq = nextval('public.records_seq')
      where user_id = person and kind = record_kind and id = record_id;
  end if;
  return true;
end;
$$;

-- As before, now returning the ids of the Sessions it refused: each would
-- have run while another of the account's Sessions runs. A refused record
-- is tried again after the rest of the push, so a push that discards the
-- running Session and keeps another (in either order) takes both.
drop function public.push_records(jsonb);

create function public.push_records(changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  person uuid := auth.uid();
  change jsonb;
  waiting jsonb := '[]'::jsonb;
  refused jsonb := '[]'::jsonb;
begin
  if person is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, true) then
    raise exception 'Only an account syncs History' using errcode = '42501';
  end if;
  if jsonb_typeof(changes) is distinct from 'array' or jsonb_array_length(changes) > 200 then
    raise exception 'Push at most 200 records at a time' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('records:' || person::text, 0));
  for change in select value from jsonb_array_elements(changes) loop
    if jsonb_typeof(change) <> 'object'
       or jsonb_typeof(change -> 'id') is distinct from 'string'
       or (change ->> 'id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or not public.valid_record(change ->> 'kind', change -> 'fields', change -> 'stamps') then
      raise exception 'Not a record Flowtime writes' using errcode = '22023';
    end if;
  end loop;
  for change in select value from jsonb_array_elements(changes) loop
    if not public.push_record(person, change) then
      waiting := waiting || jsonb_build_array(change);
    end if;
  end loop;
  for change in select value from jsonb_array_elements(waiting) loop
    if not public.push_record(person, change) then
      refused := refused || jsonb_build_array(change ->> 'id');
    end if;
  end loop;
  if jsonb_array_length(changes) > jsonb_array_length(refused) then
    perform realtime.send('{}'::jsonb, 'changed', 'records:' || person::text, true);
  end if;
  return refused;
end;
$$;

revoke execute on function public.record_running(text, jsonb) from public, anon, authenticated;
revoke execute on function public.push_record(uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.push_records(jsonb) from public, anon;
grant execute on function public.push_records(jsonb) to authenticated;

-- The live view: push_records, the only writer, announces each push on the
-- account's private Broadcast topic `records:<user id>` with an empty
-- message (devices pull the change itself). Broadcast rather than Postgres
-- Changes: Postgres Changes sends a deleted row's key to everyone subscribed
-- to the table, past row-level security.
-- Only the account itself, signed in for real, hears its topic.
create policy "Own records: hear changes" on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and (select realtime.topic()) = 'records:' || (select auth.uid())::text
    and not coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, true)
  );
