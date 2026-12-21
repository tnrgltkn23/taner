// Canlı ortam sağlık kontrolü. Herkese açıktır; bu yüzden kullanıcı sayısı veya ayar bilgisi vermez.
import { handler, adminClient } from './_lib/core.js';

export default handler(['GET'], async () => {
  const started = Date.now();
  const { error } = await adminClient().from('settings').select('id').eq('id', 1).maybeSingle();
  return {
    ok: !error,
    environment: process.env.VERCEL_ENV || 'development',
    commit: (process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 7) || null,
    database: error ? 'hata' : 'bağlı',
    latency_ms: Date.now() - started,
  };
});
