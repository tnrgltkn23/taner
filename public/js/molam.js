// Uzmanın mola takibi: Günlük (iki sayaç) ve Aylık (gün gün dakika) sayfaları. Saatler sunucudan gelir (my_breaks).
import { unwrap, toast, esc, fmtShort, fmtLong, fmtTime, monthRange, istanbulToday } from './common.js';

const KINDS = [['mola', 'Mola', 'Molaya çıktım', 'Moladan döndüm'], ['yemek', 'Yemek molası', 'Yemek molasına çıktım', 'Yemek molasından döndüm']];
const nameOf = (k) => KINDS.find((x) => x[0] === k)[1];
const clock = (s) => [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':');
const hm = (iso) => fmtTime(iso).slice(0, 5);
const weekday = (d) => fmtLong(d).split(' ').pop();
const minutes = (secs) => Math.round(secs / 60);

export function setupBreaks({ client, userId, day, month, onChange }) {
  let state = null, skew = 0, busy = false, error = '';
  const now = () => Date.now() + skew;
  const secs = (r) => (r.forgotten ? 0 : Math.max(0, Math.floor(((r.ended_at ? Date.parse(r.ended_at) : now()) - Date.parse(r.started_at)) / 1000)));
  const open = () => state?.rows.find((r) => !r.ended_at) || null;

  day.innerHTML = `<div class="break-cards">${KINDS.map(([k, title]) => `<div class="card break-card" data-kind="${k}">
      <h2>${title}</h2><div class="break-clock num" role="timer" aria-label="${title} sayacı">00:00:00</div><p class="break-note muted"></p>
      <button type="button" class="btn green" disabled></button><p class="break-total"></p></div>`).join('')}</div>
    <div class="card"><div class="card-head"><h2>Bugünkü molalarım</h2><span class="muted small" data-day></span></div><div class="table-wrap"><table></table></div></div>`;

  function tick() {
    for (const [k] of KINDS) {
      const card = day.querySelector(`[data-kind=${k}]`), list = (state?.rows || []).filter((r) => r.kind === k && !r.forgotten), last = list.at(-1);
      card.querySelector('.break-clock').textContent = clock(last ? secs(last) : 0);
      card.querySelector('.break-total').innerHTML = `Bugün toplam <b>${minutes(list.reduce((n, r) => n + secs(r), 0))} dk</b>${list.length ? `, ${list.length} kez` : ''}`;
    }
    onChange?.();
  }
  function paint() {
    const o = open();
    for (const [k, , go, back] of KINDS) {
      const card = day.querySelector(`[data-kind=${k}]`), b = card.querySelector('button'), on = o?.kind === k, last = (state?.rows || []).filter((r) => r.kind === k && !r.forgotten).at(-1);
      card.classList.toggle('on', on);
      b.textContent = on ? back : go; b.classList.toggle('danger', on); b.classList.toggle('green', !on);
      b.disabled = busy || !state || Boolean(o && !on);
      card.querySelector('.break-note').textContent = !state ? error || 'Yükleniyor…' : on ? `${hm(o.started_at)} itibarıyla moladasınız` : o ? `Önce şu moladan dönün: ${nameOf(o.kind)}` : last ? `Son mola ${hm(last.started_at)}–${hm(last.ended_at)}` : 'Bugün henüz kullanmadınız';
    }
    if (state) {
      day.querySelector('[data-day]').textContent = fmtLong(state.day);
      day.querySelector('table').innerHTML = `<thead><tr><th class="left">Tür</th><th>Çıkış</th><th>Dönüş</th><th>Süre</th></tr></thead><tbody>${state.rows.map((r) => `<tr><td class="left"><b>${esc(nameOf(r.kind))}</b></td><td class="num">${hm(r.started_at)}</td><td class="num">${r.forgotten ? '—' : r.ended_at ? hm(r.ended_at) : 'Sürüyor'}</td><td class="num">${r.forgotten ? 'Kapatılmadı, sayılmadı' : r.ended_at ? `${minutes(secs(r))} dk` : '—'}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">Bugün mola kaydınız yok.</td></tr>'}</tbody>`;
    }
    tick();
  }
  async function call(args) {
    const sent = Date.now(), out = unwrap(await client.rpc('my_breaks', args));
    skew = Date.parse(out.now) - (sent + Date.now()) / 2; state = out; error = '';
  }
  async function load() {
    if (busy) return;
    try { await call({}); } catch (e) { error = 'Mola bilgisi alınamadı'; paint(); throw e; }
    paint();
  }
  day.addEventListener('click', async (ev) => {
    const b = ev.target.closest('.break-card button'); if (!b || busy) return;
    const kind = b.closest('[data-kind]').dataset.kind, ending = open()?.kind === kind;
    busy = true; paint();
    try { await call(ending ? { p_action: 'end' } : { p_action: 'start', p_kind: kind }); } catch (e) { toast(e.message, 'error'); }
    busy = false; paint();
  });
  setInterval(() => { if (open()) tick(); }, 1000);

  // ---- Aylık
  month.innerHTML = `<div class="card"><div class="card-head"><div class="row"><label class="label-navy" for="mb-month">Ay seçin:</label><input type="month" id="mb-month"></div></div><div class="table-wrap"><table></table></div>
    <p class="muted small" style="margin:10px 0 0">Dönüş yapılmadan 4 saati geçen mola süreye eklenmez.</p></div>`;
  const pick = month.querySelector('input');
  pick.value = pick.max = istanbulToday().slice(0, 7);
  pick.addEventListener('change', () => loadMonth().catch((e) => toast(e.message, 'error')));
  async function loadMonth() {
    const today = istanbulToday(); pick.max = today.slice(0, 7);
    const ym = /^\d{4}-\d{2}$/.test(pick.value) ? pick.value : today.slice(0, 7), { from, to, days } = monthRange(ym);
    await load();
    const rows = unwrap(await client.from('break_logs').select('kind, day, started_at, ended_at, forgotten').eq('user_id', userId).gte('day', from).lte('day', to).order('started_at'));
    const sum = { mola: 0, yemek: 0 };
    const body = days.filter((d) => d <= today).map((d) => {
      const own = rows.filter((r) => r.day === d), m = {};
      for (const [k] of KINDS) { m[k] = minutes(own.filter((r) => r.kind === k).reduce((n, r) => n + secs(r), 0)); sum[k] += m[k]; }
      const cell = (n) => `<td class="num">${own.length ? `${n} dk` : '—'}</td>`;
      return `<tr><td class="left"><span class="num">${fmtShort(d)}</span> <span class="muted small">${weekday(d)}</span></td>${cell(m.yemek)}${cell(m.mola)}${cell(m.yemek + m.mola)}</tr>`;
    }).join('');
    month.querySelector('table').innerHTML = `<thead><tr><th class="left">Gün</th><th>Yemek molası</th><th>Mola</th><th>Toplam</th></tr></thead><tbody><tr class="total"><td class="left">AY TOPLAMI</td><td class="num">${sum.yemek} dk</td><td class="num">${sum.mola} dk</td><td class="num">${sum.yemek + sum.mola} dk</td></tr>${body}</tbody>`;
  }
  paint();
  // Ortadaki panoda görünen satır: süren mola
  return { load, loadMonth, current: () => { const o = open(); return o ? [nameOf(o.kind), clock(secs(o))] : null; } };
}
