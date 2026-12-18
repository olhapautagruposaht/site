import { defineMiddleware } from 'astro:middleware';
import { LEGACY_REDIRECTS, isLegacyPath, normalizePath } from './data/legacy-urls';

/**
 * Limpeza das URLs do site antigo:
 * - 301 para os endereços antigos que têm equivalente no site novo;
 * - 410 (Gone) para o restante que hoje dá 404, para Google e Bing removerem do índice mais rápido;
 * - toda página de erro sai com X-Robots-Tag: noindex.
 */
export const onRequest = defineMiddleware(async (context, next) => {
  // Guarda o caminho pedido: rotas que fazem Astro.rewrite('/404') mudam context.url durante o next().
  const requestedPath = context.url.pathname;
  if (requestedPath === '/api' || requestedPath.startsWith('/api/')) return next();
  const target = LEGACY_REDIRECTS[normalizePath(requestedPath)];
  if (target) return context.redirect(target, 301);

  const response = await next();
  if (response.status !== 404) return response;

  const headers = new Headers(response.headers);
  headers.set('X-Robots-Tag', 'noindex');
  if (!isLegacyPath(requestedPath)) {
    return new Response(response.body, { status: 404, statusText: 'Not Found', headers });
  }
  headers.set('Cache-Control', 'public, max-age=3600');
  return new Response(response.body, { status: 410, statusText: 'Gone', headers });
});
