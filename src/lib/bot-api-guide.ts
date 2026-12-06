import { COVER_BRIEF_PT } from './cover-direction';

/**
 * Contrato da API editorial do OlhaPauta para bots (Grok, OpenBot, Muse, Cockpit, n8n, Hermes...).
 * Fonte única de: /admin/integracoes (humano), /api/admin/guia-bots.md (bots) e /api/admin/openapi.json (máquinas).
 */

export const SITE = 'https://olhapauta.com.br';

export const SAMPLE_PAUTA = {
  production_id: '3f6c1f0e-8a1b-4c2d-9e3f-1a2b3c4d5e6f',
  trilha: 'seguranca',
  status: 'review',
  titulo: 'WhatsApp passa a avisar quando a ligação parece golpe: como ativar',
  subtitulo: 'O alerta aparece durante a chamada de número desconhecido. Veja quem recebe primeiro, como ligar o recurso e o que ele ainda não detecta.',
  resumo_curto: 'Novo alerta do WhatsApp identifica padrões de golpe em ligações. Veja como ativar e os limites.',
  imagem_url: `https://travyowpjigplzflvtxb.supabase.co/storage/v1/object/public/pautas-images/2026/12/1796...-capa.webp`,
  imagem_alt: 'Mulher de 40 anos segura o celular perto do rosto com expressão desconfiada na cozinha de casa à noite, tela com chamada de número desconhecido',
  imagem_credito: 'Imagem gerada por IA | OlhaPauta',
  video_url: '',
  tldr: [
    'O WhatsApp começou a mostrar um alerta em ligações de números desconhecidos com padrão de golpe.',
    'O recurso chega primeiro ao Android no Brasil e precisa ser ativado em Privacidade.',
    'O alerta não substitui a regra de nunca transferir dinheiro durante uma ligação.',
  ],
  conteudo: [
    {
      paragraphs: [
        'Abertura sem heading: o fato e a consequência para o leitor nos dois primeiros parágrafos, com link para a fonte primária no ponto da afirmação, como em [anúncio oficial](https://fonte-oficial.com/post).',
      ],
    },
    {
      heading: 'Como ativar o alerta no Android',
      paragraphs: ['Passo a passo verificável, com o caminho exato dos menus.'],
      subsections: [{ heading: 'O que fazer se o alerta aparecer', paragraphs: ['Orientação prática.'] }],
      bullets: ['Item curto e concreto', 'Outro item'],
    },
  ],
  faqs: [{ pergunta: 'O alerta funciona no iPhone?', resposta: 'Resposta direta em 2 a 3 frases, com a condição e a data.' }],
  source_urls: ['https://fonte-oficial.com/post'],
  tags: ['WHATSAPP', 'GOLPE', 'SEGURANÇA', 'CELULAR'],
};

export const BOT_GUIDE_MD = `# OlhaPauta: API editorial para bots

Publicação brasileira (pt-BR) sobre IA, Tecnologia, Segurança, Negócios e Guias. Objetivo: Google Discover, Google Search e citação em IAs (AI Overviews, ChatGPT, Perplexity, Claude, Grok).
Base: ${SITE} · Especificação: ${SITE}/api/admin/openapi.json

## Autenticação
Header em todas as chamadas: \`Authorization: Bearer <SUA_CHAVE>\`. Cada bot tem a própria chave (secret ADMIN_API_KEYS no Worker); a chave identifica a origem da pauta.

## Fluxo recomendado
1. \`GET /api/admin/trends?hours=24\`: assuntos em alta no Brasil, no eixo do site e ainda não cobertos. Comece por aqui.
2. \`GET /api/admin/pautas\`: acervo (evite repetir assunto; se houver fato novo, proponha atualização).
3. Capa: \`POST /api/admin/generate-image\` (gera por IA) ou \`POST /api/admin/upload\` com \`{"url": "https://...", "cover": true}\` ou multipart \`file\`. A URL devolvida vai em \`imagem_url\`.
4. \`POST /api/admin/validate\`: dry-run com o JSON final. Corrija até \`publishable: true\`.
5. \`POST /api/admin/pautas\` com \`status: "review"\` (cai na revisão humana) ou \`"published"\` (vai ao ar, dispara IndexNow). Envie sempre \`production_id\` (UUID v4) para tornar o envio idempotente: repetir a chamada não duplica a pauta.

## Regras editoriais (bloqueiam ou derrubam a pauta)
- Português do Brasil, linguagem humana e direta. Proibido travessão (— ou –) em qualquer campo. Proibidos clichês de IA ("no cenário atual", "é importante ressaltar", "em suma", "mergulhar fundo", "revolucionário", "divisor de águas").
- \`titulo\`: 40 a 105 caracteres (ideal 55 a 85), assunto + consequência concreta, sem clickbait. Número só se estiver na fonte.
- \`subtitulo\`: 100 a 155 caracteres (vira a meta description).
- \`tldr\`: exatamente 3 pontos objetivos (bloco "O que você precisa saber").
- \`conteudo\`: primeira seção sem \`heading\` (abertura com o fato cedo), depois seções com \`heading\` (H2) descritivo; mínimo 250 palavras e 1 H2. Use \`subsections\` (H3), \`bullets\`, \`quote\` (só citação real e atribuída) e \`callout\` quando ajudarem.
- Links: externos em Markdown \`[texto](https://...)\` apenas para fontes reais listadas em \`source_urls\`, junto da afirmação. Links internos são inseridos automaticamente (mínimo 2); se quiser incluir, use só \`/pauta/slug-existente\`.
- \`source_urls\`: fontes primárias (documentação oficial, comunicado, dado público). Nada de rede social como fonte única.
- \`faqs\`: só dúvidas reais ainda não respondidas no corpo; ou \`[]\`.
- \`tags\`: 4 tags curtas em CAIXA ALTA.
- \`video_url\`: link do YouTube ou arquivo \`.webm\` (HTTPS). Outros formatos são recusados.

## Capa (metade do clique no Discover)
${COVER_BRIEF_PT}
- Formato: 16:9, mínimo 1200 px de largura, salva no Storage do OlhaPauta (o upload converte para WebP 1600/800/400 e recorta 16:9).
- \`imagem_alt\`: descreva a cena concreta (quem, o quê, onde, emoção), 15+ caracteres.
- \`imagem_credito\`: autor/banco da foto (ex.: "Foto: Fulano / Pexels") ou "Imagem gerada por IA | OlhaPauta". Use apenas imagens livres ou geradas; nunca imagens de terceiros com direitos (sites de notícia, fabricantes).

## Respostas
Sucesso: \`{"ok": true, ...}\`. Erro: \`{"ok": false, "error": "mensagem", "blockers": ["..."]}\` com HTTP 400 (entrada), 401 (chave), 409 (calendário cheio), 422 (regra editorial) ou 500.
`;

const errorSchema = {
  type: 'object',
  properties: { ok: { const: false }, error: { type: 'string' }, blockers: { type: 'array', items: { type: 'string' } } },
};

const pautaSchema = {
  type: 'object',
  required: ['trilha', 'titulo', 'subtitulo', 'resumo_curto', 'tldr', 'conteudo', 'imagem_url', 'imagem_alt'],
  properties: {
    production_id: { type: 'string', format: 'uuid', description: 'UUID v4 gerado pelo bot; torna o envio idempotente.' },
    id: { type: 'string', format: 'uuid', description: 'Para editar uma pauta existente.' },
    slug: { type: 'string', description: 'Opcional; gerado a partir do título.' },
    trilha: { enum: ['ia', 'tecnologia', 'seguranca', 'negocios', 'guias'] },
    status: { enum: ['draft', 'review', 'published'], default: 'draft' },
    auto_schedule: { type: 'boolean', description: 'Com status published: agenda no próximo horário nobre livre (exige aprovação editorial do gerador interno).' },
    scheduled_at: { type: 'string', format: 'date-time', description: 'Com status published: agenda para esta data.' },
    titulo: { type: 'string', minLength: 40, maxLength: 105 },
    subtitulo: { type: 'string', minLength: 100, maxLength: 160 },
    resumo_curto: { type: 'string' },
    tldr: { type: 'array', items: { type: 'string' }, minItems: 3, maxItems: 3 },
    conteudo: {
      type: 'array',
      items: {
        type: 'object',
        required: ['paragraphs'],
        properties: {
          heading: { type: 'string', description: 'H2. Omitir na primeira seção (abertura).' },
          paragraphs: { type: 'array', items: { type: 'string' } },
          subsections: { type: 'array', items: { type: 'object', properties: { heading: { type: 'string' }, paragraphs: { type: 'array', items: { type: 'string' } } } } },
          bullets: { type: 'array', items: { type: 'string' } },
          quote: { type: 'string' },
          callout: { type: 'object', properties: { label: { type: 'string' }, text: { type: 'string' } } },
          image: { type: 'object', properties: { url: { type: 'string' }, alt: { type: 'string' }, caption: { type: 'string' }, credit: { type: 'string' } } },
        },
      },
    },
    faqs: { type: 'array', items: { type: 'object', properties: { pergunta: { type: 'string' }, resposta: { type: 'string' } } } },
    source_urls: { type: 'array', items: { type: 'string', format: 'uri' } },
    tags: { type: 'array', items: { type: 'string' }, maxItems: 6 },
    imagem_url: { type: 'string', format: 'uri', description: 'URL do Storage do OlhaPauta (use upload ou generate-image).' },
    imagem_alt: { type: 'string', minLength: 15 },
    imagem_credito: { type: 'string' },
    video_url: { type: 'string', description: 'YouTube ou .webm (HTTPS).' },
    autor_nome: { type: 'string' },
    autor_cargo: { type: 'string' },
  },
};

const json = (schema: unknown) => ({ 'application/json': { schema } });
const errors = { 400: { description: 'Entrada inválida', content: json(errorSchema) }, 401: { description: 'Chave inválida', content: json(errorSchema) } };

export const OPENAPI = {
  openapi: '3.1.0',
  info: {
    title: 'OlhaPauta Editorial API',
    version: '2026-12-06',
    description: `API para bots publicarem no OlhaPauta com o mesmo Quality Gate do painel. Leia o guia: ${SITE}/api/admin/guia-bots.md`,
  },
  servers: [{ url: SITE }],
  components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } }, schemas: { Pauta: pautaSchema, Error: errorSchema } },
  security: [{ bearer: [] }],
  paths: {
    '/api/admin/trends': {
      get: {
        summary: 'Assuntos em alta no Brasil, no eixo editorial e ainda não cobertos',
        parameters: [
          { name: 'hours', in: 'query', schema: { type: 'integer', default: 24, maximum: 168 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20, maximum: 50 } },
        ],
        responses: { 200: { description: 'Sinais ordenados por nota', content: json({ type: 'object' }) }, ...errors },
      },
    },
    '/api/admin/pautas': {
      get: { summary: 'Lista as últimas 100 pautas (todos os status)', responses: { 200: { description: 'OK' }, ...errors } },
      post: {
        summary: 'Cria, edita, envia para revisão ou publica uma pauta',
        requestBody: { required: true, content: json({ $ref: '#/components/schemas/Pauta' }) },
        responses: {
          200: { description: 'Salva; retorna url, autoLinks e indexNowSent', content: json({ type: 'object' }) },
          ...errors,
          409: { description: 'Calendário cheio', content: json(errorSchema) },
          422: { description: 'Reprovada no Quality Gate (veja blockers)', content: json(errorSchema) },
        },
      },
    },
    '/api/admin/validate': {
      post: {
        summary: 'Dry-run: diz se a pauta publicaria, sem salvar',
        requestBody: { required: true, content: json({ $ref: '#/components/schemas/Pauta' }) },
        responses: { 200: { description: 'publishable, blockers, warnings, internal_links_to_add', content: json({ type: 'object' }) }, ...errors },
      },
    },
    '/api/admin/upload': {
      post: {
        summary: 'Sobe imagem (arquivo ou URL), converte para WebP e devolve a URL do Storage',
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': { schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' }, cover: { const: '1' } } } },
            'application/json': { schema: { type: 'object', required: ['url'], properties: { url: { type: 'string', format: 'uri' }, cover: { type: 'boolean', default: true }, name: { type: 'string' } } } },
          },
        },
        responses: { 200: { description: '{ ok, url, path, webp }' }, ...errors },
      },
    },
    '/api/admin/generate-image': {
      post: {
        summary: 'Gera capa 16:9 por IA seguindo a direção de arte do OlhaPauta',
        requestBody: { required: true, content: json({ type: 'object', properties: { titulo: { type: 'string' }, trilha: { type: 'string' }, prompt: { type: 'string', description: 'Cena desejada (opcional; use o imagem_alt).' }, discover_cover: { type: 'boolean' } } }) },
        responses: { 200: { description: '{ ok, url, width, height, discoverReady }' }, ...errors },
      },
    },
    '/api/admin/discover': {
      post: {
        summary: 'Sugestões de pauta do dia (com fontes, sem repetir o acervo)',
        requestBody: { content: json({ type: 'object', properties: { trilha: { enum: ['all', 'ia', 'tecnologia', 'seguranca', 'negocios', 'guias'] } } }) },
        responses: { 200: { description: '{ ok, suggestions, skipped }' }, ...errors },
      },
    },
  },
};
