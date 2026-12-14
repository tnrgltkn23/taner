// Giriş ekranı: Harput Kalesi. Saat (güneşin Elazığ'daki yüksekliği) ve Elazığ hava durumu sahneyi belirler.
// Deneme: /?hava=kar&saat=20:30  (hava: acik, parcali, bulutlu, yagmur, firtina, karli-yagmur, kar, sis)
import { turku } from './turku.js';

const LAT = 38.6744, LON = 39.2228, IW = 1672, IH = 941, V = '?v=1';
const phone = matchMedia('(max-width: 820px)').matches;
const still = matchMedia('(prefers-reduced-motion: reduce)');
const q = new URLSearchParams(location.search);
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const step = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// ---------- Saat: güneşin yüksekliği (derece) ----------
let skew = 0; // sunucu saati - cihaz saati
function clock() {
  const t = new Date(Date.now() + skew), m = /^(\d{1,2})(?:[:.](\d{2}))?$/.exec(q.get('saat') || '');
  if (m) t.setUTCHours(+m[1] - 3, +(m[2] || 0), 0, 0); // Türkiye UTC+3
  return t;
}
function sunHeight(t) {
  const r = Math.PI / 180, d = t / 864e5 - 10957.5, g = (357.529 + .98560028 * d) * r;
  const l = (280.459 + .98564736 * d + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * r, e = 23.439 * r;
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)), dec = Math.asin(Math.sin(e) * Math.sin(l));
  const ha = (280.46062 + 360.98564737 * d + LON) * r - ra;
  return Math.asin(Math.sin(LAT * r) * Math.sin(dec) + Math.cos(LAT * r) * Math.cos(dec) * Math.cos(ha)) / r;
}
const moonPhase = (t) => (((t / 864e5 - 10962.76) / 29.530588) % 1 + 1) % 1;

// ---------- Hava ----------
const TEST = { acik: ['clear', 5], parcali: ['cloudy', 45], bulutlu: ['cloudy', 95], yagmur: ['rain', 100, 2], firtina: ['rain', 100, 5, 'thunder'], 'karli-yagmur': ['sleet', 100, 1], kar: ['snow', 95, 1], sis: ['cloudy', 100, 0, 'fog'] };
let hava = null;
async function loadWeather() {
  const t = TEST[q.get('hava')];
  if (t) { hava = { condition: t[0], cloud: t[1], precip: t[2] || 0, thunder: t[3] === 'thunder', fog: t[3] === 'fog', wind: t[3] === 'thunder' ? 9 : 3, temp: null }; return; }
  try {
    const r = await fetch('/api/weather/elazig', { signal: AbortSignal.timeout(4000) });
    const h = r.ok ? await r.json() : null;
    if (h?.condition) { hava = h; if (h.now && Math.abs(h.now - Date.now()) > 9e5) skew = h.now - Date.now(); }
  } catch { /* hava alınamazsa eldeki ya da varsayılan görünüm kalır */ }
}
const wet = () => hava?.condition === 'rain' || hava?.condition === 'sleet';
const snowy = () => hava?.condition === 'snow' || hava?.condition === 'sleet';
function cover() { const c = hava ? hava.cloud ?? { clear: 10, cloudy: 80 }[hava.condition] ?? 100 : 40; return clamp((wet() || snowy() || hava?.fog ? Math.max(c, 85) : c) / 100); }
// Kar yağarken ve soğuk kış günlerinde karlı kale; sıcak ve açık aylarda yeşil; kalanında güz
function season() {
  const month = clock().getUTCMonth() + 1, t = hava?.temp;
  if (hava?.condition === 'snow' || (hava?.condition === 'sleet' && !(t > 3)) || ((month === 12 || month <= 2) && t != null && t <= 1)) return 'kis';
  return month >= 4 && month <= 9 ? 'yaz' : 'guz';
}
function label() {
  if (!hava) return '';
  if (hava.thunder) return 'Gök gürültülü';
  if (hava.fog) return 'Sisli';
  return { rain: 'Yağmurlu', sleet: 'Karla karışık yağmurlu', snow: 'Kar yağışlı', clear: 'Açık' }[hava.condition] || (cover() > .7 ? 'Bulutlu' : 'Parçalı bulutlu');
}

// ---------- Işık ve renkler: güneş yüksekliğine göre ----------
//        yükseklik   gök üstü          ufuk             bulut ışığı      bulut gölgesi    ortam ışığı
const KEYS = [[-12, [.012, .022, .06], [.07, .11, .21], [.21, .25, .36], [.05, .065, .12], [.21, .28, .46]],
  [-5, [.06, .11, .29], [.58, .34, .35], [.54, .38, .43], [.14, .14, .26], [.36, .37, .56]],
  [0, [.15, .27, .55], [1, .60, .34], [1, .68, .50], [.37, .33, .43], [.78, .61, .56]],
  [8, [.14, .39, .78], [.82, .82, .80], [1, .94, .86], [.54, .56, .65], [1, .94, .86]],
  [20, [.13, .38, .78], [.60, .80, .97], [1, 1, 1], [.62, .68, .78], [1, 1, 1]]];
const gray = (c, t, k = 1) => { const l = (c[0] * .3 + c[1] * .59 + c[2] * .11); return c.map((v, i) => (v + ([l * .95, l, l * 1.07][i] - v) * t) * k); };
function look() {
  const now = clock(), h = sunHeight(now); let i = 0;
  while (i < KEYS.length - 2 && h > KEYS[i + 1][0]) i++;
  const a = KEYS[i], b = KEYS[i + 1], t = clamp((h - a[0]) / (b[0] - a[0]));
  let [top, hor, lit, dark, amb] = [1, 2, 3, 4, 5].map((k) => mix(a[k], b[k], t));
  const c = cover(), over = step(.6, 1, c), s = season(), rain = wet() ? clamp(.45 + (hava.precip || 0) * .2) : 0, snow = snowy() ? clamp(.55 + (hava.precip || 0) * .25) : 0;
  top = gray(top, over * .8, 1 - over * .1); const snowDim = snow * .16; hor = gray(hor, over * .7, 1 - over * .1 - snowDim); lit = gray(lit, over * .6, 1 - over * .12 - rain * .2 - snow * .2); dark = gray(dark, over * .6, 1 - rain * .3);
  amb = gray(amb, over * .55, 1 - over * .16 - rain * .14 - snow * .08);
  if (s === 'guz') amb = amb.map((v, k) => v * [1 - .07 * step(4, 16, h), 1, 1 + .13 * step(4, 16, h)][k]); // güz görseli gün batımında çekilmiş gibi sıcak
  return { top, hor, lit, dark, amb, night: step(2, -7, h), glow: step(-9, -1, h) * step(13, 2, h) * (1 - over * .75), cover: c, rain, snow: hava?.condition === 'sleet' ? snow * .6 : snow,
    fog: hava?.fog ? .95 : Math.max(snow * .34, rain * .34, over * .1), sat: 1 - over * .25, wind: clamp((hava?.wind ?? 2.5) / 10, .12, 1), moon: moonPhase(now) };
}

// ---------- Gölgelendiriciler ----------
const VS = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
const FS = `precision highp float;
uniform sampler2D uImg,uMask,uSky,uNoise;uniform vec2 uRes,uOff;uniform vec3 uNear,uBlend,uTop,uHor,uLit,uDark,uAmb,uTile;
uniform float uS,uT,uNight,uGlow,uFog,uSat,uWind,uFlash,uMoon,uRain,uClear;
const vec2 I=vec2(1672.,941.);
float mask(vec2 u,vec2 t){return texture2D(uMask,(clamp(u,.002,.998)+t)*.5).r;}
float sky1(vec2 u,float k){u=vec2(abs(mod(u.x+1.,2.)-1.),clamp(u.y,.0,1.));vec2 t=vec2(mod(k,2.),floor(k/2.));return texture2D(uSky,(clamp(u,.004,.996)+t)*.5).r;}
float drift(vec2 u,float k){float p=uT/46.,a=fract(p),b=fract(p+.5),v=.055+.05*uWind;vec2 f=vec2(v*(1.15-.7*u.y),.004);return mix(sky1(u+f*(a-.5),k),sky1(u+f*(b-.5)+vec2(.0,.0),k),abs(2.*a-1.));}
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
vec3 skyCol(vec2 p){
 float y=clamp(p.y/400.,-.6,1.);vec2 u=vec2(p.x/I.x,abs(y));
 vec3 c=mix(uTop,uHor,pow(clamp(y,0.,1.),1.7));
 float sx=p.x/I.x-.86,g=exp(-sx*sx*3.2)*exp(-(1.-y)*(1.-y)*3.5);c+=vec3(1.,.48,.16)*g*uGlow*.6;
 float va=drift(u,uTile.x),vb=drift(u,uTile.y);
 float da=uTile.x<1.5?va:1.,db=uTile.y<1.5?vb:1.;
 float d=clamp(mix(da,db,uTile.z),0.,1.),v=mix(uTile.x<1.5?.45+.55*va:smoothstep(.3,.95,va),uTile.y<1.5?.45+.55*vb:smoothstep(.3,.95,vb),uTile.z);
 if(uNight>.02){
  vec2 s=p/9.,i=floor(s);float r=h21(i);vec2 o=vec2(h21(i+7.),h21(i+3.))*.6+.2;float m=length(fract(s)-o);
  c+=vec3(.85,.92,1.)*step(.83,r)*smoothstep(.17,.02,m)*(.35+.65*h21(i+9.))*(.75+.25*sin(uT*(1.+r*2.)+r*90.))*uNight*(1.-y*.8)*(1.-d)*uClear;
  vec2 q=(p-vec2(1330.,120.))/27.;float z=dot(q,q);
  if(z<1.){vec3 n=vec3(q,sqrt(1.-z));float w=uMoon*6.28318;float l=smoothstep(-.08,.2,dot(n,vec3(sin(w),0.,-cos(w))));float cr=.82+.18*texture2D(uNoise,q*.18+.3).r;c=mix(c,vec3(1.,.97,.88)*cr,l*uNight*smoothstep(1.,.9,z)*(1.-d*.9));}
  c+=vec3(.30,.36,.5)*exp(-sqrt(z)*.42)*.5*uNight*(.35+uClear*.65)*(.5-.5*cos(uMoon*6.28318));
 }
 vec3 k=mix(uDark,uLit,v);k+=vec3(1.,.42,.16)*uGlow*g*.5;
 c=mix(c,k,d*.96);
 return c+uFlash*vec3(.55,.6,.75)*(.4+.6*v);
}
vec4 flag(vec2 p){ // Türk bayrağı: uçkurluk sağda, direkte; ölçüler bayrak kanununa göre
 float px=1.1/uS/uRes.y*uRes.y;vec4 o=vec4(0.);
 float pole=smoothstep(1.7,.9,abs(p.x-854.5))*step(84.,p.y)*step(p.y,247.);o=vec4(vec3(.80,.82,.84)*(.72+.28*step(854.,p.x)),pole);
 float kn=length(p-vec2(854.5,84.));o=mix(o,vec4(.9,.85,.7,1.),smoothstep(2.6,1.6,kn));
 float u=(853.-p.x)/64.;
 if(u>-.02&&u<1.1&&p.y>70.&&p.y<170.){
  float sp=3.+5.*uWind,am=u*(1.6+2.2*uWind),w=sin(u*7.5-uT*sp)*am+sin(u*13.-uT*sp*1.3)*am*.28,dr=(1.-uWind)*u*u*13.;
  float L=1.-.04*sin(u*7.5-uT*sp);vec2 g=vec2(u*1.5/L,(p.y-97.-w-dr)/42.67);
  float e=.028;float in_=smoothstep(-e,e,g.y)*smoothstep(1.+e,1.-e,g.y)*smoothstep(1.5+e,1.5-e,g.x)*smoothstep(-e,e,g.x);
  vec2 c=g-vec2(.5,.5);float m=smoothstep(.25+e,.25-e,length(c))*smoothstep(.2-e,.2+e,length(g-vec2(.5625,.5)));
  vec2 s=g-vec2(.8208,.5);float a=atan(s.y,-s.x),r=length(s),k=3.14159/5.;a=abs(mod(a+k,2.*k)-k);float st=smoothstep(e,-e,(r*cos(a-2.*k)-.125*cos(2.*k)));
  vec3 f=mix(vec3(.89,.04,.09),vec3(1.),clamp(m+st,0.,1.));f*=.86+.24*cos(u*7.5-uT*sp+.6)*smoothstep(0.,.3,u);
  o=mix(o,vec4(f,1.),in_);
 }
 return o;
}
void main(){
 vec2 P=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y)*uBlend.z; // css pikseli
 vec2 p=(P-uOff)/uS;float nb=smoothstep(uBlend.x,uBlend.y,P.y);vec3 col;vec2 u=clamp(p/I,0.,1.);
 float sk=nb>=1.||p.y>470.?0.:p.y<60.?1.:mask(u,vec2(0.));float dep=0.,lit=0.;
 if(sk<1.){
  float sw=mask(u,vec2(1.,1.))*uWind;vec2 w=vec2(sin(uT*1.1+p.y*.02+p.x*.013)+.5*sin(uT*2.3+p.x*.05),.35*sin(uT*1.7+p.x*.03))*sw*3.4;vec2 v=clamp((p+w)/I,.001,.999);
  col=texture2D(uImg,v).rgb;dep=mask(u,vec2(0.,1.));lit=p.y<600.?mask(u,vec2(1.,0.)):0.;
  if(nb>0.){vec2 n=vec2((P.x-uNear.x)/uNear.y+uNear.z,I.y-(uBlend.z*uRes.y-P.y)/uNear.y);n.y=600.+abs(n.y-600.);col=mix(col,texture2D(uImg,clamp(n/I,.001,.999)).rgb,nb);dep=mix(dep,.05,nb);lit*=1.-nb;}
  float l=dot(col,vec3(.3,.59,.11));vec3 base=mix(vec3(l),col,uSat*(1.-uNight*.45));base*=1.-uRain*.12;
  col=base*uAmb+uFlash*base*vec3(.5,.55,.7);
  float town=step(.5,dep),warm=uNight*lit;
  col+=mix((base*.9+.06)*vec3(1.22,.80,.42)*warm,vec3(1.,.70,.34)*warm*(.85+.15*sin(uT*2.+p.x)),town);
 }
 if(sk>0.){vec3 s=skyCol(p);if(p.x>780.&&p.x<862.&&p.y>70.&&p.y<250.){vec4 f=flag(p);f.rgb*=mix(uAmb,vec3(.75,.68,.6),uNight);s=mix(s,f.rgb,f.a);dep=mix(1.,.3,f.a);}else dep=mix(dep,1.,sk);col=mix(col,s,sk);}
 if(uFog>.01){float n=texture2D(uNoise,vec2(P.x/900.+uT*.006*(1.+uWind),P.y/520.-uT*.0015)).r*.6+texture2D(uNoise,vec2(P.x/420.-uT*.004,P.y/300.)).r*.4;
  float f=uFog*(.12+dep*.8)*(.62+.7*n);if(sk>.5)f*=.75;col=mix(col,mix(uHor,uLit,.45)*.92,clamp(f,0.,.93));}
 col+=(h21(gl_FragCoord.xy)-.5)/255.;
 gl_FragColor=vec4(col,1.);
}`;
// Kar: tek çizim çağrısında noktalar. Yağmur: ince şeritler. İkisi de ekran kartında hesaplanır
const VSNOW = `attribute vec4 a;uniform vec2 uV;uniform float uT,uWind,uDpr,uN;varying float vA;varying float vB;
void main(){float z=a.z*a.z,sp=.035+.10*z+.02*a.w;float y=fract(a.y+uT*sp),x=fract(a.x+uT*uWind*(.02+.07*z)+(sin(uT*(.5+a.w)+a.x*40.)*.012+sin(uT*.31+a.w*30.)*.01)*(.4+z));
 float s=2.4+5.4*z+(a.w>.965?9.:0.);vB=a.w>.965?.3:1.;gl_Position=vec4((x*1.1-.05)*2.-1.,1.-(y*1.1-.05)*2.,0.,1.);gl_PointSize=s*uDpr;vA=(.55+.45*z)*uN;}`;
const FSNOW = 'precision mediump float;varying float vA;varying float vB;uniform vec3 uC;void main(){float d=length(gl_PointCoord-.5)*2.;gl_FragColor=vec4(uC,vA*vB*smoothstep(1.,.15,d));}';
const VRAIN = `attribute vec4 a;attribute vec2 c;uniform vec2 uV;uniform float uT,uWind,uN;varying float vA;
void main(){float z=a.z;float sp=.9+1.1*z;float y=fract(a.y+uT*sp),x=fract(a.x+uT*uWind*.16*sp);float len=14.+30.*z,sl=uWind*.28;
 vec2 p=vec2((x*1.2-.1)*uV.x,(y*1.2-.1)*uV.y);p+=vec2(-sl,-1.)*len*c.y+vec2(c.x*(.45+.5*z),0.);gl_Position=vec4(p.x/uV.x*2.-1.,1.-p.y/uV.y*2.,0.,1.);vA=(.10+.26*z)*(1.-c.y)*uN;}`;
const FRAIN = 'precision mediump float;varying float vA;uniform vec3 uC;void main(){gl_FragColor=vec4(uC,vA);}';

const image = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => (i.decode ? i.decode().catch(() => {}) : Promise.resolve()).then(() => ok(i)); i.onerror = no; i.src = src; });

async function start(box, text) {
  await loadWeather();
  const write = () => {
    turku(hava?.condition === 'snow');
    if (!hava) { text.hidden = true; return; }
    text.hidden = false;
    text.querySelector('b').textContent = hava.temp == null ? 'Elazığ' : `Elazığ ${Math.round(hava.temp)}°`;
    text.querySelector('span').textContent = label();
  };
  write();

  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
  // Ekran kartı yoksa ya da resim açılamazsa: aynı görselin sabit hali, saate göre karartılmış
  const plain = () => {
    const l = look(); canvas.remove(); box.querySelector('img')?.remove();
    const i = new Image(); i.alt = ''; i.src = `/img/harput-${season()}-sabit.webp${V}`;
    i.style.filter = `brightness(${1 - l.night * .62}) saturate(${1 - l.cover * .25 - l.night * .3})`; i.onload = () => i.classList.add('on'); box.append(i);
  };
  if (!gl || gl.getParameter(gl.MAX_TEXTURE_SIZE) < 3344) return plain();

  const program = (vs, fs) => {
    const p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); gl.attachShader(p, o); }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'webgl');
    const u = {}; for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const { name } = gl.getActiveUniform(p, i); u[name] = gl.getUniformLocation(p, name); }
    return { p, u, at: (n) => gl.getAttribLocation(p, n) };
  };
  const buffer = (d) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STATIC_DRAW); return b; };
  const texture = (unit, img, repeat) => {
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
    const w = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE; gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, w); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, w);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  };
  let scene, snow, rain, shown, L = look(), lost = false;
  const files = (s) => Promise.all([image(`/img/harput-${s}${phone ? '-mobil' : ''}.webp${V}`), image(`/img/harput-${s}-maske.webp${V}`)]);
  const put = ([a, b]) => { texture(0, a); texture(1, b); };
  try {
    const s = season(), [f, sky, noise] = await Promise.all([files(s), image(`/img/harput-gok.webp${V}`), image(`/img/harput-bulut.webp${V}`)]);
    scene = program(VS, FS); snow = program(VSNOW, FSNOW); rain = program(VRAIN, FRAIN);
    put(f); texture(2, sky); texture(3, noise, true); shown = s;
  } catch (e) { console.warn('Harput sahnesi:', e.message || e); return plain(); }
  canvas.addEventListener('webglcontextlost', () => { lost = true; plain(); });

  const R = Math.random, NS = phone ? 340 : 900, NR = phone ? 170 : 420;
  const quad = buffer([-1, -1, 3, -1, -1, 3]), flakes = buffer(Array.from({ length: NS * 4 }, R));
  const drops = buffer(Array.from({ length: NR }, () => { const a = [R(), R(), R(), R()]; return [[-1, 0], [1, 0], [-1, 1], [-1, 1], [1, 0], [1, 1]].flatMap((c) => [...a, ...c]); }).flat());
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

  let W = 0, H = 0, k = Math.min(devicePixelRatio || 1, phone ? 1.6 : 1.25), dirty = true;
  const size = () => {
    const w = box.clientWidth, h = box.clientHeight; if (!w || !h) return;
    W = w; H = h; canvas.width = Math.round(W * k); canvas.height = Math.round(H * k); dirty = true;
  };
  new ResizeObserver(size).observe(box); size();
  const card = document.querySelector('.login-card');

  // Yerleşim: yatay ekranda görsel ekranı kaplar; dikey ekranda kale giriş kutusunun üstüne sığar, altta yakın plan ağaçlar sürer
  function place() {
    const u = scene.u, wide = W / H > 1.15;
    if (wide) {
      const s = Math.max(W / IW, H / IH); gl.uniform1f(u.uS, s);
      gl.uniform2f(u.uOff, clamp(W / 2 - 800 * s, W - IW * s, 0), (H - IH * s) * .22); gl.uniform3f(u.uNear, 0, 1, 0); gl.uniform3f(u.uBlend, 1e6, 2e6, W / canvas.width);
    } else {
      const top = card.getBoundingClientRect().top + scrollY, s = clamp((top + 14) / 480, Math.max(.26, W / IW), 1.1), y = 12 - 84 * s, end = y + IH * s, n = Math.max(s * 1.9, (H - end + 60) / 520);
      gl.uniform1f(u.uS, s); gl.uniform2f(u.uOff, clamp(W / 2 - 790 * s, W - IW * s, 0), y);
      gl.uniform3f(u.uNear, W / 2, n, clamp(1280, W / 2 / n, IW - W / 2 / n)); gl.uniform3f(u.uBlend, end - 250 * s, end - 40 * s, W / canvas.width);
    }
  }
  function tiles(c) { return c < .5 ? [0, 1, step(.1, .48, c)] : [1, 3, step(.5, .78, c)]; }
  let flash = 0, next = 4;
  function draw(t) {
    const u = scene.u; gl.viewport(0, 0, canvas.width, canvas.height); gl.disable(gl.BLEND);
    gl.useProgram(scene.p); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(scene.at('a'), 2, gl.FLOAT, false, 0, 0);
    if (dirty) {
      ['uImg', 'uMask', 'uSky', 'uNoise'].forEach((n, i) => gl.uniform1i(u[n], i)); gl.uniform2f(u.uRes, canvas.width, canvas.height); place();
      for (const [n, v] of [['uTop', L.top], ['uHor', L.hor], ['uLit', L.lit], ['uDark', L.dark], ['uAmb', L.amb], ['uTile', tiles(L.cover)]]) gl.uniform3fv(u[n], v);
      for (const [n, v] of [['uNight', L.night], ['uGlow', L.glow], ['uFog', L.fog], ['uSat', L.sat], ['uWind', L.wind], ['uMoon', L.moon], ['uRain', L.rain], ['uClear', 1 - step(.5, .95, L.cover)]]) gl.uniform1f(u[n], v);
      dirty = false;
    }
    gl.uniform1f(u.uT, t); gl.uniform1f(u.uFlash, flash);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const tint = mix(L.snow ? [1, 1, 1] : L.lit.map((v) => Math.min(1, v * 1.05 + .1)), [.80, .86, 1], L.night * .5);
    for (const [p, on, n, per, b, stride, m] of [[snow, L.snow, NS, 1, flakes, 16, gl.POINTS], [rain, L.rain, NR, 6, drops, 24, gl.TRIANGLES]]) {
      if (!on) continue;
      gl.enable(gl.BLEND); gl.useProgram(p.p); gl.bindBuffer(gl.ARRAY_BUFFER, b);
      const a = p.at('a'), c = p.at('c'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 4, gl.FLOAT, false, stride, 0);
      if (c >= 0) { gl.enableVertexAttribArray(c); gl.vertexAttribPointer(c, 2, gl.FLOAT, false, stride, 16); }
      gl.uniform2f(p.u.uV, W, H); gl.uniform1f(p.u.uT, t); gl.uniform1f(p.u.uWind, L.wind); gl.uniform1f(p.u.uDpr, canvas.width / W); gl.uniform1f(p.u.uN, 1 - L.night * .3); gl.uniform3fv(p.u.uC, tint);
      gl.drawArrays(m, 0, Math.round(n * clamp(on)) * per);
      gl.disableVertexAttribArray(a); if (c >= 0) gl.disableVertexAttribArray(c);
    }
  }

  // Akıcılık: kare süresi uzarsa çözünürlük düşer; en düşükte de yetişmezse sahne sabitlenir
  let last = 0, sum = 0, n = 0, T = 20 + R() * 40, frozen = false;
  const perf = window.harput = { fps: 0, scale: k };
  function frame(ms) {
    if (lost || frozen || document.hidden || still.matches) { last = 0; return; }
    requestAnimationFrame(frame);
    const d = ms - last; if (last && d < 13) return; // 120 Hz ekranda da 60 kare
    last = ms; if (d > 400 || d === ms) { sum = n = 0; } else {
      T += d / 1000; sum += d;
      if (L.rain && hava.thunder) { flash = Math.max(0, flash - d / 420); if ((next -= d / 1000) < 0) { flash = .75; next = 7 + R() * 12; } } else flash = 0;
      if (++n === 45) {
        const avg = sum / n; perf.fps = Math.round(1000 / avg); sum = n = 0;
        if (avg > 21 && k > .5) { k = Math.max(.5, k * (avg > 34 ? .6 : .8)); perf.scale = k; size(); } else if (avg > 40) { frozen = true; }
      }
    }
    draw(T);
  }
  const run = () => { if (lost) return; last = 0; sum = n = 0; draw(T); if (!still.matches && !frozen) requestAnimationFrame(frame); };
  let busy = false;
  async function refresh() {
    if (busy || document.hidden || lost) return; busy = true;
    await loadWeather(); write(); L = look(); const s = season();
    if (s !== shown) try { put(await files(s)); shown = s; } catch { /* eski görsel kalır */ }
    dirty = true; if (frozen || still.matches) draw(T); busy = false;
  }
  setInterval(refresh, 600000); setInterval(() => { L = look(); dirty = true; if (frozen || still.matches) draw(T); }, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { run(); refresh(); } });
  still.addEventListener('change', run);
  if (card) new ResizeObserver(() => { dirty = true; }).observe(card.parentElement);
  box.append(canvas); size(); run(); requestAnimationFrame(() => canvas.classList.add('on'));
}

start(document.querySelector('.login-scene'), document.querySelector('.login-hava')).catch((e) => console.warn('Harput sahnesi:', e));
