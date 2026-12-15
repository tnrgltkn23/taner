// Ana Sayfa canlı panosu: arka plan Elazığ'daki mevsime ve havaya göre seçilir.
// Kış (Aralık–Şubat ya da kar yağarken): açık havada güneşli kış, kalanında karlı kış. Mart–Ağustos yaz, Eylül–Kasım sonbahar.
// Deneme: ?pano=yaz | sonbahar | kis | gunesli-kis
const V = '?v=1';
const month = () => Number(new Intl.DateTimeFormat('en', { timeZone: 'Europe/Istanbul', month: 'numeric' }).format(new Date()));

function pick(h) {
  const m = month(), snow = h?.condition === 'snow' || h?.condition === 'sleet';
  if (m === 12 || m <= 2 || (snow && (m <= 4 || m >= 10))) {
    const sunny = h && !snow && h.condition !== 'rain' && (h.condition === 'clear' || (h.cloud ?? 100) < 50);
    return sunny || !h ? 'gunesli-kis' : 'kis';
  }
  return m <= 8 ? 'yaz' : 'sonbahar';
}

export function setupPano(box, img) {
  const test = new URLSearchParams(location.search).get('pano');
  let now = '';
  const show = (s) => {
    if (s === now) return;
    const next = new Image();
    next.onload = () => { now = s; img.src = next.src; box.dataset.mevsim = s; };
    next.src = `/img/pano-${s}.webp${V}`;
  };
  async function refresh() {
    if (['yaz', 'sonbahar', 'kis', 'gunesli-kis'].includes(test)) return show(test);
    let h = null;
    try { const r = await fetch('/api/weather/elazig', { signal: AbortSignal.timeout(5000) }); if (r.ok) h = await r.json(); } catch { /* hava alınamazsa mevsime göre seçilir */ }
    show(pick(h?.condition ? h : null));
  }
  refresh();
  setInterval(() => { if (!document.hidden) refresh(); }, 30 * 60_000);
}
