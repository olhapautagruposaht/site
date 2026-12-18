import type { APIRoute } from 'astro';
import { NOINDEX_HEADERS, getServiceSupabase, isAdminAuthenticated } from '../../../lib/admin-auth';

import { notifyIndexNow, pautaUrl } from '../../../lib/indexnow';
import { dispatchPush } from '../../../lib/push-dispatch';
import { distributePautas } from '../../../lib/social';

/**
 * Endpoint chamado pelo Cron Trigger da Cloudflare (src/worker.ts), às :10 e :40 de cada hora,
 * para avisar o IndexNow e distribuir no canal do Telegram e no Bluesky assim que uma pauta entra no ar.
 */
export const POST: APIRoute = async ({ request, cookies, locals }) => {
  const auth = await isAdminAuthenticated(request, cookies, locals);
  if (!auth.ok) {
    return new Response(JSON.stringify({ ok: false, error: auth.error }), {
      status: 401,
      headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
    });
  }

  const { client, error } = getServiceSupabase(locals);
  if (!client) {
    return new Response(JSON.stringify({ ok: false, error }), {
      status: 500,
      headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
    });
  }

  const now = new Date();
  // 30 min = intervalo entre execuções (:10 e :40): nenhuma pauta fica de fora; as redes têm trava própria no KV.
  const windowStart = new Date(now.getTime() - 30 * 60 * 1000).toISOString();
  const nowIso = now.toISOString();

  const { data, error: dbErr } = await client
    .from('pautas')
    .select('slug, titulo, resumo_curto, imagem_url, published_at')
    .eq('status', 'published')
    .gte('published_at', windowStart)
    .lte('published_at', nowIso)
    .order('published_at', { ascending: false })
    .limit(10);

  if (dbErr) {
    return new Response(JSON.stringify({ ok: false, error: dbErr.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
    });
  }

  const rows = data || [];
  if (rows.length === 0) {
    return new Response(JSON.stringify({ ok: true, notified: 0, urls: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
    });
  }

  const urlList = [
    ...rows.map((r) => pautaUrl(r.slug)),
    'https://olhapauta.com.br/',
  ];

  const indexNowOk = await notifyIndexNow(urlList);
  // Canal do Telegram e Bluesky (só com credenciais configuradas; cada pauta sai uma vez por rede).
  const [social, push] = await Promise.all([
    distributePautas(rows),
    dispatchPush(client, rows[0]).catch(() => {
      console.error('[push] Falha na distribuição dos alertas.');
      return 'failed';
    }),
  ]);

  return new Response(
    JSON.stringify({
      ok: true,
      notified: rows.length,
      indexNowOk,
      social,
      push,
      urls: urlList,
    }),
    { status: indexNowOk ? 200 : 502, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS } }
  );
};
