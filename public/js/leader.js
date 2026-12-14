// Takım lideri ekranı: yalnızca kendi takımının toplamları (müşteri numarası yok, düzeltme yok)
import {
  requireSession, logout, unwrap, ITEMS, emptyTotals, rates, pct, rateHtml, istanbulToday, fmtShort, fmtLong, fmtTime,
  monthRange, esc, toast, debounce, showEnvBadge, setupTabs, 
} from './common.js';
import { gaugeHtml, startClock, statsHtml, renderPilots } from './kokpit.js';
import { toTarget } from './coach.js';
import { setupIdle, renderIdleLog } from './idle.js';
import { loadForecast, mergeGroups, renderForecast, alertForecast } from './forecast.js';
import { setupScorecard } from './scorecard.js';

const $ = (id) => document.getElementById(id);
// Takım liderleri artık yönetici panelini kullanır; bu sayfa oraya yönlendirir
const ctx = await requireSession('takim-kapali');
if (!ctx) await new Promise(() => {}); // yönlendirme sürerken dur
const { client } = ctx;

$('logout').addEventListener('click', logout);
showEnvBadge($('env'));

const fail = (e) => toast(e.message, 'error');
let tab = 'home';
let period = 'today';
let users = [];
let settings = { postpre_target: 0.65, savedesk_target: 0.75 };
const T = () => ({ pp: Number(settings.postpre_target), sd: Number(settings.savedesk_target) });
const iknaOf = (t) => t.pp_ikna + t.sd_ikna;
const totalOf = (t) => ITEMS.reduce((n, i) => n + t[i.code], 0);
const totalRate = (t) => (totalOf(t) ? iknaOf(t) / totalOf(t) : null);
const numCells = (t) => ITEMS.map((i) => `<td class="num">${t[i.code]}</td>`).join('');
const rateCells = (t) => { const r = rates(t); return `<td>${rateHtml(r.pp, T().pp)}</td><td>${rateHtml(r.sd, T().sd)}</td>`; };

async function loadBase() {
  const [u, s, t] = await Promise.all([
    client.from('users').select('id, username, active, last_entry_at, team_leader_id').eq('role', 'expert').order('username'),
    client.from('settings').select('postpre_target, savedesk_target').eq('id', 1).single(),
    client.from('team_leaders').select('name').maybeSingle(),
  ]);
  users = unwrap(u);
  settings = unwrap(s);
  $('who').textContent = unwrap(t)?.name || 'Takım atanmamış';
  const sel = $('h-user');
  const cur = sel.value;
  sel.innerHTML = `<option value="">Tüm takım</option>${users.map((x) => `<option value="${x.id}">${esc(x.username)}${x.active ? '' : ' (silinmiş)'}</option>`).join('')}`;
  sel.value = users.some((x) => x.id === cur) ? cur : '';
}

// ---------------------------------------------------------------- Takımım
$('k-period').addEventListener('click', (ev) => {
  const b = ev.target.closest('button[data-p]');
  if (!b || b.dataset.p === period) return;
  period = b.dataset.p;
  $('k-period').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
  renderHome().catch(fail);
});

let sort = { key: 'name', dir: 1 };
const COLS = [
  ...ITEMS.map((i) => ({ key: i.code, label: i.label })),
  { key: 'pp', label: 'Post Pre %' }, { key: 'sd', label: 'Savedesk %' }, { key: 'ikna', label: 'Total İkna' }, { key: 'tr', label: 'Total Take Rate' },
];
const val = (x, k) => (k === 'name' ? x.name : k === 'last' ? x.last || '' : k === 'pp' || k === 'sd' ? rates(x.t)[k] ?? -1 : k === 'ikna' ? iknaOf(x.t) : k === 'tr' ? totalRate(x.t) ?? -1 : x.t[k]);
const th = (key, label, left) => `<th class="sortable${left ? ' left' : ''}${sort.key === key ? ' sorted' : ''}" data-sort="${key}">${esc(label)}${sort.key === key ? (sort.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`;

// Uzman kutuları: dönem seçiminden bağımsız, her zaman bugünün oranları
async function updatePilots(today) {
  const day = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });
  const per = new Map();
  for (const r of unwrap(await client.rpc('leader_totals', { p_from: today, p_to: today, p_by_day: false, p_by_user: true, p_user: null }))) {
    if (!per.has(r.user_id)) per.set(r.user_id, emptyTotals());
    per.get(r.user_id)[r.item] += Number(r.total);
  }
  renderPilots($('k-pilots'), [{ name: '', people: users.filter((u) => u.active).map((u) => ({ id: u.id, name: u.username, t: per.get(u.id), last: u.last_entry_at && day(u.last_entry_at) === today ? fmtTime(u.last_entry_at).slice(0, 5) : '' })) }], T());
}
startClock($('k-clock'));

async function renderHome() {
  const today = istanbulToday();
  const from = period === 'month' ? `${today.slice(0, 7)}-01` : today;
  updateForecast().catch(fail);
  const rows = unwrap(await client.rpc('leader_totals', { p_from: from, p_to: today, p_by_day: false, p_by_user: true, p_user: null }));
  const per = new Map(users.filter((u) => u.active).map((u) => [u.id, { name: u.username, last: u.last_entry_at, t: emptyTotals() }]));
  for (const r of rows) {
    if (!per.has(r.user_id)) per.set(r.user_id, { name: users.find((u) => u.id === r.user_id)?.username || '—', last: null, t: emptyTotals() });
    per.get(r.user_id).t[r.item] += Number(r.total);
  }
  const list = [...per.values()].sort((a, b) => {
    const x = val(a, sort.key); const y = val(b, sort.key);
    return (typeof x === 'string' ? x.localeCompare(y, 'tr') : x - y) * sort.dir || a.name.localeCompare(b.name, 'tr');
  });
  const all = emptyTotals();
  for (const x of list) ITEMS.forEach((i) => { all[i.code] += x.t[i.code]; });

  $('k-title').textContent = period === 'month' ? 'Bu ay' : 'Bugün';
  $('k-sub').textContent = period === 'month' ? `${fmtShort(from)} – ${fmtShort(today)}` : fmtLong(today);
  const r = rates(all);
  for (const g of ['pp', 'sd']) {
    const target = T()[g];
    const items = ITEMS.filter((i) => i.group === g);
    const total = items.reduce((n, i) => n + all[i.code], 0);
    const left = toTarget(all[`${g}_ikna`], total, target);
    const note = !left ? 'Henüz kayıt yok' : !left.ok ? (left.need === null ? 'Hedefin altında' : `Hedefe ${left.need.toLocaleString('tr-TR')} ikna kaldı`)
      : left.spare > 0 ? `Hedefte · ${left.spare.toLocaleString('tr-TR')} olumsuz payı var` : 'Hedefte · payı kalmadı';
    $(`k-t${g}`).textContent = pct(target);
    $(`k-t${g}-c`).innerHTML = `${gaugeHtml({ label: g === 'pp' ? 'Post Pre' : 'Savedesk', rate: r[g], target, note })}<div class="goal-items">${items.map((i) => `<span>${esc(i.label)} <b>${all[i.code].toLocaleString('tr-TR')}</b></span>`).join('')}<span>Toplam <b>${total.toLocaleString('tr-TR')}</b></span></div>`;
  }

  const dayOf = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });
  const lastText = (iso) => (!iso ? '—' : dayOf(iso) === today ? fmtTime(iso).slice(0, 5) : fmtShort(dayOf(iso)));
  $('k-stats').innerHTML = statsHtml([['Toplam ikna', iknaOf(all).toLocaleString('tr-TR')], ['Toplam oran', pct(totalRate(all))], ['Veri giren', `${list.filter((x) => totalOf(x.t)).length} / ${list.length}`]]);
  updatePilots(today).catch(fail);
  $('d-last').textContent = `${list.filter((x) => totalOf(x.t)).length} / ${list.length} uzman veri girdi`;
  $('d-table').innerHTML = `<thead><tr>${th('name', 'Kullanıcı', true)}${th('last', 'Son veri', true)}${COLS.map((c) => th(c.key, c.label)).join('')}</tr></thead><tbody>${
    list.map((x) => `<tr><td class="left"><b>${esc(x.name)}</b></td><td class="left small">${lastText(x.last)}</td>${numCells(x.t)}${rateCells(x.t)}<td class="num"><b>${iknaOf(x.t)}</b></td><td>${pct(totalRate(x.t))}</td></tr>`).join('')
    || '<tr><td colspan="12" class="empty">Takımınızda uzman yok.</td></tr>'
  }<tr class="total"><td class="left">TAKIM TOPLAMI</td><td></td>${numCells(all)}${rateCells(all)}<td class="num"><b>${iknaOf(all)}</b></td><td>${pct(totalRate(all))}</td></tr></tbody>`;
}
$('d-table').addEventListener('click', (ev) => {
  const h = ev.target.closest('th[data-sort]');
  if (!h) return;
  const key = h.dataset.sort;
  sort = sort.key === key ? { key, dir: -sort.dir } : { key, dir: key === 'name' ? 1 : -1 };
  renderHome().catch(fail);
});

// ---------------------------------------------------------------- Geçmiş skorlar
$('h-month').value = istanbulToday().slice(0, 7);
['h-user', 'h-month'].forEach((id) => $(id).addEventListener('change', () => renderHistory().catch(fail)));
async function renderHistory() {
  const { from, to, days } = monthRange($('h-month').value || istanbulToday().slice(0, 7));
  const rows = unwrap(await client.rpc('leader_totals', { p_from: from, p_to: to, p_by_day: true, p_by_user: false, p_user: $('h-user').value || null }));
  const by = {};
  for (const r of rows) (by[r.day] ||= emptyTotals())[r.item] += Number(r.total);
  const all = emptyTotals();
  const today = istanbulToday();
  const body = days.filter((d) => d <= today).map((d) => {
    const t = by[d] || emptyTotals();
    ITEMS.forEach((i) => { all[i.code] += t[i.code]; });
    return `<tr><td class="left num">${fmtShort(d)}</td>${numCells(t)}${rateCells(t)}</tr>`;
  }).join('');
  $('h-table').innerHTML = `<thead><tr><th class="left">Tarih</th>${ITEMS.map((i) => `<th>${esc(i.label)}</th>`).join('')}<th>Post Pre %</th><th>Savedesk %</th></tr></thead><tbody>${body}<tr class="total"><td class="left">TOPLAM</td>${numCells(all)}${rateCells(all)}</tr></tbody>`;
}

// ---------------------------------------------------------------- Gün sonu tahmini ve karne
async function updateForecast() {
  const map = await loadForecast(client);
  const rows = [{ id: 'team', name: $('who').textContent || 'Takımım', g: mergeGroups([...map.values()]) }];
  renderForecast($('k-forecast'), rows, T());
  alertForecast(rows, T());
}
setInterval(() => updateForecast().catch(() => {}), 5 * 60_000);
const scorecard = setupScorecard({ client, root: $('sc-root'), users: () => users, targets: T, withOfficial: false });

// ---------------------------------------------------------------- Uyarılar
$('i-day').value = istanbulToday();
$('i-day').addEventListener('change', () => renderAlerts().catch(fail));
const renderAlerts = () => renderIdleLog($('i-table'), client, $('i-day').value || istanbulToday(), users);
setupIdle({ client });

// ---------------------------------------------------------------- Sekmeler ve yenileme (dakikada bir)
const renderers = { home: renderHome, history: renderHistory, scorecard: () => scorecard.render(), alerts: renderAlerts };
async function refreshNow() {
  try {
    await loadBase();
    if (!document.activeElement?.matches?.('main select, main input')) await renderers[tab]();
  } catch (e) { fail(e); }
}
const refresh = debounce(refreshNow, 250);
setupTabs($('nav'), (t) => { tab = t; refresh(); });
await refreshNow();
setInterval(() => { if (!document.hidden) refresh(); }, 60_000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
