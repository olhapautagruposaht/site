/**
 * Páginas de tema (/tema/[slug]): reúnem as pautas de um assunto para mostrar ao Google, e ao Discover, que o
 * OlhaPauta cobre o tema com profundidade. As tags das pautas são livres e esparsas, então cada tema tem uma regra
 * sobre título + tags (sem acento, minúsculas). Um tema só é indexado com MIN_INDEX pautas ou mais.
 */
export interface Tema {
  slug: string;
  nome: string;
  descricao: string;
  match: RegExp;
}

export const MIN_INDEX = 3;

export const TEMAS: Tema[] = [
  {
    slug: 'chatgpt',
    nome: 'ChatGPT e OpenAI',
    descricao: 'Novidades do ChatGPT e da OpenAI: recursos, planos, preços e o que muda para quem usa no Brasil.',
    match: /\b(chatgpt|openai|gpt-?\d|sora|sam altman)\b/,
  },
  {
    slug: 'gemini',
    nome: 'Gemini e IA do Google',
    descricao: 'Gemini, NotebookLM, agentes na Busca e tudo o que o Google lança em inteligência artificial.',
    match: /\b(gemini|notebooklm|deepmind|ia do google|google (poe|lanca|leva|libera) agentes?)\b/,
  },
  {
    slug: 'claude',
    nome: 'Claude e Anthropic',
    descricao: 'O Claude e a Anthropic: modelos, recursos e como a IA da Anthropic disputa espaço com ChatGPT e Gemini.',
    match: /\b(claude|anthropic)\b/,
  },
  {
    slug: 'golpes-com-ia',
    nome: 'Golpes com IA',
    descricao: 'Deepfakes, voz clonada, sites falsos e golpes do Pix: como os criminosos usam IA e como se proteger.',
    match: /\b(golpes?|fraudes?|deepfakes?|voz clonada|phishing|cibercrime|estelionato|site falso|clonad[ao]s?)\b/,
  },
  {
    slug: 'ferramentas-de-ia-gratis',
    nome: 'Ferramentas de IA grátis',
    descricao: 'IAs gratuitas que resolvem tarefas de verdade, até onde vai o plano grátis e quando vale pagar.',
    match: /\b(gratis|gratuit[ao]s?|plano gratis|ferramentas gratis)\b/,
  },
  {
    slug: 'agentes-de-ia',
    nome: 'Agentes de IA',
    descricao: 'Agentes de IA que executam tarefas sozinhos: o que já fazem, onde erram e como usar com segurança.',
    match: /\b(agentes? de ia|agentes?|agentic|automacao|n8n)\b/,
  },
  {
    slug: 'iphone-e-apple',
    nome: 'iPhone e IA da Apple',
    descricao: 'Siri, Apple Intelligence e as mudanças de IA no iPhone, com o que chega ao Brasil e em quais aparelhos.',
    match: /\b(iphone|apple|siri|ios)\b/,
  },
  {
    slug: 'regulacao-de-ia',
    nome: 'Regulação e direitos na IA',
    descricao: 'Leis, ANPD, Justiça e direitos: como o Brasil regula a inteligência artificial e o uso de dados.',
    match: /\b(anpd|lgpd|lei|regulac\w*|justica|stf|tribunal|processa|direito autoral|biometria|reconhecimento facial)\b/,
  },
  {
    slug: 'ia-no-trabalho',
    nome: 'IA no trabalho',
    descricao: 'Como a inteligência artificial muda empregos, carreiras e a rotina de quem trabalha no Brasil.',
    match: /\b(trabalho|emprego\w*|carreira|assessor\w*|servidor\w*|profiss\w*)\b/,
  },
  {
    slug: 'modelos-chineses',
    nome: 'IA chinesa',
    descricao: 'DeepSeek, Qwen e os modelos de IA da China: desempenho, preço e os riscos de segurança.',
    match: /\b(chin\w*|deepseek|qwen|kimi|alibaba)\b/,
  },
];

const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

export function temasDaPauta(p: { titulo: string; tags: string[] }): Tema[] {
  const text = fold(`${p.titulo} ${p.tags.join(' ')}`);
  return TEMAS.filter((t) => t.match.test(text));
}

export const temaBySlug = (slug: string | undefined) => TEMAS.find((t) => t.slug === slug);
