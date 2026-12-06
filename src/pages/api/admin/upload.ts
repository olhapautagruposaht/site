import type { APIRoute } from 'astro';
import {
  NOINDEX_HEADERS,
  getServiceSupabase,
  isAdminAuthenticated,
} from '../../../lib/admin-auth';
import { slugify } from '../../../lib/editorial-validator';
import { detectImageMimeFromMagicBytes } from '../../../lib/security';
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

    return new Response(JSON.stringify({ ok: true, url: publicData.publicUrl, path }), {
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
