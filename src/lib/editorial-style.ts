/**
 * Checagem determinística de estilo (pt-BR): o que denuncia texto de IA e o que derruba a leitura no celular.
 *
 * Fontes da lista: auditoria das 25 primeiras pautas do OlhaPauta (09/12/2026), padrões de estrutura do
 * vale-ai-tells e do ai-slop-detector (MIT) adaptados ao português, e vícios relatados por leitores brasileiros.
 * Em português não existe lista validada: ajuste os termos olhando as pautas publicadas, não blogs de "palavras de IA".
 *
 * - fixes: pedidos de correção que entram na reescrita automática.
 * - blockers: casos graves que impedem o agendamento automático (a pauta vira rascunho para revisão).
 */
import type { PautaPayload } from './editorial-validator';

interface TicRule {
  label: string;
  pattern: RegExp;
}

// \b não funciona com acentos em JS; (?<![\p{L}]) e (?![\p{L}]) fazem o papel de borda de palavra.
const w = (body: string) => new RegExp(`(?<![\\p{L}])(?:${body})(?![\\p{L}])`, 'giu');

export const AI_TICS: TicRule[] = [
  { label: '"vale checar/lembrar/conferir/destacar"', pattern: w('vale (?:a pena )?(?:checar|lembrar|conferir|destacar|ressaltar|notar|observar|dizer|mencionar|acompanhar)') },
  { label: '"na prática"', pattern: w('na prática') },
  { label: '"procurada, a empresa" (apuração não documentada)', pattern: w('(?:procurad[ao]s?|a reportagem não localizou)') },
  { label: '"reacende o debate"', pattern: w('reacend(?:e|eu|em)(?: a| o)? (?:debate|discussão|pressão)') },
  { label: '"especialistas apontam"', pattern: w('especialistas (?:apontam|avaliam|alertam|dizem)') },
  { label: '"divisor de águas" / "marco"', pattern: w('(?:divisor de águas|um marco)') },
  { label: '"ecossistema"', pattern: w('ecossistemas?') },
  { label: '"o recado"', pattern: w('o recado') },
  { label: '"reforça"', pattern: w('reforça(?:m)?') },
  { label: '"acende o alerta"', pattern: w('acende(?:m)? (?:um |o )?(?:sinal de )?alerta') },
  { label: '"não é só X, é Y"', pattern: w('não (?:é|se trata) (?:só|apenas|somente) [^.;:]{1,60}, (?:é|mas)') },
  { label: '"mais do que um X"', pattern: w('(?:é )?mais do que (?:um|uma|apenas|só)') },
  { label: '"cada vez mais"', pattern: w('cada vez mais') },
  { label: '"no fim das contas"', pattern: w('no fim das contas|no final das contas|ao fim e ao cabo') },
  { label: '"em resumo/em suma"', pattern: w('em resumo|em suma|resumindo') },
  { label: '"é importante destacar"', pattern: w('é (?:importante|fundamental|essencial|crucial) (?:destacar|ressaltar|lembrar|notar|observar|entender)') },
  { label: '"divisor de águas/revolucionário"', pattern: w('divisor de águas|revolucionári[oa]s?|virada de chave|game changer') },
  { label: '"especialistas apontam" sem nome', pattern: w('especialistas (?:apontam|alertam|dizem|afirmam|explicam)') },
  { label: '"estudos indicam" sem fonte', pattern: w('estudos (?:indicam|mostram|apontam|sugerem)') },
  { label: '"um marco"', pattern: w('um marco (?:importante|histórico|para o setor)') },
  { label: '"olhando adiante"', pattern: w('olhando (?:para frente|adiante|para o futuro)') },
  { label: '"acrescenta outra camada"', pattern: w('(?:acrescenta|adiciona) (?:uma )?(?:nova |outra )?camada') },
  { label: '"absolutamente/incrivelmente"', pattern: w('absolutamente|incrivelmente|extremamente') },
  { label: '"jornada"', pattern: w('jornadas?') },
  { label: '"panorama/cenário atual"', pattern: w('panorama|(?:no )?cenário atual|atual cenário') },
  { label: '"desafios e oportunidades"', pattern: w('desafios e oportunidades') },
  { label: '"fica a pergunta"', pattern: w('fica a pergunta|a pergunta que fica|resta saber') },
  { label: '"não por acaso"', pattern: w('não por acaso') },
  { label: '"o ponto é/a questão é"', pattern: w('o ponto é|a questão é|o xis da questão') },
  { label: '"robusto"', pattern: w('robust[oa]s?') },
  { label: '"de olho"', pattern: w('(?:fique )?de olho') },
  { label: '"isso importa"', pattern: w('isso importa') },
];

export const TITLE_FORMULAS = /(?<![\p{L}])(o que muda|entenda|saiba (?:como|mais|tudo)|tudo (?:o que|sobre)|veja (?:como|o que)|o que você precisa saber|confira)(?![\p{L}])/iu;
const READER_OPENING = /^\s*(se você|quem\s)/iu;

const words = (text: string) => text.replace(/\]\([^)]+\)/g, ']').split(/\s+/).filter(Boolean).length;

function bodyParagraphs(draft: Partial<PautaPayload>): string[] {
  return (draft.conteudo ?? []).flatMap((section) => [
    ...(section.paragraphs ?? []),
    ...(section.subsections ?? []).flatMap((sub) => sub.paragraphs ?? []),
  ]).filter((p) => p.trim());
}

export interface StyleReport {
  fixes: string[];
  blockers: string[];
  tics: { label: string; count: number }[];
  ticCount: number;
  /** Vale gastar uma reescrita automática (não dispara só por ajuste fino de ritmo). */
  needsRewrite: boolean;
}

export function checkEditorialStyle(draft: Partial<PautaPayload>): StyleReport {
  const fixes: string[] = [];
  const blockers: string[] = [];
  let serious = false;

  const paragraphs = bodyParagraphs(draft);
  const text = [
    draft.titulo, draft.subtitulo, draft.resumo_curto, ...(draft.tldr ?? []),
    ...(draft.conteudo ?? []).flatMap((s) => [s.heading, s.quote, s.callout?.text, ...(s.bullets ?? [])]),
    ...paragraphs,
    ...(draft.faqs ?? []).flatMap((f) => [f.pergunta, f.resposta]),
  ].filter(Boolean).join('\n');

  // 1. Tiques de IA
  const tics = AI_TICS.map((rule) => ({ label: rule.label, count: (text.match(rule.pattern) ?? []).length }))
    .filter((t) => t.count > 0)
    .sort((a, b) => b.count - a.count);
  const ticCount = tics.reduce((sum, t) => sum + t.count, 0);
  if (ticCount) {
    fixes.push(`Reescreva sem estas expressões de texto automático, dizendo a coisa concreta no lugar: ${tics.map((t) => `${t.label} (${t.count}x)`).join(', ')}.`);
  }
  if (ticCount >= 2) serious = true;
  if (ticCount >= 6) blockers.push(`O texto tem ${ticCount} expressões típicas de texto gerado por IA.`);

  // 2. Título: curto o bastante para o Discover e sem fórmula
  const title = (draft.titulo ?? '').trim();
  // Manchete direta de 55 a 90 caracteres, uma ideia só. Os títulos de 120+ caracteres com "X mostra, mas Y aponta"
  // ficavam cortados na busca e não renderam clique (dez/2026: 0 cliques no Google em 28 dias).
  const twoFacts = titleJoinsTwoFacts(title);
  if (title.length < 45 || title.length > 95 || twoFacts || TITLE_FORMULAS.test(title) || /[.]\s*$/.test(title)) serious = true;
  if (title.length < 45) fixes.push(`Título curto demais (${title.length} caracteres): escreva uma frase de 55 a 90 caracteres com quem fez, o quê e um dado concreto ou a consequência.`);
  if (title.length > 95) fixes.push(`Encurte o título para 55 a 90 caracteres (hoje tem ${title.length}): fique com o fato mais importante e leve o resto para o subtítulo.`);
  if (twoFacts) fixes.push('O título junta dois fatos ou números ("X mostra..., mas Y aponta..."): fique com um só e leve o contraste para o subtítulo.');
  if (title.length > 120) blockers.push(`Título com ${title.length} caracteres: longo demais, fica cortado no Google.`);
  const formula = title.match(TITLE_FORMULAS);
  if (formula) fixes.push(`Tire do título a fórmula "${formula[1]}" e diga diretamente o fato ou a consequência.`);
  if (/[.]\s*$/.test(title)) fixes.push('Título não termina com ponto final.');
  if ((title.match(/:/g) ?? []).length > 1) fixes.push('Use no máximo um dois-pontos no título.');

  // 3. Parágrafos: celular primeiro
  const lengths = paragraphs.map(words);
  const long = lengths.filter((n) => n > 80).length;
  if (long) serious = true;
  if (long) fixes.push(`Divida ${long} parágrafo(s) com mais de 80 palavras. No celular, cada parágrafo deve ter de 1 a 3 frases.`);
  if (lengths.some((n) => n > 120)) blockers.push('Há parágrafo com mais de 120 palavras, um bloco de texto que derruba a leitura no celular.');

  // 4. Ritmo: parágrafos todos do mesmo tamanho são marca de texto automático
  if (lengths.length >= 6) {
    const mean = lengths.reduce((a, b) => a + b, 0) / lengths.length;
    const sd = Math.sqrt(lengths.reduce((a, b) => a + (b - mean) ** 2, 0) / lengths.length);
    if (mean > 0 && sd / mean < 0.25) fixes.push('Varie o ritmo: alterne parágrafos curtos (uma frase) com outros mais desenvolvidos.');
  }

  // 5. Abertura: o padrão "Se você..." / "Quem..." já virou assinatura do site
  const opening = paragraphs[0] ?? '';
  if (READER_OPENING.test(opening)) {
    serious = true;
    fixes.push('Não abra com "Se você" nem com "Quem". Comece pelo fato, por um dado, por uma cena verificável ou por uma citação.');
  }

  return { fixes, blockers, tics, ticCount, needsRewrite: serious || blockers.length > 0 };
}

/**
 * Problemas objetivos de um título candidato (usado na etapa que gera e escolhe entre 5 títulos).
 * `bodyText` é o texto da matéria: números do título precisam aparecer nele, para o título não prometer o que o texto não sustenta.
 */
/** "X mostra 47%, mas Y aponta 19 milhões": dois fatos no mesmo título, ou números demais. */
export function titleJoinsTwoFacts(title: string): boolean {
  const numbers = (title.match(/\d+(?:[.,]\d+)*/g) ?? []).length;
  return numbers >= 3 || (/(?<![\p{L}])mas(?![\p{L}])/iu.test(title) && numbers >= 2);
}

export function titleProblems(title: string, bodyText: string): string[] {
  const problems: string[] = [];
  const t = title.trim();
  if (t.length < 50) problems.push('curto demais');
  if (t.length > 95) problems.push('longo demais');
  if (titleJoinsTwoFacts(t)) problems.push('junta dois fatos');
  if (TITLE_FORMULAS.test(t)) problems.push('usa fórmula');
  if (/[.]\s*$/.test(t)) problems.push('termina com ponto');
  if ((t.match(/:/g) ?? []).length > 1) problems.push('mais de um dois-pontos');
  if (AI_TICS.some((rule) => new RegExp(rule.pattern.source, 'iu').test(t))) problems.push('tique de texto automático');
  const body = bodyText.replace(/\s+/g, ' ');
  const numbers = t.match(/\d+(?:[.,]\d+)*/g) ?? [];
  if (numbers.some((n) => !body.includes(n))) problems.push('número que não está no texto');
  return problems;
}

/** Rótulos dos tiques encontrados num trecho (sem estado entre chamadas). */
export function ticsIn(text: string): string[] {
  return AI_TICS.filter((rule) => new RegExp(rule.pattern.source, 'iu').test(text)).map((rule) => rule.label);
}
