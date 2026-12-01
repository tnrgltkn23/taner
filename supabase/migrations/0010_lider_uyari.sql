-- 0010 — Takım lideri girişi + 45 dakika uyarı kaydı

-- ---------------------------------------------------------------- Takım lideri hesabı
-- Lider hesabı: role = 'leader', team_leader_id = yönettiği takım. GSM numaralarını göremez
-- (entries tablosuna erişimi yoktur; yalnızca aşağıdaki toplam fonksiyonlarını çağırır).
alter table public.users drop constraint if exists users_role_check;
alter table public.users add constraint users_role_check check (role in ('admin', 'expert', 'leader'));
create unique index if not exists users_one_leader_per_team on public.users (team_leader_id) where role = 'leader' and active;

create or replace function public.leader_team()
returns uuid language sql stable security definer set search_path = public
as $$ select team_leader_id from public.users where auth_user_id = auth.uid() and active and role = 'leader' $$;

drop policy if exists users_select on public.users;
create policy users_select on public.users for select to authenticated
  using (id = public.current_user_id() or public.is_admin() or (role = 'expert' and team_leader_id = public.leader_team()));

drop policy if exists team_leaders_select on public.team_leaders;
create policy team_leaders_select on public.team_leaders for select to authenticated
  using (public.is_admin() or id = public.leader_team());

-- Liderin takımının toplamları. p_by_day: gün kırılımı, p_by_user: uzman kırılımı
create or replace function public.leader_totals(p_from date, p_to date, p_by_day boolean default false, p_by_user boolean default true, p_user uuid default null)
returns table (user_id uuid, day date, item text, total bigint)
language sql stable security definer set search_path = public
as $$
  select case when p_by_user then e.user_id end, case when p_by_day then e.day end, e.item, sum(e.delta)::bigint
  from entries e join users u on u.id = e.user_id
  where e.deleted_at is null and e.day between p_from and p_to
    and u.role = 'expert' and u.team_leader_id = leader_team()
    and (p_user is null or e.user_id = p_user)
  group by 1, 2, e.item
$$;

-- ---------------------------------------------------------------- 45 dakika uyarısı
create or replace function public.plan_key(n text)
returns text language sql immutable set search_path = public
as $$ select btrim(regexp_replace(lower(translate(coalesce(n, ''), 'İIıŞşĞğÜüÖöÇçÂâÎîÛû', 'iiissgguuooccaaiiuu')), '\s+', ' ', 'g')) $$;

-- Şu an vardiyada olup molada olmayan uzmanların kayıtsız geçen süresi (dakika, molalar hariç).
-- Mola bakımdaysa yalnızca vardiya saati esas alınır. Vardiyanın son 10 dakikası sayılmaz.
create or replace function public.idle_now()
returns table (user_id uuid, full_name text, team_leader_id uuid, last_entry_at timestamptz, minutes int)
language sql stable security definer set search_path = public
as $$
  with t as (
    select (extract(hour from l) * 60 + extract(minute from l))::int as now_m, l::date as today,
           (select not mola_maintenance from settings where id = 1) as use_breaks
    from (select now() at time zone 'Europe/Istanbul' as l) x
  ), p as (
    select u.id, u.full_name, u.team_leader_id, u.last_entry_at, t.now_m, t.use_breaks, e.v,
           (e.v->>'start')::int as s, (e.v->>'end')::int as z0,
           (m.data->'settings'->>'breakMin')::int as bm, (m.data->'settings'->>'lunchMin')::int as lm
    from t
    join mola_plans m on m.date::text = t.today::text
    cross join lateral jsonb_array_elements(m.data->'employees') as e(v)
    join users u on u.role = 'expert' and u.active and u.full_name is not null and plan_key(u.full_name) = plan_key(e.v->>'name')
    where e.v->>'start' is not null and e.v->>'end' is not null
  ), q as (
    select p.*, p.z0 <= p.s as over_night, case when p.z0 <= p.s then p.z0 + 1440 else p.z0 end as z,
           greatest(p.s, case when p.last_entry_at is null then p.s
             else p.now_m - floor(extract(epoch from now() - p.last_entry_at) / 60)::int end) as ref
    from p
  ), k as (
    select q.*, b.in_break, b.paid
    from q cross join lateral (
      select coalesce(bool_or(q.now_m >= y.a and q.now_m < y.a + y.len), false) as in_break,
             coalesce(sum(greatest(0, least(y.a + y.len, q.now_m) - greatest(y.a, q.ref))), 0)::int as paid
      from (
        select case when q.over_night and x.m < q.s then x.m + 1440 else x.m end as a, x.len
        from (
          select j.value::text::int as m, q.bm as len from jsonb_array_elements(q.v->'breaks') as j(value) where jsonb_typeof(j.value) = 'number'
          union all
          select (q.v->>'lunch')::int, q.lm where q.v->>'lunch' is not null
        ) x where q.use_breaks
      ) y
    ) b
  )
  select k.id, k.full_name, k.team_leader_id, k.last_entry_at, k.now_m - k.ref - k.paid
  from k where k.now_m >= k.s and k.now_m <= k.z - 10 and not k.in_break
$$;

-- Her kayıtsızlık dönemi tek satır: "since" o dönemin başladığı son kayıttır
create table if not exists public.idle_alerts (
  user_id  uuid not null references public.users(id),
  day      date not null,
  since    timestamptz not null,
  first_at timestamptz not null default now(),
  minutes  int not null,
  primary key (user_id, day, since)
);
create index if not exists idle_alerts_day_idx on public.idle_alerts (day);
alter table public.idle_alerts enable row level security;
revoke all on public.idle_alerts from anon, authenticated;
grant select on public.idle_alerts to authenticated;
grant all on public.idle_alerts to service_role;
drop policy if exists idle_alerts_select on public.idle_alerts;
create policy idle_alerts_select on public.idle_alerts for select to authenticated
  using (public.is_admin() or user_id in (select u.id from public.users u where u.role = 'expert' and u.team_leader_id = public.leader_team()));

create or replace function public.record_idle()
returns int language plpgsql security definer set search_path = public
as $$
declare n int;
begin
  insert into idle_alerts as a (user_id, day, since, minutes)
  select i.user_id, istanbul_today(), coalesce(i.last_entry_at, 'epoch'::timestamptz), max(i.minutes)
  from idle_now() i where i.minutes >= 45 group by 1, 2, 3
  on conflict (user_id, day, since) do update set minutes = greatest(a.minutes, excluded.minutes);
  get diagnostics n = row_count;
  delete from idle_alerts where day < istanbul_today() - 90;
  return n;
end $$;

revoke all on function public.leader_team(), public.leader_totals(date, date, boolean, boolean, uuid), public.plan_key(text),
  public.idle_now(), public.record_idle() from public, anon, authenticated;
grant execute on function public.leader_team(), public.leader_totals(date, date, boolean, boolean, uuid) to authenticated;
grant execute on function public.idle_now(), public.record_idle(), public.plan_key(text) to service_role;

select cron.schedule('uzman-hedef-uyari-kaydi', '*/5 * * * *', $job$select public.record_idle()$job$);
