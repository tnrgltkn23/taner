// Vercel Cron: her gece 2 aydan eski GSM numaralarını siler (adetler korunur) ve veritabanını yedekler.
import { handler, HttpError, adminClient, check, audit, CRON_SECRET, safeEqual } from '../_lib/core.js';
import { runBackup } from '../_lib/backup.js';

export default handler(['GET', 'POST'], async (req) => {
  const secret = CRON_SECRET();
  if (!secret || !safeEqual(req.headers.authorization || '', `Bearer ${secret}`)) throw new HttpError(401, 'Yetkisiz');
  const purged = check(await adminClient().rpc('purge_old_gsm'));
  const backup = await runBackup();
  await audit(null, 'db_backup', { ...backup, auto: true });
  return { ok: true, purged_gsm: purged, backup };
});
