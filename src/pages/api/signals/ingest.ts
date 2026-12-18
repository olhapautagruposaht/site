import type { APIRoute } from 'astro';
import { NOINDEX_HEADERS, getServiceSupabase } from '../../../lib/admin-auth';
import { getRuntimeEnv } from '../../../lib/env';
import { googleNewsSignals, parseGoogleNews, storeSignals } from '../../../lib/trends';

/**
 * Entrada do coletor local (scripts/radar-collector), que roda no servidor do editor e baixa os feeds do Google Notícias
 * que o Worker não consegue ler. Autenticado por uma chave só dele (RADAR_COLLECTOR_KEY), sem acesso ao resto do admin.
 * Recebe o XML cru e usa o mesmo leitor e a mesma pontuação do radar.
 */
export const POST: APIRoute = async ({ request, locals }) => {
  const respond = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS } });

  const expected = getRuntimeEnv(locals, 'RADAR_COLLECTOR_KEY') ?? '';
  const given = (request.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (expected.length < 24 || given.length !== expected.length) return respond({ ok: false, error: 'Não autorizado.' }, 401);
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  if (diff) return respond({ ok: false, error: 'Não autorizado.' }, 401);

  const { client, error } = getServiceSupabase(locals);
  if (!client) return respond({ ok: false, error }, 500);

  const body = (await request.json().catch(() => ({}))) as { source?: string; feeds?: unknown[] };
  if (body.source !== 'google-news') return respond({ ok: false, error: 'Fonte não suportada.' }, 400);
  const feeds = (Array.isArray(body.feeds) ? body.feeds : [])
    .filter((x): x is string => typeof x === 'string' && x.length < 2_000_000).slice(0, 20);
  const raws = googleNewsSignals(feeds.flatMap(parseGoogleNews));
  if (!raws.length) return respond({ ok: true, received: 0, stored: 0 });

  try {
    const { stored } = await storeSignals(client, raws);
    return respond({ ok: true, received: raws.length, stored });
  } catch (e) {
    return respond({ ok: false, error: (e as Error).message }, 500);
  }
};
