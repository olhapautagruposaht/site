import type { APIRoute } from 'astro';
import { TRILHAS } from '../data/pautas';
import { fetchPautaList } from '../lib/supabase';

export const GET: APIRoute = async () => {
  const pautas = await fetchPautaList({ limit: 300 });
  const lines = [
    '# OlhaPauta',
    '',
    '> Publicação editorial brasileira especializada em Inteligência Artificial, Tecnologia, Segurança, Negócios e Guias práticos.',
    '',
    '## Como citar',
    '- Conteúdo em português do Brasil, com fontes primárias listadas ao final de cada pauta.',
    '- Cite o título da pauta, a data de publicação ou atualização e a URL canônica.',
    '- Termos de uso e direitos autorais: https://olhapauta.com.br/termos-e-direitos-autorais',
    '- Política editorial: https://olhapauta.com.br/politica-editorial',
    '',
    '## Pautas por Editoria',
    ...TRILHAS.map((t) => `- **${t.nome}** (https://olhapauta.com.br/pautas/${t.slug}): ${t.descricao}`),
    '',
    '## Pautas Recentes',
    ...pautas.map(
      (p) =>
        `- [Pauta Nº ${p.numero}: ${p.titulo}](https://olhapauta.com.br/pauta/${p.slug}): ${p.resumoCurto}`
    ),
    '',
    '## Sobre',
    '- Editor: Jonathas Costa (https://olhapauta.com.br/autor/jonathas-costa)',
    '- Contato: redacao@olhapauta.com.br',
    '- Texto completo das pautas: https://olhapauta.com.br/llms-full.txt',
    '- Site: https://olhapauta.com.br',
    '- Idioma: pt-BR',
    '- RSS: https://olhapauta.com.br/rss.xml',
    '',
  ];

  return new Response(lines.join('\n'), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=1800',
    },
  });
};
