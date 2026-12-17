import { elementImage, copyImage } from './snapshot.js';
// Ana Sayfa canlı panosu: arka plan Elazığ'daki mevsime, saate ve havaya göre seçilir.
// Mevsim: Aralık–Şubat kış (Ekim–Nisan arası kar yağarken de kış), Mart–Ağustos yaz, Eylül–Kasım sonbahar.
// Saat: güneş Elazığ'da ufkun 4° altına inince akşam görseli, doğarken gündüz görseli.
// Deneme: ?pano=yaz | sonbahar | kis (sonuna -aksam eklenebilir)
const V = '?v=2', LAT = 38.6744, LON = 39.2228;
const month = () => Number(new Intl.DateTimeFormat('en', { timeZone: 'Europe/Istanbul', month: 'numeric' }).format(new Date()));

function sunHeight(t) {
  const r = Math.PI / 180, d = t / 864e5 - 10957.5, g = (357.529 + 0.98560028 * d) * r;
  const l = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * r, e = 23.439 * r;
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)), dec = Math.asin(Math.sin(e) * Math.sin(l));
  const ha = (280.46062 + 360.98564737 * d + LON) * r - ra;
  return Math.asin(Math.sin(LAT * r) * Math.sin(dec) + Math.cos(LAT * r) * Math.cos(dec) * Math.cos(ha)) / r;
}

function pick(h) {
  const m = month(), snow = h?.condition === 'snow' || h?.condition === 'sleet';
  const season = m === 12 || m <= 2 || (snow && (m <= 4 || m >= 10)) ? 'kis' : m <= 8 ? 'yaz' : 'sonbahar';
  return sunHeight(Date.now()) < -4 ? `${season}-aksam` : season;
}

export function setupPano(box, img) {
  const test = /^(yaz|sonbahar|kis)(-aksam)?$/.exec(new URLSearchParams(location.search).get('pano') || '')?.[0];
  let now = '', hava = null, havaAt = 0;
  const show = (s) => {
    if (s === now) return;
    const next = new Image();
    next.onload = () => { now = s; img.src = next.src; box.dataset.pano = s; };
    next.src = `/img/pano-${s}.webp${V}`;
  };
  async function refresh() {
    if (test) return show(test);
    if (Date.now() - havaAt > 30 * 60_000) {
      havaAt = Date.now();
      try { const r = await fetch('/api/weather/elazig', { signal: AbortSignal.timeout(5000) }); if (r.ok) { const h = await r.json(); if (h?.condition) hava = h; } } catch { /* hava alınamazsa mevsime göre seçilir */ }
    }
    show(pick(hava));
  }
  refresh();
  setInterval(() => { if (!document.hidden) refresh(); }, 5 * 60_000);
}

// Panonun görüntüsü panoya kopyalanır (izin yoksa PNG indirilir)
export const copyPano = (box) => copyImage(elementImage(box), 'pano');
