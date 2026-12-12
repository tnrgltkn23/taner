// Tema denemesi. <head> içinde, sayfa çizilmeden çalışır; seçim bu tarayıcıda saklanır.
// Canlı sitede kapalıdır. Tema kesinleşince LIVE denetimi kaldırılıp seçilen tema varsayılan yapılır.
(() => {
  if (location.hostname === 'taner-eren.vercel.app') return; // LIVE
  const KEY = 'uht-theme';
  const THEMES = [
    ['', 'Şu anki', 'Turuncu ve siyah, solda koyu menü', ['#14171f', '#f3f4f6', '#ff6b1a']],
    ['tabela', 'Skor Tabelası', 'Koyu lacivert, ışıklı büyük rakamlar', ['#0b1734', '#1b2d5c', '#ffc233']],
    ['pusula', 'Pusula', 'Marka turkuazı, beyaz menü, yuvarlak hatlar', ['#ffffff', '#e7f1ef', '#52baaa']],
    ['aksam', 'Akşam Manzarası', 'Menü üstte, manzaranın içinde', ['#7f8df5', '#ff9cc3', '#1d5a4c']],
    ['kobalt', 'Kobalt', 'Dar menü, sıkı tablolar, ekrana daha çok veri', ['#1d46d6', '#f2f5fe', '#ffd23f']],
  ];
  const root = document.documentElement;
  let cur = '';
  try { cur = localStorage.getItem(KEY) || ''; } catch { /* depolama kapalı */ }
  const apply = (v) => {
    cur = THEMES.some((t) => t[0] === v) ? v : '';
    if (cur) root.dataset.theme = cur; else delete root.dataset.theme;
    const r = document.querySelector(`.theme-pick input[value="${cur}"]`);
    if (r) r.checked = true;
  };
  apply(cur);
  // Açık diğer sekmeler ve mola çerçeveleri seçimi anında izler
  addEventListener('storage', (e) => { if (e.key === KEY) apply(e.newValue || ''); });

  document.addEventListener('DOMContentLoaded', () => {
    if (window.top !== window) return;
    const el = document.createElement('details');
    el.className = 'theme-pick';
    el.innerHTML = `<summary>Tema seç</summary><fieldset aria-label="Tema">${THEMES.map(([v, name, note, c]) => `<label><input type="radio" name="theme" value="${v}"><span class="theme-swatch" aria-hidden="true">${c.map((x) => `<i style="background:${x}"></i>`).join('')}</span><span><b>${name}</b><small>${note}</small></span></label>`).join('')}</fieldset>`;
    el.addEventListener('change', (e) => {
      e.stopPropagation();
      apply(e.target.value);
      try { localStorage.setItem(KEY, cur); } catch { /* yalnızca bu sayfada geçerli olur */ }
    });
    document.addEventListener('click', (e) => { if (!el.contains(e.target)) el.open = false; });
    el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { el.open = false; el.querySelector('summary').focus(); } });
    const head = document.querySelector('.work-head');
    const live = head?.querySelector('#live');
    if (live) head.insertBefore(el, live);
    else if (head) { el.style.marginLeft = 'auto'; head.append(el); }
    else { el.classList.add('on-login'); document.body.append(el); }
    apply(cur);
  });
})();
