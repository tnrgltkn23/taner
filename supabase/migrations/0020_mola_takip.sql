-- 0020 — Mola takibi: uzman "Molaya çıktım / Moladan döndüm" ile kendi molasını kaydeder (normal mola ve yemek molası ayrı).
-- Saat sunucudan alınır. 4 saatten uzun açık kalan mola "kapatılmamış" sayılır, süreye eklenmez.
create table if not exists public.break_logs (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.users(id),
  kind       text not null check (kind in ('mola', 'yemek')),
  day        date not null default public.istanbul_today(),
  started_at timestamptz not null default now(),
  ended_at   timestamptz,
  forgotten  boolean not null default false,
  check (ended_at is null or ended_at >= started_at)
);
create unique index if not exists break_logs_one_open on public.break_logs (user_id) where ended_at is null;
create index if not exists break_logs_user_day on public.break_logs (user_id, day);
alter table public.break_logs enable row level security;
revoke all on public.break_logs from anon, authenticated;
grant select on public.break_logs to authenticated;
grant all on public.break_logs to service_role;
drop policy if exists break_logs_select on public.break_logs;
create policy break_logs_select on public.break_logs for select to authenticated using (user_id = public.current_user_id());

-- p_action: null (yalnızca oku) / 'start' / 'end'. Bugünün kayıtlarını, varsa dünden süren açık molayı ve sunucu saatini döndürür.
create or replace function public.my_breaks(p_action text default null, p_kind text default null)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare v_uid uuid; v_open break_logs%rowtype;
begin
  select id into v_uid from users where auth_user_id = auth.uid() and active and role = 'expert' for update;
  if v_uid is null then raise exception 'Yetkisiz işlem' using errcode = '42501'; end if;
  if p_action is not null and p_action not in ('start', 'end') then raise exception 'Geçersiz işlem'; end if;
  if p_action is not null and (select maintenance from settings where id = 1) then
    raise exception 'Sistem bakımda, lütfen daha sonra tekrar deneyin';
  end if;

  update break_logs set ended_at = started_at, forgotten = true
   where user_id = v_uid and ended_at is null and started_at < now() - interval '4 hours';
  select * into v_open from break_logs where user_id = v_uid and ended_at is null;

  if p_action = 'start' then
    if p_kind is null or p_kind not in ('mola', 'yemek') then raise exception 'Geçersiz mola türü'; end if;
    if v_open.id is null then insert into break_logs (user_id, kind) values (v_uid, p_kind);
    elsif v_open.kind <> p_kind then raise exception 'Önce süren moladan dönün'; end if;
  elsif p_action = 'end' and v_open.id is not null then
    update break_logs set ended_at = now() where id = v_open.id;
  end if;

  return jsonb_build_object('now', clock_timestamp(), 'day', istanbul_today(), 'rows', coalesce((
    select jsonb_agg(jsonb_build_object('kind', b.kind, 'day', b.day, 'started_at', b.started_at, 'ended_at', b.ended_at, 'forgotten', b.forgotten) order by b.started_at)
    from break_logs b where b.user_id = v_uid and (b.day = istanbul_today() or b.ended_at is null)), '[]'::jsonb));
end $$;
revoke all on function public.my_breaks(text, text) from public, anon;
grant execute on function public.my_breaks(text, text) to authenticated;

-- 45 dakika uyarısı: planlanan saatler yerine uzmanın gerçekten kullandığı molalar düşülür. Vardiya saati yüklü plandan okunur.
create or replace function public.idle_now()
returns table (user_id uuid, full_name text, team_leader_id uuid, last_entry_at timestamptz, minutes int)
language sql stable security definer set search_path = public
as $$
  with t as (
    select (extract(hour from l) * 60 + extract(minute from l))::int as now_m, l::date as today
    from (select now() at time zone 'Europe/Istanbul' as l) x
  ), p as (
    select u.id, u.full_name, u.team_leader_id, u.last_entry_at, t.now_m, (e.v->>'start')::int as s,
           case when (e.v->>'end')::int <= (e.v->>'start')::int then (e.v->>'end')::int + 1440 else (e.v->>'end')::int end as z
    from t
    join mola_plans m on m.date::text = t.today::text
    cross join lateral jsonb_array_elements(m.data->'employees') as e(v)
    join users u on u.role = 'expert' and u.active and u.full_name is not null and plan_key(u.full_name) = plan_key(e.v->>'name')
    where e.v->>'start' is not null and e.v->>'end' is not null
  ), q as (
    select p.*, greatest(p.s, case when p.last_entry_at is null then p.s
             else p.now_m - floor(extract(epoch from now() - p.last_entry_at) / 60)::int end) as ref
    from p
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
revoke all on function public.idle_now() from public, anon, authenticated;
grant execute on function public.idle_now() to service_role;
