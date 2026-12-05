-- 0016 — Resmi rapora eşitleme ("Oranları düzelt") ve yöneticiden uzmana geri bildirim.

-- Resmi raporu olan her gün, raporda adı geçen her uzmanın 6 kalemi resmi adede eşitlenir
-- (eksik kalem = 0). Fark yönetici düzeltmesi kaydı olarak eklenir; GSM'li kayıtlar silinmez.
-- Raporda o gün adı geçmeyen uzmana dokunulmaz. p_users verilirse yalnız o uzmanlar.
create or replace function public.admin_sync_official(p_admin uuid, p_from date, p_to date, p_users uuid[] default null)
returns table (users_changed int, cells_changed int)
language plpgsql security definer set search_path = public
as $$
declare r record; v_diff int; v_cells int := 0; v_users uuid[] := '{}';
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then
    raise exception 'Geçersiz tarih aralığı';
  end if;
  for r in
    with d as (
      select distinct ot.day, ot.user_id from official_totals ot
      join users u on u.id = ot.user_id and u.role = 'expert'
      where ot.day between p_from and p_to and ot.user_id is not null
        and (p_users is null or ot.user_id = any(p_users))
    ), i(item) as (values ('pp_ikna'), ('pp_gecis'), ('pp_14271'), ('sd_ikna'), ('sd_iptal'), ('sd_17891'))
    select d.day, d.user_id, i.item,
           coalesce((select sum(o.total) from official_totals o where o.day = d.day and o.user_id = d.user_id and o.item = i.item), 0)::int as want,
           coalesce((select sum(e.delta) from entries e where e.day = d.day and e.user_id = d.user_id and e.item = i.item and e.deleted_at is null), 0)::int as have
    from d cross join i
  loop
    if r.want <> r.have then
      v_diff := admin_set_count(p_admin, r.user_id, r.day, r.item, r.want);
      if v_diff <> 0 then
        v_cells := v_cells + 1;
        if not r.user_id = any(v_users) then v_users := v_users || r.user_id; end if;
      end if;
    end if;
  end loop;
  return query select coalesce(array_length(v_users, 1), 0), v_cells;
end $$;
revoke all on function public.admin_sync_official(uuid, date, date, uuid[]) from public, anon, authenticated;
grant execute on function public.admin_sync_official(uuid, date, date, uuid[]) to service_role;

-- Geri bildirimler: yalnızca sunucu (yönetici API'si) yazar; uzman kendininkini, yönetici hepsini okur
create table if not exists public.feedback (
  id          bigserial primary key,
  user_id     uuid not null references public.users(id) on delete cascade,
  sender_id   uuid references public.users(id),
  sender_name text not null,
  message     text not null check (length(btrim(message)) between 1 and 1000),
  created_at  timestamptz not null default now(),
  read_at     timestamptz
);
create index if not exists feedback_user_idx on public.feedback (user_id, created_at desc);
alter table public.feedback enable row level security;
revoke all on public.feedback from anon, authenticated;
grant select on public.feedback to authenticated;
drop policy if exists feedback_select on public.feedback;
create policy feedback_select on public.feedback for select to authenticated
  using (user_id = public.current_user_id() or public.is_admin());

-- Uzman kendi geri bildirimlerini okundu işaretler
create or replace function public.feedback_mark_read()
returns int language plpgsql security definer set search_path = public
as $$
declare n int;
begin
  update feedback set read_at = now() where user_id = current_user_id() and read_at is null;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.feedback_mark_read() from public, anon;
grant execute on function public.feedback_mark_read() to authenticated;

do $$ begin
  alter publication supabase_realtime add table public.feedback;
exception when duplicate_object then null;
end $$;
