import { extras } from './editorial-extras';
import * as v from 'valibot';
import { editorialHref, editorialLinks } from './editorial-links';
import type { PautaPayload } from './editorial-validator';
import { checkEditorialStyle } from './editorial-style';

const line = v.pipe(v.string(), v.trim(), v.minLength(1));
const lines = v.array(line);

export const draftSchema = v.object({
  ...extras,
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

const findingSchema = v.pipe(
  v.string(), v.trim(), v.toLowerCase(),
  v.transform((x): string => (x === 'ok' || x === 'sim' ? 'ok' : x)),
  v.picklist(['ok', 'revisar']),
);
// Modelos às vezes devolvem o ID da fonte como texto ("1" ou "fonte 1"): aceita os dois.
const sourceId = v.pipe(
  v.union([v.number(), v.pipe(v.string(), v.transform((x) => Number(x.match(/\d+/)?.[0])))]),
  v.integer(), v.minValue(1),
);
export const reviewSchema = v.object({
  gancho: findingSchema,
  entrega: findingSchema,
  originalidade: findingSchema,
  clareza: findingSchema,
  precisao: findingSchema,
  prioridades: v.array(line),
  evidencias: v.array(v.object({
    afirmacao: line,
    fonte: sourceId,
    trecho: line,
  })),
});

export interface SourceEvidence {
  url: string;
  text: string;
}

const normalize = (value: string) =>
  value.normalize('NFKC').toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ').trim();
// Para conferir trechos: ignora aspas tipográficas, travessões, pontuação e acentos (o modelo costuma "limpar" isso ao copiar).
const loose = (value: string) => normalize(value).normalize('NFD').replace(/\p{Diacritic}/gu, '')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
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
    veredito: draft.veredito ?? null,
    brasil: draft.brasil ?? null,
    acoes: draft.acoes ?? null,
    angulo: draft.angulo ?? null,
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

type DraftSection = {
  heading?: string;
  paragraphs?: string[];
  callout?: { label: string; text: string };
  bullets?: string[];
  subsections?: { heading: string; paragraphs: string[] }[];
};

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
      loose(source.text).includes(loose(item.trecho)) && loose(serialized).includes(loose(item.afirmacao)));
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
    // Tolera uma ou outra citação imprecisa (até 20%), desde que a maioria esteja ligada a trechos reais.
    const confirmedCount = evidence.filter((item) => item.confirmed).length;
    if (!confirmedCount || confirmedCount / evidence.length < 0.8) {
      blockers.push('A ficha de revisão não conseguiu ligar todas as alegações listadas a trechos reais das fontes.');
    }
    const headline = normalize(draft.titulo ?? '');
    const headlineProofs = evidence.filter((item) => item.confirmed && loose(headline).includes(loose(item.afirmacao)));
    if (!headlineProofs.length) blockers.push('A promessa do título ficou sem um trecho de fonte verificável.');
    // Compara números sem depender do formato (1.271 = 1,271; 57,8 = 57.8), em qualquer trecho de fonte confirmado.
    const digits = (text: string) => (text.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/[.,]/g, ''));
    const numbers = digits(headline);
    const supportedNumbers = new Set(evidence.filter((item) => item.confirmed).flatMap((item) => digits(item.trecho)));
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
  // Estilo (tiques de IA, título, parágrafos, abertura): correções entram na reescrita; casos graves bloqueiam.
  const style = checkEditorialStyle(draft);
  blockers.push(...style.blockers);
  return {
    blockers, prioridades: review?.prioridades ?? [], estilo: style.fixes, estiloReescrever: style.needsRewrite,
    evidence, sources: sources.map((source) => source.url),
  };
}

/**
 * Garante ao menos um link externo para uma fonte consultada junto a uma afirmação. Se o modelo não linkou,
 * transforma o nome do veículo (ex.: "CaveiraTech") em link quando ele aparece no texto; senão acrescenta
 * uma atribuição curta ao primeiro parágrafo do corpo.
 */
/**
 * Remove links externos que não apontam para uma fonte consultada (ex.: [TechCrunch](https://techcrunch.com) para a home),
 * mantendo o texto âncora. Em seguida ensureSourceLink garante ao menos um link válido.
 */
export function stripUnknownLinks<T extends { conteudo: DraftSection[] }>(draft: T, sources: SourceEvidence[]): T {
  if (!sources.length) return draft;
  const allowed = new Set(sources.map((source) => editorialHref(source.url)).filter(Boolean));
  const clean = (text: string) => text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, anchor: string, href: string) => {
    if (href.startsWith('/')) return match;
    return allowed.has(editorialHref(href)) ? match : anchor;
  });
  const sections = structuredClone(draft.conteudo ?? []) as DraftSection[];
  for (const section of sections) {
    if (section.paragraphs) section.paragraphs = section.paragraphs.map(clean);
    if (section.bullets) section.bullets = section.bullets.map(clean);
    if (section.callout) section.callout = { ...section.callout, text: clean(section.callout.text) };
    for (const subsection of section.subsections ?? []) {
      subsection.paragraphs = subsection.paragraphs.map(clean);
    }
  }
  return { ...draft, conteudo: sections };
}

export function ensureSourceLink<T extends { conteudo: DraftSection[] }>(draft: T, sources: SourceEvidence[]): T {
  if (!sources.length) return draft;
  const sections = draft.conteudo ?? [];
  const hasExternal = sections.some((section) => [
    ...(section.paragraphs ?? []),
    ...((section.subsections as { paragraphs: string[] }[] | undefined) ?? []).flatMap((sub) => sub.paragraphs),
  ].flatMap(editorialLinks).some((link) => !link.rawHref.startsWith('/') && editorialHref(link.rawHref)));
  if (hasExternal) return draft;
  const clone = structuredClone(sections) as DraftSection[];
  for (const source of sources) {
    const href = editorialHref(source.url);
    if (!href) continue;
    const host = new URL(href).hostname.replace(/^www\./, '');
    const brand = host.split('.')[0];
    if (brand.length < 4) continue;
    const pattern = new RegExp(`(?<![\\w\\[/])(${brand.replace(/[^a-z0-9]/gi, '[ -]?')})(?![\\w\\]])`, 'i');
    for (const section of clone) {
      const list = section.paragraphs ?? [];
      const index = list.findIndex((text) => pattern.test(text) && !text.includes('](') );
      if (index >= 0) {
        list[index] = list[index].replace(pattern, `[$1](${href})`);
        return { ...draft, conteudo: clone };
      }
    }
  }
  const href = editorialHref(sources[0].url)!;
  const host = new URL(href).hostname.replace(/^www\./, '');
  const target = clone.find((section) => section.heading?.trim() && (section.paragraphs ?? []).length) ?? clone.find((section) => (section.paragraphs ?? []).length);
  if (!target) return draft;
  target.paragraphs![0] = `${target.paragraphs![0].replace(/\s+$/, '')} (Fonte: [${host}](${href}).)`;
  return { ...draft, conteudo: clone };
}

/**
 * Como corrigir cada bloqueio da revisão. A reescrita recebia só a lista de pendências e repetia o erro;
 * com a instrução específica, a IA ataca o problema (ex.: corta a afirmação sem trecho na ficha).
 */
const FIX_GUIDE: [RegExp, string][] = [
  [/conferência|ligar todas as alegações/i,
    'PRECISÃO: releia cada afirmação factual (números, datas, nomes, cargos, valores, prazos). Se ela não estiver dita com essas palavras num trecho da ficha de fontes, corte a frase ou reescreva só o que a fonte diz, atribuindo ("segundo [Fonte](url)"). Na dúvida, corte. Não acrescente nenhum fato novo.'],
  [/número do título|promessa do título/i,
    'TÍTULO: use no título apenas números e fatos que aparecem literalmente num trecho da ficha. Se o número não está na ficha, troque por um que esteja ou tire o número do título.'],
  [/acrescentar informação|utilidade/i,
    'ORIGINALIDADE: além de relatar, acrescente o que nenhuma fonte diz sozinha: o que muda para o leitor brasileiro, quanto custa ou quanto tempo leva, o limite ou o risco, e um passo prático. Sem inventar dados.'],
  [/gancho/i,
    'GANCHO: o título e a primeira frase precisam trazer o fato mais concreto e novo (quem, o quê, número ou consequência), não um contexto genérico.'],
  [/promessa feita no título/i,
    'ENTREGA: responda logo no começo exatamente o que o título promete; se não der para cumprir com as fontes, ajuste o título.'],
  [/sequência clara|repetição/i,
    'CLAREZA: corte frases que repetem ideia já dita e parágrafos de preenchimento; cada intertítulo traz uma informação nova.'],
  [/expressões típicas/i,
    'ESTILO: troque expressões genéricas de texto automático ("cenário", "vale destacar", "em um mundo cada vez mais") por frases diretas e concretas.'],
  [/links de fontes consultadas/i,
    'LINKS: cite só links da ficha de fontes, no formato [Nome da Fonte](url), junto da afirmação que ele sustenta.'],
];

export function fixInstructions(blockers: string[]): string {
  const lines = FIX_GUIDE.filter(([pattern]) => blockers.some((b) => pattern.test(b))).map(([, how]) => `- ${how}`);
  return lines.length ? `COMO CORRIGIR:\n${lines.join('\n')}` : '';
}
