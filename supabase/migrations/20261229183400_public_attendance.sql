create unique index if not exists members_carnet_normalized_unique
on public.members (regexp_replace(upper(btrim(carnet)), '\s+', '', 'g'));

create table public.public_attendance_attempts (
  id uuid primary key default gen_random_uuid(),
  ip_hash text not null,
  carnet_hash text not null,
  attempted_at timestamptz not null default now()
);

create index public_attendance_ip_attempted_idx
on public.public_attendance_attempts(ip_hash, attempted_at desc);

create index public_attendance_carnet_attempted_idx
on public.public_attendance_attempts(carnet_hash, attempted_at desc);

alter table public.public_attendance_attempts enable row level security;
revoke all on public.public_attendance_attempts from public, anon, authenticated;

create or replace function public.public_attendance_action(
  p_carnet text,
  p_action text,
  p_ip_hash text,
  p_carnet_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_carnet text;
  v_ip_attempts integer;
  v_carnet_attempts integer;
  v_member public.members%rowtype;
  v_category text;
  v_already_attended boolean;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'No autorizado';
  end if;
  if p_action not in ('lookup', 'confirm') then
    raise exception 'Accion no valida';
  end if;
  if p_carnet is null
    or length(btrim(p_carnet)) < 4
    or length(btrim(p_carnet)) > 20
    or btrim(p_carnet) !~ '^[[:alnum:][:space:]-]+$'
    or p_ip_hash is null
    or p_carnet_hash is null then
    return jsonb_build_object('status', 'not_found');
  end if;

  v_carnet := regexp_replace(upper(btrim(p_carnet)), '\s+', '', 'g');

  perform pg_advisory_xact_lock(hashtext('public-attendance-ip:' || p_ip_hash));
  perform pg_advisory_xact_lock(hashtext('public-attendance-carnet:' || p_carnet_hash));

  delete from public.public_attendance_attempts
  where attempted_at < now() - interval '1 day';

  select count(*) into v_ip_attempts
  from public.public_attendance_attempts
  where ip_hash = p_ip_hash
    and attempted_at > now() - interval '15 minutes';

  select count(*) into v_carnet_attempts
  from public.public_attendance_attempts
  where carnet_hash = p_carnet_hash
    and attempted_at > now() - interval '15 minutes';

  if v_ip_attempts >= 120 or v_carnet_attempts >= 6 then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  insert into public.public_attendance_attempts (ip_hash, carnet_hash)
  values (p_ip_hash, p_carnet_hash);

  select * into v_member
  from public.members as m
  where regexp_replace(upper(btrim(m.carnet)), '\s+', '', 'g') = v_carnet
    and m.status = 'active'
  limit 1;

  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  select c.name into v_category
  from public.categories as c
  where c.id = v_member.category_id;

  select exists (
    select 1
    from public.attendance as a
    where a.member_id = v_member.id
      and a.attendance_date = (now() at time zone 'America/La_Paz')::date
  ) into v_already_attended;

  if p_action = 'lookup' then
    return jsonb_build_object(
      'status', case when v_already_attended then 'already_attended' else 'found' end,
      'player', jsonb_build_object(
        'name', concat_ws(' ', v_member.name, left(v_member.surname, 1) || '.'),
        'category', v_category
      )
    );
  end if;

  if v_already_attended then
    return jsonb_build_object('status', 'already_attended');
  end if;

  begin
    insert into public.attendance (member_id, attendance_date, source)
    values (
      v_member.id,
      (now() at time zone 'America/La_Paz')::date,
      'qr'
    );
  exception
    when unique_violation then
      return jsonb_build_object('status', 'already_attended');
  end;

  insert into public.activity_logs (actor_id, action, entity_type, entity_id, metadata)
  values (
    null,
    'public_attendance_registered',
    'attendance',
    (select a.id from public.attendance as a
     where a.member_id = v_member.id
       and a.attendance_date = (now() at time zone 'America/La_Paz')::date),
    jsonb_build_object('source', 'public_qr')
  );

  return jsonb_build_object('status', 'registered');
end;
$$;

revoke all on function public.public_attendance_action(text, text, text, text)
from public, anon, authenticated;
grant execute on function public.public_attendance_action(text, text, text, text)
to service_role;
