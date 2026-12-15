-- 0023 — Mola bakım modu geri geldi: kapalıyken uzman yüklenen mola planını görür, açıkken "Molaya çıktım / Moladan döndüm" sayaçlarını kullanır.
-- 45 dakika uyarısı: sayaçtaki molalar her zaman, plandaki molalar yalnızca bakım modu kapalıyken düşülür.
create or replace function public.idle_now()
returns table (user_id uuid, full_name text, team_leader_id uuid, last_entry_at timestamptz, minutes int)
language sql stable security definer set search_path = public
as $$
  with t as (
    select (extract(hour from l) * 60 + extract(minute from l))::int as now_m, l::date as today,
           coalesce((select not mola_maintenance from settings where id = 1), true) as use_plan
    from (select now() at time zone 'Europe/Istanbul' as l) x
  ), q as (
    select u.id, coalesce(u.full_name, u.username) as full_name, u.full_name as fn, u.team_leader_id, u.last_entry_at, t.now_m, t.today, t.use_plan, p.s, p.z,
           greatest(p.s, case when u.last_entry_at is null then p.s
             else t.now_m - floor(extract(epoch from now() - u.last_entry_at) / 60)::int end) as ref
    from t cross join today_shifts() p join users u on u.id = p.user_id
  ), k as (
    select q.*, b.in_break, b.paid, pl.in_plan, pl.plan_paid
    from q cross join lateral (
      select coalesce(bool_or(l.ended_at is null), false) as in_break,
             coalesce(sum(greatest(0, extract(epoch from coalesce(l.ended_at, now()) - greatest(l.started_at, now() - make_interval(mins => greatest(0, q.now_m - q.ref)))) / 60)), 0)::int as paid
      from break_logs l
      where l.user_id = q.id and not l.forgotten and l.started_at > now() - interval '1 day'
        and (l.ended_at is not null or l.started_at > now() - interval '4 hours')
    ) b
    cross join lateral (
      select coalesce(bool_or(q.now_m >= y.a and q.now_m < y.a + y.len), false) as in_plan,
             coalesce(sum(greatest(0, least(y.a + y.len, q.now_m) - greatest(y.a, q.ref))), 0)::int as plan_paid
      from (
        select case when q.z > 1439 and x.mm < q.s then x.mm + 1440 else x.mm end as a, x.len
        from mola_plans m
        cross join lateral jsonb_array_elements(m.data->'employees') as e(v)
        cross join lateral (
          select j.value::text::int as mm, (m.data->'settings'->>'breakMin')::int as len from jsonb_array_elements(e.v->'breaks') as j(value) where jsonb_typeof(j.value) = 'number'
          union all
          select (e.v->>'lunch')::int, (m.data->'settings'->>'lunchMin')::int where e.v->>'lunch' is not null
        ) x
        where q.use_plan and q.fn is not null and m.date::text = q.today::text and plan_key(e.v->>'name') = plan_key(q.fn)
      ) y
    ) pl
  )
  select k.id, k.full_name, k.team_leader_id, k.last_entry_at, k.now_m - k.ref - k.paid - k.plan_paid
  from k where k.now_m >= k.s and k.now_m <= k.z - 10 and not k.in_break and not k.in_plan
$$;

revoke all on function public.idle_now() from public, anon, authenticated;
grant execute on function public.idle_now() to service_role;
