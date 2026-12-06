import type { APIRoute } from 'astro';
import { NOINDEX_HEADERS, getServiceSupabase, isAdminAuthenticated } from '../../../lib/admin-auth';
import { generateCoverImage, type AiSettings } from '../../../lib/ai-generator';
import { storeImage } from '../../../lib/image-variants';
import { slugify } from '../../../lib/editorial-validator';
import { detectImageMimeFromMagicBytes, readResponseBytesWithLimit } from '../../../lib/security';
import { notifyIndexNow, pautaUrl } from '../../../lib/indexnow';

/**
 * Manutenção de imagens das pautas já publicadas (roda na Cloudflare, onde estão o binding IMAGES e as chaves de IA).
 *
 * GET  -> lista as pautas cujas imagens ainda não estão no padrão (WebP no Storage, capa 16:9 com variantes).
 * POST { id } -> corrige UMA pauta:
 *   - capa no Storage: converte para WebP 16:9 (1600/800/400)
 *   - capa externa (Apple, Wikimedia, Pixabay, blogs...) ou quebrada: gera uma capa nova por IA, sem direitos de terceiros
 *   - imagens das seções no Storage: convertem para WebP (sem recorte)
 * Arquivos antigos continuam no bucket; nada é apagado.
 */

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS } });

const STORAGE_PATH = '/storage/v1/object/public/pautas-images/';
const isOurs = (url: string, storageOrigin: string) => {
  try {
    const u = new URL(url);
    return u.origin === storageOrigin && u.pathname.startsWith(STORAGE_PATH);
  } catch {
    return false;
  }
};
const isOptimized = (url: string, storageOrigin: string) => isOurs(url, storageOrigin) && /\.webp$/.test(url);

interface Section {
  image?: { url: string; alt?: string; caption?: string; credit?: string };
  [key: string]: unknown;
}

async function download(url: string) {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const bytes = await readResponseBytesWithLimit(res, 12 * 1024 * 1024);
  const mime = detectImageMimeFromMagicBytes(bytes);
  if (!mime) throw new Error('arquivo não é imagem');
  return { bytes, mime };
}

export const GET: APIRoute = async ({ request, cookies, locals }) => {
  const auth = await isAdminAuthenticated(request, cookies, locals);
  if (!auth.ok) return json({ ok: false, error: auth.error }, 401);
  const { client, error } = getServiceSupabase(locals);
  if (!client) return json({ ok: false, error }, 500);

  const storageOrigin = new URL(client.storage.from('pautas-images').getPublicUrl('x').data.publicUrl).origin;
  const { data, error: dbErr } = await client
    .from('pautas')
    .select('id, slug, titulo, imagem_url, conteudo')
    .eq('status', 'published')
    .order('published_at', { ascending: false });
  if (dbErr) return json({ ok: false, error: dbErr.message }, 500);

  const pending = (data ?? [])
    .map((p) => {
      const sections = (Array.isArray(p.conteudo) ? p.conteudo : []) as Section[];
      const coverOk = isOptimized(p.imagem_url || '', storageOrigin);
      const sectionsPending = sections.filter((s) => s.image?.url && isOurs(s.image.url, storageOrigin) && !isOptimized(s.image.url, storageOrigin)).length;
      return {
        id: p.id,
        slug: p.slug,
        titulo: p.titulo,
        cover: coverOk ? 'ok' : isOurs(p.imagem_url || '', storageOrigin) ? 'converter' : 'gerar nova (externa)',
        sectionsPending,
      };
    })
    .filter((p) => p.cover !== 'ok' || p.sectionsPending > 0);

  return json({ ok: true, pending });
};

export const POST: APIRoute = async ({ request, cookies, locals }) => {
  const auth = await isAdminAuthenticated(request, cookies, locals);
  if (!auth.ok) return json({ ok: false, error: auth.error }, 401);
  const { client, error } = getServiceSupabase(locals);
  if (!client) return json({ ok: false, error }, 500);

  const body = (await request.json().catch(() => ({}))) as { id?: string };
  if (!body.id) return json({ ok: false, error: 'Informe o id da pauta.' }, 400);

  const { data: pauta, error: dbErr } = await client.from('pautas').select('*').eq('id', body.id).maybeSingle();
  if (dbErr || !pauta) return json({ ok: false, error: dbErr?.message || 'Pauta não encontrada.' }, 404);

  const storageOrigin = new URL(client.storage.from('pautas-images').getPublicUrl('x').data.publicUrl).origin;
  const now = new Date();
  const folder = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}`;
  const slugBase = slugify(pauta.slug || pauta.titulo).slice(0, 48) || 'capa';
  const log: string[] = [];
  const update: Record<string, unknown> = {};

  // 1. Capa
  const coverUrl = String(pauta.imagem_url || '');
  if (!isOptimized(coverUrl, storageOrigin)) {
    let source: { bytes: Uint8Array; mime: string } | null = null;
    if (isOurs(coverUrl, storageOrigin)) {
      try {
        source = await download(coverUrl);
      } catch (e) {
        log.push(`Capa do Storage não baixou (${(e as Error).message}); gerando uma nova.`);
      }
    }

    let generated = false;
    if (!source) {
      const { data: settings } = await client.from('admin_settings').select('*').eq('id', 'default').maybeSingle();
      const effective = (settings || {
        ai_provider: 'gemini',
        ai_model: 'gemini-3.8-flash',
        ai_api_key: '',
        image_provider: 'cloudflare',
        image_model: '@cf/black-forest-labs/flux-1-schnell',
      }) as AiSettings;
      const out = await generateCoverImage(effective, {
        titulo: pauta.titulo,
        trilha: pauta.trilha,
        customPrompt: pauta.imagem_alt || undefined,
        preferDiscoverSize: true,
      });
      const mime = detectImageMimeFromMagicBytes(out.bytes);
      if (!mime) return json({ ok: false, error: 'O provedor de imagem não retornou uma imagem válida.' }, 502);
      source = { bytes: out.bytes, mime };
      generated = true;
      log.push(`Capa externa substituída por capa gerada (${out.providerUsed}).`);
    }

    const stored = await storeImage(client, source.bytes, `${folder}/${Date.now()}-${slugBase}`, source.mime, { cover: true });
    if (stored.error) return json({ ok: false, error: `Storage: ${stored.error}` }, 500);
    if (!stored.webp) return json({ ok: false, error: 'Binding IMAGES indisponível: a conversão para WebP não rodou. Nada foi alterado.' }, 503);
    update.imagem_url = client.storage.from('pautas-images').getPublicUrl(stored.path).data.publicUrl;
    if (generated) update.imagem_credito = 'Imagem gerada por IA | OlhaPauta';
    if (!generated) log.push('Capa convertida para WebP 16:9 (1600, 800 e 400 px).');
  }

  // 2. Imagens das seções
  const sections = (Array.isArray(pauta.conteudo) ? pauta.conteudo : []) as Section[];
  let sectionsChanged = 0;
  for (const [i, sec] of sections.entries()) {
    const url = sec.image?.url;
    if (!url || !isOurs(url, storageOrigin) || isOptimized(url, storageOrigin)) continue;
    try {
      const src = await download(url);
      const stored = await storeImage(client, src.bytes, `${folder}/${Date.now()}-${slugBase}-secao-${i + 1}`, src.mime);
      if (stored.error || !stored.webp) throw new Error(stored.error || 'sem WebP');
      sec.image = { ...sec.image!, url: client.storage.from('pautas-images').getPublicUrl(stored.path).data.publicUrl };
      sectionsChanged++;
    } catch (e) {
      log.push(`Seção ${i + 1}: não converteu (${(e as Error).message}).`);
    }
  }
  if (sectionsChanged) {
    update.conteudo = sections;
    log.push(`${sectionsChanged} imagem(ns) de seção convertida(s) para WebP.`);
  }

  if (!Object.keys(update).length) return json({ ok: true, slug: pauta.slug, changed: false, log });

  const { error: upErr } = await client.from('pautas').update(update).eq('id', pauta.id);
  if (upErr) return json({ ok: false, error: upErr.message, log }, 500);
  const indexNowSent = await notifyIndexNow([pautaUrl(pauta.slug)]);

  return json({ ok: true, slug: pauta.slug, changed: true, imagem_url: update.imagem_url, indexNowSent, log });
};
