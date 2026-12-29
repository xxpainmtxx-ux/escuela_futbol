create extension if not exists pgcrypto;

create type public.app_role as enum ('admin', 'secretary');
create type public.payment_method as enum ('cash', 'bank_qr');
create type public.fee_status as enum ('pending', 'partial', 'paid', 'cancelled');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  role public.app_role not null default 'secretary',
  is_active boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.categories (name) values
  ('Sub-6'), ('Sub-8'), ('Sub-10'), ('Sub-12'),
  ('Sub-14'), ('Sub-16'), ('Sub-18')
on conflict (name) do nothing;

create table public.members (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  surname text not null,
  phone text not null,
  carnet text not null unique,
  category_id uuid not null references public.categories(id) on delete restrict,
  enrolled_at date not null default (now() at time zone 'America/La_Paz')::date,
  status text not null default 'active' check (status in ('active', 'inactive', 'retired')),
  monthly_fee numeric(12,2) not null check (monthly_fee >= 0),
  due_date date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint members_names_not_blank check (btrim(name) <> '' and btrim(surname) <> ''),
  constraint members_carnet_not_blank check (btrim(carnet) <> '')
);

create table public.monthly_fees (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete restrict,
  period_start date not null,
  period_end date not null,
  due_date date not null,
  amount numeric(12,2) not null check (amount >= 0),
  paid_amount numeric(12,2) not null default 0 check (paid_amount >= 0),
  status public.fee_status not null default 'pending',
  created_at timestamptz not null default now(),
  constraint monthly_fees_period_valid check (period_start <= period_end),
  constraint monthly_fees_not_overpaid check (paid_amount <= amount),
  constraint monthly_fees_member_period_unique unique (member_id, period_start)
);

create table public.attendance (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete restrict,
  attendance_date date not null default (now() at time zone 'America/La_Paz')::date,
  source text not null default 'staff' check (source in ('staff', 'qr')),
  registered_by uuid references public.profiles(id),
  registered_at timestamptz not null default now(),
  constraint attendance_member_day_unique unique (member_id, attendance_date)
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete restrict,
  payment_date date not null default (now() at time zone 'America/La_Paz')::date,
  amount numeric(12,2) not null check (amount > 0),
  method public.payment_method not null,
  receipt_number text,
  observations text,
  recorded_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create table public.payment_allocations (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments(id) on delete restrict,
  monthly_fee_id uuid not null references public.monthly_fees(id) on delete restrict,
  amount numeric(12,2) not null check (amount > 0),
  created_at timestamptz not null default now()
);

create table public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id),
  action text not null,
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index members_category_status_idx on public.members(category_id, status);
create index attendance_date_idx on public.attendance(attendance_date);
create index payments_member_date_idx on public.payments(member_id, payment_date);
create index monthly_fees_member_due_idx on public.monthly_fees(member_id, due_date, status);
create index payment_allocations_payment_idx on public.payment_allocations(payment_id);
create index activity_logs_actor_created_idx on public.activity_logs(actor_id, created_at);

create or replace function public.current_app_role()
returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
  from public.profiles as p
  where p.id = (select auth.uid())
    and p.is_active = true
$$;

create or replace function public.is_academy_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.current_app_role() = 'admin'::public.app_role
$$;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, role)
  values (
    new.id,
    coalesce(nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''), new.email, 'Usuario'),
    'secretary'::public.app_role
  );
  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_auth_user();

create or replace function public.create_initial_monthly_fee()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.monthly_fees (member_id, period_start, period_end, due_date, amount)
  values (
    new.id,
    new.enrolled_at,
    greatest(new.enrolled_at, new.due_date - 1),
    new.due_date,
    new.monthly_fee
  );
  return new;
end;
$$;

create trigger members_initial_monthly_fee
after insert on public.members
for each row execute function public.create_initial_monthly_fee();

create or replace function public.record_payment(
  p_member_id uuid,
  p_amount numeric,
  p_method public.payment_method,
  p_payment_date date default (now() at time zone 'America/La_Paz')::date,
  p_receipt_number text default null,
  p_observations text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.app_role;
  v_member public.members%rowtype;
  v_fee public.monthly_fees%rowtype;
  v_payment_id uuid;
  v_available numeric(12,2);
  v_next_due date;
  v_period_start date;
begin
  v_role := public.current_app_role();
  if v_role is null or v_role not in ('admin'::public.app_role, 'secretary'::public.app_role) then
    raise exception 'No autorizado para registrar pagos';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'El importe debe ser mayor que cero';
  end if;

  select * into v_member
  from public.members
  where id = p_member_id and status = 'active'
  for update;
  if not found then
    raise exception 'Miembro activo no encontrado';
  end if;

  insert into public.payments (member_id, payment_date, amount, method, receipt_number, observations, recorded_by)
  values (p_member_id, p_payment_date, p_amount, p_method, p_receipt_number, p_observations, (select auth.uid()))
  returning id into v_payment_id;

  select * into v_fee
  from public.monthly_fees
  where member_id = p_member_id
    and status in ('pending'::public.fee_status, 'partial'::public.fee_status)
  order by due_date, created_at
  limit 1
  for update;

  if not found then
    v_period_start := v_member.due_date;
    v_next_due := (v_member.due_date + interval '1 month')::date;
    insert into public.monthly_fees (member_id, period_start, period_end, due_date, amount)
    values (p_member_id, v_period_start, v_next_due - 1, v_next_due, v_member.monthly_fee)
    returning * into v_fee;
  end if;

  v_available := v_fee.amount - v_fee.paid_amount;
  if v_available <= 0 then
    raise exception 'La mensualidad seleccionada no tiene saldo disponible';
  end if;
  if p_amount > v_available then
    raise exception 'El pago supera el saldo de la mensualidad actual';
  end if;

  update public.monthly_fees
  set paid_amount = paid_amount + p_amount,
      status = case
        when paid_amount + p_amount >= amount then 'paid'::public.fee_status
        else 'partial'::public.fee_status
      end
  where id = v_fee.id;

  insert into public.payment_allocations (payment_id, monthly_fee_id, amount)
  values (v_payment_id, v_fee.id, p_amount);

  if v_available = p_amount then
    v_next_due := (v_fee.due_date + interval '1 month')::date;
    update public.members
    set due_date = v_next_due,
        updated_at = now()
    where id = p_member_id;
    insert into public.monthly_fees (member_id, period_start, period_end, due_date, amount)
    values (p_member_id, v_fee.due_date, v_next_due - 1, v_next_due, v_member.monthly_fee)
    on conflict (member_id, period_start) do nothing;
  end if;

  insert into public.activity_logs (actor_id, action, entity_type, entity_id, metadata)
  values (
    (select auth.uid()),
    'payment_recorded',
    'payment',
    v_payment_id,
    jsonb_build_object('member_id', p_member_id, 'amount', p_amount, 'method', p_method)
  );

  return v_payment_id;
end;
$$;

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.members enable row level security;
alter table public.monthly_fees enable row level security;
alter table public.attendance enable row level security;
alter table public.payments enable row level security;
alter table public.payment_allocations enable row level security;
alter table public.activity_logs enable row level security;

create policy profiles_read_self_or_admin on public.profiles
for select to authenticated
using (id = (select auth.uid()) or public.is_academy_admin());
create policy profiles_update_admin on public.profiles
for update to authenticated
using (public.is_academy_admin())
with check (public.is_academy_admin());

create policy categories_read_authenticated on public.categories
for select to authenticated using (public.current_app_role() is not null);
create policy categories_admin_manage on public.categories
for all to authenticated
using (public.is_academy_admin())
with check (public.is_academy_admin());

create policy members_read_authenticated on public.members
for select to authenticated using (public.current_app_role() is not null);
create policy members_insert_staff on public.members
for insert to authenticated
with check (public.current_app_role() is not null);
create policy members_update_staff on public.members
for update to authenticated
using (public.current_app_role() is not null)
with check (public.current_app_role() is not null);

create policy monthly_fees_read_authenticated on public.monthly_fees
for select to authenticated using (public.current_app_role() is not null);
create policy attendance_read_authenticated on public.attendance
for select to authenticated using (public.current_app_role() is not null);
create policy attendance_insert_staff on public.attendance
for insert to authenticated
with check (public.current_app_role() is not null);
create policy payments_read_authenticated on public.payments
for select to authenticated using (public.current_app_role() is not null);
create policy allocations_read_authenticated on public.payment_allocations
for select to authenticated using (public.current_app_role() is not null);
create policy activity_logs_admin_read on public.activity_logs
for select to authenticated using (public.is_academy_admin());

revoke all on public.profiles, public.categories, public.members, public.monthly_fees,
  public.attendance, public.payments, public.payment_allocations, public.activity_logs
from anon, authenticated;

grant usage on schema public to authenticated;
grant select on public.profiles, public.categories, public.members, public.monthly_fees,
  public.attendance, public.payments, public.payment_allocations to authenticated;
grant update on public.profiles to authenticated;
grant insert, update on public.categories, public.members to authenticated;
grant insert on public.attendance to authenticated;
grant execute on function public.current_app_role() to authenticated;
grant execute on function public.is_academy_admin() to authenticated;
grant execute on function public.record_payment(uuid, numeric, public.payment_method, date, text, text) to authenticated;

revoke all on function public.handle_new_auth_user() from public, anon, authenticated;
revoke all on function public.create_initial_monthly_fee() from public, anon, authenticated;
revoke all on function public.record_payment(uuid, numeric, public.payment_method, date, text, text) from public, anon;
