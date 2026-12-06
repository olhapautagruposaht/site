import type { APIRoute } from 'astro';
import { OPENAPI } from '../../../lib/bot-api-guide';

/** Especificação pública da API editorial (sem segredos). Bots e agentes leem daqui. */
export const GET: APIRoute = () =>
  new Response(JSON.stringify(OPENAPI, null, 2), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=600', 'X-Robots-Tag': 'noindex' },
  });
