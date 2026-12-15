-- Üst yönetici herkesi siteden çıkarır: güncellemeden sonra herkes yeniden giriş yapar.
-- sessions_reset_at'ten önce açılmış oturumlar istemcide kapatılır; yenileme anahtarları da silinir.
alter table public.settings add column if not exists sessions_reset_at timestamptz;
alter table public.settings add column if not exists sessions_reset_by uuid references public.users(id) on delete set null;

-- İşlemi yapan üst yöneticinin oturumları kalır, diğer tüm oturumlar silinir
create or replace function public.revoke_all_sessions(p_keep uuid)
returns integer language plpgsql security definer set search_path = public, auth
as $$
declare v_keep uuid; v_n integer;
begin
  select auth_user_id into v_keep from public.users where id = p_keep;
  delete from auth.sessions where user_id is distinct from v_keep;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public.revoke_all_sessions(uuid) from public, anon, authenticated;
grant execute on function public.revoke_all_sessions(uuid) to service_role;
