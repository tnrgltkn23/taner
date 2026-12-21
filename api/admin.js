// Yönetici işlemleri. Her istek sunucuda doğrulanır (JWT -> kullanıcı -> rol = admin)
// ve yönetici işlem geçmişine (admin_audit) yazılır.
import {
  handler, HttpError, adminClient, check, requireAdmin, audit, normUsername, hashPassword, verifyPassword,
  USERNAME_RE, USER_PASSWORD_RE, UUID_RE, ITEMS, tooMany, recordAttempt, LOCK, adminPassword,
} from './_lib/core.js';
import { runBackup, listBackups, backupUrl } from './_lib/backup.js';

const uuid = (v, name = 'kullanıcı') => {
  if (!UUID_RE.test(String(v || ''))) throw new HttpError(400, `Geçersiz ${name}`);
  return String(v);
};
const isoDate = (v) => {
  const s = String(v || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new HttpError(400, 'Geçersiz tarih');
  return s;
};
const percent = (v, name) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 100) throw new HttpError(400, `${name} 0-100 arasında olmalı`);
  return Math.round(n * 100) / 10000; // %65 -> 0.65
};

const optUuid = (v, name) => (v === null || v === undefined || v === '' ? null : uuid(v, name));
const trTime = (d) => d.toLocaleTimeString('tr-TR', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit' });
const trDate = (d) => d.toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long' });
const instant = (v, name) => {
  const d = new Date(String(v || ''));
  if (Number.isNaN(d.getTime())) throw new HttpError(400, `Geçersiz ${name}`);
  return d;
};

async function teamLeaderById(id) {
  const t = check(await adminClient().from('team_leaders').select('id, name').eq('id', id).maybeSingle());
  if (!t) throw new HttpError(404, 'Takım lideri bulunamadı');
  return t;
}

// Kolay tahmin edilen şifreler (11111, 12345, 54321 …) lider hesabında kabul edilmez
const weakPin = (p) => /^(\d)\1+$/.test(p) || '01234567890'.includes(p) || '09876543210'.includes(p);
function leaderPassword(v) {
  const p = String(v || '');
  if (!USER_PASSWORD_RE.test(p)) throw new HttpError(400, 'Şifre 5 haneli rakam olmalıdır');
  if (weakPin(p)) throw new HttpError(400, 'Bu şifre çok kolay. Başka bir 5 haneli şifre girin');
  return p;
}
async function leaderById(id) {
  const u = check(await adminClient().from('users').select('id, username, role, active, team_leader_id').eq('id', id).maybeSingle());
  if (!u || u.role !== 'leader' || !u.active) throw new HttpError(404, 'Takım lideri hesabı bulunamadı');
  return u;
}
async function closeAccount(id) {
  check(await adminClient().from('users').update({ active: false, updated_at: new Date().toISOString() }).eq('id', id));
  check(await adminClient().rpc('revoke_auth_sessions', { p_user: id }));
}

async function expertById(id) {
  const u = check(await adminClient().from('users').select('id, username, role, active').eq('id', id).maybeSingle());
  if (!u || u.role !== 'expert') throw new HttpError(404, 'Kullanıcı bulunamadı');
  return u;
}

// Yarışma hedef metni: "484 İkna'da 10, 16234 İkna'da 5 ve toplam 20 ikna"
function contestGoal(pp, sd, total) {
  const parts = [];
  if (pp !== null) parts.push(`484 İkna'da ${pp}`);
  if (sd !== null) parts.push(`16234 İkna'da ${sd}`);
  if (total !== null) parts.push(`toplam ${total} ikna (484 İkna + 16234 İkna)`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} ve ${parts.at(-1)}` : parts[0];
}


const actions = {
  async create_user(me, b) {
    const username = normUsername(b.username);
    const password = String(b.password || '');
    if (!USERNAME_RE.test(username)) throw new HttpError(400, 'Kullanıcı adı yalnızca küçük harf, rakam ve . _ - içerebilir (Türkçe karakter yok)');
    if (!USER_PASSWORD_RE.test(password)) throw new HttpError(400, 'Şifre 5 haneli rakam olmalıdır');
    const teamId = optUuid(b.team_leader_id, 'takım lideri');
    const team = teamId ? await teamLeaderById(teamId) : null;
    const admin = adminClient();
    const existing = check(await admin.from('users').select('id, role, active').eq('username', username).maybeSingle());
    if (existing && (existing.active || existing.role !== 'expert')) throw new HttpError(409, 'Bu kullanıcı adı zaten kullanılıyor');
    let row;
    if (existing) {
      // Daha önce silinmiş kullanıcı geri eklenir; geçmiş verileri korunur
      row = check(await admin.from('users').update({ active: true, password_hash: hashPassword(password), team_leader_id: teamId, updated_at: new Date().toISOString() })
        .eq('id', existing.id).select('id, username').single());
    } else {
      row = check(await admin.from('users').insert({ username, role: 'expert', password_hash: hashPassword(password), team_leader_id: teamId })
        .select('id, username').single());
    }
    return { result: row, audit: { username, restored: Boolean(existing), team: team?.name || null } };
  },

  async set_team(me, b) {
    const u = await expertById(uuid(b.user_id));
    const teamId = optUuid(b.team_leader_id, 'takım lideri');
    const team = teamId ? await teamLeaderById(teamId) : null;
    check(await adminClient().from('users').update({ team_leader_id: teamId, updated_at: new Date().toISOString() }).eq('id', u.id));
    return { audit: { username: u.username, team: team?.name || null } };
  },

  // Vardiya Excel'i: verilen günlerin vardiyaları yenisiyle değişir. names: Excel'deki adı elle eşleştirilen uzmanlar
  async upload_shifts(me, b) {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date());
    const days = [...new Set((Array.isArray(b.days) ? b.days : []).map(isoDate))].sort();
    const rows = Array.isArray(b.rows) ? b.rows : [];
    if (!days.length || days.length > 62 || days[0] < today) throw new HttpError(400, 'Bugünden başlayan 1–62 günlük vardiya yükleyebilirsiniz');
    if (!rows.length || rows.length > 30000) throw new HttpError(400, 'Dosyada aktarılacak vardiya bulunamadı');
    const minute = (v) => Number.isInteger(v) && v >= 0 && v < 1440;
    const clean = new Map();
    for (const r of rows) {
      const user_id = uuid(r?.user_id), day = isoDate(r.day), off = r.s === null && r.z === null;
      if (!days.includes(day) || (!off && (!minute(r.s) || !minute(r.z) || r.s === r.z))) throw new HttpError(400, 'Dosyada geçersiz vardiya var');
      const k = `${user_id}|${day}`;
      if (clean.has(k)) throw new HttpError(400, 'Aynı uzman dosyada iki ayrı kişiyle eşleşiyor');
      clean.set(k, { user_id, day, s: r.s, z: r.z, note: off ? String(r.note || 'OFF').slice(0, 40) : null });
    }
    const names = (Array.isArray(b.names) ? b.names : []).slice(0, 500).map((x) => ({ user_id: uuid(x?.user_id), name: String(x.name || '').replace(/\s+/g, ' ').trim().slice(0, 100) })).filter((x) => x.name);
    const count = check(await adminClient().rpc('replace_shifts', { p_days: days, p_rows: [...clean.values()], p_names: names }));
    return { result: { count }, audit: { from: days[0], to: days.at(-1), count: new Set([...clean.values()].map((r) => r.user_id)).size } };
  },

  async create_team_leader(me, b) {
    const name = String(b.name || '').replace(/\s+/g, ' ').trim().toLocaleUpperCase('tr-TR');
    if (name.length < 2 || name.length > 60) throw new HttpError(400, 'Takım lideri adı 2-60 karakter olmalı');
    const row = check(await adminClient().from('team_leaders').insert({ name }).select('id, name').single());
    return { result: row, audit: { name } };
  },

  async delete_team_leader(me, b) {
    const t = await teamLeaderById(uuid(b.id, 'takım lideri'));
    for (const l of check(await adminClient().from('users').select('id').eq('role', 'leader').eq('active', true).eq('team_leader_id', t.id))) await closeAccount(l.id);
    check(await adminClient().from('team_leaders').delete().eq('id', t.id)); // kullanıcıların takımı boşalır
    return { audit: { name: t.name } };
  },

  // Takım lideri giriş hesabı: yalnızca kendi takımının toplamlarını görür
  async create_leader_login(me, b) {
    const t = await teamLeaderById(uuid(b.team_leader_id, 'takım lideri'));
    const username = normUsername(b.username);
    if (!USERNAME_RE.test(username)) throw new HttpError(400, 'Kullanıcı adı yalnızca küçük harf, rakam ve . _ - içerebilir (Türkçe karakter yok)');
    const password = leaderPassword(b.password);
    const db = adminClient();
    const own = check(await db.from('users').select('id').eq('role', 'leader').eq('active', true).eq('team_leader_id', t.id));
    if (own.length) throw new HttpError(409, 'Bu takım liderinin girişi zaten var');
    const existing = check(await db.from('users').select('id, role, active').eq('username', username).maybeSingle());
    if (existing && (existing.active || existing.role !== 'leader')) throw new HttpError(409, 'Bu kullanıcı adı zaten kullanılıyor');
    const row = { role: 'leader', active: true, password_hash: hashPassword(password), team_leader_id: t.id, updated_at: new Date().toISOString() };
    check(existing ? await db.from('users').update(row).eq('id', existing.id) : await db.from('users').insert({ username, ...row }));
    return { audit: { username, team: t.name } };
  },

  async set_leader_password(me, b) {
    const u = await leaderById(uuid(b.id));
    const password = leaderPassword(b.password);
    check(await adminClient().from('users').update({ password_hash: hashPassword(password), updated_at: new Date().toISOString() }).eq('id', u.id));
    check(await adminClient().rpc('revoke_auth_sessions', { p_user: u.id }));
    return { audit: { username: u.username } };
  },

  async delete_leader_login(me, b) {
    const u = await leaderById(uuid(b.id));
    await closeAccount(u.id);
    return { audit: { username: u.username } };
  },

  // Veritabanı yedeği (dosya indirme yalnızca üst yönetici: müşteri numaraları içerir)
  async backup_now() {
    const r = await runBackup();
    return { result: r, audit: r, name: 'db_backup' };
  },
  async list_backups() {
    return { result: await listBackups(), noAudit: true };
  },
  async download_backup(me, b) {
    if (!me.is_super) throw new HttpError(403, 'Yedeği yalnızca üst yönetici indirebilir');
    return { result: { url: await backupUrl(b.name) }, audit: { name: b.name } };
  },

  async create_contest(me, b) {
    const start = instant(b.starts_at, 'başlangıç saati');
    const end = instant(b.ends_at, 'bitiş saati');
    if (end <= start) throw new HttpError(400, 'Bitiş saati başlangıçtan sonra olmalı');
    if (end - start > 24 * 3600_000) throw new HttpError(400, 'Yarışma en fazla 24 saat sürebilir');
    if (end <= new Date()) throw new HttpError(400, 'Bitiş saati geçmişte olamaz');
    const num = (v, label) => {
      if (v === undefined || v === null || v === '') return null;
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > 10000) throw new HttpError(400, `${label} 1 veya daha büyük tam sayı olmalı`);
      return n;
    };
    const pp = num(b.pp_target, 'Post Pre ikna hedefi');
    const sd = num(b.sd_target, 'Savedesk ikna hedefi');
    const target = num(b.target, 'Toplam ikna hedefi');
    if (pp === null && sd === null && target === null) throw new HttpError(400, 'En az bir hedef girin');
    const prize = String(b.prize || '').replace(/\s+/g, ' ').trim();
    if (!prize || prize.length > 120) throw new HttpError(400, 'Ödül 1-120 karakter olmalı');
    const message = `${trDate(start)} ${trTime(start)}–${trTime(end)} arasında ${contestGoal(pp, sd, target)} yapana ${prize} verilecektir.`;
    const row = check(await adminClient().from('contests')
      .insert({ message, target, pp_target: pp, sd_target: sd, prize, starts_at: start.toISOString(), ends_at: end.toISOString(), created_by: me.id })
      .select('id, message').single());
    return { result: row, audit: { contest_id: row.id, message } };
  },

  async cancel_contest(me, b) {
    const id = Number(b.id);
    if (!Number.isInteger(id) || id < 1) throw new HttpError(400, 'Geçersiz yarışma');
    const rows = check(await adminClient().from('contests').update({ cancelled_at: new Date().toISOString() })
      .eq('id', id).is('cancelled_at', null).select('id, message'));
    if (!rows.length) throw new HttpError(404, 'Yarışma bulunamadı veya zaten iptal edilmiş');
    return { audit: { contest_id: id, message: rows[0].message } };
  },

  // Gizli ekran: yalnızca üst yönetici (7899). Okuma işlemi denetim kaydına yazılmaz.
  async list_admin_logins(me) {
    if (!me.is_super) throw new HttpError(403, 'Bu ekran yalnızca üst yönetici içindir');
    const rows = check(await adminClient().from('admin_logins')
      .select('id, ip, user_agent, created_at, user:users(username, is_super)')
      .order('created_at', { ascending: false }).limit(500));
    return { result: rows, noAudit: true };
  },

  // Resmi rapor: tarayıcı Excel'i kişi × gün × kalem toplamlarına indirger; burada kaydedilir.
  // Yüklenen günlerin eski resmi verisi silinip yenisiyle değiştirilir (düzeltilmiş rapor yüklenebilir).
  async upload_official(me, b) {
    if (!me.is_super) throw new HttpError(403, 'Resmi rapor yalnızca üst yönetici içindir');
    const filename = String(b.filename || 'rapor').slice(0, 200);
    const rows = Array.isArray(b.rows) ? b.rows : [];
    if (!rows.length || rows.length > 50000) throw new HttpError(400, 'Raporda aktarılacak satır bulunamadı');
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date());
    const clean = new Map();
    for (const r of rows) {
      const day = isoDate(r.day);
      const username = String(r.username || '').trim().toLowerCase();
      const total = Number(r.total);
      if (day >= today) continue; // bugünün verisi henüz tamamlanmadı
      if (!/^[a-z0-9._-]{2,60}$/.test(username) || !ITEMS.includes(r.item) || !Number.isInteger(total) || total < 0 || total > 100000) {
        throw new HttpError(400, 'Raporda geçersiz satır var');
      }
      const key = `${day}|${username}|${r.item}`;
      clean.set(key, { day, username, item: r.item, total: (clean.get(key)?.total || 0) + total });
    }
    if (!clean.size) throw new HttpError(400, 'Raporda dünden önceye ait veri bulunamadı');
    const db = adminClient();
    const users = check(await db.from('users').select('id, username').eq('role', 'expert'));
    const byName = new Map(users.map((u) => [u.username, u.id]));
    const list = [...clean.values()].map((r) => ({ ...r, user_id: byName.get(r.username) || null }));
    const days = [...new Set(list.map((r) => r.day))].sort();
    const matched = new Set(list.filter((r) => r.user_id).map((r) => r.username));

    const up = check(await db.from('official_uploads').insert({
      filename, day_from: days[0], day_to: days[days.length - 1], row_count: list.length, matched: matched.size, uploaded_by: me.id,
    }).select('id').single());
    check(await db.from('official_totals').delete().in('day', days));
    for (let i = 0; i < list.length; i += 1000) {
      check(await db.from('official_totals').insert(list.slice(i, i + 1000).map((r) => ({ ...r, upload_id: up.id }))));
    }
    return {
      result: { days: days.length, day_from: days[0], day_to: days[days.length - 1], rows: list.length, matched: matched.size },
      audit: { filename, day_from: days[0], day_to: days[days.length - 1], matched: matched.size },
    };
  },

  async delete_user(me, b) {
    const u = await expertById(uuid(b.id));
    const admin = adminClient();
    check(await admin.from('users').update({ active: false, updated_at: new Date().toISOString() }).eq('id', u.id));
    check(await admin.rpc('revoke_auth_sessions', { p_user: u.id }));
    return { audit: { username: u.username } };
  },

  async set_user_password(me, b) {
    const u = await expertById(uuid(b.id));
    const password = String(b.password || '');
    if (!USER_PASSWORD_RE.test(password)) throw new HttpError(400, 'Şifre 5 haneli rakam olmalıdır');
    const admin = adminClient();
    check(await admin.from('users').update({ password_hash: hashPassword(password), updated_at: new Date().toISOString() }).eq('id', u.id));
    check(await admin.rpc('revoke_auth_sessions', { p_user: u.id }));
    return { audit: { username: u.username } };
  },

  async set_targets(me, b) {
    const postpre_target = percent(b.postpre, 'Post Pre hedefi');
    const savedesk_target = percent(b.savedesk, 'Savedesk hedefi');
    check(await adminClient().from('settings')
      .update({ postpre_target, savedesk_target, updated_at: new Date().toISOString(), updated_by: me.id }).eq('id', 1));
    return { audit: { postpre: postpre_target, savedesk: savedesk_target } };
  },

  async set_maintenance(me, b) {
    const on = Boolean(b.on);
    check(await adminClient().from('settings')
      .update({ maintenance: on, updated_at: new Date().toISOString(), updated_by: me.id }).eq('id', 1));
    return { audit: { maintenance: on } };
  },

  // Mola bakım modu: açıkken uzmanlar "Molaya çıktım / Moladan döndüm" sayaçlarını kullanır, kapalıyken mola planını görür
  async set_mola_maintenance(me, b) {
    const on = Boolean(b.on);
    check(await adminClient().from('settings')
      .update({ mola_maintenance: on, updated_at: new Date().toISOString(), updated_by: me.id }).eq('id', 1));
    return { audit: { maintenance: on } };
  },

  async change_own_password(me, b) {
    const admin = adminClient();
    const row = check(await admin.from('users').select('password_hash').eq('id', me.id).single());
    if (!verifyPassword(String(b.current || ''), row.password_hash)) throw new HttpError(400, 'Mevcut şifre hatalı');
    const next = adminPassword(b.next);
    check(await admin.from('users').update({ password_hash: hashPassword(next), updated_at: new Date().toISOString() }).eq('id', me.id));
    return { audit: {} };
  },

  // Üst yönetici herkesi siteden çıkarır (kendi şifresiyle onaylar); kendi oturumu açık kalır
  async logout_all(me, b) {
    if (!me.is_super) throw new HttpError(403, 'Bu işlem yalnızca üst yönetici içindir');
    const key = `super:${me.id}`;
    if (await tooMany('admin_pw', key, 5, 15)) throw new HttpError(429, 'Çok fazla hatalı deneme. 15 dakika sonra tekrar deneyin.');
    const admin = adminClient();
    const own = check(await admin.from('users').select('password_hash').eq('id', me.id).single());
    if (!verifyPassword(String(b.current || ''), own.password_hash)) {
      await recordAttempt('admin_pw', key, false);
      throw new HttpError(400, 'Şifreniz hatalı');
    }
    const at = new Date().toISOString();
    check(await admin.from('settings').update({ sessions_reset_at: at, sessions_reset_by: me.id, updated_at: at, updated_by: me.id }).eq('id', 1));
    const sessions = check(await admin.rpc('revoke_all_sessions', { p_keep: me.id }));
    return { result: { sessions }, audit: { sessions } };
  },

  // Üst yönetici, diğer yöneticinin şifresini değiştirir (kendi şifresiyle onaylar); açık oturumlar kapanır
  async set_admin_password(me, b) {
    if (!me.is_super) throw new HttpError(403, 'Bu işlem yalnızca üst yönetici içindir');
    const id = uuid(b.id, 'yönetici');
    const next = adminPassword(b.next);
    const key = `super:${me.id}`;
    if (await tooMany('admin_pw', key, 5, 15)) throw new HttpError(429, 'Çok fazla hatalı deneme. 15 dakika sonra tekrar deneyin.');
    const admin = adminClient();
    const own = check(await admin.from('users').select('password_hash').eq('id', me.id).single());
    if (!verifyPassword(String(b.current || ''), own.password_hash)) {
      await recordAttempt('admin_pw', key, false);
      throw new HttpError(400, 'Kendi şifreniz hatalı');
    }
    // Yönetici girişi yalnızca şifreyle ayırt edilir: iki hesabın şifresi aynı olamaz
    if (verifyPassword(next, own.password_hash)) throw new HttpError(400, 'Yönetici şifresi sizin şifrenizle aynı olamaz');
    const u = check(await admin.from('users').select('id, username, role, active, is_super').eq('id', id).maybeSingle());
    if (!u || u.role !== 'admin' || u.is_super || !u.active) throw new HttpError(404, 'Yönetici bulunamadı');
    check(await admin.from('users').update({ password_hash: hashPassword(next), updated_at: new Date().toISOString() }).eq('id', u.id));
    check(await admin.rpc('revoke_auth_sessions', { p_user: u.id }));
    return { audit: { username: u.username } };
  },

  async set_count(me, b) {
    const u = await expertById(uuid(b.user_id));
    const day = isoDate(b.day);
    const item = String(b.item || '');
    if (!ITEMS.includes(item)) throw new HttpError(400, 'Geçersiz kalem');
    const value = Number(b.value);
    if (!Number.isInteger(value) || value < 0 || value > 100000) throw new HttpError(400, 'Adet 0 veya pozitif tam sayı olmalı');
    const diff = check(await adminClient().rpc('admin_set_count', { p_admin: me.id, p_user: u.id, p_day: day, p_item: item, p_value: value }));
    return { result: { diff }, audit: { username: u.username, day, item, value, diff } };
  },

  // Resmi rapora eşitle: raporu olan günlerde raporda adı geçen uzmanların adetleri resmi adede çekilir
  async sync_official(me, b) {
    if (!me.is_super) throw new HttpError(403, 'Oranları düzelt yalnızca üst yönetici içindir');
    const from = isoDate(b.from);
    const to = isoDate(b.to);
    if (to < from) throw new HttpError(400, 'Geçersiz tarih aralığı');
    if ((Date.parse(to) - Date.parse(from)) / 86400_000 > 62) throw new HttpError(400, 'En fazla 2 aylık dönem düzeltilebilir');
    let ids = null;
    if (Array.isArray(b.user_ids)) {
      if (b.user_ids.length > 2000) throw new HttpError(400, 'Çok fazla kullanıcı');
      ids = b.user_ids.map((x) => uuid(x));
      if (!ids.length) return { result: { users_changed: 0, cells_changed: 0 }, noAudit: true };
    }
    const rows = check(await adminClient().rpc('admin_sync_official', { p_admin: me.id, p_from: from, p_to: to, p_users: ids, p_sender: me.username }));
    const r = rows?.[0] || { users_changed: 0, cells_changed: 0 };
    return { result: r, audit: { from, to, users: r.users_changed, cells: r.cells_changed } };
  },

  // Geri bildirim: bir veya birden çok uzmana mesaj
  async send_feedback(me, b) {
    const message = String(b.message || '').replace(/\r\n/g, '\n').trim();
    if (!message || message.length > 1000) throw new HttpError(400, 'Mesaj 1-1000 karakter olmalı');
    if (!Array.isArray(b.user_ids) || !b.user_ids.length || b.user_ids.length > 500) throw new HttpError(400, 'Alıcı seçin');
    const ids = [...new Set(b.user_ids.map((x) => uuid(x)))];
    const found = check(await adminClient().from('users').select('id, username').in('id', ids).eq('role', 'expert').eq('active', true));
    if (!found.length) throw new HttpError(404, 'Alıcı bulunamadı');
    // Gönderen: takım lideri kendi adıyla (takım adı), yönetici kullanıcı adıyla görünür
    let senderName = me.username; let senderRole = me.role;
    if (me.role === 'leader' && me.team_leader_id) {
      const t = check(await adminClient().from('team_leaders').select('name').eq('id', me.team_leader_id).maybeSingle());
      if (t?.name) senderName = t.name;
    }
    // Üst yönetici gönderen adını seçebilir: kendi adı, "Yönetici" ya da bir takım lideri
    if (b.sender) {
      if (!me.is_super) throw new HttpError(403, 'Gönderen seçimi yalnızca üst yönetici içindir');
      if (b.sender === 'genel') { senderName = 'Yönetici'; senderRole = 'admin'; }
      else {
        const t = check(await adminClient().from('team_leaders').select('name').eq('id', uuid(b.sender)).maybeSingle());
        if (!t?.name) throw new HttpError(404, 'Takım lideri bulunamadı');
        senderName = t.name; senderRole = 'leader';
      }
    }
    check(await adminClient().from('feedback').insert(found.map((u) => ({ user_id: u.id, sender_id: me.id, sender_name: senderName, sender_role: senderRole, message }))));
    return { result: { sent: found.length }, audit: { to: found.length === 1 ? found[0].username : `${found.length} kullanıcı`, sender: senderName, message: message.slice(0, 120) } };
  },

  // Giriş kilitleri (ayrıntı: LOCK, _lib/core.js). Kısa kilit yalnızca hatalı denenen ağdan girişi kapatır;
  // günlük kilit hesabı her yerden kapatır.
  async list_locks() {
    const now = Date.now(), short = LOCK.min * 60_000, day = LOCK.dayHours * 3600_000;
    const rows = check(await adminClient().from('auth_attempts').select('key, created_at')
      .eq('kind', 'user').eq('success', false).gte('created_at', new Date(now - day).toISOString()).order('created_at').limit(10000));
    const by = new Map();
    for (const r of rows) (by.get(r.key) || by.set(r.key, []).get(r.key)).push(Date.parse(r.created_at));
    const users = new Map(); let ipLocks = 0; let ipUntil = 0;
    const add = (name, until, wide) => {
      const u = users.get(name) || { username: name, until: 0, day: false };
      u.until = Math.max(u.until, until); u.day ||= wide; users.set(name, u);
    };
    for (const [key, all] of by) {
      if (key.startsWith('u:')) {
        if (all.length >= LOCK.day) add(key.slice(2), all[all.length - LOCK.day] + day, true);
        continue;
      }
      const ts = all.filter((t) => t > now - short);
      if (key.startsWith('ui:') && ts.length >= LOCK.userIp) add(key.slice(3, key.lastIndexOf('|')), ts[ts.length - LOCK.userIp] + short, false);
      else if (key.startsWith('ip:') && ts.length >= LOCK.ip) { ipLocks += 1; ipUntil = Math.max(ipUntil, ts[ts.length - LOCK.ip] + short); }
    }
    const list = [...users.values()].map((u) => ({ ...u, until: new Date(u.until).toISOString() }))
      .sort((a, b) => a.username.localeCompare(b.username, 'tr'));
    return { result: { users: list, ip_locks: ipLocks, ip_until: ipLocks ? new Date(ipUntil).toISOString() : null }, noAudit: true };
  },
  async unlock_login(me, b) {
    const del = () => adminClient().from('auth_attempts').delete().eq('kind', 'user').eq('success', false);
    if (b.network) {
      check(await del().like('key', 'ip:%'));
      return { audit: { network: true } };
    }
    const username = String(b.username || '');
    if (!USERNAME_RE.test(username)) throw new HttpError(400, 'Geçersiz kullanıcı adı');
    check(await del().eq('key', `u:${username}`));
    check(await del().like('key', `ui:${username.replace(/[\\_%]/g, '\\$&')}|%`));
    return { audit: { username } };
  },

  async delete_entry(me, b) {
    const id = Number(b.id);
    if (!Number.isInteger(id) || id < 1) throw new HttpError(400, 'Geçersiz kayıt');
    const rows = check(await adminClient().from('entries')
      .update({ deleted_at: new Date().toISOString(), deleted_by: me.id })
      .eq('id', id).is('deleted_at', null).select('id, user_id, item, day, gsm'));
    if (!rows.length) throw new HttpError(404, 'Kayıt bulunamadı veya zaten silinmiş');
    const r = rows[0];
    return { audit: { entry_id: id, user_id: r.user_id, item: r.item, day: r.day } };
  },
};

export default handler(['POST'], async (req, body) => {
  const me = await requireAdmin(req);
  const action = String(body.action || '');
  const fn = Object.hasOwn(actions, action) ? actions[action] : null;
  if (!fn) throw new HttpError(400, 'Bilinmeyen işlem');
  const out = (await fn(me, body)) || {};
  if (!out.noAudit) await audit(me.id, out.name || action, out.audit || {});
  return { ok: true, ...(out.result !== undefined ? { result: out.result } : {}) };
});
