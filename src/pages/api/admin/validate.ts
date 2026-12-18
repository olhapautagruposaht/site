import type { APIRoute } from 'astro';
import { NOINDEX_HEADERS, getServiceSupabase, isAdminAuthenticated } from '../../../lib/admin-auth';
import { evaluatePautaQuality, slugify, titleSlug, type PautaPayload } from '../../../lib/editorial-validator';
import { findSimilarTitle, findSimilarTopic } from '../../../lib/editorial-review';
import { verifyPublicCover } from '../../../lib/cover-quality';
import { autoLinkInternal } from '../../../lib/auto-links';
import type { PautaSection } from '../../../data/pautas';

/**
 * POST /api/admin/validate : dry-run. Recebe o mesmo JSON de /api/admin/pautas e diz se publicaria,
 * sem salvar nada. Feito para bots (Grok, Cockpit, n8n) corrigirem a pauta antes de enviar.
 */
export const POST: APIRoute = async ({ request, cookies, locals }) => {
  const respond = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS } });
  const auth = await isAdminAuthenticated(request, cookies, locals);
  if (!auth.ok) return respond({ ok: false, error: auth.error }, 401);
  const { client, error } = getServiceSupabase(locals);
  if (!client) return respond({ ok: false, error }, 500);

  const payload = (await request.json().catch(() => null)) as PautaPayload | null;
  if (!payload || typeof payload !== 'object') return respond({ ok: false, error: 'JSON inválido.' }, 400);

  const quality = evaluatePautaQuality(payload);
  const blockers = [...quality.blockers];
  const warnings = quality.checks.filter((c) => c.status === 'warn').map((c) => `${c.label}: ${c.detail}`);

  const cover = (payload.imagem_url || '').trim();
  const storageBase = client.storage.from('pautas-images').getPublicUrl('').data.publicUrl;
  const coverOk = cover ? await verifyPublicCover(cover, storageBase) : false;
  if (!coverOk) {
    blockers.push('Capa precisa estar no Storage do OlhaPauta (use /api/admin/upload ou /api/admin/generate-image), com 1200px ou mais e 16:9.');
  }
  if ((payload.imagem_alt || '').trim().length < 15) blockers.push('imagem_alt precisa descrever a cena (15+ caracteres).');

  const video = payload.video_url?.trim();
  if (video && !/(youtube\.com\/(watch\?v=|embed\/|shorts\/)|youtu\.be\/)/.test(video) && !/^https:\/\/.+\.webm(\?.*)?$/i.test(video)) {
    blockers.push('video_url precisa ser YouTube ou um arquivo .webm (HTTPS).');
  }
  const subLen = (payload.subtitulo || '').trim().length;
  if (subLen > 160) warnings.push(`Subtítulo com ${subLen} caracteres: o Google corta acima de 160.`);
  if ((payload.source_urls || []).filter((u) => /^https:\/\//.test(u)).length === 0) {
    warnings.push('Sem source_urls: pautas sem fonte primária perdem confiança (E-E-A-T) e citação em IAs.');
  }

  const { data: library } = await client.from('pautas')
    .select('slug, titulo, trilha, tags, status, published_at').in('status', ['published', 'review', 'draft'])
    .order('created_at', { ascending: false }).limit(200);
  const rows = (library ?? []).filter((r) => !payload.id || r.slug !== payload.slug);
  const sameTitle = findSimilarTitle(payload.titulo || '', rows);
  if (sameTitle) blockers.push(`Título muito parecido com pauta existente: ${sameTitle.titulo}`);
  else {
    const sameTopic = findSimilarTopic(payload.titulo || '', rows.map((r) => ({ ...r, tags: Array.isArray(r.tags) ? r.tags : [] })));
    if (sameTopic) warnings.push(`Assunto parecido com "${sameTopic.titulo}" (/pauta/${sameTopic.slug}). Prefira atualizar a existente.`);
  }

  const slug = (payload.slug ? slugify(payload.slug) : titleSlug(payload.titulo || '')) || null;
  const publicRows = rows.filter((r) => r.status === 'published' && r.published_at && Date.parse(r.published_at) <= Date.now());
  const linking = autoLinkInternal((payload.conteudo || []) as PautaSection[], {
    slug: slug ?? undefined, titulo: payload.titulo || '', trilha: payload.trilha, tags: payload.tags,
    candidates: publicRows.map((r) => ({ slug: r.slug, titulo: r.titulo, trilha: r.trilha, tags: Array.isArray(r.tags) ? r.tags : [] })),
  });

  return respond({
    ok: true,
    publishable: blockers.length === 0,
    blockers,
    warnings,
    slug,
    url: slug ? `https://olhapauta.com.br/pauta/${slug}` : null,
    cover_ok: coverOk,
    internal_links_to_add: linking.added,
    broken_internal_links_removed: linking.removed,
    quality: { score: quality.score, wordCount: quality.wordCount, checks: quality.checks },
    bot: auth.bot ?? (auth.via === 'cookie' ? 'painel' : 'api'),
  });
};
