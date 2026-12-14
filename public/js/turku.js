// Elazığ'da kar yağarken giriş ekranında çalan müzik: /ses/kar.mp3 (62 sn). Kullanıcı ya da yönetici giriş yapana kadar başa sararak sürer.
// Tarayıcı sesi engellerse ilk dokunuş ya da tuşla başlar. Dosya yoksa hiçbir şey görünmez.
const SRC = '/ses/kar.mp3?v=1', VOLUME = .6, FADE = 1.5, KEY = 'uht-turku-kapali';
const EVENTS = ['pointerup', 'click', 'keydown'];
const isOff = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
const setOff = (v) => { try { if (v) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch { /* gizli pencere */ } };
let audio = null;

export function turku(snowing) {
  if (audio || !snowing) return;
  audio = new Audio(); audio.preload = 'auto'; audio.loop = true; audio.volume = VOLUME;
  const button = document.createElement('button'); button.type = 'button'; button.className = 'turku';
  const paint = () => { button.textContent = audio.paused ? '♪ Müziği aç' : '♪ Müziği kapat'; };
  const play = () => audio.play().then(() => true, () => false);

  const first = async (e) => { if (!button.contains(e.target) && await play()) unlisten(); };
  const unlisten = () => EVENTS.forEach((t) => removeEventListener(t, first, true));
  audio.addEventListener('loadedmetadata', async () => {
    paint(); document.querySelector('.login-wrap').append(button);
    if (isOff() || await play()) return;
    EVENTS.forEach((t) => addEventListener(t, first, true));
  }, { once: true });
  // Başa sararken ses kısılıp açılır
  audio.addEventListener('timeupdate', () => { audio.volume = VOLUME * Math.min(1, Math.max(.05, Math.min(audio.currentTime + .4, audio.duration - audio.currentTime) / FADE)); });
  for (const t of ['play', 'pause']) audio.addEventListener(t, paint);
  button.addEventListener('click', () => { unlisten(); if (audio.paused) { setOff(false); play(); } else { setOff(true); audio.pause(); } });
  if (matchMedia('(max-width: 820px)').matches) { // telefonda uygulama arkaya alınınca ya da ekran kilitlenince susar, dönünce sürer
    let resume = false;
    document.addEventListener('visibilitychange', () => { if (document.hidden) { resume = !audio.paused; audio.pause(); } else if (resume) play(); });
  }
  document.addEventListener('giris-tamam', () => { unlisten(); audio.pause(); });
  audio.src = SRC;
}
