// Uzman yardımcıları: hedefe kalan ikna hesabı ve akıllı kayıt hatırlatması (saf fonksiyonlar)

// Hedefe kalan: oran = ikna / toplam, hedef 0–1. Yeni her ikna hem payı hem paydayı 1 artırır.
export function toTarget(ikna, total, target) {
  const eps = 1e-9;
  if (!(target > 0)) return null;
  if (total > 0 && ikna / total + eps >= target) return { ok: true, spare: Math.floor(ikna / target - total + eps) };
  if (total === 0) return null;
  return target >= 1 ? { ok: false, need: null } : { ok: false, need: Math.ceil((target * total - ikna) / (1 - target) - eps) };
}

// Hatırlatma: vardiyada, molada değil ve son kayıttan (ya da vardiya başından) bu yana, molalar hariç geçen dakika.
// useBreaks = false: mola planı kullanılmıyor (mola bakımda), yalnızca vardiya saati esas alınır.
export const IDLE_LIMIT = 45, REPEAT = 30, SHIFT_TAIL = 10;
export function idleMinutes(plan, now, lastEntry, useBreaks = true) {
  if (!plan || plan.start == null || plan.end == null) return null;
  const over = plan.end <= plan.start;
  const end = over ? plan.end + 1440 : plan.end;
  if (now < plan.start || now > end - SHIFT_TAIL) return null;
  const slots = !useBreaks ? [] : [...plan.breaks.filter((m) => m !== null).map((m) => [m, plan.settings.breakMin]), ...(plan.lunch !== null ? [[plan.lunch, plan.settings.lunchMin]] : [])]
    .map(([m, len]) => { const at = over && m < plan.start ? m + 1440 : m; return [at, at + len]; });
  if (slots.some(([a, z]) => now >= a && now < z)) return null;
  const ref = Math.max(plan.start, lastEntry ?? -Infinity);
  return now - ref - slots.reduce((n, [a, z]) => n + Math.max(0, Math.min(z, now) - Math.max(a, ref)), 0);
}
