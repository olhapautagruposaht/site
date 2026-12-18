import { mentionsAI } from '../../../lib/editorial-line';
import type { APIRoute } from 'astro';
import { discoveryBrief, performanceInsights } from '../../../lib/search-performance';
import {
  NOINDEX_HEADERS,
  getServiceSupabase,
  isAdminAuthenticated,
} from '../../../lib/admin-auth';
import { discoverTrendingTopics, type AiSettings } from '../../../lib/ai-generator';
import type { TrilhaSlug } from '../../../data/pautas';
import { topSignals } from '../../../lib/trends';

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
          error: 'Configure sua chave de API primeiro em Minha IA (API).',
        }),
        { status: 400, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS } }
      );
    }

    const body = await request.json().catch(() => ({}));
    const trilha = (body?.trilha || 'all') as TrilhaSlug | 'all';

    // O acervo evita sugerir de novo o que já foi publicado ou está em produção.
    const { data: archiveRows } = await client
      .from('pautas')
      .select('titulo, tags, status')
      .in('status', ['published', 'review', 'draft'])
      .order('created_at', { ascending: false })
      .limit(120);
    const archive = (archiveRows ?? []).map((row) => ({
      titulo: row.titulo as string,
      tags: Array.isArray(row.tags) ? (row.tags as string[]) : [],
      status: row.status as string,
    }));
    // Temas que o piloto descartou hoje por repetir assunto (não foram salvos no acervo).
    const avoid = Array.isArray(body?.avoid) ? (body.avoid as unknown[]) : [];
    for (const titulo of avoid.slice(0, 30)) {
      if (typeof titulo === 'string' && titulo.trim()) archive.push({ titulo: titulo.slice(0, 300), tags: [], status: 'discarded' });
    }

    // Sinais do watchdog das últimas 24h (a tabela pode ainda não existir: segue sem eles)
    let signals: Awaited<ReturnType<typeof topSignals>> = [];
    try {
      signals = await topSignals(client, 24, 60);
      if (trilha !== 'all') signals = signals.filter((sig) => sig.trilha === trilha);
      // Reserva espaço para tecnologia geral mesmo com o bônus de IA no radar.
      const ia = signals.filter(s => mentionsAI(s.title)).slice(0, 9);
      const gerais = signals.filter(s => !mentionsAI(s.title)).slice(0, 6);
      const selecionados = new Set([...new Set([...ia, ...gerais, ...signals])].slice(0, 15));
      signals = signals.filter(s => selecionados.has(s));
    } catch {
      signals = [];
    }

    // Desempenho real (GSC + Bing): o que trouxe cliques, o que foi ignorado e buscas onde já aparecemos.
    let performance = '';
    try {
      performance = discoveryBrief(await performanceInsights(client));
    } catch {
      performance = '';
    }

    const { suggestions, webSearchUsed, skipped } = await discoverTrendingTopics(
      settings as AiSettings,
      trilha,
      archive,
      signals,
      performance,
      Array.isArray(body?.recent_angles) ? (body.recent_angles as unknown[]).filter((x): x is string => typeof x === 'string').slice(0, 20) : []
    );

    return new Response(JSON.stringify({ ok: true, suggestions, webSearchUsed, skipped }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Erro ao buscar tendências.' }),
      { status: 500, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS } }
    );
  }
};
