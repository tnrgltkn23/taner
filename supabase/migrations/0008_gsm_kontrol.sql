-- Rastgele GSM girişini engelleme: kurallar sunucuda da uygulanır (ekran: public/js/gsm.js ile aynı)
create or replace function public.gsm_invalid(p_gsm text)
returns boolean language sql immutable set search_path = public
as $$
  select p_gsm !~ '^5(0[0-9]|1[0-9]|3[0-9]|4[0-9]|5[0-59]|61)[0-9]{7}$'
      or p_gsm ~ '([0-9])\1{5}'
      or p_gsm ~ '([0-9]{2})\1{3}'
      or p_gsm ~ '([0-9]{3})\1{2}'
      or (select count(distinct c) from regexp_split_to_table(p_gsm, '') c) <= 2
      or exists (select 1 from generate_series(1, 5) i
                  where strpos('01234567890123456789', substr(p_gsm, i, 6)) > 0
                     or strpos('98765432109876543210', substr(p_gsm, i, 6)) > 0)
$$;

create or replace function public.gsm_similar(a text, b text)
returns boolean language sql immutable set search_path = public
as $$
  select a <> b and (select count(*) from generate_series(1, 10) i where substr(a, i, 1) <> substr(b, i, 1)) <= 2
$$;

create or replace function public.add_entry(p_item text, p_gsm text, p_force boolean default false)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid;
  v_day date := istanbul_today();
  v_dup int;
  v_id  bigint;
  v_at  timestamptz;
begin
  select id into v_uid from users where auth_user_id = auth.uid() and active and role = 'expert';
  if v_uid is null then raise exception 'Yetkisiz işlem' using errcode = '42501'; end if;
  if (select maintenance from settings where id = 1) then
    raise exception 'Sistem bakımda, lütfen daha sonra tekrar deneyin';
  end if;
  if p_item is null or p_item not in ('pp_ikna', 'pp_gecis', 'pp_14271', 'sd_ikna', 'sd_iptal', 'sd_17891') then
    raise exception 'Geçersiz kalem';
  end if;
  if p_gsm is null or p_gsm !~ '^[0-9]{10}$' then
    raise exception 'GSM numarası 10 haneli olmalıdır';
  end if;
  if gsm_invalid(p_gsm) then
    raise exception 'Bu numara geçerli bir GSM numarası değil. Müşterinin numarasını kontrol edin.';
  end if;

  if not coalesce(p_force, false) then
    select count(*) into v_dup from entries
     where user_id = v_uid and day = v_day and gsm = p_gsm and deleted_at is null;
    if v_dup > 0 then
      return jsonb_build_object('status', 'duplicate', 'count', v_dup);
    end if;
    if exists (select 1 from entries where user_id = v_uid and day = v_day and deleted_at is null
                  and gsm is not null and gsm_similar(gsm, p_gsm)) then
      return jsonb_build_object('status', 'duplicate', 'similar', true);
    end if;
  end if;

  insert into entries (user_id, item, gsm, delta, source, day, created_by)
  values (v_uid, p_item, p_gsm, 1, 'user', v_day, v_uid)
  returning id, created_at into v_id, v_at;

  update users set last_entry_at = v_at where id = v_uid;
  return jsonb_build_object('status', 'ok', 'id', v_id, 'created_at', v_at);
end $$;

revoke execute on function public.gsm_invalid(text), public.gsm_similar(text, text) from public, anon, authenticated;
