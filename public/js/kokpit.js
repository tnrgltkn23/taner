// Kokpit parçaları: ibreli gösterge, ortadaki saat ve uzman lambaları (yönetici, takım lideri, uzman)
import { ITEMS, rates, pct, esc, emptyTotals } from './common.js';
import { toTarget } from './coach.js';

const R0 = -215, SWEEP = 250; // ibrenin başlangıç açısı ve toplam dönüşü (derece)
const at = (r, q) => { const a = (R0 + r * SWEEP) * Math.PI / 180; return [250 + Math.cos(a) * q, 235 + Math.sin(a) * q].map((n) => n.toFixed(1)); };
const arc = (a, b, q) => `M${at(a, q).join(' ')}A${q} ${q} 0 ${(b - a) * SWEEP > 180 ? 1 : 0} 1 ${at(b, q).join(' ')}`;

/** İbreli gösterge. rate: 0–1 ya da null, note: alttaki kısa durum yazısı */
export function gaugeHtml({ label, rate, target, note = '' }) {
  const goal = Math.min(1, Math.max(0, target)), state = rate === null ? '' : rate >= target ? 'ok' : 'low';
  let ticks = '';
  for (let i = 0; i <= 50; i++) {
    const big = i % 5 === 0, [x, y] = at(i / 50, 196), [z, w] = at(i / 50, big ? 174 : 184);
    ticks += `<line x1="${x}" y1="${y}" x2="${z}" y2="${w}" class="${i / 50 >= goal ? 'g' : 'n'}" stroke-width="${big ? 4 : 1.6}"/>`;
    if (i % 10 === 0) { const [a, b] = at(i / 50, 148); ticks += `<text x="${a}" y="${Number(b) + 8}" font-size="25" class="n">${i * 2}</text>`; }
  }
  const [a, b] = at(goal, 166), [c, d] = at(goal, 212);
  return `<div class="gauge ${state}"><svg viewBox="24 12 452 366" role="img" aria-label="${esc(label)} ${pct(rate)}, hedef ${pct(target)}">
    <circle cx="250" cy="235" r="215" class="face"/><path d="${arc(0, 1, 204)}" class="ring"/>${goal < 1 ? `<path d="${arc(goal, 1, 204)}" class="ring g"/>` : ''}${ticks}
    <line x1="${a}" y1="${b}" x2="${c}" y2="${d}" class="g" stroke-width="7"/>
    ${rate === null ? '' : `<g class="needle" style="transform:rotate(${(R0 + Math.min(1, Math.max(0, rate || 0)) * SWEEP).toFixed(1)}deg)"><path d="M232 228L418 233.4V236.6L232 242Z"/></g>`}<circle cx="250" cy="235" r="25" class="hub"/>
    <text x="250" y="300" font-size="24" class="m">${esc(label)}, hedef ${pct(target)}</text><text x="250" y="361" font-size="64" class="n v">${pct(rate)}</text></svg><p class="gauge-note">${esc(note)}</p></div>`;
}

/** Ortadaki saat; dakikada bir yenilenir */
export function startClock(el) {
  const f = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit' });
  const tick = () => { el.textContent = f.format(new Date()); };
  tick(); setInterval(tick, 5_000);
}
export const statsHtml = (list) => list.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');

// 45 dakikadır kayıt girmeyenler: idle.js her denetimde bildirir, lambalar ona göre yanar
let idle = new Map();
document.addEventListener('uht:idle', (e) => {
  idle = new Map(e.detail.map((x) => [String(x.id), x.minutes]));
  document.querySelectorAll('.pilot[data-id]').forEach(paint);
});
function paint(el) {
  const m = idle.get(el.dataset.id);
  el.classList.toggle('alarm', m !== undefined);
  el.querySelector('small').textContent = m !== undefined ? `${m} dakikadır kayıt yok` : el.dataset.note;
}

/** Uzman kutuları. groups: [{ name, people: [{ id, name, t, last }] }], t: kalem toplamları */
export function renderPilots(root, groups, target) {
  const tube = (r, goal) => `<span class="tube ${r === null ? '' : r >= goal ? 'ok' : 'low'}"><i style="height:${Math.min(100, (r || 0) * 100).toFixed(1)}%"></i><u style="bottom:${Math.min(100, goal * 100)}%"></u></span>`;
  const val = (r, goal) => `<b class="${r === null ? '' : r >= goal ? 'ok' : 'low'}">${pct(r)}</b>`;
  root.innerHTML = groups.filter((g) => g.people.length).map((g) => `${g.name ? `<h3 class="pilot-team">${esc(g.name)}</h3>` : ''}<div class="pilots">${g.people.map((p) => {
    const t = p.t || emptyTotals(), r = rates(t), n = ITEMS.reduce((s, i) => s + t[i.code], 0);
    const left = toTarget(t.pp_ikna, ITEMS.filter((i) => i.group === 'pp').reduce((s, i) => s + t[i.code], 0), target.pp);
    const note = !n ? 'Bugün kayıt yok' : p.last ? `Son kayıt ${p.last}` : left?.ok ? 'Hedefte' : 'Çalışıyor';
    return `<article class="pilot${n ? '' : ' off'}" data-id="${esc(p.id)}" data-note="${esc(note)}"><span class="lamp"></span><h4 title="${esc(p.name)}">${esc(p.name)}</h4><div class="tubes" title="Solda Post Pre, sağda Savedesk">${tube(r.pp, target.pp)}${tube(r.sd, target.sd)}</div><div class="pilot-val">${val(r.pp, target.pp)}${val(r.sd, target.sd)}</div><small>${esc(note)}</small></article>`;
  }).join('')}</div>`).join('');
  root.querySelectorAll('.pilot[data-id]').forEach(paint);
}
