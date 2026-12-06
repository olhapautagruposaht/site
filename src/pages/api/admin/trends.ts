import type { APIRoute } from 'astro';
import { NOINDEX_HEADERS, getServiceSupabase, isAdminAuthenticated } from '../../../lib/admin-auth';
import { topSignals } from '../../../lib/trends';

/** GET /api/admin/trends?hours=24&limit=20 : assuntos em alta no eixo do OlhaPauta e ainda não cobertos. */
export const GET: APIRoute = async ({ request, cookies, locals, url }) => {
  const respond = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS } });
  const auth = await isAdminAuthenticated(request, cookies, locals);
  if (!auth.ok) return respond({ ok: false, error: auth.error }, 401);
  const { client, error } = getServiceSupabase(locals);
  if (!client) return respond({ ok: false, error }, 500);
  const hours = Math.min(168, Math.max(1, Number(url.searchParams.get('hours')) || 24));
  const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit')) || 20));
  try {
    return respond({ ok: true, hours, signals: await topSignals(client, hours, limit) });
  } catch (err) {
    return respond({ ok: false, error: err instanceof Error ? err.message : 'Falha ao ler tendências.' }, 500);
  }
};
