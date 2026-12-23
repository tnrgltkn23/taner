-- =====================================================================
-- 0025 — Ana Sayfa ve skor sorgularını hızlandırma
-- Satır kuralları (RLS) kullanıcıyı her satır için yeniden soruyordu; 19 bin kayıtta sorgu 6-7 sn sürüyor,
-- 8 sn sınırına takılıyordu. (select ...) içine alınınca sorgu başına bir kez sorulur. Kimin neyi gördüğü değişmez.
-- =====================================================================
alter policy entries_select on public.entries
  using (user_id = (select public.current_user_id()) or (select public.is_admin()));

alter policy users_select on public.users
  using (id = (select public.current_user_id()) or (select public.is_admin())
    or (role = 'expert' and team_leader_id = (select public.leader_team())));

-- Toplamlar tabloya gitmeden bu dizinden okunur
create index if not exists entries_toplam_idx on public.entries (day, user_id, item) include (delta) where deleted_at is null;
