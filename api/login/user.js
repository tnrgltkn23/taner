// Uzman ve takım lideri girişi: kullanıcı adı + 5 haneli şifre.
import {
  handler, HttpError, adminClient, check, clientIp, normUsername, USERNAME_RE, USER_PASSWORD_RE,
  verifyPassword, DUMMY_HASH, tooMany, recordAttempt, mintSession, publicUser, getSettings, sleep, LOCK,
} from '../_lib/core.js';

export default handler(['POST'], async (req, body) => {
  const username = normUsername(body.username);
  const password = String(body.password || '');
  if (!USERNAME_RE.test(username)) throw new HttpError(400, 'Kullanıcı adı yalnızca küçük harf, rakam ve . _ - içerebilir');
  if (!USER_PASSWORD_RE.test(password)) throw new HttpError(400, 'Şifre 5 haneli rakam olmalıdır');

  const ip = clientIp(req);
  const admin = adminClient();
  // Birbirinden bağımsız kontroller aynı anda yapılır
  const keys = { user: `u:${username}`, userIp: `ui:${username}|${ip}`, ip: `ip:${ip}` };
  const [lockDay, lockUser, lockIp, settings, userRes] = await Promise.all([
    tooMany('user', keys.user, LOCK.day, LOCK.dayHours * 60),
    tooMany('user', keys.userIp, LOCK.userIp, LOCK.min),
    tooMany('user', keys.ip, LOCK.ip, LOCK.min),
    getSettings(),
    admin.from('users').select('id, username, role, active, auth_user_id, password_hash')
      .eq('username', username).in('role', ['expert', 'leader']).maybeSingle(),
  ]);
  if (lockDay) throw new HttpError(429, 'Bu hesap çok fazla hatalı deneme nedeniyle kilitlendi. Kilidi açması için yöneticinize başvurun.');
  if (lockUser || lockIp) throw new HttpError(429, `Çok fazla hatalı deneme. ${LOCK.min} dakika sonra tekrar deneyin.`);
  const user = check(userRes);
  if (settings.maintenance && user?.role !== 'leader') throw new HttpError(503, 'Sistem bakımda. Lütfen daha sonra tekrar deneyin.');

  const ok = verifyPassword(password, user?.password_hash || DUMMY_HASH) && user?.active;
  if (!ok) {
    await Promise.all([recordAttempt('user', keys.user, false), recordAttempt('user', keys.userIp, false), recordAttempt('user', keys.ip, false), sleep(300)]);
    throw new HttpError(401, 'Kullanıcı adı veya şifre hatalı');
  }

  const [session] = await Promise.all([mintSession(user), recordAttempt('user', keys.user, true)]);
  return { session, user: publicUser(user) };
});
