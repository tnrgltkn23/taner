// Yönetici uyarıları. list: vardiyada olup molada olmayan ve IDLE_LIMIT dakikadır kayıt girmeyenler; breaks: mola aşımı ve günlük hakkını dolduranlar
import { handler, HttpError, adminClient, check, getCaller } from './_lib/core.js';
import { IDLE_LIMIT } from '../public/js/coach.js';

export default handler(['GET'], async (req) => {
  if (String(req.query?.r || '').replace(/^\/+|\/+$/g, '') !== 'admin/idle') throw new HttpError(404, 'Bulunamadı.');
  const u = await getCaller(req);
  if (u.role !== 'admin' && u.role !== 'leader') throw new HttpError(403, 'Bu ekran yöneticiler içindir');
  const db = adminClient();
  const [idle, over] = await Promise.all([db.rpc('idle_now').then(check), db.rpc('break_over_now').then(check)]);
  const list = idle
    .filter((x) => x.minutes >= IDLE_LIMIT)
    .map((x) => ({ id: x.user_id, name: x.full_name, team: x.team_leader_id, minutes: x.minutes }));
  const breaks = over.map((x) => ({ id: x.user_id, name: x.full_name, team: x.team_leader_id, kind: x.kind, since: x.since, secs: x.secs }));
  return { list: list.sort((x, y) => y.minutes - x.minutes), breaks: breaks.sort((x, y) => y.secs - x.secs) };
});
