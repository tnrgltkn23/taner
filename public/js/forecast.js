// Gün sonu tahmini: bugünkü toplam + son 2 saatin hızı × kalan vardiya (mola planından).
// Hedefin altındaki Post Pre / Savedesk için 30 dakikada bir uyarı (ekranda bildirim + masaüstü bildirimi).
import { ITEMS, emptyTotals, rates, pct, unwrap, esc, toast, istanbulToday } from './common.js';

const WINDOW = 120;      // hız penceresi (dakika)
const MIN_CALLS = 30;    // daha az kayıtla uyarı verilmez

export async function loadForecast(client) {
  const [pace, shift] = await Promise.all([
    client.rpc('day_pace', { p_window: WINDOW }).then(unwrap),
    client.rpc('day_shift', { p_window: WINDOW }).then(unwrap),
  ]);
  const map = new Map();
  const get = (id) => {
    const k = id || null;
    if (!map.has(k)) map.set(k, { id: k, total: emptyTotals(), recent: emptyTotals(), remaining: 0, worked: 0, people: 0 });
    return map.get(k);
  };
  for (const r of pace) if (r.item in emptyTotals()) { const g = get(r.team_leader_id); g.total[r.item] += Number(r.total); g.recent[r.item] += Number(r.recent); }
  for (const r of shift) Object.assign(get(r.team_leader_id), { remaining: r.remaining, worked: r.worked, people: r.people });
  return map;
}

// Birden çok grubu topla (genel)
export function mergeGroups(list) {
  const all = { id: 'all', total: emptyTotals(), recent: emptyTotals(), remaining: 0, worked: 0, people: 0 };
  for (const g of list) {
    ITEMS.forEach((i) => { all.total[i.code] += g.total[i.code]; all.recent[i.code] += g.recent[i.code]; });
    all.remaining += g.remaining; all.worked += g.worked; all.people += g.people;
  }
  return all;
}

// Bir grup ve kalem grubu (pp / sd) için tahmin
export function project(g, key, target) {
  const items = ITEMS.filter((i) => i.group === key).map((i) => i.code);
  const sum = (t) => items.reduce((n, c) => n + t[c], 0);
  const ikna = g.total[`${key}_ikna`]; const calls = sum(g.total);
  const now = calls > 0 ? ikna / calls : null;
  const noPlan = !g.people;
  const f = g.worked > 0 ? g.remaining / g.worked : g.remaining > 0 ? null : 0;
  if (noPlan || f === null) return { now, end: null, calls, noPlan, need: null };
  const rem = sum(g.recent) * f;
  const endCalls = calls + rem;
  const end = endCalls > 0 ? (ikna + g.recent[`${key}_ikna`] * f) / endCalls : null;
  const need = rem >= 1 ? (target * endCalls - ikna) / rem : null; // kalan görüşmelerde gereken ikna oranı
  return { now, end, calls, rem: Math.round(rem), need, done: g.remaining === 0 };
}

const warn = (p, target) => p.end !== null && p.calls >= MIN_CALLS && !p.done && p.end < target;

function noteOf(p, target) {
  if (p.noPlan) return '<span class="muted">Mola planı yok, tahmin yapılamıyor</span>';
  if (p.end === null) return '<span class="muted">Henüz kayıt yok</span>';
  if (p.done) return '<span class="muted">Vardiya bitti</span>';
  if (p.end >= target) return `<span class="delta up">Bu hızla hedefte kapanır</span>`;
  if (p.need === null) return '<span class="delta down">Hedefin altında kapanacak</span>';
  if (p.need > 1) return '<span class="delta down">Kalan sürede hedefe ulaşılamaz</span>';
  return `<span class="delta down">Kalan ~${p.rem.toLocaleString('tr-TR')} görüşmede ${pct(p.need)} ikna gerekir</span>`;
}

const cell = (p, target) => `<td><span class="rate ${p.now === null ? '' : p.now >= target ? 'ok' : 'low'}">${pct(p.now)}</span></td>`
  + `<td><b class="rate ${p.end === null ? '' : p.end >= target ? 'ok' : 'low'}">${pct(p.end)}</b></td><td class="left small">${noteOf(p, target)}</td>`;

// rows: [{ name, g }]
export function renderForecast(el, rows, T) {
  const body = rows.map(({ name, g }) => {
    const pp = project(g, 'pp', T.pp); const sd = project(g, 'sd', T.sd);
    const bad = warn(pp, T.pp) || warn(sd, T.sd);
    return `<tr${bad ? ' class="fc-bad"' : ''}><td class="left"><b>${esc(name)}</b></td>${cell(pp, T.pp)}${cell(sd, T.sd)}</tr>`;
  }).join('');
  el.innerHTML = `<div class="card fc-card"><div class="card-head"><h2>Gün sonu tahmini</h2><span class="muted small">Son 2 saatin hızı ve mola planındaki kalan vardiya ile hesaplanır · Hedef: Post Pre ${pct(T.pp)}, Savedesk ${pct(T.sd)}</span></div>
    <div class="table-wrap"><table><thead><tr><th class="left" rowspan="2">Grup</th><th colspan="3">Post Pre</th><th colspan="3">Savedesk</th></tr>
    <tr><th>Şimdi</th><th>Gün sonu</th><th class="left">Durum</th><th>Şimdi</th><th>Gün sonu</th><th class="left">Durum</th></tr></thead><tbody>${body}</tbody></table></div></div>`;
}

// Hedef takibi: 30 dakikada bir, şu anki oranı veya gün sonu tahmini hedefin altında kalan Post Pre / Savedesk için uyarı
const EVERY = 30 * 60_000;
const below = (p, target) => p.calls >= MIN_CALLS && !p.done && p.now !== null && (p.now < target || (p.end !== null && p.end < target));

export function alertForecast(rows, T) {
  const day = istanbulToday();
  const key = 'uht-fc';
  let seen = {};
  try { seen = JSON.parse(localStorage.getItem(key) || '{}'); } catch { /* bozuk kayıt */ }
  if (seen.day !== day || typeof seen.at !== 'number') seen = { day, at: 0 };
  const list = [];
  for (const { name, g } of rows) {
    for (const [k, label] of [['pp', 'Post Pre'], ['sd', 'Savedesk']]) {
      const p = project(g, k, T[k]);
      if (below(p, T[k])) list.push(`${name} ${label} şimdi ${pct(p.now)}${p.end !== null ? `, gün sonu ~${pct(p.end)}` : ''}`);
    }
  }
  if (!list.length || Date.now() - seen.at < EVERY) return;
  localStorage.setItem(key, JSON.stringify({ day, at: Date.now() }));
  const text = `Hedefin altında (Post Pre ${pct(T.pp)}, Savedesk ${pct(T.sd)}): ${list.join(' · ')}`;
  toast(text, 'error', { ms: 12000 });
  if ('Notification' in window && Notification.permission === 'granted' && (document.hidden || !document.hasFocus())) {
    try { new Notification('Hedef takibi', { body: text, icon: '/img/favicon-64.png?v=2', tag: 'uht-fc', renotify: true }); } catch { /* desteklenmiyor */ }
  }
}
