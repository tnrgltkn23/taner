// Cam menü: kenarlarda arkadaki görüntüyü mercek gibi kırar. Yalnızca Chromium'da çalışır; diğer tarayıcılarda buzlu cam kalır.
const NS = 'http://www.w3.org/2000/svg', BEZEL = 20, SHIFT = 34;

function lensMap(w, h, r) {
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = c.getContext('2d'), im = g.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const px = x + .5 - w / 2, py = y + .5 - h / 2, qx = Math.abs(px) - w / 2 + r, qy = Math.abs(py) - h / 2 + r;
    const out = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)), d = r - out - Math.min(Math.max(qx, qy), 0); // kenara uzaklık
    let nx = 0, ny = 0;
    if (qx > 0 && qy > 0) { nx = qx / out; ny = qy / out; } else if (qx > qy) nx = 1; else ny = 1;
    const t = Math.min(1, Math.max(0, 1 - d / BEZEL)), m = 1 - Math.sqrt(1 - t * t), i = (y * w + x) * 4;
    im.data[i] = 127.5 - 127.5 * nx * Math.sign(px) * m; im.data[i + 1] = 127.5 - 127.5 * ny * Math.sign(py) * m; im.data[i + 2] = 128; im.data[i + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  return c.toDataURL();
}

export function setupCam(bar) {
  if (!navigator.userAgentData?.brands?.some((b) => b.brand === 'Chromium')) return;
  const el = (n, a, p) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); p?.append(e); return e; };
  const svg = el('svg', { width: 0, height: 0, 'aria-hidden': 'true', style: 'position:absolute' }, document.body);
  const f = el('filter', { id: 'cam-mercek', filterUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB', x: 0, y: 0 }, svg);
  const img = el('feImage', { result: 'harita', x: 0, y: 0, preserveAspectRatio: 'none' }, f);
  el('feDisplacementMap', { in: 'SourceGraphic', in2: 'harita', scale: SHIFT * 2, xChannelSelector: 'R', yChannelSelector: 'G' }, f);
  let last = '', timer = 0;
  const draw = () => {
    const w = Math.round(bar.offsetWidth), h = Math.round(bar.offsetHeight);
    if (!w || !h || last === `${w}x${h}`) return;
    last = `${w}x${h}`;
    for (const e of [f, img]) { e.setAttribute('width', w); e.setAttribute('height', h); }
    img.setAttribute('href', lensMap(w, h, Math.min(h / 2, parseFloat(getComputedStyle(bar).borderTopLeftRadius) || 0)));
    bar.style.setProperty('--mercek', 'url(#cam-mercek)');
  };
  new ResizeObserver(() => { clearTimeout(timer); timer = setTimeout(draw, 80); }).observe(bar);
}

// Arkası: geniş ekranda panonun gökyüzü menüyle birlikte sabit durur, içerik altından geçer. Yazı rengi, menünün arkasına denk gelen yerin açıklığına göre seçilir.
function setupZemin(bar) {
  const pano = document.getElementById('pano'), root = document.documentElement, genis = matchMedia('(min-width: 901px)');
  const paint = () => {
    const b = bar.getBoundingClientRect(), p = pano.getBoundingClientRect(), y = b.top + b.height / 2;
    const serit = genis.matches, gorsel = pano.dataset.pano && (serit || (p.height && p.top < y && p.bottom > y));
    bar.dataset.zemin = (gorsel ? pano.dataset.pano.endsWith('-aksam') || !serit && p.bottom - y < p.height * .14 : root.dataset.mode === 'dark') ? 'koyu' : 'acik';
  };
  const image = () => { if (pano.dataset.pano) document.body.style.setProperty('--ufuk', `url(${document.getElementById('pano-bg').src})`); paint(); };
  new MutationObserver(image).observe(pano, { attributes: true, attributeFilter: ['data-pano'] });
  new MutationObserver(paint).observe(root, { attributes: true, attributeFilter: ['data-mode'] });
  addEventListener('scroll', paint, { passive: true }); addEventListener('resize', paint);
  image();
}

const nav = document.getElementById('nav');
setupCam(nav);
setupZemin(nav);
