import type { SupabaseClient } from '@supabase/supabase-js';
import { mentionsAI } from './editorial-line';
import { findSimilarTopic } from './editorial-review';

/**
 * Watchdog de tendências do OlhaPauta.
 * Coleta sinais gratuitos (Google Trends BR, Google Notícias, Wikipedia PT, Hacker News e, com chave, YouTube),
 * filtra pelo eixo editorial, cruza com o acervo e pontua por volume, velocidade e novidade.
 */

export interface RawSignal {
  source: 'google-trends' | 'google-news' | 'wikipedia' | 'hackernews' | 'youtube'
    | 'sites-br' | 'ia-oficial' | 'tech-global' | 'producthunt' | 'bluesky';
  term: string;
  title: string;
  url?: string;
  traffic: number;
  meta?: Record<string, unknown>;
}

export interface ScoredSignal extends RawSignal {
  trilha: string | null;
  relevance: number;
  score: number;
  covered_by: string | null;
}

const UA = 'OlhaPautaTrendWatch/1.0 (+https://olhapauta.com.br)';

const fold = (text: string) =>
  text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

const decode = (text: string) =>
  text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .trim();

const tag = (block: string, name: string) => {
  const m = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`));
  return m ? decode(m[1]) : '';
};
const tags = (block: string, name: string) =>
  [...block.matchAll(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'g'))].map((m) => decode(m[1]));
const items = (xml: string) => [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => m[1]);

async function get(url: string, init: RequestInit = {}) {
  const res = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(10000),
    headers: { 'User-Agent': UA, ...(init.headers || {}) },
  });
  if (!res.ok) throw new Error(`${new URL(url).hostname} HTTP ${res.status}`);
  return res;
}

// ---------- Eixo editorial ----------

const TRILHA_KEYWORDS: Record<string, string[]> = {
  seguranca: [
    'golpe', 'golpes', 'fraude', 'pix', 'clonad', 'deepfake', 'phishing', 'vazamento', 'hacker', 'ataque', 'senha',
    'privacidade', 'lgpd', 'anpd', 'malware', 'ransomware', 'falso', 'estelionat', 'roubo de conta', 'scam', 'breach',
    'fraud', 'security', 'cyber', 'seguranca digital', 'bloqueio de celular', 'anatel',
  ],
  ia: [
    'inteligencia artificial', ' ia ', 'chatgpt', 'openai', 'gemini', 'claude', 'anthropic', 'grok', 'deepseek', 'llama',
    'copilot', 'midjourney', 'sora', 'veo', 'notebooklm', 'perplexity', 'agente', 'agentes', ' llm', 'modelo de ia', ' ai ',
    'artificial intelligence', 'machine learning', 'nvidia', 'mistral',
  ],
  tecnologia: [
    'iphone', 'apple', 'android', 'samsung', 'galaxy', 'whatsapp', 'instagram', 'google', 'microsoft', 'windows', 'xiaomi',
    'motorola', 'celular', 'smartphone', 'ios ', 'atualizacao', 'chip', 'processador', 'starlink', '5g', 'app ', 'aplicativo',
    'meta ', 'tiktok', 'youtube', 'netflix', 'spotify', 'pixel',
  ],
  negocios: [
    'empresa', 'startup', 'mercado', 'investimento', 'demissao', 'demissoes', 'emprego', 'trabalho', 'salario', 'sebrae',
    'pequenos negocios', 'saas', 'ipo', 'bilhao', 'bilhoes', 'faturamento', 'varejo', 'automacao',
  ],
  guias: ['como usar', 'como fazer', 'passo a passo', 'tutorial', 'gratis', 'gratuito', 'comparativo', ' vs ', 'melhores'],
};

// Ruído frequente no Trends BR (esporte, celebridade, novela) que não vira pauta no eixo do OlhaPauta.
const OFF_AXIS = /\b(x|vs) [a-z]+ (fc|ec)\b|futebol|campeonato|brasileirao|libertadores|copa do|novela|bbb|reality|show|ator|atriz|cantor|cantora|jogo do|placar|escalacao|loteria|mega-sena|quina|lotofacil/;

export function classify(text: string): { trilha: string | null; relevance: number } {
  const t = ` ${fold(text)} `;
  if (OFF_AXIS.test(t)) return { trilha: null, relevance: 0 };
  let best: string | null = null;
  let bestHits = 0;
  let total = 0;
  for (const [trilha, words] of Object.entries(TRILHA_KEYWORDS)) {
    const hits = words.filter((w) => t.includes(w)).length;
    total += hits;
    if (hits > bestHits) {
      best = trilha;
      bestHits = hits;
    }
  }
  // Linha editorial: IA é o eixo do OlhaPauta, então sinais com IA no centro sobem no ranking do radar.
  const aiBoost = mentionsAI(text) ? 0.34 : 0;
  return { trilha: best ?? (aiBoost ? 'ia' : null), relevance: Math.min(1, total * 0.34 + aiBoost) };
}

// ---------- Fontes ----------

export async function fetchGoogleTrends(): Promise<RawSignal[]> {
  const xml = await (await get('https://trends.google.com/trending/rss?geo=BR')).text();
  return items(xml).map((block) => {
    const title = tag(block, 'title');
    const traffic = Number(tag(block, 'ht:approx_traffic').replace(/\D/g, '')) || 0;
    const newsTitles = tags(block, 'ht:news_item_title');
    const newsUrls = tags(block, 'ht:news_item_url');
    return {
      source: 'google-trends' as const,
      term: fold(title),
      title,
      url: newsUrls[0] || `https://trends.google.com/trends/explore?geo=BR&q=${encodeURIComponent(title)}`,
      traffic,
      meta: { news: newsTitles.slice(0, 3), newsUrls: newsUrls.slice(0, 3) },
    };
  });
}

export const NEWS_QUERIES = [
  'golpe OR fraude OR vazamento OR deepfake',
  'ChatGPT OR OpenAI OR Gemini OR "inteligência artificial"',
  'WhatsApp OR iPhone OR Android OR Samsung',
  'Pix OR "Banco Central" OR Nubank golpe',
  'empresas "inteligência artificial" OR startup OR demissões tecnologia',
];

/** Lê um feed RSS do Google Notícias (o do site ou o baixado pelo coletor local). */
export function parseGoogleNews(xml: string) {
  return items(xml).slice(0, 15).map((block) => {
    const raw = tag(block, 'title');
    const source = tag(block, 'source');
    const title = source && raw.endsWith(` - ${source}`) ? raw.slice(0, -(source.length + 3)) : raw;
    return { title, url: tag(block, 'link'), outlet: source, pubDate: tag(block, 'pubDate') };
  });
}

/** "Tráfego" de notícia = quantos veículos cobrem o mesmo assunto agora (amplitude de cobertura). */
export function googleNewsSignals(all: ReturnType<typeof parseGoogleNews>): RawSignal[] {
  return all.filter((item) => item.title).map((item) => {
    const coverage = all.filter((other) => other !== item && findSimilarTopic(item.title, [{ titulo: other.title }])).length;
    return {
      source: 'google-news' as const,
      term: fold(item.title).split(' ').slice(0, 10).join(' '),
      title: item.title,
      url: item.url,
      traffic: (coverage + 1) * 100,
      meta: { outlet: item.outlet, pubDate: item.pubDate, coverage: coverage + 1 },
    };
  });
}

export const googleNewsUrl = (q: string) =>
  `https://news.google.com/rss/search?q=${encodeURIComponent(`${q} when:1d`)}&hl=pt-BR&gl=BR&ceid=BR:pt-419`;

/**
 * Pelo Worker o Google Notícias às vezes barra o acesso (dez/2026: parou de responder). O coletor deste servidor
 * (scripts/radar-collector) baixa os mesmos feeds e envia para /api/signals/ingest.
 */
export async function fetchGoogleNews(): Promise<RawSignal[]> {
  const batches = await Promise.all(NEWS_QUERIES.map(async (q) => {
    try {
      return parseGoogleNews(await (await get(googleNewsUrl(q))).text());
    } catch {
      return [];
    }
  }));
  const all = batches.flat();
  if (!all.length) throw new Error('google-news: nenhum feed respondeu (o coletor local cobre)');
  return googleNewsSignals(all);
}

export async function fetchWikipediaTop(): Promise<RawSignal[]> {
  const d = new Date(Date.now() - 24 * 3600 * 1000);
  const path = `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${String(d.getUTCDate()).padStart(2, '0')}`;
  const res = await get(`https://wikimedia.org/api/rest_v1/metrics/pageviews/top/pt.wikipedia/all-access/${path}`);
  const data = (await res.json()) as { items?: { articles?: { article: string; views: number }[] }[] };
  return (data.items?.[0]?.articles ?? [])
    .filter((a) => !/^(Especial|Wikipédia|Main_Page|Página_principal|Ficheiro|Categoria):/.test(a.article) && a.article !== 'Wikipédia:Página_principal')
    .slice(0, 80)
    .map((a) => {
      const title = a.article.replace(/_/g, ' ');
      return {
        source: 'wikipedia' as const,
        term: fold(title),
        title,
        url: `https://pt.wikipedia.org/wiki/${encodeURIComponent(a.article)}`,
        traffic: a.views,
      };
    });
}

export async function fetchHackerNews(): Promise<RawSignal[]> {
  const res = await get('https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=40');
  const data = (await res.json()) as { hits?: { title: string; url?: string; points: number; objectID: string }[] };
  return (data.hits ?? []).map((h) => ({
    source: 'hackernews' as const,
    term: fold(h.title),
    title: h.title,
    url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
    traffic: h.points,
  }));
}

// ---------- Feeds (RSS/Atom): sites de tecnologia do Brasil, blogs oficiais de IA e imprensa de tecnologia global ----------

const FEEDS: Record<'sites-br' | 'ia-oficial' | 'tech-global' | 'producthunt', { name: string; url: string }[]> = {
  'sites-br': [
    { name: 'Tecnoblog', url: 'https://tecnoblog.net/feed/' },
    { name: 'Canaltech', url: 'https://canaltech.com.br/rss/' },
    { name: 'Olhar Digital', url: 'https://olhardigital.com.br/feed/' },
    { name: 'TecMundo', url: 'https://rss.tecmundo.com.br/feed' },
  ],
  // Anúncio oficial chega antes de todo mundo e já é fonte citável.
  'ia-oficial': [
    { name: 'OpenAI', url: 'https://openai.com/news/rss.xml' },
    { name: 'Google AI', url: 'https://blog.google/innovation-and-ai/technology/ai/rss/' },
    { name: 'Google DeepMind', url: 'https://deepmind.google/blog/rss.xml' },
  ],
  'tech-global': [
    { name: 'Ars Technica', url: 'https://feeds.arstechnica.com/arstechnica/index' },
    { name: 'Wired', url: 'https://www.wired.com/feed/rss' },
    { name: 'Engadget', url: 'https://www.engadget.com/rss.xml' },
    { name: '9to5Mac', url: 'https://9to5mac.com/feed/' },
    { name: '9to5Google', url: 'https://9to5google.com/feed/' },
    { name: 'MIT Technology Review', url: 'https://www.technologyreview.com/feed/' },
    { name: 'VentureBeat AI', url: 'https://venturebeat.com/category/ai/feed/' },
    { name: 'The Verge', url: 'https://www.theverge.com/rss/index.xml' },
    { name: 'Hacker News', url: 'https://hnrss.org/frontpage?points=150' },
    { name: 'The Verge IA', url: 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml' },
    { name: 'TechCrunch', url: 'https://techcrunch.com/category/artificial-intelligence/feed/' },
  ],
  // Ferramentas novas de IA: matéria-prima para guias.
  producthunt: [{ name: 'Product Hunt', url: 'https://www.producthunt.com/feed' }],
};

type FeedItem = { title: string; url: string; date: number; outlet: string };

function parseFeed(xml: string, outlet: string): FeedItem[] {
  const rss = items(xml).map((block) => ({ title: tag(block, 'title'), url: tag(block, 'link'), date: Date.parse(tag(block, 'pubDate') || tag(block, 'dc:date')) }));
  const atom = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => ({
    title: tag(m[1], 'title'),
    url: (m[1].match(/<link[^>]*href="([^"]+)"/) ?? [])[1] ?? '',
    date: Date.parse(tag(m[1], 'published') || tag(m[1], 'updated')),
  }));
  return [...rss, ...atom].filter((i) => i.title && /^https?:\/\//.test(i.url)).map((i) => ({ ...i, outlet }));
}

/** Itens das últimas 48h. "Tráfego" = quantos veículos dos feeds contam a mesma história agora (como no Google Notícias). */
export async function fetchFeeds(source: keyof typeof FEEDS): Promise<RawSignal[]> {
  const cutoff = Date.now() - 48 * 3600_000;
  const lists = await Promise.all(FEEDS[source].map(async (feed) => {
    try {
      return parseFeed(await (await get(feed.url)).text(), feed.name).filter((i) => !i.date || i.date >= cutoff).slice(0, 25);
    } catch {
      return [];
    }
  }));
  const all = lists.flat();
  if (!all.length) throw new Error(`${source}: nenhum feed respondeu`);
  return all.map((item) => {
    const coverage = all.filter((o) => o !== item && o.outlet !== item.outlet && findSimilarTopic(item.title, [{ titulo: o.title }])).length;
    return {
      source,
      term: fold(item.title).split(' ').slice(0, 10).join(' '),
      title: item.title,
      url: item.url,
      traffic: source === 'ia-oficial' ? 1000 : (coverage + 1) * 100,
      meta: { outlet: item.outlet, pubDate: item.date ? new Date(item.date).toISOString() : null, coverage: coverage + 1 },
    };
  });
}

// ---------- Bluesky (opcional: BLUESKY_HANDLE + BLUESKY_APP_PASSWORD) ----------

const BLUESKY_QUERIES = ['chatgpt', 'openai', 'gemini', 'claude anthropic', 'inteligência artificial', 'deepseek'];

/** O que as pessoas estão comentando sobre IA. Post é sinal, não fonte: a pauta continua precisando de link verificável. */
export async function fetchBluesky(handle: string, password: string): Promise<RawSignal[]> {
  const session = (await (await get('https://bsky.social/xrpc/com.atproto.server.createSession', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: handle, password }),
  })).json()) as { accessJwt?: string };
  if (!session.accessJwt) throw new Error('bluesky: login recusado');
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const batches = await Promise.all(BLUESKY_QUERIES.map(async (q) => {
    try {
      const url = `https://bsky.social/xrpc/app.bsky.feed.searchPosts?q=${encodeURIComponent(q)}&sort=top&limit=25&since=${since}`;
      const data = (await (await get(url, { headers: { Authorization: `Bearer ${session.accessJwt}` } })).json()) as {
        posts?: { uri: string; author: { handle: string }; record: { text?: string }; likeCount?: number; repostCount?: number;
          embed?: { external?: { uri?: string; title?: string } } }[];
      };
      return data.posts ?? [];
    } catch {
      return [];
    }
  }));
  return batches.flat().map((p) => {
    const link = p.embed?.external?.uri;
    const title = (p.embed?.external?.title || p.record.text || '').replace(/\s+/g, ' ').slice(0, 280);
    return {
      source: 'bluesky' as const,
      term: fold(title).split(' ').slice(0, 10).join(' '),
      title,
      url: link || `https://bsky.app/profile/${p.author.handle}/post/${p.uri.split('/').pop()}`,
      traffic: (p.likeCount ?? 0) + 2 * (p.repostCount ?? 0),
      meta: { author: p.author.handle, linked: Boolean(link) },
    };
  }).filter((s) => s.title.length >= 20);
}

export async function fetchYouTube(apiKey: string): Promise<RawSignal[]> {
  const url = new URL('https://www.googleapis.com/youtube/v3/videos');
  url.searchParams.set('part', 'snippet,statistics');
  url.searchParams.set('chart', 'mostPopular');
  url.searchParams.set('regionCode', 'BR');
  url.searchParams.set('videoCategoryId', '28'); // Ciência e tecnologia
  url.searchParams.set('maxResults', '30');
  url.searchParams.set('key', apiKey);
  const data = (await (await get(url.toString())).json()) as {
    items?: { id: string; snippet: { title: string; channelTitle: string; tags?: string[] }; statistics: { viewCount?: string } }[];
  };
  return (data.items ?? []).map((v) => ({
    source: 'youtube' as const,
    term: fold(v.snippet.title),
    title: v.snippet.title,
    url: `https://www.youtube.com/watch?v=${v.id}`,
    traffic: Number(v.statistics.viewCount || 0),
    meta: { channel: v.snippet.channelTitle, tags: (v.snippet.tags || []).slice(0, 8) },
  }));
}

// ---------- Pontuação ----------

const SOURCE_WEIGHT: Record<RawSignal['source'], number> = {
  'google-trends': 1.4, // é literalmente o que o Brasil está buscando agora
  'google-news': 1.1,
  youtube: 1,
  wikipedia: 0.8,
  hackernews: 0.7, // antecipa lançamentos, mas o público é global
  'sites-br': 1.1, // o que a imprensa de tecnologia do Brasil está cobrindo
  'ia-oficial': 1.3, // anúncio oficial: fato novo e fonte citável
  'tech-global': 0.9,
  producthunt: 0.6,
  bluesky: 0.9, // conversa das pessoas: sinal, não fonte
};

export function scoreSignal(
  raw: RawSignal,
  archive: { titulo: string; slug: string; tags?: string[] }[],
  previous?: { traffic: number; first_seen: string; seen_count: number }
): ScoredSignal {
  const context = `${raw.title} ${((raw.meta?.news as string[]) ?? []).join(' ')} ${((raw.meta?.tags as string[]) ?? []).join(' ')}`;
  const { trilha, relevance } = classify(context);
  const covered = findSimilarTopic(raw.title, archive, ((raw.meta?.news as string[]) ?? []).join(' '));
  const volume = Math.log10(Math.max(raw.traffic, 10));
  const growth = previous && previous.traffic > 0 ? Math.min(3, Math.max(1, raw.traffic / previous.traffic)) : 1;
  const ageHours = previous ? (Date.now() - Date.parse(previous.first_seen)) / 3600000 : 0;
  const freshness = ageHours < 6 ? 1.5 : ageHours < 24 ? 1.1 : 0.7;
  const novelty = covered ? 0.3 : 1;
  const score = relevance * volume * growth * freshness * novelty * SOURCE_WEIGHT[raw.source];
  return { ...raw, trilha, relevance, score: Math.round(score * 100) / 100, covered_by: covered?.slug ?? null };
}

// ---------- Agrupamento ----------

/** Junta manchetes da mesma história (várias fontes e veículos) e dá peso extra a assunto que aparece em mais de uma fonte. */
export function clusterSignals<T extends { title: string; score: number; source: string; url?: string | null }>(list: T[]) {
  const sorted = [...list].sort((a, b) => b.score - a.score);
  const clusters: (T & { sources: string[]; related: number })[] = [];
  for (const item of sorted) {
    const home = clusters.find((c) => findSimilarTopic(item.title, [{ titulo: c.title }]));
    if (home) {
      home.related += 1;
      if (!home.sources.includes(item.source)) {
        home.sources.push(item.source);
        home.score = Math.round(home.score * 1.3 * 100) / 100;
      }
      continue;
    }
    clusters.push({ ...item, sources: [item.source], related: 1 });
  }
  return clusters.sort((a, b) => b.score - a.score);
}

// ---------- Execução (cron) ----------

/** Pontua e grava sinais (de qualquer fonte, inclusive o coletor local do X). Só guarda o que está no eixo editorial. */
export async function storeSignals(client: SupabaseClient, raws: RawSignal[]) {
  const { data: archiveRows } = await client.from('pautas')
    .select('titulo, slug, tags').in('status', ['published', 'review', 'draft'])
    .order('created_at', { ascending: false }).limit(200);
  const archive = (archiveRows ?? []).map((r) => ({ titulo: r.titulo, slug: r.slug, tags: Array.isArray(r.tags) ? r.tags : [] }));

  // Só guarda o que tem aderência ao eixo editorial (o resto do Trends BR é esporte, novela e celebridade).
  const relevant = raws.map((r) => ({ raw: r, cls: classify(`${r.title} ${((r.meta?.news as string[]) ?? []).join(' ')}`) }))
    .filter((x) => x.cls.relevance > 0).map((x) => x.raw);
  const unique = [...new Map(relevant.map((r) => [`${r.source}|${r.term}`, r])).values()].filter((r) => r.term);

  const { data: previousRows } = unique.length
    ? await client.from('trend_signals').select('source, term, traffic, first_seen, seen_count, alerted_at')
      .in('term', unique.map((r) => r.term))
    : { data: [] as { source: string; term: string; traffic: number; first_seen: string; seen_count: number; alerted_at: string | null }[] };
  const previous = new Map((previousRows ?? []).map((p) => [`${p.source}|${p.term}`, p]));

  const now = new Date().toISOString();
  const scored = unique.map((raw) => scoreSignal(raw, archive, previous.get(`${raw.source}|${raw.term}`)));
  const rows = scored.map((s) => {
    const prev = previous.get(`${s.source}|${s.term}`);
    return {
      source: s.source, term: s.term, title: s.title.slice(0, 300), url: s.url ?? null, trilha: s.trilha,
      traffic: Math.min(s.traffic, 2_000_000_000), relevance: s.relevance, score: s.score, covered_by: s.covered_by,
      seen_count: (prev?.seen_count ?? 0) + 1, first_seen: prev?.first_seen ?? now, last_seen: now, meta: s.meta ?? {},
    };
  });
  if (rows.length) {
    const { error } = await client.from('trend_signals').upsert(rows, { onConflict: 'source,term' });
    if (error) throw new Error(`trend_signals: ${error.message}`);
  }
  await client.rpc('prune_trend_signals');

  return { scored, previous, stored: rows.length };
}

export const ALERT_SCORE = 3;

export async function runTrendWatch(
  client: SupabaseClient,
  opts: { youtubeKey?: string; bluesky?: { handle: string; password: string }; telegram?: { token: string; chatId: string } } = {}
) {
  const fetchers: [string, () => Promise<RawSignal[]>][] = [
    ['google-trends', fetchGoogleTrends],
    ['google-news', fetchGoogleNews],
    ['wikipedia', fetchWikipediaTop],
    ['hackernews', fetchHackerNews],
    ['sites-br', () => fetchFeeds('sites-br')],
    ['ia-oficial', () => fetchFeeds('ia-oficial')],
    ['tech-global', () => fetchFeeds('tech-global')],
    ['producthunt', () => fetchFeeds('producthunt')],
    ...(opts.bluesky ? [['bluesky', () => fetchBluesky(opts.bluesky!.handle, opts.bluesky!.password)] as [string, () => Promise<RawSignal[]>]] : []),
    ...(opts.youtubeKey ? [['youtube', () => fetchYouTube(opts.youtubeKey!)] as [string, () => Promise<RawSignal[]>]] : []),
  ];
  const errors: Record<string, string> = {};
  const raws = (await Promise.all(fetchers.map(async ([name, fn]) => {
    try {
      return await fn();
    } catch (e) {
      errors[name] = (e as Error).message;
      return [];
    }
  }))).flat();

  const { scored, previous, stored } = await storeSignals(client, raws);
  const now = new Date().toISOString();

  // Alertas: sinais fortes, fora do acervo e ainda não avisados
  const clusters = clusterSignals(scored.filter((s) => !s.covered_by));
  const toAlert = clusters
    .filter((s) => s.score >= ALERT_SCORE && !previous.get(`${s.source}|${s.term}`)?.alerted_at)
    .slice(0, 5);
  let alerted = 0;
  if (toAlert.length && opts.telegram) {
    const text = ['🔥 Em alta agora (OlhaPauta)', '', ...toAlert.map((s) =>
      `• [${s.trilha}] ${s.title} (nota ${s.score}, ${s.sources.join(' + ')})${s.url ? `\n  ${s.url}` : ''}`)].join('\n');
    const res = await fetch(`https://api.telegram.org/bot${opts.telegram.token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: opts.telegram.chatId, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(8000),
    }).catch(() => null);
    if (res?.ok) {
      alerted = toAlert.length;
      for (const s of toAlert) {
        await client.from('trend_signals').update({ alerted_at: now }).eq('source', s.source).eq('term', s.term);
      }
    }
  }

  return {
    collected: raws.length,
    relevant: stored,
    top: clusters.slice(0, 10).map((s) => ({ title: s.title, score: s.score, trilha: s.trilha, sources: s.sources })),
    alerted,
    errors,
  };
}

export async function topSignals(client: SupabaseClient, hours = 24, limit = 30) {
  const since = new Date(Date.now() - hours * 3600 * 1000).toISOString();
  const { data, error } = await client.from('trend_signals')
    .select('source, title, url, trilha, traffic, score, covered_by, seen_count, first_seen, last_seen, meta')
    .gte('last_seen', since).is('covered_by', null).order('score', { ascending: false }).limit(limit * 4);
  if (error) throw new Error(error.message);
  return clusterSignals(data ?? []).slice(0, limit);
}
