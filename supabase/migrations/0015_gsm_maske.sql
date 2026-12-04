-- 0015 — GSM maskeleme: veritabanında numaranın son 4 hanesi saklanmaz (ör. 532123****).
-- Aynı / benzer numara kontrolü gizli anahtarlı özetlerle (HMAC) sürer:
--   gsm_key  : tam numaranın özeti (aynı numara)
--   gsm_keys : herhangi 2 hanesi joker yapılmış 45 varyantın özeti (en fazla 2 hane farklı = benzer numara)
--   gsm_bad  : kural dışı (rastgele girilmiş) numara işareti — yalnızca maskelemeden önceki eski kayıtlarda olabilir
-- Anahtar private şemasında durur; istemciler erişemez.
create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.secrets (name text primary key, value text not null);
alter table private.secrets enable row level security;
revoke all on private.secrets from public, anon, authenticated;
insert into private.secrets values ('gsm', encode(extensions.gen_random_bytes(32), 'hex')) on conflict (name) do nothing;

create or replace function private.gsm_hash(p text)
returns text language sql stable security definer set search_path = public
as $$ select left(encode(extensions.hmac(p, (select value from private.secrets where name = 'gsm'), 'sha256'), 'hex'), 32) $$;

create or replace function private.gsm_keys(p text)
returns text[] language sql stable security definer set search_path = public
as $$
  select array_agg(private.gsm_hash(overlay(overlay(p placing '_' from i for 1) placing '_' from j for 1)) order by i, j)
  from generate_series(1, 9) i, generate_series(1, 10) j where j > i
$$;
revoke all on function private.gsm_hash(text), private.gsm_keys(text) from public, anon, authenticated;

create or replace function public.gsm_mask(p text)
returns text language sql immutable set search_path = public
as $$ select left(p, 6) || '****' $$;

alter table public.entries add column if not exists gsm_key text;
alter table public.entries add column if not exists gsm_keys text[];
alter table public.entries add column if not exists gsm_bad boolean not null default false;
alter table public.entries drop constraint if exists entries_gsm_check;

-- Önceden kaydedilen tüm numaralar: özetle, işaretle, maskele
update public.entries
   set gsm_key = private.gsm_hash(gsm), gsm_keys = private.gsm_keys(gsm), gsm_bad = gsm_invalid(gsm), gsm = gsm_mask(gsm)
 where gsm ~ '^[0-9]{10}$';

alter table public.entries add constraint entries_gsm_check check (gsm ~ '^[0-9]{6}\*{4}$');
drop index if exists public.entries_dup_idx;
create index if not exists entries_dup_idx on public.entries (user_id, day, gsm_key) where deleted_at is null;

create or replace function public.add_entry(p_item text, p_gsm text, p_force boolean default false)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid;
  v_day date := istanbul_today();
  v_dup int;
  v_id  bigint;
  v_at  timestamptz;
  v_key text;
  v_keys text[];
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
  v_key := private.gsm_hash(p_gsm);
  v_keys := private.gsm_keys(p_gsm);

  if not coalesce(p_force, false) then
    select count(*) into v_dup from entries
     where user_id = v_uid and day = v_day and gsm_key = v_key and deleted_at is null;
    if v_dup > 0 then
      return jsonb_build_object('status', 'duplicate', 'count', v_dup);
    end if;
    if exists (select 1 from entries where user_id = v_uid and day = v_day and deleted_at is null
                  and gsm_key <> v_key and gsm_keys && v_keys) then
      return jsonb_build_object('status', 'duplicate', 'similar', true);
    end if;
  end if;

  insert into entries (user_id, item, gsm, gsm_key, gsm_keys, delta, source, day, created_by)
  values (v_uid, p_item, gsm_mask(p_gsm), v_key, v_keys, 1, 'user', v_day, v_uid)
  returning id, created_at into v_id, v_at;

  update users set last_entry_at = v_at where id = v_uid;
  return jsonb_build_object('status', 'ok', 'id', v_id, 'created_at', v_at);
end $$;

-- Gece temizliği: 2 aydan eski GSM'ler (maske + özetler) + 90 günden eski yönetici giriş kayıtları
create or replace function public.purge_old_gsm()
returns int language plpgsql security definer set search_path = public
as $$
declare n int;
begin
  update entries set gsm = null, gsm_key = null, gsm_keys = null
   where (gsm is not null or gsm_key is not null) and created_at < now() - interval '2 months';
  get diagnostics n = row_count;
  delete from admin_logins where created_at < now() - interval '90 days';
  return n;
end $$;
revoke execute on function public.purge_old_gsm() from public, anon, authenticated;
grant execute on function public.purge_old_gsm() to service_role;
