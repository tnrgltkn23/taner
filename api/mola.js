// Kayıt girmeyenler uyarısı: vardiyada olup molada olmayan ve IDLE_LIMIT dakikadır kayıt girmeyen uzmanlar
import { handler, HttpError, adminClient, check, getCaller } from './_lib/core.js';
import { IDLE_LIMIT } from '../public/js/coach.js';

export default handler(['GET'], async (req) => {
  if (String(req.query?.r || '').replace(/^\/+|\/+$/g, '') !== 'admin/idle') throw new HttpError(404, 'Bulunamadı.');
  const u = await getCaller(req);
  if (u.role !== 'admin' && u.role !== 'leader') throw new HttpError(403, 'Bu ekran yöneticiler içindir');
  const list = check(await adminClient().rpc('idle_now'))
    .filter((x) => x.minutes >= IDLE_LIMIT)
    .map((x) => ({ id: x.user_id, name: x.full_name, team: x.team_leader_id, minutes: x.minutes }));
  return { list: list.sort((x, y) => y.minutes - x.minutes) };
});
