// 45 dakika uyarısı: sağ alttaki kutu, tarayıcı bildirimi ve uyarı kaydı tablosu (yönetici + takım lideri)
import { toast, esc, unwrap, fmtTime } from './common.js';
import { IDLE_LIMIT } from './coach.js';

export function setupIdle({ client, team }) {
  const box = document.createElement('aside');
  box.className = 'idle-box hidden';
  box.innerHTML = '<button type="button" class="idle-toggle" aria-expanded="false"></button><ul hidden></ul>';
  document.body.appendChild(box);
  const toggle = box.querySelector('.idle-toggle');
  const ul = box.querySelector('ul');
  toggle.addEventListener('click', () => {
    ul.hidden = !ul.hidden;
    toggle.setAttribute('aria-expanded', String(!ul.hidden));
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

  function notify(text) {
    if (!supported || Notification.permission !== 'granted' || (!document.hidden && document.hasFocus())) return;
    try {
      const n = new Notification('Kayıt girilmiyor', { body: text, icon: '/img/favicon-64.png?v=2', tag: 'uht-idle', renotify: true });
      n.onclick = () => { window.focus(); ul.hidden = false; toggle.setAttribute('aria-expanded', 'true'); n.close(); };
    } catch { /* telefon tarayıcıları sayfadan bildirim açtırmaz */ }
  }

  let known = null;
  async function run() {
    const { data } = await client.auth.getSession();
    const res = await fetch('/api/mola/admin/idle', { cache: 'no-store', headers: { Authorization: `Bearer ${data.session?.access_token || ''}` } });
    if (!res.ok) return;
    const { list } = await res.json();
    document.dispatchEvent(new CustomEvent('uht:idle', { detail: list }));
    box.classList.toggle('hidden', !list.length);
    toggle.textContent = `⏰ ${list.length} kişi ${IDLE_LIMIT} dakikadır kayıt girmedi`;
    ul.innerHTML = list.map((x) => `<li><b>${esc(x.name)}</b><span>${esc(team?.(x) || '')}</span><em>${x.minutes} dk</em></li>`).join('');
    const fresh = list.filter((x) => !known?.has(x.id));
    if (fresh.length) {
      const text = fresh.length > 3 || !known ? `${fresh.length} kişi ${IDLE_LIMIT} dakikadır kayıt girmedi` : `${fresh.map((x) => x.name).join(', ')} ${IDLE_LIMIT} dakikadır kayıt girmedi`;
      toast(text, '', { ms: 8000 });
      notify(text);
    }
    known = new Set(list.map((x) => x.id));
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
