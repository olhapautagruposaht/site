import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Pipeline de imagens do OlhaPauta.
 *
 * Toda imagem que entra no Storage (upload, importação, capa gerada por IA) é convertida para WebP
 * pelo binding IMAGES do Cloudflare e salva em três larguras:
 *   <base>.webp      1600px (capa, og:image, Discover)
 *   <base>-800.webp  800px  (cards e hero no celular)
 *   <base>-400.webp  400px  (miniaturas)
 * Capas são recortadas para 16:9 (1600x900), o formato exigido pelo Google Discover.
 * Se o binding não estiver disponível, o arquivo original é salvo como antes (fallback seguro).
 */

export const VARIANT_WIDTHS = [400, 800] as const;
const MAIN_WIDTH = 1600;
const BUCKET = 'pautas-images';

interface ImagesBinding {
  input(stream: ReadableStream<Uint8Array>): {
    transform(opts: Record<string, unknown>): {
      output(opts: { format: string; quality?: number }): Promise<{ response(): Response }>;
    };
  };
}

async function getImagesBinding(): Promise<ImagesBinding | null> {
  try {
    const { env } = await import('cloudflare:workers');
    const binding = (env as Record<string, unknown>)?.IMAGES as ImagesBinding | undefined;
    return binding && typeof binding.input === 'function' ? binding : null;
  } catch {
    return null;
  }
}

const toStream = (bytes: Uint8Array) => new Blob([bytes]).stream();

async function toWebp(images: ImagesBinding, bytes: Uint8Array, transform: Record<string, unknown>) {
  const result = await images.input(toStream(bytes)).transform(transform).output({ format: 'image/webp', quality: 82 });
  return new Uint8Array(await result.response().arrayBuffer());
}

/**
 * Salva a imagem no Storage. Retorna o path principal (WebP quando possível).
 * @param basePath caminho sem extensão, ex.: 2026/12/1796...-titulo
 */
export async function storeImage(
  client: SupabaseClient,
  bytes: Uint8Array,
  basePath: string,
  originalMime: string,
  opts: { cover?: boolean } = {}
): Promise<{ path: string; webp: boolean; error?: string }> {
  const images = await getImagesBinding();

  if (images) {
    try {
      const main = await toWebp(
        images,
        bytes,
        opts.cover
          ? { width: MAIN_WIDTH, height: 900, fit: 'cover', gravity: 'auto' }
          : { width: MAIN_WIDTH, fit: 'scale-down' }
      );
      const variants = await Promise.all(
        VARIANT_WIDTHS.map(async (w) => ({
          w,
          bytes: await toWebp(
            images,
            bytes,
            opts.cover
              ? { width: w, height: Math.round((w * 9) / 16), fit: 'cover', gravity: 'auto' }
              : { width: w, fit: 'scale-down' }
          ),
        }))
      );
      const uploads = [
        { path: `${basePath}.webp`, bytes: main },
        ...variants.map((v) => ({ path: `${basePath}-${v.w}.webp`, bytes: v.bytes })),
      ];
      for (const u of uploads) {
        const { error } = await client.storage
          .from(BUCKET)
          .upload(u.path, u.bytes, { contentType: 'image/webp', cacheControl: '31536000', upsert: false });
        if (error) return { path: '', webp: true, error: error.message };
      }
      return { path: `${basePath}.webp`, webp: true };
    } catch {
      // cai para o original abaixo
    }
  }

  const ext = originalMime.split('/')[1].replace('jpeg', 'jpg');
  const path = `${basePath}.${ext}`;
  const { error } = await client.storage
    .from(BUCKET)
    .upload(path, bytes, { contentType: originalMime, cacheControl: '31536000', upsert: false });
  return { path, webp: false, error: error?.message };
}

const STORAGE_WEBP = /\/storage\/v1\/object\/public\/pautas-images\/.+\.webp$/;

/** URL da variante menor quando a imagem passou pelo pipeline; senão devolve a original. */
export function imageVariant(url: string | undefined, width: 400 | 800): string {
  if (!url || !STORAGE_WEBP.test(url) || /-(400|800)\.webp$/.test(url)) return url ?? '';
  return url.replace(/\.webp$/, `-${width}.webp`);
}

/** srcset para imagens do pipeline (string vazia quando não houver variantes). */
export function imageSrcset(url: string | undefined): string | undefined {
  if (!url || !STORAGE_WEBP.test(url) || /-(400|800)\.webp$/.test(url)) return undefined;
  return `${imageVariant(url, 400)} 400w, ${imageVariant(url, 800)} 800w, ${url} 1600w`;
}
