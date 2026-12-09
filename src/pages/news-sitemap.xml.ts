import type { APIRoute } from 'astro';
import { fetchPautaList } from '../lib/supabase';

const escapeXml = (str: string) =>
  str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

// Google News Sitemap: apenas pautas publicadas nas últimas 48 horas (máx. 1000)
export const GET: APIRoute = async () => {
  const pautas = await fetchPautaList({ limit: 200 });
  const cutoff = Date.now() - 48 * 60 * 60 * 1000;
  const recent = pautas
    .filter((p) => new Date(p.dataISO).getTime() >= cutoff)
    .slice(0, 1000);

  const entries = recent
    .map(
      (p) => `  <url>
    <loc>https://olhapauta.com.br/pauta/${escapeXml(p.slug)}</loc>
    <news:news>
      <news:publication>
        <news:name>OlhaPauta</news:name>
        <news:language>pt</news:language>
      </news:publication>
      <news:publication_date>${new Date(p.dataISO).toISOString()}</news:publication_date>
      <news:title>${escapeXml(p.titulo)}</news:title>
    </news:news>
  </url>`
    )
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
${entries}
</urlset>`;

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=600',
    },
  });
};
