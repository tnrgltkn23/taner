-- 0011 — Gün sonu tahmini + haftalık/aylık karne
-- Yönetici tüm uzmanları, takım lideri yalnızca kendi takımını görür; uzman hiçbir satır görmez.
-- GSM numarası döndürülmez.

-- Bugünün takım × kalem toplamı ve son p_window dakikadaki kayıtlar (hız)
create or replace function public.day_pace(p_window int default 120)
returns table (team_leader_id uuid, item text, total bigint, recent bigint)
language sql stable security definer set search_path = public
as $$
  select u.team_leader_id, e.item, sum(e.delta)::bigint,
         coalesce(sum(e.delta) filter (where e.created_at >= now() - make_interval(mins => p_window)), 0)::bigint
  from entries e join users u on u.id = e.user_id
  where e.deleted_at is null and e.day = istanbul_today() and u.role = 'expert'
    and (is_admin() or u.team_leader_id = leader_team())
  group by 1, 2
$$;

-- Bugünün mola planına göre takım başına kalan vardiya dakikası ve son p_window dakikada çalışılan dakika
create or replace function public.day_shift(p_window int default 120)
returns table (team_leader_id uuid, remaining int, worked int, people int)
language sql stable security definer set search_path = public
as $$
  with t as (
    select (extract(hour from l) * 60 + extract(minute from l))::int as now_m, l::date as today
    from (select now() at time zone 'Europe/Istanbul' as l) x
  ), p as (
    select u.team_leader_id, t.now_m, (e.v->>'start')::int as s,
           case when (e.v->>'end')::int <= (e.v->>'start')::int then (e.v->>'end')::int + 1440 else (e.v->>'end')::int end as z
    from t
    join mola_plans m on m.date::text = t.today::text
    cross join lateral jsonb_array_elements(m.data->'employees') as e(v)
    join users u on u.role = 'expert' and u.active and u.full_name is not null and plan_key(u.full_name) = plan_key(e.v->>'name')
    where e.v->>'start' is not null and e.v->>'end' is not null
      and (is_admin() or u.team_leader_id = leader_team())
  )
  select team_leader_id,
         sum(greatest(0, z - greatest(s, now_m)))::int,
         sum(greatest(0, least(z, now_m) - greatest(s, now_m - p_window)))::int,
         count(*)::int
  from p group by 1
$$;

-- Karne: uzman × dönem dilimi (day / week / all) kalem toplamları ve 45 dk uyarı sayısı
create or replace function public.scorecard(p_from date, p_to date, p_bucket text default 'all')
returns table (user_id uuid, bucket date, totals jsonb, alerts int)
language sql stable security definer set search_path = public
as $$
  with v as (
    select id from users where role = 'expert' and (is_admin() or team_leader_id = leader_team())
  ), e as (
    select e.user_id,
           case p_bucket when 'day' then e.day when 'week' then date_trunc('week', e.day)::date else p_from end as bucket,
           e.item, sum(e.delta)::bigint as t
    from entries e join v on v.id = e.user_id
    where e.deleted_at is null and e.day between p_from and p_to
    group by 1, 2, 3
  ), ej as (
    select user_id, bucket, jsonb_object_agg(item, t) as totals from e group by 1, 2
  ), a as (
    select a.user_id,
           case p_bucket when 'day' then a.day when 'week' then date_trunc('week', a.day)::date else p_from end as bucket,
           count(*)::int as n
    from idle_alerts a join v on v.id = a.user_id
    where a.day between p_from and p_to
    group by 1, 2
  )
  select coalesce(ej.user_id, a.user_id), coalesce(ej.bucket, a.bucket), coalesce(ej.totals, '{}'::jsonb), coalesce(a.n, 0)
  from ej full join a on a.user_id = ej.user_id and a.bucket = ej.bucket
$$;

revoke all on function public.day_pace(int), public.day_shift(int), public.scorecard(date, date, text) from public, anon;
grant execute on function public.day_pace(int), public.day_shift(int), public.scorecard(date, date, text) to authenticated;
