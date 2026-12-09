import type { APIRoute } from 'astro';
import { storeImage } from '../../../lib/image-variants';
import {
  NOINDEX_HEADERS,
  getServiceSupabase,
  isAdminAuthenticated,
} from '../../../lib/admin-auth';
import { artDirectCover, generateCoverImage, type AiSettings } from '../../../lib/ai-generator';
import { slugify } from '../../../lib/editorial-validator';
import { inspectCover } from '../../../lib/cover-quality';
import { detectImageMimeFromMagicBytes } from '../../../lib/security';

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

    const effectiveSettings = (settings || {
      ai_provider: 'gemini',
      ai_model: 'gemini-3.8-flash',
      ai_api_key: '',
      image_provider: 'cloudflare',
      image_model: '@cf/black-forest-labs/flux-1-schnell',
    }) as AiSettings;

    const needsKey = effectiveSettings.image_provider !== 'cloudflare';
    if (cfgErr && needsKey) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: 'Configure o provedor de imagem em Minha IA (API) — ou escolha Cloudflare Workers AI (grátis, sem chave).',
        }),
        { status: 400, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS } }
      );
    }

    const body = await request.json();
    const titulo = String(body?.titulo || '').trim();
    const trilha = String(body?.trilha || 'ia').trim();
    const customPrompt = String(body?.prompt || '').trim();

    if (!titulo && !customPrompt) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Preencha o título da pauta ou um prompt visual antes de gerar a capa.' }),
        { status: 400, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS } }
      );
    }

    // Diretor de arte: cena específica da pauta (padrão quando há título; desliga com art_direct: false)
    const directed = titulo && body?.art_direct !== false
      ? await artDirectCover(effectiveSettings, { titulo, trilha, resumo: String(body?.resumo || '').slice(0, 600), pedido: customPrompt })
      : null;
    const generated = await generateCoverImage(effectiveSettings, {
      titulo: titulo || customPrompt,
      trilha,
      customPrompt: directed?.cena || customPrompt || undefined,
      preferDiscoverSize: true, // toda capa nasce em 16:9 para o Google Discover
    });
    const mime = detectImageMimeFromMagicBytes(generated.bytes);
    if (!mime || generated.bytes.byteLength > 10 * 1024 * 1024) {
      throw new Error('O provedor não retornou uma imagem válida de até 10 MB.');
    }
    const dimensions = inspectCover(generated.bytes);

    const now = new Date();
    const baseName = slugify(titulo || customPrompt).slice(0, 48) || 'capa-ia';
    const basePath = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}/${crypto.randomUUID()}-${baseName}`;
    const stored = await storeImage(client, generated.bytes, basePath, mime, { cover: true });
    const path = stored.path;

    if (stored.error) {
      return new Response(JSON.stringify({ ok: false, error: `Falha ao salvar no Storage: ${stored.error}` }), {
        status: 500,
        headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
      });
    }

    const { data: publicData } = client.storage.from('pautas-images').getPublicUrl(path);

    return new Response(
      JSON.stringify({
        ok: true,
        url: publicData.publicUrl,
        path,
        providerUsed: generated.providerUsed,
        alt: directed?.alt,
        scene: directed?.cena,
        ...(stored.webp ? { width: 1600, height: 900, discoverReady: true } : dimensions),
      }),
      { status: 200, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Erro ao gerar capa.' }),
      { status: 500, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS } }
    );
  }
};
