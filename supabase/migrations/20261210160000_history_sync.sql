-- History sync (#44). An account holds its Sessions, tags and settings as
-- records: each a client-generated id, its field values and each field's
-- edit time. Devices push records whole through push_records, which merges
-- each onto the one held, field by field: the later edit wins, a delete
-- always wins, adding is always safe. Devices pull the records changed since
-- their cursor, `seq`. The same rules run on the device (src/lib/sync/merge.ts).
--
-- Only an account syncs: an anonymous identity (Alerts without an account)
-- holds no History, so it can neither read nor push records.

-- The order of changes. Taken only under the account's lock in push_records,
-- so a pull that sees a change has also seen every earlier one.
create sequence public.records_seq;

create table public.records (
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('session', 'tag', 'settings')),
  id uuid not null,
  fields jsonb not null,
  stamps jsonb not null,
  seq bigint not null,
  primary key (user_id, kind, id)
);

create index records_changes on public.records (user_id, seq);

alter table public.records enable row level security;

-- An account reads its own records; an anonymous identity reads none.
create policy "Own records: read"
  on public.records for select to authenticated
  using (user_id = (select auth.uid()) and not coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, true));

-- Written only through push_records, which merges, checks and orders.
revoke all on public.records from public, anon, authenticated;
grant select on public.records to authenticated;
revoke all on sequence public.records_seq from public, anon, authenticated;

-- An edit time as the app writes it (Date.toISOString), so ordering them as
-- text orders them in time.
create function public.record_time(value jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(value) = 'string' and (value #>> '{}') ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$';
$$;

create function public.record_time_or_null(value jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(value) = 'null' or public.record_time(value);
$$;

-- A text field: null, or up to `longest` characters, not blank.
create function public.record_text_or_null(value jsonb, longest int)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(value) = 'null'
    or (jsonb_typeof(value) = 'string' and char_length(value #>> '{}') between 1 and longest and btrim(value #>> '{}') <> '');
$$;

-- Whether a record is one the app could have written: every field of its
-- kind and nothing else, each of the right type and size, and an edit time
-- only for its own fields.
create function public.valid_record(kind text, fields jsonb, stamps jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  names text[];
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
     or (select count(*) from jsonb_object_keys(fields)) <> cardinality(names)
     or exists (select 1 from jsonb_object_keys(fields) as key where key <> all (names)) then
    return false;
  end if;
  for name in select jsonb_object_keys(stamps) loop
    if name <> all (names) or not public.record_time(stamps -> name) then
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

-- Whether a pushed field replaces the held one: a delete beats no delete
-- whatever their times, and a delete held stays; otherwise only a later edit
-- does (at the same time, the held one stays). As `serverMerge` in merge.ts.
create function public.record_field_replaces(held_fields jsonb, held_stamps jsonb, fields jsonb, stamps jsonb, name text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  held_deleted boolean;
  deleted boolean;
begin
  if not held_fields ? name then
    return true;
  end if;
  if name = 'deletedAt' then
    held_deleted := jsonb_typeof(held_fields -> 'deletedAt') <> 'null';
    deleted := jsonb_typeof(fields -> 'deletedAt') <> 'null';
    if held_deleted or deleted then
      return not held_deleted;
    end if;
  end if;
  return coalesce(stamps ->> name, '') collate "C" > coalesce(held_stamps ->> name, '') collate "C";
end;
$$;

-- Upserts the signed-in account's records, at most 200 at a time, each
-- merged onto the one held. A record whose merge changes nothing keeps its
-- place in the order, so devices don't pull it again. One push at a time per
-- account: changes take their place in the order in the order they commit.
create function public.push_records(changes jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  person uuid := auth.uid();
  change jsonb;
  record_kind text;
  record_id uuid;
  held public.records;
  merged_fields jsonb;
  merged_stamps jsonb;
  name text;
begin
  if person is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, true) then
    raise exception 'Only an account syncs History' using errcode = '42501';
  end if;
  if jsonb_typeof(changes) is distinct from 'array' or jsonb_array_length(changes) > 200 then
    raise exception 'Push at most 200 records at a time' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('records:' || person::text, 0));
  for change in select value from jsonb_array_elements(changes) loop
    record_kind := change ->> 'kind';
    if jsonb_typeof(change) <> 'object'
       or jsonb_typeof(change -> 'id') is distinct from 'string'
       or (change ->> 'id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or not public.valid_record(record_kind, change -> 'fields', change -> 'stamps') then
      raise exception 'Not a record Flowtime writes' using errcode = '22023';
    end if;
    record_id := (change ->> 'id')::uuid;
    select * into held from public.records
      where user_id = person and kind = record_kind and id = record_id
      for update;
    if not found then
      insert into public.records (user_id, kind, id, fields, stamps, seq)
        values (person, record_kind, record_id, change -> 'fields', change -> 'stamps', nextval('public.records_seq'));
      continue;
    end if;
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
    if merged_fields is distinct from held.fields or merged_stamps is distinct from held.stamps then
      update public.records
        set fields = merged_fields, stamps = merged_stamps, seq = nextval('public.records_seq')
        where user_id = person and kind = record_kind and id = record_id;
    end if;
  end loop;
end;
$$;

revoke execute on function public.record_time(jsonb) from public, anon, authenticated;
revoke execute on function public.record_time_or_null(jsonb) from public, anon, authenticated;
revoke execute on function public.record_text_or_null(jsonb, int) from public, anon, authenticated;
revoke execute on function public.valid_record(text, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.record_field_replaces(jsonb, jsonb, jsonb, jsonb, text) from public, anon, authenticated;
revoke execute on function public.push_records(jsonb) from public, anon;
grant execute on function public.push_records(jsonb) to authenticated;
