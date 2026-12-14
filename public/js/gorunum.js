// Koyu Mod: cihazın görünümünü izler. Düğmeyle yapılan seçim, iPhone'daki gibi cihaz bir sonraki
// kez açık/koyu arasında geçene kadar sürer; sonra site yeniden cihazla birlikte değişir.
// Sayfa çizilmeden çalışmalı: <head> içinde, themes.css'ten önce ve module olmadan yüklenir.
(() => {
  const KEY = 'uht-koyu-mod', root = document.documentElement, system = matchMedia('(prefers-color-scheme: dark)');
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
  const write = (v) => { try { if (v) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY); } catch { /* gizli pencere */ } };
  const meta = document.createElement('meta'); meta.name = 'theme-color'; document.head.append(meta);
  let button = null;

  // Kayıt { dark: seçim, system: seçim yapıldığında cihazın durumu }; cihaz değiştiyse seçim düşer
  function wanted() {
    const s = read();
    return s && s.system === system.matches ? s.dark : system.matches;
  }
  // Eski seçim ancak değişiklik kalıcıysa silinir: iPhone arka plana geçerken görünümü bir anlığına değiştirebilir
  let timer = 0;
  function settle() {
    clearTimeout(timer);
    timer = setTimeout(() => { const s = read(); if (s && !document.hidden && s.system !== system.matches) write(null); }, 600);
  }
  function paint() {
    const dark = wanted();
    root.dataset.mode = dark ? 'dark' : 'light';
    meta.content = dark ? '#1d2124' : '#e8ecee';
    if (button) { button.setAttribute('aria-checked', String(dark)); button.querySelector('small').textContent = dark ? 'Açık' : 'Kapalı'; }
  }
  function update() {
    if (document.hidden) return;
    settle();
    if ((wanted() ? 'dark' : 'light') === root.dataset.mode) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (document.startViewTransition && !still) document.startViewTransition(paint); else paint();
  }
  paint(); settle();
  system.addEventListener('change', update);
  addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) update(); }); // diğer sekmeler ve mola çerçevesi
  addEventListener('pageshow', update);
  document.addEventListener('visibilitychange', update);

  document.addEventListener('DOMContentLoaded', () => {
    const place = document.querySelector('.work-head, .login-wrap');
    if (!place) return;
    button = document.createElement('button');
    button.type = 'button'; button.className = 'dark-switch'; button.setAttribute('role', 'switch'); button.setAttribute('aria-label', 'Koyu Mod');
    button.innerHTML = '<span class="ds-ring" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.2" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M12 2.8a9.2 9.2 0 0 1 0 18.4v-4.6a4.6 4.6 0 0 0 0-9.2z" fill="currentColor"/><path d="M12 7.4a4.6 4.6 0 0 0 0 9.2z" fill="currentColor"/></svg></span><span class="ds-text" aria-hidden="true"><b>Koyu Mod</b><small></small></span>';
    button.addEventListener('click', () => {
      const dark = !wanted();
      write(dark === system.matches ? null : { dark, system: system.matches });
      update();
    });
    place.append(button);
    paint();
  });
})();
