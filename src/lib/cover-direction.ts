/**
 * Direção de arte das capas do OlhaPauta (Google Discover).
 *
 * O card do Discover é decidido em meio segundo. Funciona melhor:
 *  - uma pessoa (rosto ou mãos) reagindo a algo concreto, de preferência com celular ou notebook;
 *  - cena do cotidiano brasileiro (casa, rua, escritório, transporte), luz natural;
 *  - um único ponto focal no centro, legível em miniatura no celular;
 *  - emoção coerente com a pauta (preocupação em golpe, foco em guia, surpresa em lançamento).
 * Evitar: data center, servidor, cérebro digital, robô genérico, código flutuando, texto, logos, marca d'água,
 * pessoas reais identificáveis (celebridades, executivos) e telas falsas de produtos reais.
 */

type Trilha = 'ia' | 'tecnologia' | 'seguranca' | 'negocios' | 'guias' | string;

const SCENES: Record<string, string> = {
  seguranca:
    'a Brazilian adult holding a smartphone close to the face, worried and suspicious expression, a phone call or message on the blurred screen, at home in a kitchen or living room at night, warm lamp light',
  ia:
    'a Brazilian person in their 30s using a laptop or smartphone with a curious, engaged expression, the screen softly lit and out of focus, modern home office with natural window light',
  tecnologia:
    'a hand holding a modern smartphone in the foreground with a person reacting in the background, urban Brazilian street or café, natural daylight, shallow depth of field',
  negocios:
    'a small business owner in Brazil (shop, bakery or office counter) using a laptop or phone to organize work, confident expression, natural light, real workplace details',
  guias:
    'over-the-shoulder view of a person following steps on a laptop or phone at a desk, hands visible, notebook and coffee nearby, bright natural light, clear and calm composition',
};

const KEYWORD_SCENES: [RegExp, string][] = [
  [/golpe|pix|fraude|clonad|deepfake|falso|phishing|vazamento|hacker|senha/i, SCENES.seguranca],
  [/whatsapp|celular|smartphone|iphone|android|samsung|app/i, SCENES.tecnologia],
  [/empresa|negocio|negócio|vendas|empreend|sebrae|trabalho|emprego|salario|salário/i, SCENES.negocios],
  [/como |passo a passo|tutorial|guia|gratis|grátis|comparativo/i, SCENES.guias],
];

export function coverScene(titulo: string, trilha: Trilha): string {
  for (const [re, scene] of KEYWORD_SCENES) if (re.test(titulo)) return scene;
  return SCENES[trilha] ?? SCENES.ia;
}

/** Prompt de imagem para os provedores de IA. */
export function coverPrompt(titulo: string, trilha: Trilha, custom?: string): string {
  const subject = custom?.trim() || coverScene(titulo, trilha);
  return [
    `Editorial photograph for a Brazilian news story titled "${titulo}".`,
    `Scene: ${subject}.`,
    'Real photographic style, 35mm lens, natural light, authentic skin tones, candid moment, shallow depth of field.',
    'One clear focal point in the center third so it stays readable as a small mobile thumbnail; keep the subject inside a 16:9 center crop.',
    'Strong emotion that matches the story, no posing for the camera.',
    'No text, no captions, no logos, no brand names, no watermarks, no UI screenshots of real products.',
    'Do not depict real, identifiable people or celebrities. Avoid data centers, server racks, glowing brains, generic robots and floating code.',
  ].join(' ');
}

/** Orientação em português para o redator/IA escrever o imagem_alt e escolher a foto. */
export const COVER_BRIEF_PT =
  'Capa 16:9 (mínimo 1200px) com uma pessoa (rosto ou mãos) em cena concreta do cotidiano brasileiro, de preferência com celular ou notebook, emoção coerente com a pauta e um único ponto focal central legível em miniatura. Nada de data center, servidor, cérebro digital, robô genérico, texto, logo ou pessoa real identificável.';

/** Termos de busca (inglês) para bancos de imagem gratuitos, priorizando pessoas em cena. */
export function stockQueries(titulo: string, trilha: Trilha): string[] {
  const t = titulo.toLowerCase();
  if (/golpe|pix|fraude|clonad|deepfake|falso|phishing|ligaç|ligac/.test(t))
    return ['worried woman phone call', 'person suspicious smartphone message', 'senior man phone call worried'];
  if (/vazamento|hacker|senha|privacidade|dados/.test(t))
    return ['person worried laptop at night', 'woman checking phone privacy', 'hands smartphone password'];
  if (/whatsapp|mensage/.test(t)) return ['hands typing smartphone message', 'woman reading phone message', 'person texting phone'];
  if (/iphone|android|samsung|celular|smartphone/.test(t))
    return ['hand holding smartphone street', 'young man using smartphone', 'woman smiling at phone'];
  if (/empresa|negocio|negócio|empreend|loja|vendas|sebrae/.test(t))
    return ['small business owner laptop', 'shop owner using tablet', 'entrepreneur working laptop cafe'];
  if (/trabalho|emprego|carreira|produtiv/.test(t))
    return ['person working laptop home office', 'woman focused laptop', 'team meeting laptop'];
  if (/como |passo a passo|tutorial|guia|gratis|grátis/.test(t))
    return ['person following tutorial laptop', 'hands laptop notebook desk', 'student studying laptop'];
  const byTrilha: Record<string, string[]> = {
    ia: ['person using laptop curious', 'woman talking to phone assistant', 'man using smartphone app'],
    tecnologia: ['hand holding smartphone', 'person using new phone', 'young woman technology phone'],
    seguranca: ['worried person smartphone', 'woman phone call concerned', 'man laptop security'],
    negocios: ['small business owner laptop', 'office worker laptop', 'entrepreneur phone'],
    guias: ['person laptop desk tutorial', 'hands typing laptop', 'student laptop'],
  };
  return byTrilha[trilha] ?? byTrilha.ia;
}

/** Pontua resultados de banco de imagem: pessoas e mãos sobem, data center e ilustração descem. */
export function stockScore(text: string): number {
  const t = text.toLowerCase();
  let score = 0;
  if (/\b(woman|man|person|people|girl|boy|senior|adult|hand|hands|face|businesswoman|businessman|student|mulher|homem|pessoa)\b/.test(t)) score += 3;
  if (/\b(phone|smartphone|mobile|laptop|tablet|celular)\b/.test(t)) score += 2;
  if (/\b(data center|server|rack|brain|robot|illustration|vector|3d|render|abstract|code|binary)\b/.test(t)) score -= 4;
  return score;
}
