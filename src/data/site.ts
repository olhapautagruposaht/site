export const SITE_URL = 'https://olhapauta.com.br';

/** Perfis oficiais do OlhaPauta (usados em Organization.sameAs). Preencha com URLs reais. */
export const SOCIAL_PROFILES: string[] = [
  'https://www.youtube.com/@OlhaPauta1',
  'https://www.instagram.com/olhapauta/',
];

/** Perfis pessoais por slug de autor (Person.sameAs). */
export const AUTHOR_PROFILES: Record<string, string[]> = {
  'jonathas-costa': ['https://www.instagram.com/jonathas.costa89/'],
  // acrescente LinkedIn, X, perfil do Google etc.
};

export const AUTHOR_BIOS: Record<string, string> = {
  'jonathas-costa':
    'Fundador e editor do OlhaPauta. Empreendedor de tecnologia e criador de produtos digitais, com foco em Inteligência Artificial aplicada, automação editorial e negócios na internet.',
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
