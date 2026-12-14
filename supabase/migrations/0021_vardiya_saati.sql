-- 0021 — Uzmanın sabit vardiya saati (Ayarlar'dan girilir, gün içi dakika). 45 dakika uyarısı ve gün sonu tahmini buradan okur.
-- shift_manual: yönetici elle girdi. Aşağıda eski plandan doldurulanlar false kalır; yüklü plan varsa o gün için plan geçerlidir.
alter table public.users add column if not exists shift_start int check (shift_start between 0 and 1439);
alter table public.users add column if not exists shift_end int check (shift_end between 0 and 1439);
alter table public.users add column if not exists shift_manual boolean not null default false;
grant select (shift_start, shift_end) on public.users to authenticated;

-- Başlangıç değeri: kişinin yer aldığı en son mola planındaki vardiya saati
update public.users u set shift_start = p.s, shift_end = p.z
from (
  select distinct on (plan_key(e.v->>'name')) plan_key(e.v->>'name') as k, (e.v->>'start')::int as s, (e.v->>'end')::int as z
  from public.mola_plans m cross join lateral jsonb_array_elements(m.data->'employees') as e(v)
  where e.v->>'start' is not null and e.v->>'end' is not null and e.v->>'start' <> e.v->>'end'
  order by plan_key(e.v->>'name'), m.date desc
) p
where u.role = 'expert' and u.full_name is not null and plan_key(u.full_name) = p.k and u.shift_start is null and not u.shift_manual;

-- Bugünün vardiyaları (z: gece vardiyasında +1440). Planda olmayan uzman ancak bugün kayıt ya da mola girdiyse çalışıyor sayılır (izin günü uyarı çıkmasın).
create or replace function public.today_shifts()
returns table (user_id uuid, s int, z int)
language sql stable security definer set search_path = public
as $$
  with p as (
    select distinct on (u.id) u.id, (e.v->>'start')::int as a, (e.v->>'end')::int as b
    from mola_plans m
    cross join lateral jsonb_array_elements(m.data->'employees') as e(v)
    join users u on u.role = 'expert' and u.active and u.full_name is not null and plan_key(u.full_name) = plan_key(e.v->>'name')
    where m.date::text = istanbul_today()::text and e.v->>'start' is not null and e.v->>'end' is not null
  ), x as (
    select u.id, case when u.shift_manual or p.id is null then u.shift_start else p.a end as a,
                 case when u.shift_manual or p.id is null then u.shift_end else p.b end as b
    from users u left join p on p.id = u.id
    where u.role = 'expert' and u.active
      and (p.id is not null
        or exists (select 1 from entries e where e.user_id = u.id and e.day = istanbul_today() and e.deleted_at is null)
        or exists (select 1 from break_logs l where l.user_id = u.id and l.day = istanbul_today()))
  )
  select x.id, x.a, case when x.b <= x.a then x.b + 1440 else x.b end from x where x.a is not null and x.b is not null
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

revoke all on function public.today_shifts(), public.idle_now() from public, anon, authenticated;
grant execute on function public.today_shifts(), public.idle_now() to service_role;
revoke all on function public.day_shift(int) from public, anon;
grant execute on function public.day_shift(int) to authenticated;
