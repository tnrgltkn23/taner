import {
  requireSession, logout, unwrap, ITEMS, itemLabel, emptyTotals, rates, pct, rateClass, istanbulToday, fmtShort,
  fmtLong, fmtDateTime, esc, toast, modal, debounce, showEnvBadge, setLive, setupTabs, getConfig,
} from './common.js';
import { gaugeHtml, startClock, statsHtml } from './kokpit.js';
import { gsmInvalid } from './gsm.js';
import { setupScorecard } from './scorecard.js';
import { toTarget, idleMinutes, IDLE_LIMIT, REPEAT } from './coach.js';

const $ = (id) => document.getElementById(id);
const ctx = await requireSession('expert');
if (!ctx) await new Promise(() => {}); // yönlendirme sürerken dur
const { client, user, session } = ctx;

$('who').textContent = user.username;
$('logout').addEventListener('click', logout);
showEnvBadge($('env'));

let tab = 'daily';
let day = istanbulToday();
let settings = { postpre_target: 0.65, savedesk_target: 0.75, maintenance: false };
let totals = emptyTotals();
let nextBreak = ''; // ortadaki panoda gösterilen sıradaki mola saati
const busy = new Set();

// ---------------------------------------------------------------- Günlük skor
function counterHtml(it) {
  return `<div class="counter">
    <div class="name">${esc(it.label)}</div>
    <div class="value num" id="v-${it.code}">0</div>
    <button class="btn green" data-add="${it.code}">Ekle</button>
  </div>`;
}
$('g-pp').innerHTML = ITEMS.filter((i) => i.group === 'pp').map(counterHtml).join('');
$('g-sd').innerHTML = ITEMS.filter((i) => i.group === 'sd').map(counterHtml).join('');
startClock($('k-clock'));

function renderDaily() {
  $('target-title').textContent = `${fmtShort(day)} Tarihinin Hedefi`;
  for (const it of ITEMS) $(`v-${it.code}`).textContent = totals[it.code];
  const r = rates(totals);
  for (const [key, val, target] of [['pp', r.pp, Number(settings.postpre_target)], ['sd', r.sd, Number(settings.savedesk_target)]]) {
    const left = toTarget(totals[`${key}_ikna`], ITEMS.filter((i) => i.group === key).reduce((n, i) => n + totals[i.code], 0), target);
    const note = !left ? 'Henüz kayıt yok' : !left.ok ? (left.need === null ? 'Hedefin altında' : `Hedefe ${left.need} ikna kaldı`)
      : left.spare > 0 ? `Hedeftesin · ${left.spare} olumsuz payın var` : 'Hedeftesin · payın kalmadı';
    $(`r-${key}`).innerHTML = gaugeHtml({ label: key === 'pp' ? 'Post Pre' : 'Savedesk', rate: val, target, note });
  }
  const ikna = totals.pp_ikna + totals.sd_ikna, all = ITEMS.reduce((n, i) => n + totals[i.code], 0);
  $('k-stats').innerHTML = statsHtml([['Bugünkü ikna', ikna], ['Toplam oran', pct(all ? ikna / all : null)], ...(nextBreak ? [['Sıradaki mola', nextBreak]] : [])]);
  document.querySelectorAll('[data-add]').forEach((b) => { b.disabled = busy.has(b.dataset.add) || settings.maintenance; });
}

async function loadSettings() {
  settings = unwrap(await client.from('settings').select('postpre_target, savedesk_target, maintenance').eq('id', 1).single());
  $('maint').classList.toggle('hidden', !settings.maintenance);
}

async function loadDaily() {
  day = istanbulToday();
  const rows = unwrap(await client.rpc('day_totals', { p_from: day, p_to: day, p_user: user.id }));
  totals = emptyTotals();
  for (const r of rows) totals[r.item] = Number(r.total);
  renderDaily();
}

// GSM alanı: yalnızca rakam, 10 hane
const gsmInput = $('gsm');
gsmInput.addEventListener('input', () => {
  gsmInput.value = gsmInput.value.replace(/\D/g, '').slice(0, 10);
  gsmInput.classList.remove('invalid');
});

async function addEntry(item, force = false) {
  const gsm = gsmInput.value;
  if (!/^\d{10}$/.test(gsm)) {
    gsmInput.classList.add('invalid');
    gsmInput.focus();
    toast('Adet eklemek için 10 haneli GSM numarası girmelisiniz', 'error');
    return;
  }
  if (gsmInvalid(gsm)) {
    gsmInput.classList.add('invalid');
    gsmInput.focus();
    toast('Bu numara geçerli bir GSM numarası değil. Müşterinin numarasını kontrol edin.', 'error');
    return;
  }
  busy.add(item); renderDaily();
  try {
    const res = unwrap(await client.rpc('add_entry', { p_item: item, p_gsm: gsm, p_force: force }));
    if (res.status === 'duplicate') {
      busy.delete(item); renderDaily();
      const yes = await modal({
        title: res.similar ? 'Benzer GSM numarası' : 'Aynı GSM numarası',
        message: res.similar ? `${gsm}, bugün girdiğiniz başka bir numaraya çok benziyor. Yöneticiniz bu kaydı işaretli görecek. Numara doğru mu?` : `${gsm} numarası üzerinden bugün kayıt eklediniz. Tekrar eklemek istediğinize emin misiniz?`,
        ok: 'Evet', cancel: 'Hayır',
      });
      if (yes) return await addEntry(item, true);
      return;
    }
    totals[item] += 1;
    gsmInput.value = '';
    showUndo(res.id, item, gsm);
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    busy.delete(item);
    renderDaily();
    loadDaily().catch(() => {});
  }
}

// 10 saniyelik geri alma
function showUndo(id, item, gsm) {
  const until = Date.now() + 10_000;
  const t = toast(`${itemLabel(item)} eklendi · ${gsm}`, 'success', {
    ms: 0,
    action: {
      label: 'Geri al (10)',
      onClick: async (btn, el) => {
        btn.disabled = true;
        const { error } = await client.rpc('undo_entry', { p_id: id });
        el.remove();
        if (error) toast(error.message, 'error'); else toast('Kayıt geri alındı');
        loadDaily().catch(() => {});
      },
    },
  });
  const btn = t.querySelector('button');
  const timer = setInterval(() => {
    const left = Math.ceil((until - Date.now()) / 1000);
    if (left <= 0 || !t.isConnected) { clearInterval(timer); t.remove(); return; }
    btn.textContent = `Geri al (${left})`;
  }, 250);
}

document.querySelector('.groups').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-add]');
  if (b && !b.disabled) addEntry(b.dataset.add);
});

// ---------------------------------------------------------------- Geçmiş skorlarım
$('h-day').value = day;
$('h-day').max = day;
$('h-day').addEventListener('change', () => loadHistory().catch((e) => toast(e.message, 'error')));

async function loadHistory() {
  const d = $('h-day').value || istanbulToday();
  $('h-title').textContent = fmtLong(d);
  // Uzman GSM numaralarını görmez: yalnızca kalem ve adet okunur
  const [rows, cmp] = await Promise.all([
    client.from('entries').select('item, delta').eq('user_id', user.id).eq('day', d).is('deleted_at', null).then(unwrap),
    client.rpc('report_compare', { p_from: d, p_to: d }).then(unwrap),
  ]);
  const t = emptyTotals();
  for (const r of rows) t[r.item] += r.delta;
  const hasOfficial = (cmp[0]?.days_count ?? 0) > 0;
  const off = emptyTotals();
  for (const r of cmp) if (r.user_id === user.id) off[r.item] += Number(r.official_total);

  if (!hasOfficial) {
    $('h-table').innerHTML = `<thead><tr>${ITEMS.map((i) => `<th>${esc(i.label)}</th>`).join('')}<th>Post Pre %</th><th>Savedesk %</th></tr></thead>
      <tbody><tr class="total">${ITEMS.map((i) => `<td class="num">${t[i.code]}</td>`).join('')}<td>${pct(rates(t).pp)}</td><td>${pct(rates(t).sd)}</td></tr></tbody>
      <tfoot><tr><td colspan="8" class="left small muted">Bu gün için resmi rapor henüz yüklenmedi. Yüklendiğinde girdiğiniz adetlerle resmi adetler burada yan yana görünür.</td></tr></tfoot>`;
    return;
  }
  const { agreement } = await import('./report.js');
  const rs = rates(t); const ro = rates(off);
  const u = agreement(t, off);
  const diffCell = (a, b) => `<td class="num${a < b ? ' gap-low' : a > b ? ' gap-high' : ''}">${a - b > 0 ? '+' : ''}${a - b}</td>`;
  const pts = (a, b) => (a === null || b === null ? '' : `${a - b >= 0 ? '+' : '−'}${(Math.abs(a - b) * 100).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} puan`);
  $('h-table').innerHTML = `<thead><tr><th class="left"></th>${ITEMS.map((i) => `<th>${esc(i.label)}</th>`).join('')}<th>Post Pre %</th><th>Savedesk %</th></tr></thead>
    <tbody>
      <tr><td class="left"><b>Benim girdiğim</b></td>${ITEMS.map((i) => `<td class="num">${t[i.code]}</td>`).join('')}<td><b>${pct(rs.pp)}</b></td><td><b>${pct(rs.sd)}</b></td></tr>
      <tr class="total"><td class="left">Resmi rapor</td>${ITEMS.map((i) => `<td class="num">${off[i.code]}</td>`).join('')}<td>${pct(ro.pp)}</td><td>${pct(ro.sd)}</td></tr>
      <tr><td class="left"><b>Fark</b></td>${ITEMS.map((i) => diffCell(t[i.code], off[i.code])).join('')}<td class="small">${pts(rs.pp, ro.pp)}</td><td class="small">${pts(rs.sd, ro.sd)}</td></tr>
    </tbody>
    <tfoot><tr><td colspan="9" class="left">Veri uyum puanınız: <b class="rate ${u === null ? '' : u >= 0.9 ? 'ok' : 'low'}">${u === null ? '—' : '%' + Math.round(u * 100)}</b>
      <span class="small muted"> · Kırmızı: resmide olup girmediğiniz kayıtlar. Ödül ve değerlendirmeler resmi rapora göre yapılır.</span></td></tr></tfoot>`;
}

// ---------------------------------------------------------------- Molam (yalnızca kendi mola sırası)
const hhmm = (m) => `${String(Math.floor((m % 1440) / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
async function fetchMyPlan() {
  const { data } = await client.auth.getSession();
  const res = await fetch('/api/mola/my-plan', { cache: 'no-store', headers: { Authorization: `Bearer ${data.session?.access_token || ''}` } });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || 'Mola planı alınamadı');
  return out;
}
async function loadMola() {
  const out = await fetchMyPlan();
  const p = out.plan;
  if (!p) {
    $('m-sub').textContent = '';
    if (out.reason === 'maintenance') {
      $('m-body').innerHTML = '<div class="mola-maint"><span aria-hidden="true">💬</span><b>Mola için WhatsApp grubundan ilerlenmektedir.</b></div>';
      return;
    }
    $('m-body').innerHTML = `<p class="empty">${{ name: 'Ad soyadınız tanımlı olmadığı için planınız eşleştirilemedi. Yöneticinize bildirin.', absent: 'Bugün izinli / raporlu olarak işaretlendiniz; mola planınız yok.', missing: 'Bugünkü planda adınız bulunamadı. Yöneticinize bildirin.' }[out.reason] || 'Bugün için mola planı henüz yüklenmedi.'}</p>`;
    return;
  }
  // Gece vardiyasında gün dönümünden sonraki saatler ertesi güne sayılır
  const start = p.start ?? 0;
  const shift = (m) => (p.start != null && p.end != null && p.end <= p.start && m < start ? m + 1440 : m);
  const [h, mi] = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).split(':').map(Number);
  const now = h * 60 + mi + (p.date < out.today ? 1440 : 0);
  const slots = [
    ...p.breaks.map((m, i) => ({ label: `${i + 1}. Mola`, m, len: p.settings.breakMin })),
    { label: 'Yemek', m: p.lunch, len: p.settings.lunchMin },
  ].filter((s) => s.m !== null).map((s) => ({ ...s, at: shift(s.m) })).sort((a, b) => a.at - b.at);
  const next = slots.find((s) => s.at > now);
  const state = (s) => (now >= s.at + s.len ? ['gray', 'Bitti'] : now >= s.at ? ['green', `Şu an · ${s.at + s.len - now} dk kaldı`] : s === next ? ['amber', `Sırada · ${s.at - now} dk sonra`] : ['', '']);
  $('m-sub').textContent = `${fmtLong(p.date)}${p.start != null && p.end != null ? ` · Vardiya ${hhmm(p.start)}–${hhmm(p.end)}` : ''}`;
  $('m-body').innerHTML = `<div class="table-wrap"><table><thead><tr><th>Sıra</th><th class="left">Mola</th><th>Saat</th><th>Durum</th></tr></thead><tbody>${slots.map((s, i) => {
    const [c, t] = state(s);
    return `<tr><td class="num">${i + 1}</td><td class="left"><b>${s.label}</b></td><td class="num">${hhmm(s.at)}–${hhmm(s.at + s.len)}</td><td>${t ? `<span class="pill ${c}">${t}</span>` : ''}</td></tr>`;
  }).join('') || '<tr><td colspan="4" class="empty">Planınızda mola saati yok.</td></tr>'}</tbody></table></div>`;
}
setInterval(() => { if (tab === 'mola' && !document.hidden) loadMola().catch(() => {}); }, 60_000);

// ---------------------------------------------------------------- Akıllı hatırlatma
// Vardiyada olup molada olmayan ve 45 dk kayıt girmeyen uzmana kapatılabilir uyarı; kapatınca 30 dk susar.
let myPlan = null; let planAt = 0; let remindAfter = 0;
function showReminder(min) {
  if (document.querySelector('.remind')) return;
  const el = document.createElement('div');
  el.className = 'remind';
  el.setAttribute('role', 'status');
  el.innerHTML = `<span class="ico" aria-hidden="true">⏰</span><div><b>${min} dakikadır kayıt girmedin</b><p>İkna, geçiş, iptal, 14271 ve 17891 işlemlerini girmeyi unutma. Sayıların ertesi gün resmi raporla karşılaştırılıyor.</p></div><button class="btn sm green" type="button">Tamam</button>`;
  el.querySelector('button').addEventListener('click', () => { el.remove(); remindAfter = Date.now() + REPEAT * 60_000; });
  document.body.appendChild(el);
}
const istMinute = (d) => { const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d).split(':').map(Number); return h * 60 + m; };
async function checkReminder() {
  if (document.hidden || settings.maintenance || Date.now() < remindAfter) return;
  if (Date.now() - planAt > 10 * 60_000) { myPlan = await fetchMyPlan(); planAt = Date.now(); }
  if (!myPlan?.plan) document.querySelector('.remind')?.remove();
  const p = myPlan?.plan;
  if (!p) { nextBreak = ''; return; }
  const now = istMinute(new Date()) + (p.date < istanbulToday() ? 1440 : 0);
  const later = [...p.breaks, p.lunch].filter((m) => m !== null).map((m) => (p.start != null && p.end != null && p.end <= p.start && m < p.start ? m + 1440 : m)).filter((m) => m > now).sort((x, y) => x - y)[0];
  nextBreak = later === undefined ? '' : hhmm(later);
  renderDaily();
  const { last_entry_at: last } = unwrap(await client.from('users').select('last_entry_at').eq('id', user.id).single());
  const ago = last ? Math.floor((Date.now() - Date.parse(last)) / 60_000) : null;
  const idle = idleMinutes(p, now, ago === null ? null : now - ago);
  if (idle !== null && idle >= IDLE_LIMIT) showReminder(idle);
  else document.querySelector('.remind')?.remove();
}
setInterval(() => checkReminder().catch(() => {}), 60_000);
setTimeout(() => checkReminder().catch(() => {}), 5_000);
// Yalnızca test ortamında: /uzman?deneme=hatirlatma uyarıyı hemen gösterir
if (new URLSearchParams(location.search).get('deneme') === 'hatirlatma') getConfig().then((c) => { if (c.environment !== 'production') { remindAfter = Infinity; showReminder(IDLE_LIMIT); } });

// ---------------------------------------------------------------- Mini yarışma duyurusu
// Başlangıç saatinde açık ekranlara 10 saniyelik duyuru çıkar; yarışma sürerken giriş yapan
// uzmana da bir kez gösterilir (tarayıcı başına, localStorage ile).
const contestTimers = new Map();
const popQueue = [];
let popOpen = false;
const shownKey = (id) => `uht-contest-${id}`;

function showNextPop() {
  if (popOpen || !popQueue.length) return;
  const c = popQueue.shift();
  popOpen = true;
  try { localStorage.setItem(shownKey(c.id), '1'); } catch { /* yok say */ }
  const back = document.createElement('div');
  back.className = 'contest-pop';
  back.setAttribute('role', 'alertdialog');
  back.innerHTML = `<div class="box"><div class="icon">🏆</div><h2>Mini yarışma başladı!</h2><p>${esc(c.message)}</p>
    <button class="btn green" type="button">Tamam</button><div class="bar"><i></i></div></div>`;
  const close = () => { if (!back.isConnected) return; back.remove(); popOpen = false; showNextPop(); };
  back.querySelector('button').addEventListener('click', close);
  back.addEventListener('click', (e) => { if (e.target === back) close(); });
  document.body.appendChild(back);
  setTimeout(close, 10_000);
}

async function fireContest(id) {
  contestTimers.delete(id);
  // İptal edilmiş olabilir: göstermeden önce yeniden kontrol et
  const { data } = await client.from('contests').select('id, message, starts_at, ends_at').eq('id', id).maybeSingle();
  if (!data || Date.parse(data.ends_at) <= Date.now()) return;
  try { if (localStorage.getItem(shownKey(id))) return; } catch { /* yok say */ }
  popQueue.push(data);
  showNextPop();
}

async function loadContests() {
  const rows = unwrap(await client.from('contests').select('id, starts_at, ends_at')
    .gt('ends_at', new Date().toISOString()).order('starts_at').limit(20));
  const seen = new Set(rows.map((r) => r.id));
  for (const [id, t] of contestTimers) if (!seen.has(id)) { clearTimeout(t); contestTimers.delete(id); }
  for (const c of rows) {
    let shown = false;
    try { shown = Boolean(localStorage.getItem(shownKey(c.id))); } catch { /* yok say */ }
    if (shown || contestTimers.has(c.id)) continue;
    const wait = Date.parse(c.starts_at) - Date.now();
    if (wait <= 0) fireContest(c.id);
    else if (wait < 24 * 3600_000) contestTimers.set(c.id, setTimeout(() => fireContest(c.id), wait));
  }
}

// ---------------------------------------------------------------- Karnem (yalnızca kendi satırı; sunucu da yalnızca kendini döndürür)
const scorecard = setupScorecard({ client, root: $('sc-root'), users: () => [{ id: user.id, username: user.username, active: true }], targets: () => ({ pp: Number(settings.postpre_target), sd: Number(settings.savedesk_target) }), withOfficial: false });

// ---------------------------------------------------------------- Geri bildirimlerim
let fbSeen = null;
async function loadFeedback() {
  const rows = unwrap(await client.from('feedback').select('id, sender_name, sender_role, message, created_at, read_at').eq('user_id', user.id).order('created_at', { ascending: false }).limit(200));
  const unread = rows.filter((r) => !r.read_at);
  if (fbSeen) {
    const fresh = unread.filter((r) => !fbSeen.has(r.id));
    if (fresh.length && tab !== 'feedback') toast(fresh.length > 1 ? `${fresh.length} yeni geri bildiriminiz var` : `Yeni geri bildirim (${fresh[0].sender_name}): ${fresh[0].message.slice(0, 90)}${fresh[0].message.length > 90 ? '…' : ''}`, '', { ms: 9000 });
  }
  fbSeen = new Set(rows.map((r) => r.id));
  if (tab === 'feedback' && unread.length) {
    await client.rpc('feedback_mark_read');
    unread.forEach((r) => { r.read_at = new Date().toISOString(); r.fresh = true; });
  }
  const left = tab === 'feedback' ? 0 : unread.length;
  $('fb-badge').dataset.n = left;
  $('fb-badge').classList.toggle('hidden', !left);
  $('fb-list').innerHTML = rows.map((r) => `<article class="fb-item${r.fresh ? ' new' : ''}"><header><span class="muted small">Gönderen:</span><b>${esc(r.sender_name)}</b><span class="pill gray">${r.sender_role === 'leader' ? 'Takım lideri' : 'Yönetici'}</span><span class="muted small">${fmtDateTime(r.created_at)}</span>${r.fresh ? '<span class="pill green">Yeni</span>' : ''}</header><p>${esc(r.message)}</p></article>`).join('')
    || '<p class="empty">Henüz geri bildirim yok.</p>';
}

// ---------------------------------------------------------------- Sekmeler ve senkronizasyon
setupTabs($('nav'), (t) => { tab = t; refresh(); });
const refresh = debounce(async () => {
  try {
    await loadSettings();
    if (tab === 'daily') await loadDaily(); else if (tab === 'mola') await loadMola(); else if (tab === 'scorecard') await scorecard.render(); else if (tab === 'feedback') await loadFeedback(); else await loadHistory();
  } catch (e) { toast(e.message, 'error'); }
}, 200);

const firstLoad = Promise.all([loadSettings(), loadDaily()]);
firstLoad.catch(() => {});
await client.realtime.setAuth(session.access_token);
client.channel(`uzman-${user.id}`)
  .on('postgres_changes', { event: '*', schema: 'public', table: 'entries', filter: `user_id=eq.${user.id}` }, refresh)
  .on('postgres_changes', { event: '*', schema: 'public', table: 'settings' }, () => { planAt = 0; refresh(); })
  .on('postgres_changes', { event: '*', schema: 'public', table: 'contests' }, () => loadContests().catch(() => {}))
  .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'feedback', filter: `user_id=eq.${user.id}` }, () => loadFeedback().catch(() => {}))
  .subscribe((status) => { setLive($('live'), status); if (status === 'SUBSCRIBED') refresh(); });

setInterval(() => { if (istanbulToday() !== day) { $('h-day').max = istanbulToday(); refresh(); } }, 30_000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { refresh(); loadContests().catch(() => {}); } });

await firstLoad;
loadContests().catch(() => {});
loadFeedback().catch(() => {});
