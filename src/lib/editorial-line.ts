/**
 * Linha editorial do OlhaPauta: inteligência artificial é o eixo de TODAS as editorias.
 * As editorias são ângulos da IA, não temas independentes. Uma pauta sem IA no centro não entra.
 *
 * Usado no prompt do editor (ai-generator), na descoberta de pautas, no radar de tendências e no filtro final.
 */
export const EDITORIAL_LINE = `LINHA EDITORIAL: o OlhaPauta é a publicação brasileira sobre inteligência artificial e o que ela muda na vida, no trabalho, no dinheiro e na segurança das pessoas. A IA é o eixo de TODAS as editorias; cada pauta precisa ter a IA no centro (como produto, ferramenta, causa, risco ou decisão).
- ia: modelos e ferramentas (ChatGPT, Gemini, Claude, Copilot, DeepSeek, Grok, Perplexity, NotebookLM, agentes), lançamentos, limites, preços e disponibilidade no Brasil.
- tecnologia: IA dentro de celulares, apps, buscadores, redes sociais e sistemas (Apple Intelligence, Galaxy AI, Gemini no Android, IA no WhatsApp e na Busca).
- seguranca: golpes com IA (voz clonada, deepfake, phishing gerado por IA), privacidade dos dados usados por IA, regras da ANPD e falhas em ferramentas de IA.
- negocios: IA nas empresas, no emprego e na carreira, custos e retorno real, regulação (PL da IA), startups e big techs de IA, uso por pequenos negócios.
- guias: como usar ferramentas de IA no dia a dia e no trabalho, IAs grátis que substituem ferramentas pagas, comparativos com preço em reais, automações e prompts testados.
Fora do eixo: notícia de tecnologia, segurança ou negócios em que a IA não tem papel decisivo.`;

/** Termos que indicam IA no centro do assunto (texto já sem acento e em minúsculas). */
const AI_TERMS = /(?<![a-z])(?<!(?:ele|ela|eu|voce|se|nao|que|ja|quem) )(ia|ias|inteligencia artificial|ai|chatgpt|gpt-?\d?|openai|gemini|claude|anthropic|copilot|deepseek|grok|xai|llama|mistral|perplexity|notebooklm|midjourney|sora|veo|dall-?e|llm|llms|chatbot|chatbots|deepfake|deepfakes|voz (?:era |foi )?clonada|clonagem de voz|voz falsa|agente|agentes|agentes autonomos|reconhecimento facial|biometria facial|modelos? (?:de ia|chineses|de linguagem|abertos)|algoritmo|algoritmos|machine learning|aprendizado de maquina|modelo de linguagem|apple intelligence|galaxy ai|nvidia|hugging ?face|n8n|cursor|lovable|manus|qwen|kimi)(?![a-z])/;

const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

export function mentionsAI(text: string): boolean {
  return AI_TERMS.test(fold(text));
}

/** Buscas de notícias por editoria, todas pelo ângulo da IA (descoberta de pautas). */
export const AI_QUERIES: Record<'ia' | 'tecnologia' | 'seguranca' | 'negocios' | 'guias', string[]> = {
  ia: [
    'lançamento novo modelo de IA ChatGPT Gemini Claude Grok DeepSeek anúncio esta semana',
    'OpenAI Google Anthropic Meta novidade recurso de inteligência artificial disponível no Brasil',
  ],
  tecnologia: [
    'novo recurso de inteligência artificial no celular iPhone Android Samsung WhatsApp esta semana',
    'IA no Google Busca Instagram WhatsApp Windows atualização com inteligência artificial Brasil',
  ],
  seguranca: [
    'golpe com inteligência artificial voz clonada deepfake alerta Brasil esta semana',
    'falha de segurança privacidade dados em ferramenta de IA ChatGPT Gemini ANPD',
  ],
  negocios: [
    'empresas adotam inteligência artificial emprego demissões investimento Brasil esta semana',
    'regulação da IA no Brasil PL da inteligência artificial mercado de trabalho pequenas empresas',
  ],
  guias: [
    'ferramenta de IA grátis nova alternativa gratuita a ferramenta paga lançada',
    'como usar ChatGPT Gemini Claude NotebookLM recurso novo tutorial comparativo planos preços',
  ],
};
