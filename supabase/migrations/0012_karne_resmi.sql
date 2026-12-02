-- 0012 — Karne resmi rapora göre: kalem toplamları official_totals'tan (site kayıtları değil).
-- 45 dk uyarı sayısı idle_alerts'ten gelmeye devam eder. Yönetici hepsini, takım lideri kendi takımını görür.
create or replace function public.scorecard(p_from date, p_to date, p_bucket text default 'all')
returns table (user_id uuid, bucket date, totals jsonb, alerts int)
language sql stable security definer set search_path = public
as $$
  with v as (
    select id from users where role = 'expert' and (is_admin() or team_leader_id = leader_team())
  ), e as (
    select o.user_id,
           case p_bucket when 'day' then o.day when 'week' then date_trunc('week', o.day)::date else p_from end as bucket,
           o.item, sum(o.total)::bigint as t
    from official_totals o join v on v.id = o.user_id
    where o.day between p_from and p_to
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
revoke all on function public.scorecard(date, date, text) from public, anon;
grant execute on function public.scorecard(date, date, text) to authenticated;
