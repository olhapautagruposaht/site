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

export async function getImagesBinding(): Promise<ImagesBinding | null> {
  try {
    const { env } = await import('cloudflare:workers');
    const binding = (env as Record<string, unknown>)?.IMAGES as ImagesBinding | undefined;
    return binding && typeof binding.input === 'function' ? binding : null;
  } catch {
    return null;
  }
}

const toStream = (bytes: Uint8Array) => {
  const view = bytes.buffer instanceof ArrayBuffer
    ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    : bytes.slice();
  return new Blob([view]).stream();
};

export async function toWebp(images: ImagesBinding, bytes: Uint8Array, transform: Record<string, unknown>) {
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
  opts: { cover?: boolean; requireWebp?: boolean } = {}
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

  if (opts.requireWebp) return { path: '', webp: false, error: 'Não foi possível converter a capa em WebP.' };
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

/**
 * Recortes da capa para o Google (dados estruturados do artigo): o Google pede a imagem em 16:9, 4:3 e 1:1,
 * e o Discover escolhe o recorte conforme o espaço da tela. Os recortes 4:3 e 1:1 são gerados sob demanda
 * pela rota /capa/[proporcao]/[...caminho] e ficam no cache, então valem também para as capas antigas.
 */
export const COVER_CROPS = { '4x3': [1200, 900], '1x1': [900, 900] } as const;
export type CoverCrop = keyof typeof COVER_CROPS;
const COVER_PATH = /\/storage\/v1\/object\/public\/pautas-images\/(\d{4}\/\d{2}\/[A-Za-z0-9._-]+\.webp)$/;

export function coverImageSet(url: string | undefined, siteUrl: string): { url: string; width: number; height: number }[] {
  const m = url?.match(COVER_PATH);
  if (!url || !m || /-(400|800)\.webp$/.test(url)) return url ? [{ url, width: 0, height: 0 }] : [];
  return [
    { url, width: 1600, height: 900 },
    ...(Object.keys(COVER_CROPS) as CoverCrop[]).map((r) => ({ url: `${siteUrl}/capa/${r}/${m[1]}`, width: COVER_CROPS[r][0], height: COVER_CROPS[r][1] })),
  ];
}
