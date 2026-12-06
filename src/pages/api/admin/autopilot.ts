import type { APIRoute } from 'astro';
import { NOINDEX_HEADERS, getServiceSupabase, isAdminAuthenticated } from '../../../lib/admin-auth';
import { loadConfig, normalizeConfig } from '../../../lib/autopilot';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS } });

export const GET: APIRoute = async ({ request, cookies, locals }) => {
  const auth = await isAdminAuthenticated(request, cookies, locals);
  if (!auth.ok) return json({ ok: false, error: auth.error }, 401);
  const { client, error } = getServiceSupabase(locals);
  if (!client) return json({ ok: false, error }, 500);
  const config = await loadConfig(client);
  const { data: runs } = await client.from('autopilot_runs').select('*').order('created_at', { ascending: false }).limit(30);
  return json({ ok: true, config, runs: runs ?? [] });
};

export const POST: APIRoute = async ({ request, cookies, locals }) => {
  const auth = await isAdminAuthenticated(request, cookies, locals);
  if (!auth.ok) return json({ ok: false, error: auth.error }, 401);
  const { client, error } = getServiceSupabase(locals);
  if (!client) return json({ ok: false, error }, 500);
  const config = normalizeConfig(await request.json().catch(() => ({})));
  const { error: dbError } = await client.from('autopilot_config')
    .upsert({ id: 'default', ...config, updated_at: new Date().toISOString() });
  if (dbError) return json({ ok: false, error: `Rode a migration 007_autopilot.sql no Supabase. (${dbError.message})` }, 500);
  return json({ ok: true, config });
};
