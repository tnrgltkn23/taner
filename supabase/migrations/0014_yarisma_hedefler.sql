-- 0014 — Mini yarışmada 3 ayrı hedef: Post Pre ikna (484), Savedesk ikna (16234), toplam ikna.
-- Doldurulan her hedefe ulaşan kazanır; en az biri zorunlu. Eski yarışmalar "target" = toplam ikna olarak kalır.
alter table public.contests alter column target drop not null;
alter table public.contests add column if not exists pp_target int check (pp_target between 1 and 10000);
alter table public.contests add column if not exists sd_target int check (sd_target between 1 and 10000);
alter table public.contests drop constraint if exists contests_any_target;
alter table public.contests add constraint contests_any_target check (coalesce(pp_target, sd_target, target) is not null);
