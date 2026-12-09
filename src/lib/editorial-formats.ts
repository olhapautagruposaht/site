/**
 * Formatos editoriais: cada horário do piloto automático escreve com um formato e uma abertura diferentes,
 * para o leitor (e o Discover) não ver a mesma estrutura seis vezes por dia.
 */
export type FormatoEditorial = 'noticia' | 'alerta' | 'guia' | 'explicador' | 'comparativo' | 'analise';

export const FORMATOS: Record<FormatoEditorial, { nome: string; instrucao: string }> = {
  noticia: {
    nome: 'Notícia com consequência',
    instrucao: 'FORMATO notícia com consequência. Abra com o fato e seu efeito concreto em uma frase direta, com sujeito e verbo (quem fez o quê, quando). Depois: quem é afetado no Brasil, o que muda de fato, o que ainda é incerto.',
  },
  alerta: {
    nome: 'Alerta prático',
    instrucao: 'FORMATO alerta prático. Abra com o risco concreto (o golpe, a falha, a regra nova) descrito como cena verificável ou com o dado mais forte. Explique como o problema acontece e feche com uma lista curta de verificação que o leitor faz em minutos.',
  },
  guia: {
    nome: 'Guia passo a passo',
    instrucao: 'FORMATO guia passo a passo. Abra com o resultado que o leitor vai conseguir e o tempo que leva. Entregue etapas numeradas e reproduzíveis (bullets), com pré-requisitos, limites do plano grátis e uma forma de conferir se deu certo.',
  },
  explicador: {
    nome: 'Explicador',
    instrucao: 'FORMATO explicador. Abra com a pergunta concreta que o leitor faria e responda já na segunda frase. Depois explique o porquê com contexto, números datados e um exemplo do dia a dia brasileiro.',
  },
  comparativo: {
    nome: 'Comparativo',
    instrucao: 'FORMATO comparativo. Abra com a decisão que o leitor precisa tomar. Compare as opções por critérios concretos (preço em reais, limites, disponibilidade no Brasil, privacidade) e diga para quem cada uma serve. Sem empate genérico.',
  },
  analise: {
    nome: 'Análise',
    instrucao: 'FORMATO análise. Abra com o dado ou a afirmação que está circulando e mostre, com fontes, o que ela não diz. Separe fato, interpretação e limite. Termine com o que observar nas próximas semanas, com datas quando houver.',
  },
};

/** Ordem padrão dos 6 horários (manhã 1 e 2, tarde 1 e 2, noite 1 e 2). */
export const ORDEM_FORMATOS: FormatoEditorial[] = ['noticia', 'alerta', 'guia', 'explicador', 'comparativo', 'analise'];

export function isFormato(value: unknown): value is FormatoEditorial {
  return typeof value === 'string' && Object.hasOwn(FORMATOS, value);
}
