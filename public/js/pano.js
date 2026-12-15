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

// ---------- Panonun görüntüsünü panoya kopyala ----------
// Dış kütüphane yok (site güvenlik politikası izin vermez): görsel, zeminler ve yazılar ekrandaki yerleriyle tuvale çizilir.
const colors = (s) => s.match(/rgba?\([^)]*\)|#[0-9a-f]{3,8}/gi) || [];
function shadowOf(cs, ctx, k) {
  const m = /^(rgba?\([^)]*\)|#[0-9a-f]+)\s+(-?[\d.]+)px\s+(-?[\d.]+)px\s+([\d.]+)px/i.exec(cs.textShadow || '');
  if (m) { ctx.shadowColor = m[1]; ctx.shadowOffsetX = m[2] * k; ctx.shadowOffsetY = m[3] * k; ctx.shadowBlur = m[4] * k; } else { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0; }
}
function alphaOf(el, box) { let a = 1; for (let e = el; e && e !== box.parentElement; e = e.parentElement) a *= Number(getComputedStyle(e).opacity); return a; }

export async function panoImage(box) {
  await document.fonts.ready;
  const B = box.getBoundingClientRect(), k = Math.max(2, devicePixelRatio || 1);
  const cv = document.createElement('canvas'); cv.width = Math.round(B.width * k); cv.height = Math.round(B.height * k);
  const ctx = cv.getContext('2d'); ctx.scale(k, k);
  const bcs = getComputedStyle(box), r = parseFloat(bcs.borderTopLeftRadius) || 0;
  ctx.beginPath(); ctx.roundRect(0, 0, B.width, B.height, r); ctx.clip();
  ctx.fillStyle = colors(bcs.backgroundImage).at(-1) || bcs.backgroundColor || '#0b2347'; ctx.fillRect(0, 0, B.width, B.height);
  const img = box.querySelector('.pano-bg');
  if (img?.complete && img.naturalWidth) {
    const R = img.getBoundingClientRect(), s = Math.max(R.width / img.naturalWidth, R.height / img.naturalHeight);
    const w = R.width / s, h = R.height / s;
    ctx.drawImage(img, (img.naturalWidth - w) / 2, (img.naturalHeight - h) / 2, w, h, R.left - B.left, R.top - B.top, R.width, R.height);
  }
  // Zeminler, kenar çizgileri ve canlı noktası
  for (const el of box.querySelectorAll('*')) {
    if (el === img) continue;
    const cs = getComputedStyle(el), R = el.getBoundingClientRect(), x = R.left - B.left, y = R.top - B.top;
    if (!R.width || !R.height || cs.visibility === 'hidden' || cs.display === 'none') continue;
    ctx.globalAlpha = alphaOf(el, box);
    const g = colors(cs.backgroundImage);
    if (g.length > 1) { const lg = ctx.createLinearGradient(0, y, 0, y + R.height); g.forEach((c, i) => lg.addColorStop(i / (g.length - 1), c)); ctx.fillStyle = lg; ctx.fillRect(x, y, R.width, R.height); }
    else if (!/rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor)) {
      ctx.fillStyle = cs.backgroundColor; ctx.beginPath(); ctx.roundRect(x, y, R.width, R.height, Math.min(parseFloat(cs.borderTopLeftRadius) || 0, R.width / 2, R.height / 2)); ctx.fill();
    }
    for (const [side, w, c] of [['top', cs.borderTopWidth, cs.borderTopColor], ['left', cs.borderLeftWidth, cs.borderLeftColor]]) {
      const n = parseFloat(w); if (!n || cs[`border${side[0].toUpperCase()}${side.slice(1)}Style`] === 'none') continue;
      ctx.fillStyle = c; side === 'top' ? ctx.fillRect(x, y, R.width, n) : ctx.fillRect(x, y, n, R.height);
    }
  }
  // Yazılar: her metin parçası ekrandaki kutusuna, aynı yazı tipi, renk, harf aralığı ve gölgeyle
  const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT), range = document.createRange();
  for (let t = walk.nextNode(); t; t = walk.nextNode()) {
    const text = t.textContent.trim(); if (!text) continue;
    const el = t.parentElement, cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    const lead = t.textContent.length - t.textContent.trimStart().length;
    range.setStart(t, lead); range.setEnd(t, lead + text.length); const R = range.getClientRects()[0]; if (!R) continue;
    ctx.globalAlpha = alphaOf(el, box);
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
    ctx.fillStyle = cs.color; ctx.textBaseline = 'middle'; shadowOf(cs, ctx, k);
    const s = cs.textTransform === 'uppercase' ? text.toLocaleUpperCase('tr-TR') : text;
    ctx.fillText(s, R.left - B.left, R.top - B.top + R.height / 2);
  }
  return new Promise((ok, no) => cv.toBlob((b) => (b ? ok(b) : no(new Error('Görüntü oluşturulamadı'))), 'image/png'));
}

export async function copyPano(box) {
  const blob = panoImage(box);
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return 'copied';
  } catch {
    // Tarayıcı panoya resim yazamıyorsa dosya olarak indirilir
    const a = document.createElement('a'); a.href = URL.createObjectURL(await blob); a.download = `pano-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.png`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    return 'downloaded';
  }
}
