# Uzman Hedef Takip (v2)

Uzmanların günlük Post Pre ve Savedesk adetlerini GSM numarasıyla kaydettiği, yöneticinin anlık izleyip düzeltebildiği web uygulaması. Tasarım: `çalışma.xlsx`.

| | |
|---|---|
| Site | https://taner-eren.vercel.app |
| Yönetici | https://taner-eren.vercel.app/yonetici |
| Sağlık kontrolü | https://taner-eren.vercel.app/api/health |
| GitHub | https://github.com/tnrgltkn23/taner |
| Supabase | https://supabase.com/dashboard/project/mzppkijyczxctljopjqv |

## Ekranlar
**Uzman** (`/uzman`)
- **Günlük Skor:** 6 sayaç (484 İkna, 484 Geçiş, 14271, 16234 İkna, 16234 İptal, 17891); her "Ekle" için 10 haneli GSM, aynı GSM'de onay, 10 saniye içinde geri alma, hedefe göre oran.
- **Geçmiş Skorlarım, Karnem, Geri Bildirimlerim**
- **Mola Takip:** Günlük (mola ve yemek molası sayacı) ve Aylık (gün gün dakika).
- **İkna Rehberi** (`/ikna/`): videolar ve sunum.

**Yönetici ve takım lideri** (`/yonetici`)
- **Ana Sayfa:** genel oran, gün sonu tahmini, 45 dakikadır kayıt girmeyenler.
- **KPI Takip:** Günlük Skor, Geçmiş Skor, Karne, Resmi Rapor (yalnızca üst yönetici).
- **Geri Bildirim**
- **Ayarlar:** hedefler, bakım modu, kullanıcılar, vardiya Excel'i, takım liderleri, yarışmalar, yedekler, şifreler.
- **Giriş Kayıtları** (yalnızca üst yönetici)

45 dakika uyarısı ve gün sonu tahmini, Ayarlar'dan her hafta yüklenen vardiya Excel'ini okur. Vardiya yüklü değilse ikisi de çalışmaz.

## Oranlar
- Post Pre % = 484 İkna ÷ (484 İkna + 484 Geçiş + 14271)
- Savedesk % = 16234 İkna ÷ (16234 İkna + 16234 İptal + 17891)

## Güvenlik
- Şifreler PBKDF2-SHA256 hash olarak saklanır; `password_hash` sütunu tarayıcıya hiç açılmaz.
- Hatalı giriş sınırı: kullanıcı başına 15 dakikada 5, yönetici için IP başına 5.
- RLS: uzman yalnızca kendi kayıtlarını görür; yönetici herkesi görür.
- Uzman yazma işlemleri yalnızca `add_entry` / `undo_entry` veritabanı fonksiyonlarıyla; yönetici işlemleri `api/admin.js` (JWT + rol kontrolü + denetim kaydı).
- GSM numaraları 2 ay sonra otomatik silinir (adetler kalır): Vercel Cron `/api/cron/daily` + Supabase pg_cron.
- `SUPABASE_SECRET_KEY` ve `CRON_SECRET` yalnızca Vercel ortam değişkenlerinde.

## Kurulum
1. `supabase/migrations` altındaki dosyalar sırayla SQL Editor'de çalıştırılır. 0004 depoda yok; `mola_plans`, `portal_settings` ve `users.full_name` gibi alanları o ekliyordu.
2. Kullanıcılar yönetici panelinden eklenir (ilk yüklemede Dash listesi hash'lenmiş olarak ayrı bir SQL ile aktarıldı; o dosya depoda tutulmaz).
3. Vercel ortam değişkenleri: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `CRON_SECRET`.

## Ortamlar

| Ortam | Git dalı | Adres | Veritabanı (Supabase) |
|---|---|---|---|
| Canlı | `main` | https://taner-eren.vercel.app | `tanerr` (mzppkijyczxctljopjqv, eu-west-1) |
| Test | `dev` | https://taner-eren-git-dev-taner12.vercel.app | `uzman-hedef-test` (tubqampxxipwgeshftdu, eu-west-1) |

- Vercel ortam değişkenleri: canlı anahtarlar yalnızca **Production**, test anahtarları yalnızca **Preview → dev**.
- Test sitesi Vercel girişiyle korunur ve üstünde "TEST ORTAMI" etiketi görünür.
- Akış: değişiklik önce `dev` dalına gönderilir, test sitesinde denenir, sorun yoksa `main`'e birleştirilir.
- Test veritabanı `TEST-KURULUM.sql` (git dışında) ile kuruldu: şema + örnek kullanıcılar (`test1`, `test2`, yönetici).
