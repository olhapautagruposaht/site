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

/** Crédito das capas da geração atual (diretor de arte + modelo fotorrealista). Capas com outro crédito são antigas. */
export const AI_COVER_CREDIT = 'Imagem gerada por IA · OlhaPauta';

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

/** Prompt de imagem para os provedores de IA. `custom` é a cena escrita pelo diretor de arte (artDirectCover). */
export function coverPrompt(titulo: string, trilha: Trilha, custom?: string): string {
  const subject = custom?.trim() || coverScene(titulo, trilha);
  return [
    `Award-winning editorial news photograph, Brazil. Scene: ${subject}.`,
    'Shot on a full-frame camera with a 35mm or 50mm lens, available light, true-to-life color with one vivid accent color, rich contrast, crisp focus on the subject, soft natural background blur.',
    'Candid documentary moment, genuine emotion, no posing, no stock-photo smile. Brazilian people and places with real everyday details.',
    'Composition: one bold focal point in the center third, readable as a small phone thumbnail; subject fills at least a third of the frame; safe for a 16:9 center crop.',
    'Absolutely no text, letters, numbers, captions, signs, logos, brand names, watermarks or readable screen interfaces; screens show only soft abstract light.',
    'No real or famous people. No robots, androids, cyborg faces, glowing brains, circuit patterns, data centers, server racks, holograms or floating code.',
  ].join(' ');
}

/** Instrução para o diretor de arte (LLM) escrever a cena específica de cada pauta. */
export const ART_DIRECTOR_BRIEF = `Você é o diretor de fotografia do OlhaPauta, publicação brasileira sobre inteligência artificial. Escreva a cena da foto de capa desta pauta para o Google Discover, onde a imagem decide o clique em meio segundo.
Regras:
- A foto conta ESTA história, não o tema geral: mostre a consequência humana concreta (quem é afetado, fazendo o quê, onde), com um objeto ou ambiente específico da pauta (ex.: boleto, maquininha, sala de aula, balcão de loja, carro de aplicativo, hospital, escritório de contabilidade, estúdio de design).
- Uma pessoa comum brasileira, não identificável, com idade, gênero e etnia coerentes com a história e variados entre as pautas.
- Escolha UM enquadramento: close nas mãos e no objeto; por cima do ombro; retrato médio reagindo; detalhe do objeto em primeiro plano com a pessoa desfocada; cena ampla do ambiente. Evite "pessoa olhando o celular" quando a história permitir algo mais específico.
- Emoção legível: preocupação, surpresa, alívio, foco, desconfiança, satisfação.
- Varie a luz e a paleta conforme a história, para a home não ficar monótona: manhã clara e fria, escritório bem iluminado, sol de rua, luz azulada de tela à noite, sala de aula com luz difusa. Luz âmbar de fim de tarde só quando a história pedir.
- Varie as pessoas: jovens, adultos e idosos, homens e mulheres, de diferentes etnias brasileiras; idoso só quando a história for sobre idosos.
- Proibido: texto, letras, logos, marcas, telas legíveis, pessoas reais ou famosas, robôs, rostos de androide, cérebros brilhantes, circuitos, data centers, hologramas, código flutuando.
Retorne JSON {"cena": "descrição da cena em inglês, 40 a 70 palavras, concreta e fotográfica", "enquadramento": "nome do enquadramento", "alt": "descrição da foto em português para leitores de tela, uma frase de até 140 caracteres, sem 'imagem de'"}.`;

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
