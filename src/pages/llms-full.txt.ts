import type { APIRoute } from 'astro';
import { fetchPublishedPautas } from '../lib/supabase';
import type { PautaSection } from '../data/pautas';

const clean = (t: string) => t.replace(/\]\((?:https?:\/\/|\/)[^)]*\)/g, ']').replace(/\[([^\]]+)\]/g, '$1');

const renderSection = (s: PautaSection): string[] => {
  const out: string[] = [];
  if (s.heading) out.push(`### ${s.heading}`, '');
  s.paragraphs.forEach((p) => out.push(clean(p), ''));
  s.bullets?.forEach((b) => out.push(`- ${clean(b)}`));
  if (s.bullets?.length) out.push('');
  if (s.quote) out.push(`> ${clean(s.quote)}`, '');
  if (s.callout) out.push(`**${s.callout.label}:** ${clean(s.callout.text)}`, '');
  s.subsections?.forEach((sub) => {
    out.push(`#### ${sub.heading}`, '');
    sub.paragraphs.forEach((p) => out.push(clean(p), ''));
  });
  return out;
};

export const GET: APIRoute = async () => {
  const pautas = await fetchPublishedPautas(50);
  const lines: string[] = [
    '# OlhaPauta (texto completo)',
    '',
    '> Publicação editorial brasileira sobre Inteligência Artificial, Tecnologia, Segurança, Negócios e Guias práticos. Idioma: pt-BR. Versão resumida: https://olhapauta.com.br/llms.txt',
    '',
    'Uso e citação: cite título, data e URL canônica. Termos: https://olhapauta.com.br/termos-e-direitos-autorais',
    '',
  ];

  for (const p of pautas) {
    lines.push(
      '---',
      '',
      `## ${p.titulo}`,
      '',
      `- URL: https://olhapauta.com.br/pauta/${p.slug}`,
      `- Editoria: ${p.trilhaLabel}`,
      `- Autor: ${p.autor.nome}, ${p.autor.cargo}`,
      `- Publicado em: ${p.dataISO}`,
      ...(p.atualizadoISO ? [`- Atualizado em: ${p.atualizadoISO}`] : []),
      '',
      clean(p.subtitulo),
      ''
    );
    if (p.tldr.length) {
      lines.push('### O que você precisa saber', '', ...p.tldr.map((t) => `- ${clean(t)}`), '');
    }
    p.conteudo.forEach((s) => lines.push(...renderSection(s)));
    if (p.faqs?.length) {
      lines.push('### Perguntas frequentes', '');
      p.faqs.forEach((f) => lines.push(`**${f.pergunta}**`, clean(f.resposta), ''));
    }
    if (p.sourceUrls?.length) {
      lines.push('### Fontes', '', ...p.sourceUrls.map((u) => `- ${u}`), '');
    }
  }

  return new Response(lines.join('\n'), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=1800',
    },
  });
};
