export const EDITORIAL_LINE = `LINHA EDITORIAL: a inteligência artificial é o eixo principal do OlhaPauta. Também cobrimos tecnologia em geral quando houver consequência concreta para o leitor brasileiro. Não force conexão com IA.
- ia: modelos, agentes, produtos e ferramentas de inteligência artificial.
- tecnologia: celulares, apps, chips, sistemas, buscadores, redes sociais e big techs.
- seguranca: golpes, privacidade, segurança digital, vazamentos e proteção de contas.
- negocios: startups, empresas de tecnologia, regulação, investimentos e mudanças no trabalho digital.
- guias: instruções verificáveis, planos, preços e comparações de produtos digitais.`;

/** Termos que indicam IA no centro do assunto (texto já sem acento e em minúsculas). */
const AI_TERMS = /(?<![a-z])(?<!(?:ele|ela|eu|voce|se|nao|que|ja|quem) )(ia|ias|inteligencia artificial|ai|chatgpt|gpt-?\d?|openai|gemini|claude|anthropic|copilot|deepseek|grok|xai|llama|mistral|perplexity|notebooklm|midjourney|sora|veo|dall-?e|llm|llms|chatbot|chatbots|deepfake|deepfakes|voz (?:era |foi )?clonada|clonagem de voz|voz falsa|agentes? (?:de ia|autonomos?)|reconhecimento facial|biometria facial|modelos? (?:de ia|chineses|de linguagem|abertos)|machine learning|aprendizado de maquina|modelo de linguagem|apple intelligence|galaxy ai|hugging ?face|n8n|cursor|lovable|manus|qwen|kimi)(?![a-z])/;

const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

export function mentionsAI(text: string): boolean {
  return AI_TERMS.test(fold(text));
}

/** Buscas de notícias por editoria, com prioridade para IA (descoberta de pautas). */
export const AI_QUERIES: Record<'ia' | 'tecnologia' | 'seguranca' | 'negocios' | 'guias', string[]> = {
  ia: [
    'lançamento novo modelo de IA ChatGPT Gemini Claude Grok DeepSeek anúncio esta semana',
    'OpenAI Google Anthropic Meta novidade recurso de inteligência artificial disponível no Brasil',
  ],
  tecnologia: [
    'celulares chips apps iPhone Android Samsung WhatsApp novidades esta semana',
    'IA no Google Busca Instagram WhatsApp Windows atualização com inteligência artificial Brasil',
  ],
  seguranca: [
    'golpe com inteligência artificial voz clonada deepfake alerta Brasil esta semana',
    'falha de segurança digital privacidade vazamento de dados Brasil ANPD',
  ],
  negocios: [
    'startups big techs negócios de tecnologia investimentos Brasil esta semana',
    'regulação da IA no Brasil PL da inteligência artificial mercado de trabalho pequenas empresas',
  ],
  guias: [
    'ferramenta de IA grátis nova alternativa gratuita a ferramenta paga lançada',
    'como usar ChatGPT Gemini Claude NotebookLM recurso novo tutorial comparativo planos preços',
  ],
};
