/**
 * Cache de borda das páginas públicas (Cache API da Cloudflare, no data center de quem visita).
 *
 * Por que: o Worker monta cada página do zero e o banco fica em Ohio (us-east-2). Sem cache, o servidor
 * levava ~1,8 s para responder no Brasil e o LCP no celular passava de 4 s. O cabeçalho s-maxage não basta,
 * porque a Cloudflare não guarda sozinha o que sai de um Worker.
 *
 * Regras:
 * - só GET/HEAD, fora de /admin e /api, e só respostas 200 ou 410 que pedem `public` com `s-maxage` e não têm Set-Cookie;
 * - dentro do s-maxage, serve do cache (HIT); depois, serve a cópia guardada na hora e remonta em segundo plano (STALE),
 *   por até STALE_MAX_S; passado isso, monta na hora (MISS);
 * - parâmetros de campanha (utm_*, gclid, fbclid...) não criam cópias separadas;
 * - a chave inclui a versão do build, então cada deploy começa com cache limpo.
 */
type Ctx = { waitUntil(p: Promise<unknown>): void };

const STALE_MAX_S = 86_400;
const TRACKING = /^(utm_|gclid$|gbraid$|wbraid$|fbclid$|msclkid$|igshid$|mc_cid$|mc_eid$|ref$|_ga$)/;
const CACHED_AT = 'x-op-cached-at';
const ORIGINAL_CC = 'x-op-cache-control';
const inFlight = new Set<string>();

declare const __BUILD_ID__: string | undefined;
const BUILD_ID = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';

function cacheKey(url: URL): Request {
  const key = new URL(url.toString());
  for (const name of [...key.searchParams.keys()]) if (TRACKING.test(name)) key.searchParams.delete(name);
  key.searchParams.sort();
  key.hash = '';
  key.searchParams.set('__op', BUILD_ID);
  return new Request(key.toString(), { method: 'GET' });
}

const sMaxAge = (cc: string | null): number | null => {
  if (!cc || !/\bpublic\b/i.test(cc) || /\b(private|no-store)\b/i.test(cc)) return null;
  const m = cc.match(/s-maxage=(\d+)/i);
  return m ? Number(m[1]) : null;
};

function cacheable(res: Response): boolean {
  return (res.status === 200 || res.status === 410) && !res.headers.has('set-cookie') && sMaxAge(res.headers.get('cache-control')) !== null;
}

async function store(cache: Cache, key: Request, res: Response): Promise<void> {
  const headers = new Headers(res.headers);
  headers.set(ORIGINAL_CC, res.headers.get('cache-control') ?? '');
  headers.set(CACHED_AT, String(Date.now()));
  // Tempo que a cópia fica guardada na borda; o frescor real é controlado pelo CACHED_AT.
  headers.set('cache-control', `public, max-age=${STALE_MAX_S}`);
  await cache.put(key, new Response(res.body, { status: res.status, statusText: res.statusText, headers }));
}

function toClient(res: Response, state: 'HIT' | 'STALE' | 'MISS', ageS?: number): Response {
  const headers = new Headers(res.headers);
  const original = headers.get(ORIGINAL_CC);
  if (original !== null) headers.set('cache-control', original);
  headers.delete(ORIGINAL_CC);
  headers.delete(CACHED_AT);
  headers.set('x-op-cache', state);
  if (ageS !== undefined) headers.set('age', String(ageS));
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

export async function withEdgeCache(request: Request, ctx: Ctx, render: (req: Request) => Promise<Response>): Promise<Response> {
  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  if ((method !== 'GET' && method !== 'HEAD') || /^\/(admin|api|cdn-cgi|_server-islands)(\/|$)/.test(url.pathname)) {
    return render(request);
  }
  const cache = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
  if (!cache) return render(request);

  const key = cacheKey(url);
  const keyStr = key.url;
  const hit = await cache.match(key).catch(() => undefined);
  if (hit) {
    const ageS = Math.max(0, Math.round((Date.now() - Number(hit.headers.get(CACHED_AT) ?? 0)) / 1000));
    const fresh = sMaxAge(hit.headers.get(ORIGINAL_CC)) ?? 0;
    if (ageS <= fresh) return toClient(hit, 'HIT', ageS);
    if (ageS <= STALE_MAX_S) {
      if (!inFlight.has(keyStr)) {
        inFlight.add(keyStr);
        ctx.waitUntil((async () => {
          try {
            const res = await render(new Request(url.toString(), { method: 'GET', headers: request.headers }));
            if (cacheable(res)) await store(cache, key, res);
          } catch (e) {
            console.error(`[edge-cache] revalidação falhou ${url.pathname}: ${(e as Error).message}`);
          } finally {
            inFlight.delete(keyStr);
          }
        })());
      }
      return toClient(hit, 'STALE', ageS);
    }
  }

  const res = await render(request);
  if (method === 'GET' && cacheable(res)) {
    const copy = res.clone();
    ctx.waitUntil(store(cache, key, copy).catch((e) => console.error(`[edge-cache] put falhou: ${(e as Error).message}`)));
    return toClient(res, 'MISS');
  }
  return res;
}
