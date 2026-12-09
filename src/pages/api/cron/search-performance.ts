import type { APIRoute } from 'astro';
import { NOINDEX_HEADERS, getServiceSupabase, isAdminAuthenticated } from '../../../lib/admin-auth';
import { discoveryBrief, performanceInsights, syncSearchPerformance } from '../../../lib/search-performance';

/**
 * Coleta diária do desempenho no Google Search Console e no Bing Webmaster (chamado pelo cron em src/worker.ts).
 * GET (com chave admin) mostra o resumo que o piloto usa para escolher pautas, sem coletar de novo.
 */
const respond = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body, null, 2), { status, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS } });

export const POST: APIRoute = async ({ request, cookies, locals }) => {
  const auth = await isAdminAuthenticated(request, cookies, locals);
  if (!auth.ok) return respond({ ok: false, error: auth.error }, 401);
  const { client, error } = getServiceSupabase(locals);
  if (!client) return respond({ ok: false, error }, 500);
  try {
    const summary = await syncSearchPerformance(client, locals);
    // Falha de credencial/permissão não derruba o cron (vira aviso no resumo), mas uma fonte sem nenhum dado e com erro sim.
    const failed = Boolean(summary.google_erro && summary.bing_erro);
    return respond({ ok: !failed, ...summary }, failed ? 502 : 200);
  } catch (err) {
    return respond({ ok: false, error: err instanceof Error ? err.message : 'Falha na coleta.' }, 500);
  }
};

export const GET: APIRoute = async ({ request, cookies, locals }) => {
  const auth = await isAdminAuthenticated(request, cookies, locals);
  if (!auth.ok) return respond({ ok: false, error: auth.error }, 401);
  const { client, error } = getServiceSupabase(locals);
  if (!client) return respond({ ok: false, error }, 500);
  const insights = await performanceInsights(client);
  return respond({ ok: true, insights, brief: discoveryBrief(insights) });
};
