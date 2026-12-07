import { imageSize } from 'image-size';
import { assertSafeExternalUrl, detectImageMimeFromMagicBytes, readResponseBytesWithLimit } from './security';

export function inspectCover(bytes: Uint8Array) {
  const { width, height, orientation } = imageSize(bytes);
  const rotated = orientation !== undefined && orientation >= 5 && orientation <= 8;
  const w = rotated ? height : width;
  const h = rotated ? width : height;
  const discoverReady = Boolean(w && h && w >= 1200 && Math.abs(w / h / (16 / 9) - 1) <= 0.035);
  return { width: w, height: h, discoverReady };
}

export async function verifyPublicCover(url: string, storageUrl: string) {
  try {
    const safe = assertSafeExternalUrl(url);
    const storage = assertSafeExternalUrl(storageUrl);
    if (safe.origin !== storage.origin || safe.username || safe.password ||
        !safe.pathname.startsWith('/storage/v1/object/public/pautas-images/')) {
      console.error('[capa] origem/caminho inesperado', safe.href, storage.href);
      return false;
    }
    const res = await fetch(safe, { signal: AbortSignal.timeout(8000), redirect: 'manual' });
    if (!res.ok) { console.error('[capa] HTTP', res.status, url); return false; }
    const bytes = await readResponseBytesWithLimit(res, 10 * 1024 * 1024);
    const mime = detectImageMimeFromMagicBytes(bytes);
    const info = inspectCover(bytes);
    if (!mime || !info.discoverReady) console.error('[capa] reprovada', url, mime, JSON.stringify(info));
    return Boolean(mime && info.discoverReady);
  } catch (e) {
    console.error('[capa] verificação falhou', url, (e as Error).message);
    return false;
  }
}
