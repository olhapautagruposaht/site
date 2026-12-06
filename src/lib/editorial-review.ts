import * as v from 'valibot';
import { editorialHref, editorialLinks } from './editorial-links';
import type { PautaPayload } from './editorial-validator';

const line = v.pipe(v.string(), v.trim(), v.minLength(1));
const lines = v.array(line);

export const draftSchema = v.object({
  titulo: line,
  subtitulo: line,
  resumo_curto: line,
  imagem_alt: line,
  tldr: v.pipe(lines, v.length(3)),
  conteudo: v.pipe(v.array(v.object({
    heading: v.optional(v.pipe(v.string(), v.trim())),
    paragraphs: v.optional(lines, []),
    subsections: v.optional(v.array(v.object({ heading: line, paragraphs: lines }))),
    quote: v.optional(line),
    callout: v.optional(v.object({ label: line, text: line })),
    bullets: v.optional(lines),
  })), v.minLength(2)),
  faqs: v.optional(v.array(v.object({ pergunta: line, resposta: line })), []),
  tags: v.optional(lines, []),
});

const findingSchema = v.picklist(['ok', 'revisar']);
export const reviewSchema = v.object({
  gancho: findingSchema,
  entrega: findingSchema,
  originalidade: findingSchema,
  clareza: findingSchema,
  precisao: findingSchema,
  prioridades: v.array(line),
  evidencias: v.array(v.object({
    afirmacao: line,
    fonte: v.pipe(v.number(), v.integer(), v.minValue(1)),
    trecho: line,
  })),
});

export interface SourceEvidence {
  url: string;
  text: string;
}

const normalize = (value: string) =>
  value.normalize('NFKC').toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ').trim();
const titleTokens = (value: string) => new Set(
  normalize(value).normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .split(/[^a-z0-9]+/).filter((word) => word.length >= 4)
);

export function findSimilarTitle<T extends { titulo: string }>(title: string, existing: T[]): T | undefined {
  const tokens = titleTokens(title);
  return existing.find((item) => {
    if (normalize(item.titulo) === normalize(title)) return true;
    const other = titleTokens(item.titulo);
    const shared = [...tokens].filter((word) => other.has(word)).length;
    return shared >= 4 && shared / new Set([...tokens, ...other]).size >= 0.7;
  });
}

const TOPIC_STOP = new Set([
  'para', 'voce', 'como', 'mais', 'agora', 'sobre', 'pode', 'esta', 'este', 'isso', 'hoje', 'muda', 'veja', 'tudo', 'usam',
  'usar', 'seus', 'suas', 'depois', 'antes', 'novo', 'nova', 'novos', 'novas', 'ganham', 'chega', 'leva', 'faz', 'cresce',
  'sem', 'com', 'que', 'uma', 'por', 'dos', 'das', 'nos', 'nas', 'segundos', 'trabalho', 'trabalhar', 'melhor', 'comprar',
  'nao', 'ate', 'sao', 'ser', 'tem', 'foi', 'vai', 'sua', 'seu', 'ele', 'ela', 'mas', 'uns', 'ano', 'dia', 'dias', 'mes',
  'lista', 'comentada', 'opcoes', 'custo',
]);
// Raiz de 4 letras: junta gratis/gratuita, clonada/clonar, negocios/negocio, ferramenta/ferramentas.
const topicStems = (value: string) => new Set(
  normalize(value).normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .split(/[^a-z0-9]+/).filter((word) => word.length >= 3 && !/^\d+$/.test(word) && !TOPIC_STOP.has(word)).map((word) => word.slice(0, 4))
);

/** Mais amplo que findSimilarTitle: pega o mesmo assunto contado com outras palavras (usa tema + tags). */
export function findSimilarTopic<T extends { titulo: string; tags?: string[] }>(
  title: string, existing: T[], extra = ''
): T | undefined {
  const tokens = topicStems(title);
  const extended = topicStems(`${title} ${extra}`);
  return existing.find((item) => {
    const own = topicStems(item.titulo);
    const withTags = topicStems(`${item.titulo} ${(item.tags ?? []).join(' ')}`);
    const sharedTitle = [...tokens].filter((word) => own.has(word)).length;
    const sharedWide = [...extended].filter((word) => withTags.has(word)).length;
    return (sharedTitle >= 3 && sharedTitle / Math.min(tokens.size, own.size) >= 0.4) ||
      (sharedTitle >= 2 && sharedTitle / Math.min(tokens.size, own.size) >= 0.66) ||
      (sharedTitle >= 2 && sharedWide >= 4) ||
      (sharedWide >= 5 && sharedWide / Math.min(extended.size, withTags.size) >= 0.4);
  });
}

export function editorialText(draft: Partial<PautaPayload>) {
  return {
    trilha: draft.trilha,
    titulo: draft.titulo,
    subtitulo: draft.subtitulo,
    resumo_curto: draft.resumo_curto,
    tldr: draft.tldr ?? [],
    conteudo: (draft.conteudo ?? []).map((section) => ({
      heading: section.heading ?? '',
      paragraphs: section.paragraphs,
      subsections: section.subsections ?? [],
      quote: section.quote ?? '',
      callout: section.callout ?? null,
      bullets: section.bullets ?? [],
    })),
    faqs: draft.faqs ?? [],
    source_urls: draft.source_urls ?? [],
  };
}

type DraftSection = { heading?: string; paragraphs?: string[] } & Record<string, unknown>;

// Guarantees the body opens with an unheaded section (the "abertura"). Models often
// start straight with an H2; instead of blocking the draft, move the first paragraph
// (or the short summary) above the first heading.
export function ensureOpening<T extends { conteudo: DraftSection[]; resumo_curto?: string; subtitulo?: string }>(draft: T): T {
  const sections = draft.conteudo ?? [];
  const first = sections[0];
  if (!first) return draft;
  const firstParagraphs = (first.paragraphs ?? []).filter((p) => p.trim());
  if (!first.heading?.trim() && firstParagraphs.length) return draft;
  if (!first.heading?.trim()) {
    // Unheaded but empty: fill it with the short summary.
    const fallback = draft.resumo_curto?.trim() || draft.subtitulo?.trim();
    if (!fallback) return draft;
    return { ...draft, conteudo: [{ ...first, paragraphs: [fallback] }, ...sections.slice(1)] };
  }
  if (firstParagraphs.length >= 2) {
    const [opening, ...rest] = firstParagraphs;
    return {
      ...draft,
      conteudo: [{ heading: '', paragraphs: [opening] }, { ...first, paragraphs: rest }, ...sections.slice(1)],
    };
  }
  const fallback = draft.resumo_curto?.trim() || draft.subtitulo?.trim();
  if (!fallback) return draft;
  return { ...draft, conteudo: [{ heading: '', paragraphs: [fallback] }, ...sections] };
}

export function reviewDraft(
  draft: Partial<PautaPayload>,
  sources: SourceEvidence[],
  review: v.InferOutput<typeof reviewSchema> | undefined,
  existing: { titulo: string }[],
) {
  const blockers: string[] = [];
  const text = editorialText(draft);
  const serialized = JSON.stringify(text);
  const evidence = (review?.evidencias ?? []).map((item) => {
    const source = sources[item.fonte - 1];
    const trecho = normalize(item.trecho);
    const confirmed = Boolean(source && trecho.length >= 20 && normalize(item.afirmacao).length >= 12 &&
      normalize(source.text).includes(trecho) && normalize(serialized).includes(normalize(item.afirmacao)));
    return { afirmacao: item.afirmacao, url: source?.url, trecho: item.trecho, confirmed };
  });
  if (!sources.length) blockers.push('Nenhuma fonte externa pôde ser lida. Revise as referências antes de agendar.');
  if (!text.conteudo[0]?.paragraphs.length || text.conteudo[0].heading) {
    blockers.push('A matéria precisa começar com uma abertura antes do primeiro intertítulo.');
  }
  if (!review) blockers.push('A revisão editorial automática não foi concluída.');
  else {
    const checks = {
      gancho: 'O título e a abertura precisam de um gancho específico.',
      entrega: 'A matéria precisa entregar a promessa feita no título.',
      originalidade: 'A matéria precisa acrescentar informação ou utilidade às fontes.',
      clareza: 'O texto precisa de uma sequência clara, sem repetição ou preenchimento.',
      precisao: 'Há uma afirmação relevante que precisa de conferência.',
    } as const;
    for (const key of Object.keys(checks) as (keyof typeof checks)[]) {
      if (review[key] !== 'ok') blockers.push(checks[key]);
    }
    if (!evidence.some((item) => item.confirmed) || evidence.some((item) => !item.confirmed)) {
      blockers.push('A ficha de revisão não conseguiu ligar todas as alegações listadas a trechos reais das fontes.');
    }
    const headline = normalize(draft.titulo ?? '');
    const headlineProofs = evidence.filter((item) => item.confirmed && headline.includes(normalize(item.afirmacao)));
    if (!headlineProofs.length) blockers.push('A promessa do título ficou sem um trecho de fonte verificável.');
    const numbers = headline.match(/\d+(?:[.,]\d+)?/g) ?? [];
    const supportedNumbers = new Set(headlineProofs.flatMap((item) => item.trecho.match(/\d+(?:[.,]\d+)?/g) ?? []));
    if (numbers.some((number) => !supportedNumbers.has(number))) {
      blockers.push('Pelo menos um número do título não aparece nos trechos usados para sustentá-lo.');
    }
  }
  const allowed = new Set(sources.map((source) => editorialHref(source.url)));
  const visibleBody = (draft.conteudo ?? []).flatMap((section) => [
    ...section.paragraphs, ...(section.subsections ?? []).flatMap((sub) => sub.paragraphs),
    ...(section.bullets ?? []), section.callout?.text ?? '',
  ]);
  const externalLinks = visibleBody.flatMap(editorialLinks)
    .filter((link) => !link.rawHref.startsWith('/'))
    .map((link) => editorialHref(link.rawHref));
  if (!externalLinks.length || externalLinks.some((url) => !url || !allowed.has(url))) {
    blockers.push('Cite no texto apenas links de fontes consultadas e inclua ao menos um junto à afirmação.');
  }
  const similar = findSimilarTitle(draft.titulo ?? '', existing);
  if (similar) blockers.push(`Já existe uma pauta com título parecido: ${similar.titulo}`);
  return { blockers, prioridades: review?.prioridades ?? [], evidence, sources: sources.map((source) => source.url) };
}
