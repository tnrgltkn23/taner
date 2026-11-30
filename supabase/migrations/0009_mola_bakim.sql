-- Mola bakım modu: açıkken uzmanlar Molam sekmesinde plan yerine WhatsApp yönlendirmesini görür
alter table public.settings add column if not exists mola_maintenance boolean not null default false;
