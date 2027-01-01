-- =====================================================================
--  Active Gymnastics – Supabase setup
--  Paste this whole file into Supabase → SQL Editor → New query → Run.
--  Safe to run again.
-- =====================================================================

-- 1) One table holds everything the app saves (girls, teachers, groups,
--    attendance, payments, to-dos, documents, settings).
--    Each row belongs to one user; "data" holds the details as JSON.
create table if not exists public.records (
  user_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  store      text        not null,   -- students, teachers, classes, att, pay, tpay, todos, docs, settings
  id         text        not null,
  data       jsonb       not null default '{}'::jsonb,
  updated    bigint      not null default 0,      -- when it was changed on the phone (ms)
  deleted    boolean     not null default false,
  synced_at  timestamptz not null default now(),  -- set by the server on every save
  primary key (user_id, store, id)
);
create index if not exists records_user_synced_idx on public.records (user_id, synced_at);

-- The server stamps every insert/update, so phones can ask "what changed since…?",
-- and keeps the newest version when two phones change the same thing.
create or replace function public.records_touch()
returns trigger language plpgsql
set search_path = ''
as $$
begin
  -- never let an older change (from a phone that was offline) overwrite a newer one
  if tg_op = 'UPDATE' and new.updated < old.updated then
    return null;
  end if;
  new.synced_at := clock_timestamp();
  return new;
end;
$$;
drop trigger if exists records_touch on public.records;
create trigger records_touch
  before insert or update on public.records
  for each row execute function public.records_touch();

-- 2) Security: every user can only see and change their own rows.
alter table public.records enable row level security;

drop policy if exists "records: read own"   on public.records;
drop policy if exists "records: add own"    on public.records;
drop policy if exists "records: change own" on public.records;
drop policy if exists "records: delete own" on public.records;
create policy "records: read own"   on public.records for select to authenticated using ((select auth.uid()) = user_id);
create policy "records: add own"    on public.records for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "records: change own" on public.records for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "records: delete own" on public.records for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on public.records from anon;
grant select, insert, update, delete on public.records to authenticated;

-- 3) File storage for voice notes and documents (private bucket).
--    Files are kept in a folder named after the user's id.
insert into storage.buckets (id, name, public)
values ('files', 'files', false)
on conflict (id) do nothing;

drop policy if exists "files: read own"   on storage.objects;
drop policy if exists "files: add own"    on storage.objects;
drop policy if exists "files: change own" on storage.objects;
drop policy if exists "files: delete own" on storage.objects;
create policy "files: read own" on storage.objects for select to authenticated
  using (bucket_id = 'files' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "files: add own" on storage.objects for insert to authenticated
  with check (bucket_id = 'files' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "files: change own" on storage.objects for update to authenticated
  using (bucket_id = 'files' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'files' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "files: delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'files' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- 4) Easy-to-read views, so you can look at your data in the Table Editor
--    or query it in the SQL Editor. (They follow the same security rules.)
--    (Views hold no data, so dropping and recreating them is safe.
--     Every column except the name may be empty.)
drop view if exists public.girls;
create view public.girls with (security_invoker = true) as
select r.data ->> 'name'   as name,
       nullif(r.data ->> 'birthday', '')::date as birthday,
       date_part('year', age(nullif(r.data ->> 'birthday', '')::date))::int as age,
       r.data ->> 'phone'  as phone,
       r.data ->> 'email'  as email,
       r.data ->> 'address'  as address,
       r.data ->> 'momName'  as mother,
       r.data ->> 'momPhone' as mother_phone,
       r.data ->> 'dadName'  as father,
       r.data ->> 'dadPhone' as father_phone,
       r.data ->> 'parent' as parent,
       r.data ->> 'emName'   as emergency_contact,
       r.data ->> 'emPhone'  as emergency_phone,
       r.data ->> 'medical'  as medical,
       case when cl.group_name is null then 'Not active' else 'Active' end as status,   -- not active = in no class
       cl.group_name,   -- all her classes, e.g. 'Beginners, Advanced'
       cl.location,
       coalesce((r.data ->> 'waiver')::boolean, false) as waiver_signed,
       r.data ->> 'notes'  as notes,
       r.data ->> 'joined' as joined,
       r.user_id, r.id
from public.records r
left join lateral (
  select string_agg(c.data ->> 'name', ', ' order by (c.data ->> 'day')::int, c.data ->> 'start') as group_name,
         string_agg(distinct c.data ->> 'location', ', ') as location
  from public.records c
  where c.user_id = r.user_id and c.store = 'classes' and not c.deleted
    and c.id in (select jsonb_array_elements_text(
          case when jsonb_typeof(r.data -> 'classIds') = 'array' then r.data -> 'classIds'
               else jsonb_build_array(r.data ->> 'classId') end))
) cl on true
where r.store = 'students' and not r.deleted;

drop view if exists public.teachers;
create view public.teachers with (security_invoker = true) as
select data ->> 'name'  as name,
       nullif(data ->> 'birthday', '')::date as birthday,
       data ->> 'phone' as phone,
       data ->> 'email' as email,
       nullif(data ->> 'rate', '')::numeric as pay_per_class,
       data ->> 'notes' as notes,
       user_id, id
from public.records
where store = 'teachers' and not deleted;

create or replace view public.classes with (security_invoker = true) as
select c.data ->> 'name'     as name,
       c.data ->> 'location' as location,
       (array['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'])[(c.data ->> 'day')::int + 1] as day,
       c.data ->> 'start' as starts,
       c.data ->> 'end'   as ends,
       t.data ->> 'name'  as teacher,
       coalesce((c.data ->> 'waiver')::boolean, true) as needs_waiver,
       c.user_id, c.id
from public.records c
left join public.records t
  on t.user_id = c.user_id and t.store = 'teachers' and t.id = c.data ->> 'teacherId' and not t.deleted
where c.store = 'classes' and not c.deleted;

create or replace view public.attendance with (security_invoker = true) as
select (a.data ->> 'date')::date as class_date,
       c.data ->> 'name'     as group_name,
       c.data ->> 'location' as location,
       s.data ->> 'name'     as girl,
       a.user_id
from public.records a
cross join lateral jsonb_array_elements_text(coalesce(a.data -> 'present', '[]'::jsonb)) as p(student_id)
left join public.records c on c.user_id = a.user_id and c.store = 'classes'  and c.id = a.data ->> 'classId'
left join public.records s on s.user_id = a.user_id and s.store = 'students' and s.id = p.student_id
where a.store = 'att' and not a.deleted and not coalesce((a.data ->> 'off')::boolean, false);   -- off = the class didn't happen

create or replace view public.payments with (security_invoker = true) as
select p.data ->> 'month'  as month,
       s.data ->> 'name'   as girl,
       nullif(p.data ->> 'amount', '')::numeric as amount,
       p.data ->> 'method' as paid_with,
       (p.data ->> 'date')::date as date_paid,
       p.data ->> 'note'   as note,
       p.user_id,
       coalesce((p.data ->> 'partial')::boolean, false) as paid_part
from public.records p
left join public.records s on s.user_id = p.user_id and s.store = 'students' and s.id = p.data ->> 'studentId'
where p.store = 'pay' and not p.deleted and coalesce((p.data ->> 'paid')::boolean, false);

create or replace view public.teacher_payments with (security_invoker = true) as
select t.data ->> 'name' as teacher,
       (p.data ->> 'date')::date as date_paid,
       nullif(p.data ->> 'amount', '')::numeric as amount,
       p.data ->> 'method' as paid_with,
       p.data ->> 'note'   as note,
       p.user_id
from public.records p
left join public.records t on t.user_id = p.user_id and t.store = 'teachers' and t.id = p.data ->> 'teacherId'
where p.store = 'tpay' and not p.deleted;

create or replace view public.lesson_plans with (security_invoker = true) as
select (p.data ->> 'date')::date as class_date,
       c.data ->> 'name'     as group_name,
       c.data ->> 'location' as location,
       p.data ->> 'text'     as plan,
       p.user_id
from public.records p
left join public.records c on c.user_id = p.user_id and c.store = 'classes' and c.id = p.data ->> 'classId'
where p.store = 'plans' and not p.deleted;

revoke all on public.girls, public.teachers, public.classes, public.attendance, public.payments, public.teacher_payments, public.lesson_plans from anon;
grant select on public.girls, public.teachers, public.classes, public.attendance, public.payments, public.teacher_payments, public.lesson_plans to authenticated;

-- 5) Keep-awake ping. Supabase pauses free projects after a week without activity.
--    A free service (cron-job.org) calls this every few days so the database stays awake.
--    It only returns the current time – it cannot read or change any of your data.
create or replace function public.keep_alive()
returns timestamptz
language sql
stable
set search_path = ''
as $$ select now() $$;
revoke all on function public.keep_alive() from public;
grant execute on function public.keep_alive() to anon, authenticated;

-- 6) Hours by email
-- Active Gymnastics: lets the Gmail script add teachers' hours emails. Safe to run again.
-- It can only ADD emails, and only with the private code that the app made.
create or replace function public.add_hours_mail(token text, mails jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare uid uuid; n integer;
begin
  if token is null or length(token) < 40 then raise exception 'wrong code'; end if;
  select r.user_id into uid from public.records r
   where r.store = 'settings' and r.id = 'main' and not r.deleted and r.data ->> 'mailToken' = token limit 1;
  if uid is null then raise exception 'wrong code'; end if;
  insert into public.records (user_id, store, id, data, updated)
  select uid, 'mail', left(m ->> 'id', 80),
         jsonb_build_object('id', left(m ->> 'id', 80), 'from', left(m ->> 'from', 200), 'name', left(m ->> 'name', 200),
                            'subject', left(m ->> 'subject', 200), 'text', left(m ->> 'text', 2000), 'at', (m ->> 'at')::bigint),
         (extract(epoch from clock_timestamp()) * 1000)::bigint
    from jsonb_array_elements(mails) with ordinality as e(m, i)
   where i <= 100 and m ->> 'id' ~ '^[A-Za-z0-9_-]+$'
  on conflict (user_id, store, id) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.add_hours_mail(text, jsonb) from public;
grant execute on function public.add_hours_mail(text, jsonb) to anon, authenticated;
