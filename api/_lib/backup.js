// Günlük veritabanı yedeği: tablolar gzip JSON olarak kapalı "yedek" deposuna yazılır.
// tam/   : şifre özetleri dahil (yalnızca sunucu okur, geri yükleme için)
// indir/ : şifre özetleri hariç (üst yöneticinin bilgisayarına indirdiği dosya)
import zlib from 'node:zlib';
import { HttpError, adminClient, dbError } from './core.js';

const BUCKET = 'yedek';
const KEEP_DAYS = 14;
const PAGE = 1000;
const TABLES = {
  users: ['id'], team_leaders: ['id'], settings: ['id'], entries: ['id'], contests: ['id'], mola_plans: ['date'], break_logs: ['id'], shifts: ['user_id', 'day'],
  official_uploads: ['id'], official_totals: ['day', 'username', 'item'], birthdays: ['name'], idle_alerts: ['user_id', 'day', 'since'], admin_audit: ['id'], feedback: ['id'],
};
const NAME_RE = /^\d{4}-\d{2}-\d{2}\.json\.gz$/;
const store = () => adminClient().storage.from(BUCKET);
const must = ({ data, error }) => { if (error) throw new HttpError(500, 'Yedek deposu: ' + error.message); return data; };

async function readTable(name, keys) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    let q = adminClient().from(name).select('*');
    for (const k of keys) q = q.order(k);
    const { data, error } = await q.range(from, from + PAGE - 1);
    if (error) throw dbError(error);
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}

export async function runBackup() {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date());
  const names = Object.keys(TABLES);
  const read = await Promise.all(names.map((n) => readTable(n, TABLES[n])));
  const data = Object.fromEntries(names.map((n, i) => [n, read[i]]));
  const pack = (tables) => zlib.gzipSync(JSON.stringify({ created_at: new Date().toISOString(), tables }));
  const full = pack(data);
  const safe = pack({ ...data, users: data.users.map(({ password_hash, ...u }) => u) });

  const { error } = await adminClient().storage.createBucket(BUCKET, { public: false });
  if (error && !/exist/i.test(error.message)) throw new HttpError(500, 'Yedek deposu: ' + error.message);
  const opt = { contentType: 'application/gzip', upsert: true };
  must(await store().upload(`tam/${day}.json.gz`, full, opt));
  must(await store().upload(`indir/${day}.json.gz`, safe, opt));

  // Saklama süresi dolanları sil
  const limit = new Date(Date.parse(day) - KEEP_DAYS * 86400_000).toISOString().slice(0, 10);
  for (const dir of ['tam', 'indir']) {
    const old = must(await store().list(dir, { limit: 1000 })).filter((f) => NAME_RE.test(f.name) && f.name.slice(0, 10) < limit);
    if (old.length) must(await store().remove(old.map((f) => `${dir}/${f.name}`)));
  }
  return { day, size: full.length, rows: Object.fromEntries(names.map((n) => [n, data[n].length])) };
}

export async function listBackups() {
  const { data, error } = await store().list('indir', { limit: 100, sortBy: { column: 'name', order: 'desc' } });
  if (error) { if (/not found/i.test(error.message)) return []; throw new HttpError(500, 'Yedek deposu: ' + error.message); }
  return data.filter((f) => NAME_RE.test(f.name)).map((f) => ({ name: f.name, size: f.metadata?.size || 0, at: f.updated_at }));
}

export async function backupUrl(name) {
  if (!NAME_RE.test(String(name || ''))) throw new HttpError(400, 'Geçersiz yedek');
  return must(await store().createSignedUrl(`indir/${name}`, 60, { download: `uzman-hedef-yedek-${name}` })).signedUrl;
}
