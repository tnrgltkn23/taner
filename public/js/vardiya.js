// Vardiya Excel'i: tarayıcıda okunur, kişi × gün vardiyasına indirgenir (dosyanın kendisi sunucuya gitmez).
// Beklenen düzen: "Vardiya" sayfası, başlık satırında tarihler, ilk sütunda ad; hücrede 918 = 09:00–18:00, 1300 = 13:00–00:00, OFF / RAPOR…
import { loadSheetJs } from './report.js';

export const nameKey = (n) => String(n ?? '').trim().toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i').replace(/\s+/g, ' ');
const isDate = (v) => typeof v === 'number' && v > 40000 && v < 80000; // Excel gün sayısı
const toDay = (v) => new Date(Math.round((Math.floor(v) - 25569) * 86400_000)).toISOString().slice(0, 10);

// null: hücre boş, undefined: okunamadı
export function parseCode(v) {
  const t = String(v ?? '').trim(); if (!t) return null;
  const pair = (a, b) => (a < 24 && b <= 24 && a !== b % 24 ? { s: a * 60, z: (b % 24) * 60, note: null } : undefined);
  let m = t.match(/^(\d{1,2})(\d{2})$/); if (m) return pair(+m[1], +m[2]);
  m = t.match(/^(\d{1,2})\d{2}\s*-\s*\d{1,2}(\d{2})$/); if (m && !/^\d{1,2}00\s*-\s*\d{1,2}00$/.test(t)) return pair(+m[1], +m[2]); // 1014-1722: bölünmüş vardiya
  m = t.match(/^(\d{1,2})[:.]?(\d{2})\s*[-–]\s*(\d{1,2})[:.]?(\d{2})$/);
  if (m) { const s = +m[1] * 60 + +m[2], z = (+m[3] * 60 + +m[4]) % 1440; return s < 1440 && +m[2] < 60 && +m[4] < 60 && +m[3] <= 24 && s !== z ? { s, z, note: null } : undefined; }
  return /^\d/.test(t) ? undefined : { s: null, z: null, note: t.slice(0, 40) };
}

export async function parseShifts(file, from) {
  const XLSX = await loadSheetJs();
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const sheet = wb.SheetNames.find((n) => nameKey(n) === 'vardiya') || wb.SheetNames[0];
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header: 1, raw: true });
  const hi = rows.findIndex((r) => r?.some(isDate));
  if (hi < 0) throw new Error('Dosyada tarih satırı bulunamadı. Vardiya Excel\'ini seçtiğinizden emin olun.');
  const cols = []; rows[hi].forEach((v, i) => { if (isDate(v)) { const day = toDay(v); if (day >= from && !cols.some((c) => c.day === day)) cols.push({ i, day }); } });
  if (!cols.length) throw new Error('Dosyada bugün ya da sonrası için vardiya yok. Güncel haftanın dosyasını seçin.');
  const ni = Math.max(0, rows[hi].findIndex((v) => typeof v === 'string' && /\bad[ıi]?\b/.test(nameKey(v))));
  const people = [], bad = [];
  for (const r of rows.slice(hi + 1)) {
    const name = typeof r?.[ni] === 'string' ? r[ni].replace(/\s+/g, ' ').trim() : '';
    if (!name) break; // liste bitti; altındaki özet tablo okunmaz
    if (people.some((p) => nameKey(p.name) === nameKey(name))) throw new Error(`${name} dosyada iki kez geçiyor`);
    const days = {};
    for (const c of cols) { const v = parseCode(r[c.i]); if (v) days[c.day] = v; else if (v === undefined) bad.push(`${name}, ${c.day.split('-').reverse().join('.')}: ${r[c.i]}`); }
    people.push({ name, days });
  }
  const used = cols.map((c) => c.day).filter((d) => people.some((p) => p.days[d])).sort();
  if (!used.length) throw new Error('Dosyada bugün ya da sonrası için dolu vardiya yok.');
  return { days: used, people, bad };
}
