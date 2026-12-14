-- 0021 — Günlük vardiyalar: yöneticinin yüklediği vardiya Excel'inden gelir. 45 dakika uyarısı ve gün sonu tahmini buradan okur.
-- s / z: gün içi dakika (gece vardiyasında z <= s). İkisi de null ise çalışmıyor, note nedenini taşır (OFF, RAPOR…).
create table if not exists public.shifts (
  user_id uuid not null references public.users(id),
  day     date not null,
  s       int check (s between 0 and 1439),
  z       int check (z between 0 and 1439),
  note    text check (length(note) <= 40),
  primary key (user_id, day),
  check ((s is null) = (z is null))
);
create index if not exists shifts_day on public.shifts (day);
alter table public.shifts enable row level security;
revoke all on public.shifts from anon, authenticated;
grant select on public.shifts to authenticated;
grant all on public.shifts to service_role;
drop policy if exists shifts_select on public.shifts;
create policy shifts_select on public.shifts for select to authenticated using (public.is_admin());
grant select (full_name) on public.users to authenticated; -- Excel'deki adla eşleştirme (satır kuralı aynı: uzman yalnız kendini görür)

-- Eski mola planlarındaki vardiyalar (bugün ve sonrası) taşınır
insert into public.shifts (user_id, day, s, z)
select distinct on (u.id, m.date) u.id, m.date::text::date, (e.v->>'start')::int, (e.v->>'end')::int
from public.mola_plans m cross join lateral jsonb_array_elements(m.data->'employees') as e(v)
join public.users u on u.role = 'expert' and u.full_name is not null and public.plan_key(u.full_name) = public.plan_key(e.v->>'name')
where e.v->>'start' is not null and e.v->>'end' is not null and m.date::text >= public.istanbul_today()::text
on conflict do nothing;

-- Excel yükleme: verilen günlerin tamamı yenisiyle değişir (tek işlemde)
create or replace function public.replace_shifts(p_days date[], p_rows jsonb, p_names jsonb default '[]')
returns int language plpgsql security definer set search_path = public
as $$
declare n int;
begin
  update users u set full_name = x.name from jsonb_to_recordset(p_names) as x(user_id uuid, name text) where u.id = x.user_id and u.role = 'expert';
  delete from shifts where day = any(p_days);
  insert into shifts (user_id, day, s, z, note)
  select x.user_id, x.day, x.s, x.z, x.note from jsonb_to_recordset(p_rows) as x(user_id uuid, day date, s int, z int, note text)
  join users u on u.id = x.user_id and u.role = 'expert' where x.day = any(p_days);
  get diagnostics n = row_count;
  delete from shifts where day < istanbul_today() - 90;
  return n;
end $$;

-- Bugün vardiyası olanlar (z: gece vardiyasında +1440)
create or replace function public.today_shifts()
returns table (user_id uuid, s int, z int)
language sql stable security definer set search_path = public
as $$
  select h.user_id, h.s, case when h.z <= h.s then h.z + 1440 else h.z end
  from shifts h join users u on u.id = h.user_id and u.role = 'expert' and u.active
  where h.day = istanbul_today() and h.s is not null
$$;

create or replace function public.idle_now()
returns table (user_id uuid, full_name text, team_leader_id uuid, last_entry_at timestamptz, minutes int)
language sql stable security definer set search_path = public
as $$
  with t as (
    select (extract(hour from l) * 60 + extract(minute from l))::int as now_m from (select now() at time zone 'Europe/Istanbul' as l) x
  ), q as (
    select u.id, coalesce(u.full_name, u.username) as full_name, u.team_leader_id, u.last_entry_at, t.now_m, p.s, p.z,
           greatest(p.s, case when u.last_entry_at is null then p.s
             else t.now_m - floor(extract(epoch from now() - u.last_entry_at) / 60)::int end) as ref
    from t cross join today_shifts() p join users u on u.id = p.user_id
  ), k as (
    select q.*, b.in_break, b.paid
    from q cross join lateral (
      select coalesce(bool_or(l.ended_at is null), false) as in_break,
             coalesce(sum(greatest(0, extract(epoch from coalesce(l.ended_at, now()) - greatest(l.started_at, now() - make_interval(mins => greatest(0, q.now_m - q.ref)))) / 60)), 0)::int as paid
      from break_logs l
      where l.user_id = q.id and not l.forgotten and l.started_at > now() - interval '1 day'
        and (l.ended_at is not null or l.started_at > now() - interval '4 hours')
    ) b
  )
  select k.id, k.full_name, k.team_leader_id, k.last_entry_at, k.now_m - k.ref - k.paid
  from k where k.now_m >= k.s and k.now_m <= k.z - 10 and not k.in_break
$$;

create or replace function public.day_shift(p_window int default 120)
returns table (team_leader_id uuid, remaining int, worked int, people int)
language sql stable security definer set search_path = public
as $$
  with t as (
    select (extract(hour from l) * 60 + extract(minute from l))::int as now_m from (select now() at time zone 'Europe/Istanbul' as l) x
  )
  select u.team_leader_id,
         sum(greatest(0, p.z - greatest(p.s, t.now_m)))::int,
         sum(greatest(0, least(p.z, t.now_m) - greatest(p.s, t.now_m - p_window)))::int,
         count(*)::int
  from t cross join today_shifts() p join users u on u.id = p.user_id
  where is_admin() or u.team_leader_id = leader_team()
  group by 1
$$;

revoke all on function public.replace_shifts(date[], jsonb, jsonb), public.today_shifts(), public.idle_now() from public, anon, authenticated;
grant execute on function public.replace_shifts(date[], jsonb, jsonb), public.today_shifts(), public.idle_now() to service_role;
revoke all on function public.day_shift(int) from public, anon;
grant execute on function public.day_shift(int) to authenticated;
