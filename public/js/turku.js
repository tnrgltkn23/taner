// Elazığ'da kar yağarken giriş ekranında kendiliğinden çalan müzik: /ses/kar.mp3 (62 sn).
// Kullanıcı ya da yönetici giriş yapana kadar başa sararak sürer. Tarayıcı sesi engellerse ilk dokunuş ya da tuşla başlar.
const SRC = '/ses/kar.mp3?v=1', VOLUME = .6, FADE = 1.5;
const EVENTS = ['pointerup', 'click', 'keydown'];
let audio = null;

export function turku(snowing) {
  if (audio || !snowing) return;
  audio = new Audio(); audio.preload = 'auto'; audio.loop = true; audio.volume = VOLUME;
  const play = () => audio.play().then(() => true, () => false);
  const first = async () => { if (await play()) unlisten(); };
  const unlisten = () => EVENTS.forEach((t) => removeEventListener(t, first, true));
  // Başa sararken ses kısılıp açılır
  audio.addEventListener('timeupdate', () => { audio.volume = VOLUME * Math.min(1, Math.max(.05, Math.min(audio.currentTime + .4, audio.duration - audio.currentTime) / FADE)); });
  if (matchMedia('(max-width: 820px)').matches) { // telefonda uygulama arkaya alınınca ya da ekran kilitlenince susar, dönünce sürer
    let resume = false;
    document.addEventListener('visibilitychange', () => { if (document.hidden) { resume = !audio.paused; audio.pause(); } else if (resume) play(); });
  }
  document.addEventListener('giris-tamam', () => { unlisten(); audio.pause(); });
  audio.addEventListener('error', unlisten);
  EVENTS.forEach((t) => addEventListener(t, first, true));
  audio.src = SRC; first();
}
