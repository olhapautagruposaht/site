import type { APIRoute } from 'astro';
import { NOINDEX_HEADERS, getServiceSupabase, isAdminAuthenticated } from '../../../lib/admin-auth';
import { artDirectCover, generateCoverImage, polishTicParagraphs, proposeHeadlines, type AiSettings } from '../../../lib/ai-generator';
import { storeImage } from '../../../lib/image-variants';
import { detectImageMimeFromMagicBytes } from '../../../lib/security';
import { slugify } from '../../../lib/editorial-validator';
import { notifyIndexNow, pautaUrl } from '../../../lib/indexnow';
import { AI_COVER_CREDIT } from '../../../lib/cover-direction';
import { performanceInsights, titleBrief } from '../../../lib/search-performance';

/**
 * Atualiza uma pauta já publicada (ou agendada) para o padrão editorial atual, sem mudar endereço nem data de publicação:
 *  - title:  manchete longa no padrão Discover, escolhida entre 5, só com dados que já estão no texto;
 *  - polish: reescreve só os parágrafos com tique de texto automático (mesmos links e números);
 *  - cover:  capa nova com o diretor de arte (cena específica da pauta) e o modelo fotorrealista.
 * POST { id, title?: boolean, polish?: boolean, cover?: boolean } (todos ligados por padrão).
 */
const respond = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS } });

export const POST: APIRoute = async ({ request, cookies, locals }) => {
  const auth = await isAdminAuthenticated(request, cookies, locals);
  if (!auth.ok) return respond({ ok: false, error: auth.error }, 401);
  const { client, error } = getServiceSupabase(locals);
  if (!client) return respond({ ok: false, error }, 500);

  const body = await request.json().catch(() => ({}));
  const id = typeof body?.id === 'string' ? body.id : '';
  if (!id) return respond({ ok: false, error: 'Informe o id da pauta.' }, 400);
  const doTitle = body?.title !== false;
  const doPolish = body?.polish !== false;
  const doCover = body?.cover !== false;

  const [{ data: row }, { data: settings }, { data: others }] = await Promise.all([
    client.from('pautas').select('*').eq('id', id).maybeSingle(),
    client.from('admin_settings').select('*').eq('id', 'default').maybeSingle(),
    client.from('pautas').select('titulo').eq('status', 'published').neq('id', id).order('published_at', { ascending: false }).limit(200),
  ]);
  if (!row) return respond({ ok: false, error: 'Pauta não encontrada.' }, 404);
  if (!settings) return respond({ ok: false, error: 'Configuração de IA não encontrada.' }, 500);
  const ai = settings as AiSettings;

  const update: Record<string, unknown> = {};
  const report: Record<string, unknown> = { slug: row.slug, titulo_antes: row.titulo };

  try {
    if (doTitle) {
      const titleHint = await performanceInsights(client).then(titleBrief).catch(() => '');
      const headline = await proposeHeadlines(ai, {
        titulo: row.titulo,
        bodyText: JSON.stringify([row.subtitulo, row.resumo_curto, row.tldr, row.conteudo]),
        recentTitles: (others ?? []).slice(0, 12).map((o) => o.titulo),
        archive: others ?? [],
        titleHint,
      });
      report.opcoes = headline.options;
      report.reprovadas = headline.rejected;
      if (headline.valid) update.titulo = headline.valid;
    }

    if (doPolish && Array.isArray(row.conteudo)) {
      const polished = await polishTicParagraphs(ai, row.conteudo);
      report.paragrafos_polidos = polished.changed;
      if (polished.changed) update.conteudo = polished.conteudo;
    }

    if (doCover) {
      const titulo = (update.titulo as string | undefined) ?? row.titulo;
      const directed = await artDirectCover(ai, { titulo, trilha: row.trilha, resumo: row.subtitulo });
      const generated = await generateCoverImage(ai, {
        titulo, trilha: row.trilha, customPrompt: directed?.cena, preferDiscoverSize: true,
      });
      const mime = detectImageMimeFromMagicBytes(generated.bytes);
      if (!mime) throw new Error('O provedor não retornou uma imagem válida.');
      const now = new Date();
      const basePath = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}/${crypto.randomUUID()}-${slugify(titulo).slice(0, 48)}`;
      const stored = await storeImage(client, generated.bytes, basePath, mime, { cover: true });
      if (stored.error) throw new Error(`Falha ao salvar a capa: ${stored.error}`);
      if (stored.webp) {
        update.imagem_url = client.storage.from('pautas-images').getPublicUrl(stored.path).data.publicUrl;
        update.imagem_credito = AI_COVER_CREDIT;
        if (directed?.alt) update.imagem_alt = directed.alt;
        report.capa = { url: update.imagem_url, cena: directed?.cena, enquadramento: directed?.enquadramento, modelo: generated.providerUsed };
      } else {
        report.capa = { erro: 'capa fora do padrão 16:9 de 1600 px; mantida a anterior' };
      }
    }
  } catch (e) {
    report.erro = (e as Error).message;
  }

  if (Object.keys(update).length) {
    const { error: dbError } = await client.from('pautas').update(update).eq('id', id);
    if (dbError) return respond({ ok: false, error: dbError.message, ...report }, 500);
    // Pauta já no ar: avisa os buscadores que a página mudou.
    if (row.published_at && Date.parse(row.published_at) <= Date.now()) await notifyIndexNow([pautaUrl(row.slug)]).catch(() => false);
  }
  report.titulo_depois = (update.titulo as string | undefined) ?? row.titulo;
  report.alterado = Object.keys(update);
  return respond({ ok: !report.erro, ...report });
};
