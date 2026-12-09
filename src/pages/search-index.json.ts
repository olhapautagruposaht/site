import type { APIRoute } from 'astro';
import { fetchPautaList } from '../lib/supabase';

/** Índice da busca do site: baixado só quando o leitor abre a busca, em vez de ir embutido no HTML de toda página. */
export const GET: APIRoute = async () => {
  const pautas = await fetchPautaList({ limit: 1000 });
  const index = pautas.map((p) => ({ titulo: p.titulo, trilha: p.trilhaLabel, slug: p.slug, data: p.dataPublicacao }));
  return new Response(JSON.stringify(index), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=300, stale-while-revalidate=3600',
      'X-Robots-Tag': 'noindex',
    },
  });
};
