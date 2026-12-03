-- Apply to the same project as the registration app, using the SQL Editor.
-- Do not run this as an anonymous client.
begin;

create or replace function public.check_in_attendee(p_code text)
returns table (outcome text, registration_code text, full_name text, phone text, checked_in boolean, checked_in_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.registrations%rowtype;
begin
  if p_code is null or p_code !~ '^WCC-[0-9A-F]{6}$' then
    raise exception 'Invalid ticket code' using errcode = '22023';
  end if;

  update public.registrations r
    set checked_in = true, checked_in_at = clock_timestamp()
    where r.registration_code = p_code and r.checked_in = false
    returning r.* into v_row;

  if found then
    return query select 'checked_in'::text, v_row.registration_code, v_row.full_name, v_row.phone, v_row.checked_in, v_row.checked_in_at;
    return;
  end if;

  select r.* into v_row from public.registrations r where r.registration_code = p_code;
  if found then
    return query select 'already_checked_in'::text, v_row.registration_code, v_row.full_name, v_row.phone, v_row.checked_in, v_row.checked_in_at;
  end if;
end;
$$;
revoke all on function public.check_in_attendee(text) from public, anon;
grant execute on function public.check_in_attendee(text) to anon, authenticated;

create or replace function public.search_checkin_attendees(p_query text)
returns table (registration_code text, full_name text, phone text, checked_in boolean, checked_in_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_query text := btrim(p_query);
  v_pattern text;
begin
  if v_query is null or char_length(v_query) < 3 or char_length(v_query) > 100 then
    raise exception 'Search must contain 3 to 100 characters' using errcode = '22023';
  end if;
  v_pattern := '%' || replace(replace(replace(v_query, E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') || '%';
  return query
    select r.registration_code, r.full_name, r.phone, r.checked_in, r.checked_in_at
    from public.registrations r
    where r.full_name ilike v_pattern escape E'\\'
       or r.phone ilike v_pattern escape E'\\'
       or r.registration_code ilike v_pattern escape E'\\'
    order by r.full_name, r.registration_code
    limit 20;
end;
$$;
revoke all on function public.search_checkin_attendees(text) from public, anon;
grant execute on function public.search_checkin_attendees(text) to anon, authenticated;

commit;
