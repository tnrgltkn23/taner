// Uzmanın mola takibi: Günlük (iki sayaç) ve Aylık (gün gün süre) sayfaları. Saatler sunucudan gelir (my_breaks).
// Sınırlar: mola 10 dk, yemek 30 dk, günlük toplam 90 dk. Aşımda uzman uyarılır; karneye sayıları veritabanı yazar.
import { unwrap, toast, esc, fmtShort, fmtLong, fmtTime, monthRange, istanbulToday } from './common.js';
import { BREAK_LIMIT, hms } from './coach.js';

const KINDS = [['mola', 'Mola', 'Molaya çıktım', 'Moladan döndüm'], ['yemek', 'Yemek molası', 'Yemek molasına çıktım', 'Yemek molasından döndüm']];
const nameOf = (k) => KINDS.find((x) => x[0] === k)[1];
const limit = (k) => BREAK_LIMIT[k] * 60;
const ofName = { mola: 'Mola süreniz', yemek: 'Yemek molanız' };
const weekday = (d) => fmtLong(d).split(' ').pop();

export function setupBreaks({ client, userId, day, month, onChange }) {
  let state = null, skew = 0, busy = false, error = '';
  const now = () => Date.now() + skew;
  const secs = (r) => (r.forgotten ? 0 : Math.max(0, Math.floor(((r.ended_at ? Date.parse(r.ended_at) : now()) - Date.parse(r.started_at)) / 1000)));
  const open = () => state?.rows.find((r) => !r.ended_at) || null;
  const isOver = (r) => r.forgotten || secs(r) > limit(r.kind);
  const used = () => (state?.rows || []).filter((r) => r.day === state.day).reduce((n, r) => n + secs(r), 0);

  // Aşım uyarısı: her sekmede görünen şerit + bir kez bildirim (sayfa yenilense de tekrarlanmaz)
  const bar = document.createElement('div');
  bar.className = 'break-alert hidden'; bar.setAttribute('role', 'alert');
  bar.innerHTML = '<span></span><b class="num"></b><button type="button" class="btn"></button>';
  day.closest('main').prepend(bar);
  function warnOnce(key, text) {
    try { if (sessionStorage.getItem('uht-mola-uyari-' + key)) return; sessionStorage.setItem('uht-mola-uyari-' + key, '1'); } catch { /* yok say */ }
    toast(text, 'error', { ms: 10_000 });
    if ('Notification' in window && Notification.permission === 'granted' && (document.hidden || !document.hasFocus())) {
      try { const n = new Notification('Mola uyarısı', { body: text, icon: '/img/favicon-64.png?v=2', tag: 'uht-mola', renotify: true }); n.onclick = () => { window.focus(); n.close(); }; } catch { /* telefon tarayıcıları sayfadan bildirim açtırmaz */ }
    }
  }
  function warn() {
    const o = open(), over = o && secs(o) > limit(o.kind), total = used(), full = state && total >= limit('gun');
    bar.classList.toggle('hidden', !(over || (o && full)));
    if (over) {
      bar.children[0].textContent = `${ofName[o.kind]} ${BREAK_LIMIT[o.kind]} dakikayı aştı. Aşım:`;
      bar.children[1].textContent = hms(secs(o) - limit(o.kind));
      warnOnce(o.started_at, `${ofName[o.kind]} ${BREAK_LIMIT[o.kind]} dakikayı aştı. Dönüş yapmayı unutmayın.`);
    } else if (o && full) {
      bar.children[0].textContent = `Günlük ${BREAK_LIMIT.gun} dakikalık mola hakkınız doldu. Toplam:`;
      bar.children[1].textContent = hms(total);
    }
    if (o) bar.children[2].textContent = KINDS.find((x) => x[0] === o.kind)[3];
    if (full) warnOnce(`gun-${state.day}`, `Günlük ${BREAK_LIMIT.gun} dakikalık mola hakkınızın tamamını kullandınız.`);
  }

  day.innerHTML = `<div class="break-cards">${KINDS.map(([k, title]) => `<div class="card break-card" data-kind="${k}">
      <h2>${title}</h2><span class="muted small">En çok ${BREAK_LIMIT[k]} dakika</span><div class="break-clock num" role="timer" aria-label="${title} sayacı">00:00:00</div><p class="break-note muted"></p>
      <button type="button" class="btn green" disabled></button><p class="break-total"></p></div>`).join('')}</div>
    <div class="card break-day"><div class="card-head"><h2>Günlük mola hakkı</h2><span class="num" data-left></span></div><div class="break-meter"><i></i></div></div>
    <div class="card"><div class="card-head"><h2>Bugünkü molalarım</h2><span class="muted small" data-day></span></div><div class="table-wrap"><table></table></div></div>`;

  function tick() {
    for (const [k] of KINDS) {
      const card = day.querySelector(`[data-kind=${k}]`), list = (state?.rows || []).filter((r) => r.kind === k && !r.forgotten), last = list.at(-1);
      card.querySelector('.break-clock').textContent = hms(last ? secs(last) : 0);
      card.classList.toggle('over', Boolean(last && isOver(last)));
      card.querySelector('.break-total').innerHTML = `Bugün toplam <b class="num">${hms(list.reduce((n, r) => n + secs(r), 0))}</b>${list.length ? `, ${list.length} kez` : ''}`;
    }
    const total = used(), all = limit('gun'), box = day.querySelector('.break-day');
    box.classList.toggle('over', total >= all);
    box.querySelector('i').style.width = `${Math.min(100, (total / all) * 100)}%`;
    box.querySelector('[data-left]').innerHTML = `<b>${hms(total)}</b> / ${hms(all)} · ${total >= all ? (total > all ? `Aşım ${hms(total - all)}` : 'Hakkınız doldu') : `Kalan ${hms(all - total)}`}`;
    if (state) warn();
    onChange?.();
  }
  function paint() {
    const o = open();
    for (const [k, , go, back] of KINDS) {
      const card = day.querySelector(`[data-kind=${k}]`), b = card.querySelector('button'), on = o?.kind === k, last = (state?.rows || []).filter((r) => r.kind === k && !r.forgotten).at(-1);
      card.classList.toggle('on', on);
      b.textContent = on ? back : go; b.classList.toggle('danger', on); b.classList.toggle('green', !on);
      b.disabled = busy || !state || Boolean(o && !on);
      card.querySelector('.break-note').textContent = !state ? error || 'Yükleniyor…' : on ? `${fmtTime(o.started_at)} itibarıyla moladasınız` : o ? `Önce şu moladan dönün: ${nameOf(o.kind)}` : last ? `Son mola ${fmtTime(last.started_at)}–${fmtTime(last.ended_at)}${isOver(last) ? ` · Aşım ${hms(secs(last) - limit(k))}` : ''}` : 'Bugün henüz kullanmadınız';
    }
    if (state) {
      day.querySelector('[data-day]').textContent = fmtLong(state.day);
      day.querySelector('table').innerHTML = `<thead><tr><th class="left">Tür</th><th>Çıkış</th><th>Dönüş</th><th>Süre</th><th>Aşım</th></tr></thead><tbody>${state.rows.map((r) => `<tr><td class="left"><b>${esc(nameOf(r.kind))}</b></td><td class="num">${fmtTime(r.started_at)}</td><td class="num">${r.forgotten ? '—' : r.ended_at ? fmtTime(r.ended_at) : 'Sürüyor'}</td><td class="num">${r.forgotten ? 'Kapatılmadı, süreye eklenmedi' : r.ended_at ? hms(secs(r)) : '—'}</td><td class="num">${r.ended_at && isOver(r) ? `<span class="pill red">${r.forgotten ? 'Aşım' : hms(secs(r) - limit(r.kind))}</span>` : '—'}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">Bugün mola kaydınız yok.</td></tr>'}</tbody>`;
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
  async function press(kind) {
    if (busy) return;
    const o = open(), ending = o?.kind === kind;
    // Süre dolunca başka sekmedeyken de uyarabilmek için (izin yalnızca tıklamayla istenebilir)
    if (!ending && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission()?.catch?.(() => {});
    busy = true; paint();
    try {
      await call(ending ? { p_action: 'end' } : { p_action: 'start', p_kind: kind });
      const r = ending && state.rows.find((x) => x.started_at === o.started_at);
      if (r && !r.forgotten && isOver(r)) toast(`${nameOf(kind)} ${hms(secs(r))} sürdü. ${hms(secs(r) - limit(kind))} aşım karnenize işlendi.`, 'error', { ms: 7000 });
    } catch (e) { toast(e.message, 'error'); }
    busy = false; paint();
  }
  day.addEventListener('click', (ev) => { const b = ev.target.closest('.break-card button'); if (b) press(b.closest('[data-kind]').dataset.kind); });
  bar.querySelector('button').addEventListener('click', () => { const o = open(); if (o) press(o.kind); });
  setInterval(() => { if (open()) tick(); }, 1000);

  // ---- Aylık
  month.innerHTML = `<div class="card"><div class="card-head"><div class="row"><label class="label-navy" for="mb-month">Ay seçin:</label><input type="month" id="mb-month"></div></div><div class="table-wrap"><table></table></div>
    <p class="muted small" style="margin:10px 0 0">Aşım: 10 dakikayı geçen mola, 30 dakikayı geçen yemek molası ve 90 dakikanın dolduğu gün birer aşım sayılır. Dönüş yapılmadan 4 saati geçen mola süreye eklenmez, aşım sayılır.</p></div>`;
  const pick = month.querySelector('input');
  pick.value = pick.max = istanbulToday().slice(0, 7);
  pick.addEventListener('change', () => loadMonth().catch((e) => toast(e.message, 'error')));
  async function loadMonth() {
    const today = istanbulToday(); pick.max = today.slice(0, 7);
    const ym = /^\d{4}-\d{2}$/.test(pick.value) ? pick.value : today.slice(0, 7), { from, to, days } = monthRange(ym);
    await load();
    const rows = unwrap(await client.from('break_logs').select('kind, day, started_at, ended_at, forgotten').eq('user_id', userId).gte('day', from).lte('day', to).order('started_at'));
    const sum = { mola: 0, yemek: 0, over: 0 };
    const body = days.filter((d) => d <= today).map((d) => {
      const own = rows.filter((r) => r.day === d), m = {};
      for (const [k] of KINDS) { m[k] = own.filter((r) => r.kind === k).reduce((n, r) => n + secs(r), 0); sum[k] += m[k]; }
      const over = own.filter(isOver).length + (m.mola + m.yemek >= limit('gun') ? 1 : 0); sum.over += over;
      const cell = (n) => `<td class="num">${own.length ? hms(n) : '—'}</td>`;
      return `<tr><td class="left"><span class="num">${fmtShort(d)}</span> <span class="muted small">${weekday(d)}</span></td>${cell(m.yemek)}${cell(m.mola)}${cell(m.yemek + m.mola)}<td class="num">${over ? `<span class="pill red">${over}</span>` : '—'}</td></tr>`;
    }).join('');
    month.querySelector('table').innerHTML = `<thead><tr><th class="left">Gün</th><th>Yemek molası</th><th>Mola</th><th>Toplam</th><th>Aşım</th></tr></thead><tbody><tr class="total"><td class="left">AY TOPLAMI</td><td class="num">${hms(sum.yemek)}</td><td class="num">${hms(sum.mola)}</td><td class="num">${hms(sum.yemek + sum.mola)}</td><td class="num">${sum.over || '—'}</td></tr>${body}</tbody>`;
  }
  paint();
  // Ortadaki panoda görünen satır: süren mola
  return { load, loadMonth, current: () => { const o = open(); return o ? [nameOf(o.kind), hms(secs(o))] : null; } };
}
