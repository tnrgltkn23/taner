// Elazığ'da kar yağarken giriş ekranında türkü: Ender Balkır - Kar mı Yağmış Şu Harput'un Başına (Seyhan Müzik), 0:48–1:50.
// Ses YouTube'un kendi oynatıcısından gelir. Tarayıcılar sesi ancak sayfaya ilk dokunuştan sonra açar.
const YT = 'https://www.youtube-nocookie.com', KEY = 'uht-turku-kapali';
const phone = matchMedia('(max-width: 820px)');
let box = null, frame = null, played = false;
const off = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
const setOff = (v) => { try { if (v) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch { /* gizli pencere */ } };
const send = (m) => frame?.contentWindow?.postMessage(JSON.stringify({ id: 'turku', channel: 'widget', ...m }), YT);
const play = () => { if (!played) send({ event: 'command', func: 'playVideo', args: [] }); };

function openPlayer() {
  played = false;
  frame = document.createElement('iframe');
  frame.title = "Ender Balkır - Kar mı Yağmış Şu Harput'un Başına"; frame.allow = 'autoplay; encrypted-media'; frame.referrerPolicy = 'strict-origin-when-cross-origin';
  frame.src = `${YT}/embed/TgKdqtzI3Ig?start=48&end=110&autoplay=1&playsinline=1&rel=0&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`;
  frame.addEventListener('load', () => send({ event: 'listening' }));
  box.classList.add('open'); box.querySelector('div').replaceChildren(frame); box.querySelector('button').textContent = 'Türküyü kapat';
}
function closePlayer() {
  frame = null; box.classList.remove('open'); box.querySelector('div').replaceChildren(); box.querySelector('button').textContent = '♪ Türküyü çal';
}
export function turku(snowing) {
  if (box || !snowing) return;
  box = document.createElement('aside'); box.className = 'turku'; box.setAttribute('aria-label', 'Kar türküsü');
  box.innerHTML = '<div></div><button type="button"></button>'; closePlayer();
  box.querySelector('button').addEventListener('click', () => { if (frame) { setOff(true); closePlayer(); } else { setOff(false); openPlayer(); } });
  document.querySelector('.login-wrap').append(box);
  addEventListener('message', (e) => {
    if (e.origin !== YT || e.source !== frame?.contentWindow) return;
    try { const m = JSON.parse(e.data), s = m.event === 'onStateChange' ? m.info : m.info?.playerState; if (s === 1) played = true; } catch { /* başka ileti */ }
  });
  // Bilgisayarda kendiliğinden başlar; tarayıcı engellerse ilk tıklama ya da tuşla. Telefonda düğmeyle: yazarken sayfa kaymasın
  if (off() || phone.matches) return;
  openPlayer();
  const first = (e) => { if (box.contains(e.target)) return; play(); if (played || !frame) for (const t of ['click', 'keydown']) removeEventListener(t, first, true); };
  for (const t of ['click', 'keydown']) addEventListener(t, first, true);
}
