/**
 * Pautas relacionadas por afinidade de assunto (tags em comum, mesma editoria, palavras do título),
 * para o leitor seguir no mesmo tema em vez de cair na pauta seguinte da ordem cronológica.
 * Sem custo nem infraestrutura: roda sobre a lista de pautas que a página já carrega.
 */
interface RelatablePauta {
  slug: string;
  titulo: string;
  trilha: string;
  tags: string[];
  dataISO: string;
}

const STOP = new Set([
  'que', 'com', 'sem', 'por', 'dos', 'das', 'nos', 'nas', 'uma', 'seu', 'sua', 'mas', 'nao', 'sao', 'ser', 'tem', 'vai', 'ate', 'era',
  'para', 'como', 'mais', 'agora', 'sobre', 'pode', 'esta', 'este', 'isso', 'hoje', 'muda', 'veja', 'tudo', 'voce',
  'depois', 'antes', 'quem', 'onde', 'quando', 'entre', 'ainda', 'seus', 'suas', 'qual', 'quais', 'porque', 'brasil',
]);

const stems = (text: string) => new Set(
  text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
    .split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !/^\d+$/.test(w) && !STOP.has(w)).map((w) => w.slice(0, 5))
);

// Raiz de 5 letras junta GOLPE/GOLPES/GOLPE DO PIX e SEGURANÇA/SEGURANCA.
const normTags = (tags: string[]) => new Set(
  tags.map((t) => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLowerCase().slice(0, 5)).filter(Boolean)
);

export function rankRelated<T extends RelatablePauta>(current: T, all: T[]): T[] {
  const ownTags = normTags(current.tags);
  const ownStems = stems(current.titulo);
  const now = Date.now();
  return all
    .filter((p) => p.slug !== current.slug)
    .map((p) => {
      const sharedTags = [...normTags(p.tags)].filter((t) => ownTags.has(t)).length;
      const sharedWords = [...stems(p.titulo)].filter((w) => ownStems.has(w)).length;
      const ageDays = Math.max(0, (now - Date.parse(p.dataISO)) / 86_400_000);
      const score = sharedTags * 3 + sharedWords * 1.5 + (p.trilha === current.trilha ? 2 : 0) + 1 / (1 + ageDays / 14);
      return { p, score };
    })
    .sort((a, b) => b.score - a.score)
    .map(({ p }) => p);
}
