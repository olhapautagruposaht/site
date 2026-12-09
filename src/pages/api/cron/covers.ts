import type { APIRoute } from 'astro';
import { env as cfEnv } from 'cloudflare:workers';
import { NOINDEX_HEADERS, getServiceSupabase, isAdminAuthenticated } from '../../../lib/admin-auth';
import { AI_COVER_CREDIT } from '../../../lib/cover-direction';
import { POST as refreshRoute } from '../admin/refresh-pauta';

/**
 * Troca, de madrugada, as capas antigas do acervo pelas da geração atual (diretor de arte + modelo fotorrealista).
 * Chamado pelo cron (src/worker.ts) a cada 20 min entre 21h e 4h de Brasília, logo depois que a cota diária
 * da IA da Cloudflare renova. Quando a cota acaba, pausa até a próxima renovação (marca no KV).
 *
 * Entram na fila: capas antigas geradas por IA ou editoriais e fotos de banco de imagens de pautas anteriores a 10/12/2026.
 * Fotos reais enviadas pela redação (outros créditos) nunca são trocadas.
 */
const LEGACY_CREDITS = [
  'Ilustração gerada por IA · OlhaPauta',
  'Imagem gerada por IA | OlhaPauta',
  'Ilustração Editorial OlhaPauta',
  'Editorial OlhaPauta',
];
const STOCK_BEFORE = '2026-12-10T03:00:00Z';
const PER_RUN = 3;
// Custo zero: no máximo 20 tentativas de capa antiga por dia (~3 mil dos 10 mil neurônios grátis com o FLUX.2 klein 4B).
// O resto da cota fica para as 12 capas novas do piloto, que importam mais para o Discover.
const DAILY_CAP = 20;

type KV = { get(key: string): Promise<string | null>; put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void> };
const respond = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS } });

export const POST: APIRoute = async (context) => {
  const { request, cookies, locals } = context;
  const auth = await isAdminAuthenticated(request, cookies, locals);
  if (!auth.ok) return respond({ ok: false, error: auth.error }, 401);
  const { client, error } = getServiceSupabase(locals);
  if (!client) return respond({ ok: false, error }, 500);

  const kv = (cfEnv as Record<string, unknown>)?.SESSION as KV | undefined;
  if (kv && await kv.get('covers:quota-exhausted')) return respond({ ok: true, skipped: 'Cota diária de imagens esgotada; volta na próxima renovação.' });

  const dayKey = `covers:count:${new Date().toISOString().slice(0, 10)}`;
  let used = Number(kv ? await kv.get(dayKey) : 0) || 0;
  if (used >= DAILY_CAP) return respond({ ok: true, skipped: `Limite diário de ${DAILY_CAP} capas antigas atingido.` });

  const { data: rows, error: dbError } = await client.from('pautas')
    .select('id, slug, imagem_credito, published_at')
    .eq('status', 'published')
    .or(`imagem_credito.in.(${LEGACY_CREDITS.map((c) => `"${c}"`).join(',')}),and(imagem_credito.ilike.*Pixabay*,published_at.lt.${STOCK_BEFORE}),and(imagem_credito.ilike.*Pexels*,published_at.lt.${STOCK_BEFORE})`)
    .order('published_at', { ascending: false })
    .limit(Math.min(PER_RUN, DAILY_CAP - used));
  if (dbError) return respond({ ok: false, error: dbError.message }, 500);
  if (!rows?.length) return respond({ ok: true, pendentes: 0 });

  const results: { slug: string; resultado: string }[] = [];
  for (const row of rows) {
    used += 1;
    await kv?.put(dayKey, String(used), { expirationTtl: 2 * 86_400 });
    const inner = new Request(new URL('/api/admin/refresh-pauta', request.url), {
      method: 'POST',
      headers: { Authorization: request.headers.get('Authorization') ?? '', 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: row.id, title: false, polish: true, cover: true }),
    });
    const res = await refreshRoute({ ...context, request: inner } as Parameters<APIRoute>[0]);
    const data = await res.json().catch(() => ({})) as { capa?: { url?: string }; erro?: string };
    if (data.capa?.url) {
      results.push({ slug: row.slug, resultado: 'capa nova' });
      continue;
    }
    const erro = String(data.erro ?? 'falha');
    results.push({ slug: row.slug, resultado: erro.slice(0, 160) });
    if (/4006|neurons|daily free allocation/i.test(erro)) {
      // Pausa até a próxima renovação (00:00 UTC).
      const now = new Date();
      const reset = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 5);
      await kv?.put('covers:quota-exhausted', '1', { expirationTtl: Math.max(60, Math.round((reset - now.getTime()) / 1000)) });
      break;
    }
  }
  return respond({ ok: true, credito_novo: AI_COVER_CREDIT, results });
};
