import type { PautaSection } from '../data/pautas';
import { PAUTA_REDIRECTS } from '../data/redirects';
import { editorialLinks } from './editorial-links';

/**
 * Linkagem interna automática do OlhaPauta.
 *
 * Roda no servidor sempre que uma pauta é gerada ou publicada:
 *  1. remove links internos que apontam para pautas inexistentes (mantém só o texto);
 *  2. se a pauta tiver menos de MIN_LINKS links internos válidos, cria links dentro de parágrafos
 *     onde o texto já menciona o tema de outra pauta (tags e termos do título);
 *  3. se ainda faltar, acrescenta uma linha "Leia também" ao final de uma seção do meio.
 * Nunca mexe na abertura, em títulos, listas, citações nem em trechos que já são link.
 */

export const MIN_LINKS = 2;
export const MAX_LINKS = 3;

export interface LinkCandidate {
  titulo: string;
  slug: string;
  trilha: string;
  tags?: string[];
}

export interface AutoLinkResult {
  conteudo: PautaSection[];
  added: { slug: string; mode: 'inline' | 'leia-tambem' }[];
  removed: string[];
}

const STOPWORDS = new Set([
  'a', 'o', 'as', 'os', 'um', 'uma', 'de', 'do', 'da', 'dos', 'das', 'em', 'no', 'na', 'nos', 'nas', 'por', 'para', 'com',
  'sem', 'e', 'ou', 'que', 'se', 'ao', 'aos', 'agora', 'como', 'mas', 'seu', 'sua', 'ja', 'mais', 'vai', 'faz', 'ser',
  'tem', 'ter', 'pode', 'esta', 'este', 'isso', 'muda', 'veja', 'hoje', 'passo', 'ate', 'sobre', 'entre', 'quando',
]);

/** Minúsculas e sem acento, preservando o comprimento da string (permite mapear posições). */
const fold = (text: string) =>
  Array.from(text, (ch) => (ch.normalize('NFD')[0] ?? ch).toLowerCase()).join('');

const isWordChar = (ch: string | undefined) => !!ch && /[a-z0-9]/.test(ch);

/** Tags amplas demais: servem para ranquear afinidade, mas nunca como texto âncora. */
const GENERIC = new Set([
  'ia', 'ferramentas', 'produtividade', 'negocios', 'seguranca', 'guias', 'tecnologia', 'empresas', 'busca', 'guia pratico',
  'noticias', 'brasil', 'internet', 'digital', 'golpe', 'golpes', 'trabalho', 'celular', 'app', 'apps',
]);

function termsFor(candidate: LinkCandidate): { term: string; weight: number }[] {
  const out = new Map<string, number>();
  for (const tag of candidate.tags ?? []) {
    const t = fold(tag).trim();
    if (t.length < 6 || GENERIC.has(t)) continue;
    // Termo de uma palavra só vira âncora se a própria pauta de destino o cita no título.
    if (!t.includes(' ') && !fold(candidate.titulo).includes(t)) continue;
    out.set(t, Math.max(out.get(t) ?? 0, 3));
  }
  const words = fold(candidate.titulo).split(/[^a-z0-9%]+/).filter(Boolean);
  const significant = (w: string) => w.length >= 4 && !STOPWORDS.has(w);
  for (let n = 3; n >= 2; n--) {
    for (let i = 0; i + n <= words.length; i++) {
      const slice = words.slice(i, i + n);
      if (!significant(slice[0]) || !significant(slice[n - 1])) continue;
      const phrase = slice.join(' ');
      if (phrase.length >= 9) out.set(phrase, Math.max(out.get(phrase) ?? 0, n));
    }
  }
  return [...out].map(([term, weight]) => ({ term, weight }));
}

const internalSlug = (rawHref: string) => /^\/pauta\/([a-z0-9-]+)$/.exec(rawHref)?.[1];

type Slot = { section: number; sub?: number; index: number };

function paragraphRefs(conteudo: PautaSection[]): { slot: Slot; text: string }[] {
  const refs: { slot: Slot; text: string }[] = [];
  conteudo.forEach((section, s) => {
    section.paragraphs.forEach((text, index) => refs.push({ slot: { section: s, index }, text }));
    section.subsections?.forEach((sub, b) =>
      sub.paragraphs.forEach((text, index) => refs.push({ slot: { section: s, sub: b, index }, text })));
  });
  return refs;
}

function setParagraph(conteudo: PautaSection[], slot: Slot, text: string) {
  const target = slot.sub === undefined
    ? conteudo[slot.section].paragraphs
    : conteudo[slot.section].subsections![slot.sub].paragraphs;
  target[slot.index] = text;
}

const cleanLabel = (title: string) => title.replace(/[\[\]\n]/g, ' ').replace(/\s+/g, ' ').trim();

export function autoLinkInternal(
  input: PautaSection[],
  ctx: { slug?: string; titulo: string; trilha: string; tags?: string[]; candidates: LinkCandidate[] }
): AutoLinkResult {
  const conteudo: PautaSection[] = JSON.parse(JSON.stringify(input ?? []));
  const added: AutoLinkResult['added'] = [];
  const removed: string[] = [];
  const known = new Set([...ctx.candidates.map((c) => c.slug), ...Object.keys(PAUTA_REDIRECTS)]);

  // 1. Remove links internos quebrados (slug que não existe mais)
  for (const ref of paragraphRefs(conteudo)) {
    let text = ref.text;
    const broken = editorialLinks(text).filter((l) => {
      const slug = internalSlug(l.rawHref);
      return slug !== undefined && !known.has(slug);
    });
    for (const link of broken.reverse()) {
      text = text.slice(0, link.start) + link.label + text.slice(link.end);
      removed.push(internalSlug(link.rawHref)!);
    }
    if (broken.length) setParagraph(conteudo, ref.slot, text);
  }

  const linked = new Set<string>();
  for (const ref of paragraphRefs(conteudo)) {
    for (const l of editorialLinks(ref.text)) {
      const slug = internalSlug(l.rawHref);
      if (slug) linked.add(slug);
    }
  }
  if (ctx.slug) linked.add(ctx.slug);

  if (linked.size - (ctx.slug ? 1 : 0) >= MIN_LINKS) return { conteudo, added, removed };

  // 2. Ranking de candidatas: afinidade de tema com esta pauta
  const own = new Set((ctx.tags ?? []).map((t) => fold(t).trim()));
  const ownTitle = new Set(fold(ctx.titulo).split(/[^a-z0-9%]+/).filter((w) => w.length >= 4 && !STOPWORDS.has(w)));
  const pool = ctx.candidates
    .filter((c) => c.slug !== ctx.slug && !linked.has(c.slug))
    .map((c, order) => {
      const tags = (c.tags ?? []).map((t) => fold(t).trim());
      const tagHits = tags.filter((t) => own.has(t)).length;
      const wordHits = fold(c.titulo).split(/[^a-z0-9%]+/).filter((w) => ownTitle.has(w)).length;
      return { c, tagHits, wordHits, score: tagHits * 3 + wordHits + (c.trilha === ctx.trilha ? 2 : 0) - order * 0.01 };
    })
    // Só pautas com afinidade real de assunto (tag em comum ou 2 palavras do título); mesma editoria sozinha não basta.
    .filter(({ tagHits, wordHits }) => tagHits > 0 || wordHits >= 2)
    .sort((a, b) => b.score - a.score);

  const wanted = () => Math.min(MAX_LINKS, MIN_LINKS) - (linked.size - (ctx.slug ? 1 : 0));

  // 3. Link inline onde o texto já fala do tema da outra pauta
  const used = new Set<string>(); // um link por parágrafo
  for (const { c } of pool) {
    if (wanted() <= 0) break;
    const terms = termsFor(c).sort((a, b) => b.term.length - a.term.length);
    let done = false;
    for (const ref of paragraphRefs(conteudo)) {
      const key = `${ref.slot.section}.${ref.slot.sub ?? '-'}.${ref.slot.index}`;
      if (done) break;
      if (used.has(key) || (ref.slot.section === 0 && ref.slot.index === 0 && ref.slot.sub === undefined)) continue;
      const folded = fold(ref.text);
      const protectedRanges = editorialLinks(ref.text).map((l) => [l.start, l.end] as const);
      const urlRanges = [...ref.text.matchAll(/https?:\/\/\S+/g)].map((m) => [m.index!, m.index! + m[0].length] as const);
      const blocked = [...protectedRanges, ...urlRanges];
      for (const { term } of terms) {
        let from = 0;
        for (let at = folded.indexOf(term, from); at !== -1; at = folded.indexOf(term, from)) {
          from = at + 1;
          const end = at + term.length;
          if (isWordChar(folded[at - 1]) || isWordChar(folded[end])) continue;
          if (blocked.some(([s, e]) => at < e && end > s)) continue;
          const anchor = ref.text.slice(at, end);
          if (/[\[\]()]/.test(anchor)) continue;
          setParagraph(conteudo, ref.slot, `${ref.text.slice(0, at)}[${anchor}](/pauta/${c.slug})${ref.text.slice(end)}`);
          used.add(key);
          linked.add(c.slug);
          added.push({ slug: c.slug, mode: 'inline' });
          done = true;
          break;
        }
        if (done) break;
      }
    }
  }

  // 4. Garantia: "Leia também" ao final de uma seção do meio
  if (wanted() > 0 && conteudo.length > 1) {
    const remaining = pool.filter(({ c }) => !linked.has(c.slug)).slice(0, wanted());
    if (remaining.length) {
      const target = conteudo[Math.min(conteudo.length - 2, Math.max(1, Math.floor(conteudo.length / 2)))];
      for (const { c } of remaining) {
        target.paragraphs.push(`Leia também: [${cleanLabel(c.titulo)}](/pauta/${c.slug}).`);
        linked.add(c.slug);
        added.push({ slug: c.slug, mode: 'leia-tambem' });
      }
    }
  }

  return { conteudo, added, removed };
}
