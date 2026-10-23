-- "Hold until the MC moves on": a programme item that may run long (a sermon,
-- tributes) stays "happening now" during auto-run until the MC taps Next (or an
-- hour after the next item was due), instead of moving on at the next item's time.

alter table public.memora_programme_items add column if not exists hold boolean not null default false;

create or replace function public.memora_save_draft(p_case_id uuid, p_draft jsonb)
 returns timestamp with time zone
 language plpgsql
 set search_path to ''
as $function$
declare
  v_now timestamptz := now();
  v_person jsonb := coalesce(p_draft->'person', '{}'::jsonb);
begin
  update public.memora_cases set
    disposition_type = coalesce(p_draft#>>'{disposition,type}', ''),
    disposition_notes = coalesce(p_draft#>>'{disposition,notes}', ''),
    programme_mode = coalesce(p_draft#>>'{programme,mode}', ''),
    obituary = coalesce(p_draft#>>'{story,obituary}', ''),
    family_message = coalesce(p_draft#>>'{story,familyMessage}', ''),
    programme_release_at = nullif(p_draft#>>'{programme,releaseAt}', '')::timestamptz,
    prayers = p_draft->'prayers',
    updated_at = v_now
  where id = p_case_id;
  if not found then
    raise exception 'Memorial not found' using errcode = 'P0002';
  end if;

  insert into public.memora_people (case_id, first_name, last_name, preferred_name, birth_date, passing_date, portrait_path, updated_at)
  values (
    p_case_id,
    coalesce(v_person->>'firstName', ''),
    coalesce(v_person->>'lastName', ''),
    coalesce(v_person->>'preferredName', ''),
    nullif(v_person->>'birthDate', '')::date,
    nullif(v_person->>'passingDate', '')::date,
    nullif(v_person->>'portraitPath', ''),
    v_now
  )
  on conflict (case_id) do update set
    first_name = excluded.first_name,
    last_name = excluded.last_name,
    preferred_name = excluded.preferred_name,
    birth_date = excluded.birth_date,
    passing_date = excluded.passing_date,
    portrait_path = excluded.portrait_path,
    updated_at = excluded.updated_at;

  delete from public.memora_stops where case_id = p_case_id;
  insert into public.memora_stops (
    case_id, stop_key, stop_type, title, event_date, event_time, departure_time, address_text, landmark,
    parking_notes, transport_notes, notes, latitude, longitude, sort_order
  )
  select
    p_case_id,
    coalesce(nullif(s.v->>'id', ''), gen_random_uuid()::text),
    coalesce(nullif(s.v->>'type', ''), 'other'),
    s.v->>'title',
    (s.v->>'date')::date,
    (s.v->>'time')::time,
    nullif(s.v->>'departTime', '')::time,
    coalesce(s.v->>'address', ''),
    coalesce(s.v->>'landmark', ''),
    coalesce(s.v->>'parking', ''),
    coalesce(s.v->>'transport', ''),
    coalesce(s.v->>'notes', ''),
    (s.v->>'lat')::numeric,
    (s.v->>'lng')::numeric,
    s.i::integer
  from jsonb_array_elements(coalesce(p_draft->'journey', '[]'::jsonb)) with ordinality as s(v, i);

  delete from public.memora_programme_items where case_id = p_case_id;
  insert into public.memora_programme_items (case_id, item_key, part, item_type, start_time, title, presenter, detail, hold, sort_order)
  select
    p_case_id,
    coalesce(nullif(p.v->>'id', ''), gen_random_uuid()::text),
    coalesce(nullif(p.v->>'part', ''), 'service'),
    coalesce(nullif(p.v->>'type', ''), 'custom'),
    nullif(p.v->>'time', '')::time,
    p.v->>'title',
    coalesce(p.v->>'presenter', ''),
    coalesce(p.v->>'detail', ''),
    coalesce((p.v->>'hold')::boolean, false),
    p.i::integer
  from jsonb_array_elements(coalesce(p_draft#>'{programme,items}', '[]'::jsonb)) with ordinality as p(v, i);

  return v_now;
end $function$;

create or replace function public.memora_run_update(p_case_id uuid, p_base timestamp with time zone, p_programme jsonb, p_stop_times jsonb, p_set_live boolean, p_live_key text)
 returns timestamp with time zone
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_now timestamptz := now();
  v_current timestamptz;
begin
  select updated_at into v_current from public.memora_cases where id = p_case_id and status <> 'ARCHIVED' for update;
  if not found then
    raise exception 'Memorial not found' using errcode = 'P0002';
  end if;
  if p_base is not null and v_current > p_base then
    raise exception 'stale' using errcode = '40001';
  end if;

  if p_programme is not null then
    delete from public.memora_programme_items where case_id = p_case_id;
    insert into public.memora_programme_items (case_id, item_key, part, item_type, start_time, title, presenter, detail, hold, sort_order)
    select
      p_case_id,
      coalesce(nullif(p.v->>'id', ''), gen_random_uuid()::text),
      coalesce(nullif(p.v->>'part', ''), 'service'),
      coalesce(nullif(p.v->>'type', ''), 'custom'),
      nullif(p.v->>'time', '')::time,
      p.v->>'title',
      coalesce(p.v->>'presenter', ''),
      coalesce(p.v->>'detail', ''),
      coalesce((p.v->>'hold')::boolean, false),
      p.i::integer
    from jsonb_array_elements(p_programme) with ordinality as p(v, i);
    update public.memora_cases set programme_mode = 'formal' where id = p_case_id and jsonb_array_length(p_programme) > 0;
  end if;

  if p_stop_times is not null then
    update public.memora_stops s set
      event_time = coalesce(nullif(t.v->>'time', '')::time, s.event_time),
      departure_time = case when t.v ? 'departTime' then nullif(t.v->>'departTime', '')::time else s.departure_time end
    from jsonb_array_elements(p_stop_times) as t(v)
    where s.case_id = p_case_id and s.stop_key = t.v->>'id';
  end if;

  if p_set_live then
    update public.memora_cases set live_current_key = p_live_key, live_started_at = case when p_live_key is null then null else v_now end
    where id = p_case_id;
  end if;

  update public.memora_cases set updated_at = v_now where id = p_case_id;
  return v_now;
end $function$;
