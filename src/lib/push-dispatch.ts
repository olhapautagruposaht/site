import { env } from 'cloudflare:workers';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getRuntimeEnv } from './env';
import { pautaUrl } from './indexnow';
import type { SocialPauta } from './social';
import { sendPush, type Subscription } from './webpush';

type KV = {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl: number }): Promise<void>;
};

export async function dispatchPush(client: SupabaseClient, pauta: SocialPauta) {
  const publicKey = getRuntimeEnv(null, 'VAPID_PUBLIC_KEY');
  const privateKey = getRuntimeEnv(null, 'VAPID_PRIVATE_KEY');
  const subject = getRuntimeEnv(null, 'VAPID_SUBJECT');
  if (!publicKey || !privateKey || !subject) return 'off';
  const kv = (env as Record<string, unknown>).SESSION as KV | undefined;
  if (!kv) return 'skipped';

  const day = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
  const dailyKey = 'push:day:' + day;
  const slugKey = 'push:slug:' + pauta.slug;
  const [done, count] = await Promise.all([kv.get(slugKey), kv.get(dailyKey)]);
  if (done || Number(count) >= 6) return 'skipped';

  const payload = {
    title: pauta.titulo.slice(0, 160),
    body: (pauta.resumo_curto || '').slice(0, 300),
    url: pautaUrl(pauta.slug),
    image: pauta.imagem_url && pauta.imagem_url.length <= 1024 ? pauta.imagem_url : null,
  };
  if (new TextEncoder().encode(JSON.stringify(payload)).length > 3993) payload.image = null;

  let cursor = '';
  let sent = 0;
  let failed = 0;
  while (true) {
    const { data, error } = await client.from('push_subscriptions').select('endpoint,p256dh,auth')
      .gt('endpoint', cursor).order('endpoint').limit(100).returns<Subscription[]>();
    if (error) throw error;
    if (!data.length) break;
    if (!cursor) {
      // A chave única no banco protege também contra leituras desatualizadas do KV.
      const current = await client.from('push_dispatches').select('slug', { count: 'exact', head: true }).eq('day_brt', day);
      if (current.error) throw current.error;
      const slot = (current.count ?? 0) + 1;
      if (slot > 6) return 'skipped';
      const reservation = await client.from('push_dispatches').insert({ slug: pauta.slug, day_brt: day, slot });
      if (reservation.error?.code === '23505') return 'skipped';
      if (reservation.error) throw reservation.error;
      await Promise.all([
        kv.put(slugKey, day),
        kv.put(dailyKey, String(slot), { expirationTtl: 172800 }),
      ]).catch(() => {
        // A reserva já foi confirmada no banco. Não perder o envio se a gravação no KV falhar.
        console.error('[push] Falha ao registrar o envio no KV.');
      });
    }
    const results = [];
    for (let i = 0; i < data.length; i += 5) {
      const batch = data.slice(i, i + 5);
      const settled = await Promise.allSettled(batch.map(sub => sendPush(sub, payload, { publicKey, privateKey, subject })));
      for (const [index, result] of settled.entries()) {
        const status = result.status === 'fulfilled' ? result.value : 0;
        if (status >= 200 && status < 300) sent++;
        else failed++;
        results.push({ endpoint: batch[index].endpoint, status });
      }
    }
    const saved = await client.rpc('record_push_results', { results });
    if (saved.error) throw saved.error;
    cursor = data[data.length - 1].endpoint;
    if (data.length < 100) break;
  }
  return { sent, failed };
}
