-- 0025 geri alma: kurallar eski yazımına döner, dizin kaldırılır
alter policy entries_select on public.entries using (user_id = public.current_user_id() or public.is_admin());
alter policy users_select on public.users
  using (id = public.current_user_id() or public.is_admin() or (role = 'expert' and team_leader_id = public.leader_team()));
drop index if exists public.entries_toplam_idx;
