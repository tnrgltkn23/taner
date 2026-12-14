-- 0022 — Mola aşımı: tek mola en çok 10 dk, tek yemek molası en çok 30 dk, günlük toplam hak 90 dk.
-- Ayrı kayıt tutulmaz; aşımlar break_logs'tan hesaplanır. Sınırlar tarayıcıda public/js/coach.js içinde de yazılıdır.
create or replace function public.break_limit(p_kind text)
returns int language sql immutable set search_path = public
as $$ select case p_kind when 'mola' then 600 when 'yemek' then 1800 else 5400 end $$; -- saniye; 'gun' = günlük hak

-- Tek tek molalar. Kapatılmadan 4 saati geçen mola süreye eklenmez ama aşım sayılır.
create or replace function public.break_items(p_from date, p_to date)
returns table (user_id uuid, day date, kind text, started_at timestamptz, is_open boolean, forgotten boolean, secs int, is_over boolean)
language sql stable security definer set search_path = public
as $$
  select x.user_id, x.day, x.kind, x.started_at, x.ended_at is null and not x.f, x.f, case when x.f then 0 else x.n end, x.f or x.n > break_limit(x.kind)
  from (
    select l.*, l.forgotten or (l.ended_at is null and l.started_at < now() - interval '4 hours') as f,
           floor(extract(epoch from coalesce(l.ended_at, now()) - l.started_at))::int as n
    from break_logs l where l.day between p_from and p_to
  ) x
$$;

-- Yönetici uyarısı: şu an sınırını aşmış süren molalar + bugün 90 dakikayı dolduranlar ('gun')
create or replace function public.break_over_now()
returns table (user_id uuid, full_name text, team_leader_id uuid, kind text, since timestamptz, secs int)
language sql stable security definer set search_path = public
as $$
  with i as (select * from break_items(istanbul_today() - 1, istanbul_today())), x as (
    select i.user_id, i.kind, i.started_at as since, i.secs from i where i.is_open and i.is_over
    union all
    select i.user_id, 'gun', min(i.started_at), sum(i.secs)::int from i where i.day = istanbul_today() group by 1 having sum(i.secs) >= break_limit('gun')
  )
  select u.id, coalesce(u.full_name, u.username), u.team_leader_id, x.kind, x.since, x.secs
  from x join users u on u.id = x.user_id and u.role = 'expert' and u.active
$$;

-- Yönetici ekranı: seçilen günde aşımı olan uzmanlar
create or replace function public.break_report(p_day date)
returns table (user_id uuid, mola_secs int, yemek_secs int, day_over boolean, items jsonb)
language sql stable security definer set search_path = public
as $$
  select i.user_id, coalesce(sum(i.secs) filter (where i.kind = 'mola'), 0)::int, coalesce(sum(i.secs) filter (where i.kind = 'yemek'), 0)::int,
         sum(i.secs) >= break_limit('gun'),
         coalesce(jsonb_agg(jsonb_build_object('kind', i.kind, 'at', i.started_at, 'secs', i.secs, 'open', i.is_open, 'forgotten', i.forgotten) order by i.started_at) filter (where i.is_over), '[]'::jsonb)
  from break_items(p_day, p_day) i join users u on u.id = i.user_id and u.role = 'expert'
  where is_admin() or u.team_leader_id = leader_team()
  group by 1 having bool_or(i.is_over) or sum(i.secs) >= break_limit('gun')
$$;

-- Karne: mola aşımı sayıları eklendi (dönüş sütunları değiştiği için yeniden oluşturulur)
drop function if exists public.scorecard(date, date, text);
create function public.scorecard(p_from date, p_to date, p_bucket text default 'all')
returns table (user_id uuid, bucket date, totals jsonb, alerts int, mola_over int, yemek_over int, day_over int)
language sql stable security definer set search_path = public
as $$
  with v as (
    select id from users where role = 'expert' and (is_admin() or team_leader_id = leader_team() or id = current_user_id())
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
  ), bd as (
    select i.user_id, i.day, count(*) filter (where i.is_over and i.kind = 'mola') as m, count(*) filter (where i.is_over and i.kind = 'yemek') as y,
           (sum(i.secs) >= break_limit('gun'))::int as g
    from break_items(p_from, p_to) i join v on v.id = i.user_id group by 1, 2
  ), b as (
    select bd.user_id, case p_bucket when 'day' then bd.day when 'week' then date_trunc('week', bd.day)::date else p_from end as bucket,
           sum(bd.m)::int as m, sum(bd.y)::int as y, sum(bd.g)::int as g
    from bd group by 1, 2 having sum(bd.m) + sum(bd.y) + sum(bd.g) > 0
  ), k as (
    select ej.user_id, ej.bucket from ej union select a.user_id, a.bucket from a union select b.user_id, b.bucket from b
  )
  select k.user_id, k.bucket, coalesce(ej.totals, '{}'::jsonb), coalesce(a.n, 0), coalesce(b.m, 0), coalesce(b.y, 0), coalesce(b.g, 0)
  from k left join ej on ej.user_id = k.user_id and ej.bucket = k.bucket
         left join a on a.user_id = k.user_id and a.bucket = k.bucket
         left join b on b.user_id = k.user_id and b.bucket = k.bucket
$$;

revoke all on function public.break_limit(text), public.break_items(date, date), public.break_over_now(), public.break_report(date), public.scorecard(date, date, text) from public, anon, authenticated;
grant execute on function public.break_over_now() to service_role;
grant execute on function public.break_report(date), public.scorecard(date, date, text) to authenticated;
