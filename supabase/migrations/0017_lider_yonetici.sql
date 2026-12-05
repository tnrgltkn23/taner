-- 0017 — Takım liderleri normal yönetici yetkilerine sahip (tüm takımlar). Üst yönetici işlemleri is_super ile ayrı kalır.
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.users where auth_user_id = auth.uid() and active and role in ('admin', 'leader')) $$;

-- Geri bildirimde gönderenin rolü (uzman ekranında "Takım lideri" / "Yönetici")
alter table public.feedback add column if not exists sender_role text not null default 'admin' check (sender_role in ('admin', 'leader'));
