/**
 * URLs do site antigo (WordPress) que ainda aparecem no Google Search Console e no Bing Webmaster Tools.
 *
 * - LEGACY_REDIRECTS: endereço antigo com equivalente real no site novo -> 301 permanente.
 * - Qualquer outro endereço antigo que hoje dá 404 responde 410 (Gone): o conteúdo foi removido de propósito,
 *   e o 410 faz Google e Bing tirarem a URL do índice mais rápido que o 404.
 *
 * Só redirecione quando o destino tratar do mesmo assunto. Mandar pauta antiga para a home ou para uma categoria
 * qualquer vira "soft 404" para o Google e não preserva nada.
 */

/** Caminho antigo (sem barra final) -> caminho novo. */
export const LEGACY_REDIRECTS: Record<string, string> = {
  '/tecnologia': '/pautas/tecnologia',
  '/sobre-o-olha-pauta': '/sobre',
  '/termos-e-condicoes-olhapauta': '/termos-e-direitos-autorais',
};

/** Prefixos que só existiam no WordPress (arquivos, categorias, paginação, API, tema e plugins). */
const LEGACY_PREFIXES = [
  '/wp-', // wp-content, wp-json, wp-includes, wp-admin, wp-login.php, wp-*.php
  '/category/',
  '/tag/',
  '/author/',
  '/page/',
  '/feed/',
  '/comments/',
  '/amp/',
];

/** Remove a barra final (exceto na raiz) para comparar caminhos com e sem "/". */
export function normalizePath(pathname: string): string {
  let path = pathname;
  try { path = decodeURIComponent(pathname); } catch { /* mantém como veio */ }
  return path.length > 1 ? path.replace(/\/+$/, '') : path;
}

/**
 * Endereço do site antigo? O WordPress publicava as matérias na raiz (/slug-da-materia/), e o site novo
 * não tem matéria na raiz (elas ficam em /pauta/slug). Só é chamado quando a rota já respondeu 404,
 * então nunca afeta uma página que existe.
 */
export function isLegacyPath(pathname: string): boolean {
  const path = normalizePath(pathname).toLowerCase();
  // Astro.rewrite('/404') roda o middleware de novo com este caminho: a página de erro em si nunca é "antiga".
  if (path === '/404') return false;
  if (LEGACY_PREFIXES.some((prefix) => path.startsWith(prefix) || `${path}/` === prefix)) return true;
  if (/^\/\d{4}(\/|$)/.test(path)) return true; // arquivos por data: /2025/03/...
  const segments = path.split('/').filter(Boolean);
  return segments.length === 1; // /slug-antigo
}
