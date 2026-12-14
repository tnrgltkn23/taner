// Elazığ'da kar yağarken giriş ekranında çalan müzik: /ses/kar.mp3. Dosya yoksa hiçbir şey görünmez.
// Dosya 70 saniyeden uzunsa yalnız 0:48–1:50 arası çalar. Tarayıcı sesi engellerse ilk dokunuş ya da tuşla başlar; giriş yapılınca durur.
const SRC = '/ses/kar.mp3?v=1', FROM = 48, TO = 110, VOLUME = .6, KEY = 'uht-turku-kapali';
const EVENTS = ['pointerup', 'click', 'keydown'];
const isOff = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
const setOff = (v) => { try { if (v) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch { /* gizli pencere */ } };
let audio = null;

export function turku(snowing) {
  if (audio || !snowing) return;
  audio = new Audio(); audio.preload = 'auto'; audio.volume = VOLUME;
  const button = document.createElement('button'); button.type = 'button'; button.className = 'turku';
  const paint = () => { button.textContent = audio.paused ? '♪ Müziği aç' : '♪ Müziği kapat'; };
  const long = () => audio.duration > 70;
  const rewind = () => { audio.currentTime = long() ? FROM : 0; };
  const play = () => audio.play().then(() => true, () => false);

  const first = async (e) => { if (!button.contains(e.target) && await play()) unlisten(); };
  const unlisten = () => EVENTS.forEach((t) => removeEventListener(t, first, true));
  audio.addEventListener('loadedmetadata', async () => {
    rewind(); paint(); document.querySelector('.login-wrap').append(button);
    if (isOff() || await play()) return;
    EVENTS.forEach((t) => addEventListener(t, first, true));
  }, { once: true });
  audio.addEventListener('timeupdate', () => {
    const end = long() ? TO : audio.duration;
    audio.volume = VOLUME * Math.min(1, Math.max(0, end - audio.currentTime) / 2); // son iki saniyede kısılır
    if (long() && audio.currentTime >= TO) { audio.pause(); rewind(); }
  });
  for (const t of ['play', 'pause', 'ended']) audio.addEventListener(t, paint);
  button.addEventListener('click', () => { unlisten(); if (audio.paused) { setOff(false); play(); } else { setOff(true); audio.pause(); } });
  let resume = false; // sekme arkaya alınınca susar
  document.addEventListener('visibilitychange', () => { if (document.hidden) { resume = !audio.paused; audio.pause(); } else if (resume) play(); });
  document.addEventListener('giris-tamam', () => { resume = false; unlisten(); audio.pause(); });
  audio.src = SRC;
}
