// GSM kontrolü: rastgele girilen numaraları yakalar (aynı kurallar veritabanında da var: 0008_gsm_kontrol.sql)
const UP = '01234567890123456789', DOWN = '98765432109876543210';
export function gsmInvalid(g) {
  return !/^5(0\d|1\d|3\d|4\d|5[0-59]|61)\d{7}$/.test(g) || /(\d)\1{5}/.test(g) || /(\d{2})\1{3}/.test(g) || /(\d{3})\1{2}/.test(g)
    || new Set(g).size <= 2 || [0, 1, 2, 3, 4].some((i) => UP.includes(g.slice(i, i + 6)) || DOWN.includes(g.slice(i, i + 6)));
}
// Aynı gün girilen başka bir numaradan en fazla 2 hane farklı
export const gsmSimilar = (a, b) => a !== b && [...a].filter((c, i) => c !== b[i]).length <= 2;
