// Kokpit parçaları: ibreli gösterge, ortadaki saat ve sayılar (yönetici, takım lideri, uzman)
import { pct, esc } from './common.js';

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
