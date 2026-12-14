// Yönetici uyarıları: 45 dakika kayıt girmeyenler, mola aşımındakiler, günlük mola hakkını dolduranlar.
// Sağ alttaki kutu, tarayıcı bildirimi ve günlük kayıt tabloları.
import { toast, esc, unwrap, fmtTime } from './common.js';
import { IDLE_LIMIT, BREAK_LIMIT, hms } from './coach.js';

const KIND = { mola: 'Mola', yemek: 'Yemek molası' };
const PARTS = [
  { title: 'Kayıt girilmiyor', text: (n) => `⏰ ${n} kişi ${IDLE_LIMIT} dakikadır kayıt girmedi`, one: `${IDLE_LIMIT} dakikadır kayıt girmedi`, val: (x) => `${x.minutes} dk` },
  { title: 'Mola aşımı', text: (n) => `☕ ${n} kullanıcı mola aşımında`, one: 'mola aşımında', val: (x) => `${KIND[x.kind]} ${hms(x.secs)}` },
  { title: 'Günlük mola hakkı doldu', text: (n) => `⌛ ${n} kullanıcı ${BREAK_LIMIT.gun} dakikalık mola hakkını doldurdu`, one: `${BREAK_LIMIT.gun} dakikalık mola hakkını doldurdu`, val: (x) => hms(x.secs) },
];

export function setupIdle({ client, team }) {
  const box = document.createElement('aside');
  box.className = 'idle-box hidden';
  box.innerHTML = PARTS.map(() => '<div class="idle-part hidden"><button type="button" class="idle-toggle" aria-expanded="false"></button><ul hidden></ul></div>').join('');
  document.body.appendChild(box);
  const show = (part, on) => { part.querySelector('ul').hidden = !on; part.querySelector('button').setAttribute('aria-expanded', String(on)); };
  // Aynı anda tek liste açık kalır
  box.addEventListener('click', (ev) => {
    const b = ev.target.closest('.idle-toggle'); if (!b) return;
    const on = b.getAttribute('aria-expanded') !== 'true';
    for (const part of box.children) show(part, on && part === b.parentElement);
  });

  // Bildirim izni yalnızca tıklamayla istenebilir
  const supported = 'Notification' in window;
  const btn = document.getElementById('notify');
  const paint = () => { if (btn) btn.classList.toggle('hidden', !supported || Notification.permission !== 'default'); };
  btn?.addEventListener('click', async () => {
    const p = await Notification.requestPermission();
    paint();
    if (p === 'granted') toast('Bildirimler açıldı. Bu sayfa arka planda açıkken de uyarı gelir.', 'success', { ms: 5000 });
    else if (p === 'denied') toast('Bildirim izni verilmedi. Tarayıcının site ayarlarından açabilirsiniz.', 'error');
  });
  paint();

  function notify(i, text) {
    if (!supported || Notification.permission !== 'granted' || (!document.hidden && document.hasFocus())) return;
    try {
      const n = new Notification(PARTS[i].title, { body: text, icon: '/img/favicon-64.png?v=2', tag: `uht-uyari-${i}`, renotify: true });
      n.onclick = () => { window.focus(); [...box.children].forEach((part, k) => show(part, k === i)); n.close(); };
    } catch { /* telefon tarayıcıları sayfadan bildirim açtırmaz */ }
  }

  const known = PARTS.map(() => null);
  async function run() {
    const { data } = await client.auth.getSession();
    const res = await fetch('/api/mola/admin/idle', { cache: 'no-store', headers: { Authorization: `Bearer ${data.session?.access_token || ''}` } });
    if (!res.ok) return;
    const { list, breaks = [] } = await res.json();
    const lists = [list, breaks.filter((x) => x.kind !== 'gun'), breaks.filter((x) => x.kind === 'gun')];
    box.classList.toggle('hidden', !lists.some((l) => l.length));
    lists.forEach((l, i) => {
      const P = PARTS[i], part = box.children[i], key = (x) => x.id + (i === 1 ? x.since : ''), text = P.text(l.length);
      part.classList.toggle('hidden', !l.length);
      part.querySelector('button').textContent = text;
      part.querySelector('ul').innerHTML = l.map((x) => `<li><b>${esc(x.name)}</b><span>${esc(team?.(x) || '')}</span><em>${P.val(x)}</em></li>`).join('');
      const fresh = l.filter((x) => !known[i]?.has(key(x)));
      if (fresh.length) {
        const msg = fresh.length > 3 || !known[i] ? text.slice(text.indexOf(' ') + 1) : `${fresh.map((x) => x.name).join(', ')} ${P.one}`;
        toast(msg, '', { ms: 8000 });
        notify(i, msg);
      }
      known[i] = new Set(l.map(key));
    });
  }
  const check = () => run().catch(() => {});
  setInterval(check, 60_000);
  setTimeout(check, 3_000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  return { check };
}

// Seçilen günün uyarıları, uzman başına tek satır (people: gösterilecek uzmanlar)
export async function renderIdleLog(table, client, day, people, teamName) {
  const rows = unwrap(await client.from('idle_alerts').select('user_id, first_at, minutes').eq('day', day).order('first_at'));
  const list = people.map((u) => ({ u, a: rows.filter((r) => r.user_id === u.id) })).filter((x) => x.a.length)
    .map((x) => ({ ...x, max: Math.max(...x.a.map((r) => r.minutes)) }))
    .sort((x, y) => y.a.length - x.a.length || y.max - x.max);
  const hm = (iso) => fmtTime(iso).slice(0, 5);
  table.innerHTML = `<thead><tr><th class="left">Kullanıcı</th>${teamName ? '<th class="left">Takım lideri</th>' : ''}<th>Uyarı sayısı</th><th>En uzun süre</th><th class="left">Uyarı saatleri</th></tr></thead><tbody>${
    list.map(({ u, a, max }) => `<tr><td class="left"><b>${esc(u.username)}</b></td>${teamName ? `<td class="left small">${esc(teamName(u.team_leader_id) || '—')}</td>` : ''}<td class="num"><b>${a.length}</b></td><td class="num">${max} dk</td><td class="left small">${a.map((r) => hm(r.first_at)).join(', ')}</td></tr>`).join('')
    || `<tr><td colspan="${teamName ? 5 : 4}" class="empty">Bu gün için uyarı kaydı yok.</td></tr>`}</tbody>`;
}

// Seçilen gün mola sınırını aşanlar (10 dk mola, 30 dk yemek, 90 dk günlük toplam)
export async function renderBreakLog(table, client, day, people, teamName) {
  const rows = unwrap(await client.rpc('break_report', { p_day: day }));
  const list = people.map((u) => ({ u, r: rows.find((r) => r.user_id === u.id) })).filter((x) => x.r)
    .map((x) => ({ ...x, n: x.r.items.length + (x.r.day_over ? 1 : 0), total: x.r.mola_secs + x.r.yemek_secs })).sort((x, y) => y.n - x.n || y.total - x.total);
  const item = (i) => `${KIND[i.kind]} ${fmtTime(i.at).slice(0, 5)}: ${i.forgotten ? 'dönüş yapılmadı' : hms(i.secs) + (i.open ? ' (sürüyor)' : '')}`;
  table.innerHTML = `<thead><tr><th class="left">Kullanıcı</th><th class="left">Takım lideri</th><th>Aşım sayısı</th><th>Mola</th><th>Yemek molası</th><th>Günlük toplam</th><th class="left">Aşımlar</th></tr></thead><tbody>${
    list.map(({ u, r, n, total }) => `<tr><td class="left"><b>${esc(u.username)}</b></td><td class="left small">${esc(teamName(u.team_leader_id) || '—')}</td><td class="num"><b>${n}</b></td><td class="num">${hms(r.mola_secs)}</td><td class="num">${hms(r.yemek_secs)}</td><td class="num">${r.day_over ? `<span class="pill red">${hms(total)}</span>` : hms(total)}</td><td class="left small">${r.items.map(item).concat(r.day_over ? [`${BREAK_LIMIT.gun} dk hak doldu`] : []).join(', ')}</td></tr>`).join('')
    || '<tr><td colspan="7" class="empty">Bu gün mola aşımı yok.</td></tr>'}</tbody>`;
}
