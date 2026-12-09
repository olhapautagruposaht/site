import type { APIRoute } from 'astro';
import { COVER_CROPS, getImagesBinding, toWebp, type CoverCrop } from '../../../lib/image-variants';

/**
 * Recorte 4:3 ou 1:1 de uma capa do Storage, gerado sob demanda (binding IMAGES, foco automático no assunto)
 * e guardado no cache de borda. Usado nos dados estruturados do artigo para o Google e o Discover.
 */
const SAFE_PATH = /^\d{4}\/\d{2}\/[A-Za-z0-9._-]+\.webp$/;

export const GET: APIRoute = async ({ params }) => {
  const ratio = params.ratio as CoverCrop;
  const path = params.path ?? '';
  const dims = COVER_CROPS[ratio];
  if (!dims || !SAFE_PATH.test(path) || /-(400|800)\.webp$/.test(path)) return new Response('Not found', { status: 404 });

  const base = import.meta.env.PUBLIC_SUPABASE_URL;
  const source = `${base}/storage/v1/object/public/pautas-images/${path}`;
  const original = await fetch(source);
  if (!original.ok) return new Response('Not found', { status: 404 });

  const images = await getImagesBinding();
  if (!images) return Response.redirect(source, 302);
  try {
    const bytes = await toWebp(images, new Uint8Array(await original.arrayBuffer()), {
      width: dims[0], height: dims[1], fit: 'cover', gravity: 'auto',
    });
    return new Response(bytes, {
      headers: {
        'Content-Type': 'image/webp',
        'Cache-Control': 'public, max-age=31536000, s-maxage=31536000, immutable',
      },
    });
  } catch {
    return Response.redirect(source, 302);
  }
};
