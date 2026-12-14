// Uzman yardımcısı: hedefe kalan ikna hesabı; kayıt girmeme uyarısının sınırı (dakika)

// Hedefe kalan: oran = ikna / toplam, hedef 0–1. Yeni her ikna hem payı hem paydayı 1 artırır.
export function toTarget(ikna, total, target) {
  const eps = 1e-9;
  if (!(target > 0)) return null;
  if (total > 0 && ikna / total + eps >= target) return { ok: true, spare: Math.floor(ikna / target - total + eps) };
  if (total === 0) return null;
  return target >= 1 ? { ok: false, need: null } : { ok: false, need: Math.ceil((target * total - ikna) / (1 - target) - eps) };
}

export const IDLE_LIMIT = 45;
