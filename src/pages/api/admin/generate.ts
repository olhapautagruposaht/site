import type { APIRoute } from 'astro';
import { isFormato } from '../../../lib/editorial-formats';
import { performanceInsights, titleBrief } from '../../../lib/search-performance';
import {
  NOINDEX_HEADERS,
  getAdminApiKey,
  getAdminSecret,
  getServiceSupabase,
  isAdminAuthenticated,
} from '../../../lib/admin-auth';
import { generatePautaDraft, type AiSettings } from '../../../lib/ai-generator';
import type { TrilhaSlug } from '../../../data/pautas';
import { TRILHA_LABELS } from '../../../lib/editorial-validator';
import { signEditorialApproval } from '../../../lib/editorial-approval';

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

  try {
    const { data: settings, error: cfgErr } = await client
      .from('admin_settings')
      .select('*')
      .eq('id', 'default')
      .maybeSingle();

    if (cfgErr || !settings?.ai_api_key) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: 'Configure sua chave de API primeiro em Configurações → IA.',
        }),
        { status: 400, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS } }
      );
    }

    const body = await request.json();
    const topic = String(body?.topic || '').trim();
    if (topic.length < 5 || topic.length > 1000) {
      return new Response(JSON.stringify({ ok: false, error: 'Informe um tema ou pauta para gerar.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
      });
    }

    const trilha = Object.hasOwn(TRILHA_LABELS, body?.trilha) ? body.trilha as TrilhaSlug : 'ia';
    const foco = body?.foco === 'search' ? 'search' : 'discover';
    const formato = isFormato(body?.formato) ? body.formato : undefined;
    const useWebSearch = body?.use_web_search !== false;
    const sourceUrls: string[] = Array.isArray(body?.source_urls)
      ? body.source_urls.filter((u: unknown) => typeof u === 'string' && u.length <= 2048 && u.trim()).slice(0, 5)
      : [];

    const { data: publishedRows, error: archiveError } = await client
      .from('pautas')
      .select('titulo, slug, trilha, tags, published_at')
      .eq('status', 'published')
      .order('published_at', { ascending: false })
      .limit(100);

    const existingPautas = (publishedRows || []).map((r) => ({
      titulo: r.titulo,
      slug: r.slug,
      trilha: r.trilha,
      tags: Array.isArray(r.tags) ? r.tags : [],
      public: Boolean(r.published_at && Date.parse(r.published_at) <= Date.now()),
    }));

    // Títulos do próprio site com dado real de clique (GSC/Bing), para o modelo aprender o que converte.
    const titleHint = await performanceInsights(client).then(titleBrief).catch(() => '');

    const { draft, webSearchUsed, review } = await generatePautaDraft(settings as AiSettings, {
      topic,
      trilha,
      foco,
      formato,
      angulo: typeof body?.angulo_tipo === 'string' ? body.angulo_tipo : undefined,
      titleHint,
      sourceUrls,
      useWebSearch,
      existingPautas,
    });
    if (archiveError) review.blockers.push('O acervo não pôde ser consultado para verificar pautas repetidas.');
    const secret = getAdminSecret(locals) || getAdminApiKey(locals);
    const approval = secret && !review.blockers.length ? await signEditorialApproval(draft, secret) : null;

    return new Response(JSON.stringify({ ok: true, draft, webSearchUsed, review, approval }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Erro ao gerar rascunho.' }),
      { status: 500, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS } }
    );
  }
};
