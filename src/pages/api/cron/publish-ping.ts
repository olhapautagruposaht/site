import type { APIRoute } from 'astro';
import { NOINDEX_HEADERS, getServiceSupabase, isAdminAuthenticated } from '../../../lib/admin-auth';

import { notifyIndexNow, pautaUrl } from '../../../lib/indexnow';

/**
 * Endpoint chamado pelo Cron Trigger da Cloudflare (src/worker.ts), às :10 e :40 de cada hora,
 * para avisar o IndexNow assim que uma pauta agendada entra no ar automaticamente.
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
  const windowStart = new Date(now.getTime() - 25 * 60 * 1000).toISOString();
  const nowIso = now.toISOString();

  const { data, error: dbErr } = await client
    .from('pautas')
    .select('slug, titulo, published_at')
    .eq('status', 'published')
    .gte('published_at', windowStart)
    .lte('published_at', nowIso)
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

  return new Response(
    JSON.stringify({
      ok: true,
      notified: rows.length,
      indexNowOk,
      urls: urlList,
    }),
    { status: indexNowOk ? 200 : 502, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS } }
  );
};
