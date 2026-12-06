import type { APIRoute } from 'astro';
import { BOT_GUIDE_MD } from '../../../lib/bot-api-guide';

/** Guia em Markdown para colar no prompt de sistema de qualquer bot (Grok, Cockpit, n8n...). */
export const GET: APIRoute = () =>
  new Response(BOT_GUIDE_MD, {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8', 'Cache-Control': 'public, max-age=600', 'X-Robots-Tag': 'noindex' },
  });
