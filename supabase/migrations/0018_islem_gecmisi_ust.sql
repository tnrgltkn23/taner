-- 0018 — Yönetici işlem geçmişini (admin_audit) yalnızca üst yönetici okur.
create or replace function public.is_super_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.users where auth_user_id = auth.uid() and active and role = 'admin' and is_super) $$;
revoke all on function public.is_super_admin() from public, anon;
grant execute on function public.is_super_admin() to authenticated;

drop policy if exists admin_audit_select on public.admin_audit;
create policy admin_audit_select on public.admin_audit for select to authenticated
  using (public.is_super_admin());
