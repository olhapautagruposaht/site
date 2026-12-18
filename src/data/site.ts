export const SITE_URL = 'https://olhapauta.com.br';

/** Perfis oficiais do OlhaPauta (usados em Organization.sameAs). Preencha com URLs reais. */
export const SOCIAL_PROFILES: string[] = [
  'https://www.youtube.com/@OlhaPauta1',
  'https://www.instagram.com/olhapauta/',
];

/** Perfis pessoais por slug de autor (Person.sameAs). */
export const AUTHOR_PROFILES: Record<string, string[]> = {
  'jonathas-costa': ['https://somosjsc.com.br/sobre', 'https://instagram.com/somosjsc'],
};

/**
 * Assinatura das pautas produzidas pelo piloto automático (apuração e redação assistidas por IA, com verificação
 * automática das fontes). Pautas revisadas por uma pessoa levam o nome dela. Ver /politica-editorial#como-produzimos.
 */
export const REDACAO_NOME = 'Redação OlhaPauta';
export const REDACAO_CARGO = 'Equipe editorial';
/** Autores que são a equipe, não uma pessoa (schema.org Organization em vez de Person). */
export const ORGANIZATION_AUTHORS = new Set(['redacao-olhapauta']);

export const AUTHOR_BIOS: Record<string, string> = {
  'redacao-olhapauta':
    'Pautas da Redação OlhaPauta são apuradas e escritas com assistência de inteligência artificial, a partir de fontes públicas citadas no texto, e passam por verificação automática de fatos, números e citações antes de publicar. Erros são corrigidos e sinalizados.',
  'jonathas-costa':
    'Fundador e editor-chefe do OlhaPauta, Jonathas Costa vive em Salvador, Bahia. Também fundou a JSC, agência de criação digital que desenvolve sites, sistemas, automações e soluções com inteligência artificial para negócios de todo o Brasil.',
};

export const slugifyAuthor = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

export const ogImageForTrilha = (slug?: string) =>
  `${SITE_URL}/images/og/${slug && ['ia', 'tecnologia', 'seguranca', 'negocios', 'guias'].includes(slug) ? slug : 'default'}.png`;

export const EDITOR = {
  '@type': 'Person',
  '@id': `${SITE_URL}/autor/jonathas-costa#person`,
  name: 'Jonathas Costa',
  jobTitle: 'Editor-chefe',
  url: `${SITE_URL}/autor/jonathas-costa`,
  image: `${SITE_URL}/autores/jonathas-costa-rosto.webp`,
  sameAs: AUTHOR_PROFILES['jonathas-costa'],
  worksFor: { '@type': 'NewsMediaOrganization', '@id': `${SITE_URL}/#organization`, name: 'OlhaPauta' },
};
