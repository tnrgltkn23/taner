// Ekrandaki bir bölümün görüntüsü (pano, skor tablosu). Dış kütüphane yok (site güvenlik politikası izin vermez):
// görseller, zeminler, çizgiler ve yazılar ekrandaki yerleriyle tuvale çizilir. Bölüm kaydırılmış olsa da tamamı alınır.
const colors = (s) => s.match(/rgba?\([^)]*\)|#[0-9a-f]{3,8}/gi) || [];
const clear = (c) => !c || /rgba\(0, 0, 0, 0\)|transparent/.test(c);
function shadowOf(cs, ctx, k) {
  const m = /^(rgba?\([^)]*\)|#[0-9a-f]+)\s+(-?[\d.]+)px\s+(-?[\d.]+)px\s+([\d.]+)px/i.exec(cs.textShadow || '');
  if (m) { ctx.shadowColor = m[1]; ctx.shadowOffsetX = m[2] * k; ctx.shadowOffsetY = m[3] * k; ctx.shadowBlur = m[4] * k; } else { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0; }
}
function alphaOf(el, root) { let a = 1; for (let e = el; e && e !== root.parentElement; e = e.parentElement) a *= Number(getComputedStyle(e).opacity); return a; }
// Sayfanın zemin rengi: bölümün kendisi saydamsa üstteki ilk dolu zemin
function pageBg(el) { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!clear(c)) return c; } return '#fff'; }

/**
 * @param {Element} root  görüntüsü alınacak bölüm
 * @param {{ title?: Element, skip?: string }} o  title: üstte gösterilecek başlık öğesi; skip: çizilmeyecek öğeler
 */
export async function elementImage(root, o = {}) {
  await document.fonts.ready;
  const R0 = root.getBoundingClientRect(), k = Math.max(2, devicePixelRatio || 1);
  const head = o.title ? o.title.getBoundingClientRect() : null, pad = head ? 16 : 0, top = head ? head.height + pad * 2 : 0;
  const W = R0.width + pad * 2, H = R0.height + top + pad;
  const cv = document.createElement('canvas'); cv.width = Math.round(W * k); cv.height = Math.round(H * k);
  if (cv.width * cv.height > 120e6) throw new Error('Bölüm çok büyük, görüntü alınamadı');
  const ctx = cv.getContext('2d'); ctx.scale(k, k);
  const rcs = getComputedStyle(root), rad = parseFloat(rcs.borderTopLeftRadius) || 0;
  if (pad) { ctx.fillStyle = pageBg(root); ctx.fillRect(0, 0, W, H); }
  // B: bölümün sol üst köşesinin tuvaldeki yeri
  const B = { left: R0.left - pad, top: R0.top - top };
  ctx.save(); ctx.beginPath(); ctx.roundRect(pad, top, R0.width, R0.height, rad); ctx.clip();
  const g0 = colors(rcs.backgroundImage);
  ctx.fillStyle = g0.at(-1) || (clear(rcs.backgroundColor) ? pageBg(root) : rcs.backgroundColor); ctx.fillRect(pad, top, R0.width, R0.height);
  const skip = (el) => o.skip && el.closest(o.skip);
  const els = [root, ...root.querySelectorAll('*')];
  for (const el of els) {
    if (skip(el)) continue;
    const cs = getComputedStyle(el), R = el.getBoundingClientRect(), x = R.left - B.left, y = R.top - B.top;
    if (!R.width || !R.height || cs.visibility === 'hidden' || cs.display === 'none') continue;
    ctx.globalAlpha = alphaOf(el, root);
    if (el.tagName === 'IMG') {
      if (el.complete && el.naturalWidth) {
        const s = Math.max(R.width / el.naturalWidth, R.height / el.naturalHeight), w = R.width / s, h = R.height / s;
        ctx.drawImage(el, (el.naturalWidth - w) / 2, (el.naturalHeight - h) / 2, w, h, x, y, R.width, R.height);
      }
      continue;
    }
    if (el !== root) {
      const g = colors(cs.backgroundImage);
      if (g.length > 1) { const lg = ctx.createLinearGradient(0, y, 0, y + R.height); g.forEach((c, i) => lg.addColorStop(i / (g.length - 1), c)); ctx.fillStyle = lg; ctx.fillRect(x, y, R.width, R.height); }
      else if (!clear(cs.backgroundColor)) {
        ctx.fillStyle = cs.backgroundColor; ctx.beginPath(); ctx.roundRect(x, y, R.width, R.height, Math.min(parseFloat(cs.borderTopLeftRadius) || 0, R.width / 2, R.height / 2)); ctx.fill();
      }
    }
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
      const n = parseFloat(cs[`border${side}Width`]); if (!n || cs[`border${side}Style`] === 'none' || clear(cs[`border${side}Color`])) continue;
      if (el === root && rad) continue;
      ctx.fillStyle = cs[`border${side}Color`];
      if (side === 'Top') ctx.fillRect(x, y, R.width, n); else if (side === 'Bottom') ctx.fillRect(x, y + R.height - n, R.width, n);
      else if (side === 'Left') ctx.fillRect(x, y, n, R.height); else ctx.fillRect(x + R.width - n, y, n, R.height);
    }
  }
  drawText(ctx, root, B, k, skip);
  ctx.restore();
  if (head) { ctx.globalAlpha = 1; drawText(ctx, o.title, { left: head.left - pad, top: head.top - pad }, k, skip); }
  return new Promise((ok, no) => cv.toBlob((b) => (b ? ok(b) : no(new Error('Görüntü oluşturulamadı'))), 'image/png'));
}

// Her metin parçası ekrandaki kutusuna, aynı yazı tipi, renk, harf aralığı ve gölgeyle yazılır
function drawText(ctx, root, B, k, skip) {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), range = document.createRange();
  for (let t = walk.nextNode(); t; t = walk.nextNode()) {
    const text = t.textContent.trim(); if (!text) continue;
    const el = t.parentElement, cs = getComputedStyle(el);
    if (skip(el) || cs.visibility === 'hidden' || cs.display === 'none') continue;
    const lead = t.textContent.length - t.textContent.trimStart().length;
    range.setStart(t, lead); range.setEnd(t, lead + text.length);
    const rects = [...range.getClientRects()]; if (!rects.length) continue;
    ctx.globalAlpha = alphaOf(el, root);
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
    ctx.fillStyle = cs.color; ctx.textBaseline = 'middle'; shadowOf(cs, ctx, k);
    const s = cs.textTransform === 'uppercase' ? text.toLocaleUpperCase('tr-TR') : text;
    if (rects.length === 1) { ctx.fillText(s, rects[0].left - B.left, rects[0].top - B.top + rects[0].height / 2); continue; }
    // Birden çok satıra kırılmış metin: kelimeler kendi satırlarına yazılır
    let i = lead;
    for (const w of text.split(/(\s+)/)) {
      if (w.trim()) { range.setStart(t, i); range.setEnd(t, i + w.length); const r = range.getClientRects()[0]; if (r) ctx.fillText(cs.textTransform === 'uppercase' ? w.toLocaleUpperCase('tr-TR') : w, r.left - B.left, r.top - B.top + r.height / 2); }
      i += w.length;
    }
  }
  ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0;
}

// Görüntüyü panoya kopyalar; tarayıcı izin vermezse PNG olarak indirir
export async function copyImage(blob, name) {
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return 'copied';
  } catch {
    const a = document.createElement('a'); a.href = URL.createObjectURL(await blob); a.download = `${name}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.png`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    return 'downloaded';
  }
}
