import type { APIRoute } from 'astro';
import {
  NOINDEX_HEADERS,
  getServiceSupabase,
  isAdminAuthenticated,
} from '../../../lib/admin-auth';
import { slugify } from '../../../lib/editorial-validator';
import { assertSafeExternalUrl, detectImageMimeFromMagicBytes, readResponseBytesWithLimit } from '../../../lib/security';
import { storeImage } from '../../../lib/image-variants';

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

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
    // Modo URL (bots): { "url": "https://...", "cover": true } baixa, converte para WebP e salva no Storage.
    if ((request.headers.get('content-type') || '').includes('application/json')) {
      const body = (await request.json().catch(() => ({}))) as { url?: string; cover?: boolean; name?: string };
      if (!body.url) {
        return new Response(JSON.stringify({ ok: false, error: 'Envie "url" (HTTPS) ou multipart com o campo "file".' }), {
          status: 400, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
        });
      }
      const safe = assertSafeExternalUrl(body.url);
      const res = await fetch(safe, { redirect: 'follow', signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'OlhaPautaCMS/1.0 (+https://olhapauta.com.br)' } });
      if (!res.ok) {
        return new Response(JSON.stringify({ ok: false, error: `Não foi possível baixar a imagem (HTTP ${res.status}).` }), {
          status: 400, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
        });
      }
      assertSafeExternalUrl(res.url || safe.toString());
      const bytes = await readResponseBytesWithLimit(res, MAX_IMAGE_BYTES);
      const mime = detectImageMimeFromMagicBytes(bytes);
      if (!mime) {
        return new Response(JSON.stringify({ ok: false, error: 'O link não é uma imagem válida (WebP, JPG, PNG ou AVIF).' }), {
          status: 400, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
        });
      }
      const now = new Date();
      const base = slugify(body.name || safe.pathname.split('/').pop()?.replace(/\.[^.]+$/, '') || 'imagem').slice(0, 48) || 'imagem';
      const stored = await storeImage(client, bytes, `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}/${Date.now()}-${base}`, mime, { cover: body.cover !== false });
      if (stored.error) {
        return new Response(JSON.stringify({ ok: false, error: stored.error }), {
          status: 500, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
        });
      }
      const { data: pub } = client.storage.from('pautas-images').getPublicUrl(stored.path);
      return new Response(JSON.stringify({ ok: true, url: pub.publicUrl, path: stored.path, webp: stored.webp }), {
        status: 200, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
      });
    }

    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) {
      return new Response(JSON.stringify({ ok: false, error: 'Arquivo não enviado (campo "file").' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
      });
    }

    if (file.size === 0 || file.size > MAX_IMAGE_BYTES) {
      return new Response(JSON.stringify({ ok: false, error: 'Imagem deve ter entre 1 byte e 10 MB.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
      });
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const realMime = detectImageMimeFromMagicBytes(bytes);
    if (!realMime) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Arquivo inválido. Apenas imagens reais WebP, JPG, PNG ou AVIF são aceitas.' }),
        { status: 400, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS } }
      );
    }

    const baseName = slugify(file.name.replace(/\.[^.]+$/, '')) || 'capa';
    const now = new Date();
    const basePath = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}/${Date.now()}-${baseName}`;
    const isCover = form.get('cover') === '1';

    const { path, error: uploadError } = await storeImage(client, bytes, basePath, realMime, { cover: isCover });
    if (uploadError) {
      return new Response(JSON.stringify({ ok: false, error: uploadError }), {
        status: 500,
        headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
      });
    }

    const { data: publicData } = client.storage.from('pautas-images').getPublicUrl(path);

    return new Response(JSON.stringify({ ok: true, url: publicData.publicUrl, path, webp: path.endsWith('.webp') }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Erro no upload.' }),
      { status: 500, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS } }
    );
  }
};
