-- 0019 — "Oranları düzelt": yalnızca üst yönetici; düzeltilen her uzman × gün için uzmana geri bildirim gider.
-- Örnek: "05.12.2026 tarihli site verilerinizde 484 İkna adediniz 10, resmi raporda 9. ..."
drop function if exists public.admin_sync_official(uuid, date, date, uuid[]);

create or replace function public.admin_sync_official(p_admin uuid, p_from date, p_to date, p_users uuid[] default null, p_sender text default 'Yönetici')
returns table (users_changed int, cells_changed int)
language plpgsql security definer set search_path = public
as $$
declare r record; v_diff int; v_cells int := 0; v_users uuid[] := '{}'; v_diffs jsonb := '[]'::jsonb;
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then
    raise exception 'Geçersiz tarih aralığı';
  end if;
  if not exists (select 1 from users where id = p_admin and role = 'admin' and is_super and active) then
    raise exception 'Bu işlemi yalnızca üst yönetici yapabilir' using errcode = '42501';
  end if;
  for r in
    with d as (
      select distinct ot.day, ot.user_id from official_totals ot
      join users u on u.id = ot.user_id and u.role = 'expert'
      where ot.day between p_from and p_to and ot.user_id is not null
        and (p_users is null or ot.user_id = any(p_users))
    ), i(item, ord) as (values ('pp_ikna', 1), ('pp_gecis', 2), ('pp_14271', 3), ('sd_ikna', 4), ('sd_iptal', 5), ('sd_17891', 6))
    select d.day, d.user_id, i.item, i.ord,
           coalesce((select sum(o.total) from official_totals o where o.day = d.day and o.user_id = d.user_id and o.item = i.item), 0)::int as want,
           coalesce((select sum(e.delta) from entries e where e.day = d.day and e.user_id = d.user_id and e.item = i.item and e.deleted_at is null), 0)::int as have
    from d cross join i
    order by d.user_id, d.day, i.ord
  loop
    if r.want <> r.have then
      v_diff := admin_set_count(p_admin, r.user_id, r.day, r.item, r.want);
      if v_diff <> 0 then
        v_cells := v_cells + 1;
        if not r.user_id = any(v_users) then v_users := v_users || r.user_id; end if;
        v_diffs := v_diffs || jsonb_build_object('u', r.user_id, 'd', r.day, 'o', r.ord,
          'l', case r.item when 'pp_ikna' then '484 İkna' when 'pp_gecis' then '484 Geçiş' when 'pp_14271' then '14271'
                           when 'sd_ikna' then '16234 İkna' when 'sd_iptal' then '16234 İptal' else '17891' end,
          'h', r.have, 'w', r.want);
      end if;
    end if;
  end loop;

  -- Her uzman × gün için tek geri bildirim
  insert into feedback (user_id, sender_id, sender_name, sender_role, message)
  select (x->>'u')::uuid, p_admin, p_sender, 'admin',
         to_char((x->>'d')::date, 'DD.MM.YYYY') || ' tarihli site verilerinizde '
         || string_agg((x->>'l') || ' adediniz ' || (x->>'h') || ', resmi raporda ' || (x->>'w'), '; ' order by (x->>'o')::int)
         || '. Site verileriniz resmi rapora göre düzeltildi.'
  from jsonb_array_elements(v_diffs) x
  group by x->>'u', x->>'d';

  return query select coalesce(array_length(v_users, 1), 0), v_cells;
end $$;
revoke all on function public.admin_sync_official(uuid, date, date, uuid[], text) from public, anon, authenticated;
grant execute on function public.admin_sync_official(uuid, date, date, uuid[], text) to service_role;
