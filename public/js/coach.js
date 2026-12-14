// Uzman yardımcısı: hedefe kalan ikna hesabı; kayıt girmeme ve mola sınırları (dakika)

// Hedefe kalan: oran = ikna / toplam, hedef 0–1. Yeni her ikna hem payı hem paydayı 1 artırır.
export function toTarget(ikna, total, target) {
  const eps = 1e-9;
  if (!(target > 0)) return null;
  if (total > 0 && ikna / total + eps >= target) return { ok: true, spare: Math.floor(ikna / target - total + eps) };
  if (total === 0) return null;
  return target >= 1 ? { ok: false, need: null } : { ok: false, need: Math.ceil((target * total - ikna) / (1 - target) - eps) };
}

export const IDLE_LIMIT = 45;
export const BREAK_LIMIT = { mola: 10, yemek: 30, gun: 90 }; // veritabanı karşılığı: break_limit() (0022)
// Saniye → saat:dakika:saniye
export const hms = (s) => [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':');
