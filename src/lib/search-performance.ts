/**
 * Desempenho real das pautas no Google Search Console (Busca, Discover, Google News) e no Bing Webmaster.
 *
 * - syncSearchPerformance: roda 1x por dia (cron), grava os últimos 28 dias em search_performance/search_queries.
 * - performanceInsights: resume o que converteu e o que foi ignorado, para o piloto escolher e titular as próximas pautas.
 *
 * Credenciais (segredos do Worker): GSC_SERVICE_ACCOUNT (JSON da conta de serviço, com acesso "Restrito"
 * à propriedade no Search Console) e BING_WEBMASTER_API_KEY. Sem uma delas, a fonte correspondente é pulada.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { getRuntimeEnv } from './env';

const SITE_HOST = 'olhapauta.com.br';
const DAY = 86_400_000;
type Source = 'google_web' | 'google_discover' | 'google_news' | 'bing';
interface Row { source: Source; path: string; clicks: number; impressions: number; ctr: number; position: number | null }
interface QueryRow { source: 'google_web' | 'bing'; query: string; path: string | null; clicks: number; impressions: number; ctr: number; position: number | null }

const isoDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function toPath(url: string): string | null {
  try {
    const u = new URL(url);
    if (!u.hostname.endsWith(SITE_HOST)) return null;
    const path = decodeURIComponent(u.pathname).replace(/\/+$/, '');
    return path || '/';
  } catch {
    return null;
  }
}

// ---------- Google (conta de serviço → token OAuth via JWT assinado com WebCrypto) ----------

export async function googleAccessToken(saJson: string, scope = 'https://www.googleapis.com/auth/webmasters.readonly'): Promise<string> {
  const sa = JSON.parse(saJson) as { client_email: string; private_key: string; token_uri?: string };
  const tokenUri = sa.token_uri ?? 'https://oauth2.googleapis.com/token';
  const b64url = (data: ArrayBuffer | string) => {
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
    let bin = '';
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify({
    iss: sa.client_email, scope, aud: tokenUri, iat: now, exp: now + 3600,
  }))}`;
  const der = Uint8Array.from(atob(sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned));
  const res = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${unsigned}.${b64url(signature)}`,
  });
  const data = await res.json() as { access_token?: string; error_description?: string };
  if (!data.access_token) throw new Error(`Google recusou a conta de serviço: ${data.error_description ?? res.status}`);
  return data.access_token;
}

async function gscJson(token: string, url: string, body?: unknown) {
  const res = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const data = await res.json() as any;
  if (!res.ok) throw new Error(`Search Console: ${data?.error?.message ?? `HTTP ${res.status}`}`);
  return data;
}

async function fetchGoogle(saJson: string, start: string, end: string, week: Week) {
  const token = await googleAccessToken(saJson);
  const sites = await gscJson(token, 'https://www.googleapis.com/webmasters/v3/sites');
  const entries: { siteUrl: string; permissionLevel: string }[] = (sites.siteEntry ?? [])
    .filter((e: any) => e.siteUrl.includes(SITE_HOST) && e.permissionLevel !== 'siteUnverifiedUser');
  // Propriedade de domínio cobre http/https/www; senão, a de prefixo de URL.
  const site = entries.find((e) => e.siteUrl.startsWith('sc-domain:')) ?? entries[0];
  if (!site) throw new Error(`A conta de serviço não tem acesso a ${SITE_HOST} no Search Console (adicione-a em Usuários e permissões).`);
  const base = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(site.siteUrl)}/searchAnalytics/query`;

  const rows: Row[] = [];
  const weekly: Row[] = [];
  const types: [Source, string][] = [['google_web', 'web'], ['google_discover', 'discover'], ['google_news', 'googleNews']];
  for (const [source, type] of types) {
    const pages = async (startDate: string, endDate: string, target: Row[]) => {
      const data = await gscJson(token, base, { startDate, endDate, dimensions: ['page'], type, rowLimit: 1000, dataState: 'all' });
      for (const r of data.rows ?? []) {
        const path = toPath(r.keys[0]);
        if (path) target.push({ source, path, clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position ?? null });
      }
    };
    await pages(start, end, rows);
    await pages(week.start, week.end, weekly).catch(() => console.warn('Coleta semanal indisponível', source));
  }
  const q = await gscJson(token, base, { startDate: start, endDate: end, dimensions: ['query', 'page'], type: 'web', rowLimit: 2000, dataState: 'all' });
  const byQuery = new Map<string, QueryRow>();
  for (const r of q.rows ?? []) {
    const [query, page] = r.keys as [string, string];
    const prev = byQuery.get(query);
    if (!prev) {
      byQuery.set(query, { source: 'google_web', query, path: toPath(page), clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position });
    } else {
      // Soma as páginas da mesma consulta; a página guardada é a com mais impressões.
      const weighted = (prev.position ?? 0) * prev.impressions + r.position * r.impressions;
      prev.clicks += r.clicks; prev.impressions += r.impressions;
      prev.ctr = prev.impressions ? prev.clicks / prev.impressions : 0;
      prev.position = prev.impressions ? weighted / prev.impressions : prev.position;
    }
  }
  return { site: site.siteUrl, rows, weekly, queries: [...byQuery.values()] };
}

// ---------- Bing Webmaster (dados semanais; agrega as semanas do período) ----------

async function fetchBing(apiKey: string, startMs: number, week: Week) {
  const siteUrl = encodeURIComponent(`https://${SITE_HOST}/`);
  const get = async (method: string) => {
    const res = await fetch(`https://ssl.bing.com/webmaster/api.svc/json/${method}?siteUrl=${siteUrl}&apikey=${apiKey}`, {
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`Bing ${method}: HTTP ${res.status}`);
    return ((await res.json()) as { d?: any[] }).d ?? [];
  };
  const inPeriod = (x: any) => Number(/\d+/.exec(x.Date)?.[0] ?? 0) >= startMs;
  const aggregate = <T extends { clicks: number; impressions: number; position: number | null; ctr: number }>(
    items: any[], keyOf: (x: any) => string | null, make: (key: string) => T
  ) => {
    const map = new Map<string, T & { posWeight: number }>();
    for (const x of items.filter(inPeriod)) {
      const key = keyOf(x);
      if (!key) continue;
      const row = map.get(key) ?? { ...make(key), posWeight: 0 };
      row.clicks += x.Clicks; row.impressions += x.Impressions;
      if (x.AvgImpressionPosition > 0) row.posWeight += x.AvgImpressionPosition * x.Impressions;
      map.set(key, row);
    }
    return [...map.values()].map(({ posWeight, ...row }) => ({
      ...row, ctr: row.impressions ? row.clicks / row.impressions : 0, position: row.impressions && posWeight ? posWeight / row.impressions : null,
    })) as unknown as T[];
  };
  const [pages, queries] = await Promise.all([get('GetPageStats'), get('GetQueryStats')]);
  const rows = aggregate<Row>(pages, (x) => toPath(x.Query), (path) => ({ source: 'bing', path, clicks: 0, impressions: 0, ctr: 0, position: null }));
  const queryRows = aggregate<QueryRow>(queries, (x) => String(x.Query ?? '').trim().toLowerCase() || null,
    (query) => ({ source: 'bing', query, path: null, clicks: 0, impressions: 0, ctr: 0, position: null }));
  const weekly = aggregate<Row>(pages.filter(x => {
    const date = isoDate(Number(/\d+/.exec(x.Date)?.[0] ?? 0));
    return date >= week.start && date <= week.end;
  }), x => toPath(x.Query), path => ({ source: 'bing', path, clicks: 0, impressions: 0, ctr: 0, position: null }));
  return { rows, weekly, queries: queryRows };
}

// Preserva as duas janelas e soma URLs que normalizam para o mesmo caminho.
type Week = { start: string; end: string };
function withWeek(rows: Row[], weekly: Row[], week: Week) {
  const byPath = new Map<string, Row & { week_clicks: number; week_impressions: number; week_end: string }>();
  for (const r of [...rows, ...weekly]) {
    if (!byPath.has(r.path)) byPath.set(r.path, {
      ...r, clicks: 0, impressions: 0, ctr: 0, week_clicks: 0, week_impressions: 0, week_end: week.end,
    });
  }
  for (const r of rows) {
    const total = byPath.get(r.path)!;
    total.clicks += r.clicks;
    total.impressions += r.impressions;
    total.ctr = total.impressions ? total.clicks / total.impressions : 0;
  }
  for (const r of weekly) {
    const total = byPath.get(r.path)!;
    total.week_clicks += r.clicks;
    total.week_impressions += r.impressions;
  }
  return [...byPath.values()];
}

// ---------- Gravação ----------

async function replaceSource(client: SupabaseClient, table: 'search_performance' | 'search_queries', source: Source, rows: object[], runStart: string) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await client.from(table).upsert(rows.slice(i, i + 500));
    if (error) throw new Error(`${table}: ${error.message}`);
  }
  // Remove o que saiu da janela de 28 dias.
  await client.from(table).delete().eq('source', source).lt('updated_at', runStart);
}

export async function syncSearchPerformance(client: SupabaseClient, locals: unknown) {
  const runStart = new Date().toISOString();
  const week = { start: isoDate(Date.now() - 7 * DAY), end: isoDate(Date.now() - DAY) };
  const endMs = Date.now() - 2 * DAY; // o Search Console fecha os dados com ~2 dias de atraso
  const startMs = endMs - 27 * DAY;
  const period = { period_start: isoDate(startMs), period_end: isoDate(endMs) };
  const summary: Record<string, unknown> = { period };

  const saJson = getRuntimeEnv(locals, 'GSC_SERVICE_ACCOUNT');
  if (saJson) {
    try {
      const google = await fetchGoogle(saJson, period.period_start, period.period_end, week);
      for (const source of ['google_web', 'google_discover', 'google_news'] as const) {
        const rows = withWeek(google.rows.filter(r => r.source === source),
          google.weekly.filter(r => r.source === source), week).map((r) => ({ ...r, ...period, updated_at: runStart }));
        await replaceSource(client, 'search_performance', source, rows, runStart);
        summary[source] = { paginas: rows.length, cliques: rows.reduce((a, r) => a + r.clicks, 0), impressoes: rows.reduce((a, r) => a + r.impressions, 0) };
      }
      const queries = google.queries.map((q) => ({ ...q, period_end: period.period_end, updated_at: runStart }));
      await replaceSource(client, 'search_queries', 'google_web', queries, runStart);
      summary.google_site = google.site;
      summary.google_consultas = queries.length;
    } catch (e) {
      summary.google_erro = (e as Error).message;
    }
  } else {
    summary.google_erro = 'GSC_SERVICE_ACCOUNT não configurado';
  }

  const bingKey = getRuntimeEnv(locals, 'BING_WEBMASTER_API_KEY');
  if (bingKey) {
    try {
      const bing = await fetchBing(bingKey, startMs - 7 * DAY, week); // semanas que tocam o período
      await replaceSource(client, 'search_performance', 'bing', withWeek(bing.rows, bing.weekly, week).map((r) => ({ ...r, ...period, updated_at: runStart })), runStart);
      await replaceSource(client, 'search_queries', 'bing', bing.queries.map((q) => ({ ...q, period_end: period.period_end, updated_at: runStart })), runStart);
      summary.bing = { paginas: bing.rows.length, consultas: bing.queries.length, cliques: bing.rows.reduce((a, r) => a + r.clicks, 0) };
    } catch (e) {
      summary.bing_erro = (e as Error).message;
    }
  } else {
    summary.bing_erro = 'BING_WEBMASTER_API_KEY não configurado';
  }
  return summary;
}

// ---------- Leitura para o piloto ----------

export interface PautaPerformance {
  titulo: string; slug: string; trilha: string;
  clicks: number; impressions: number; ctr: number; discoverClicks: number; discoverImpressions: number;
}
export interface PerformanceInsights {
  winners: PautaPerformance[];
  lowCtr: PautaPerformance[];
  ignored: { titulo: string; trilha: string }[];
  trilhas: { trilha: string; pautas: number; clicks: number; impressions: number }[];
  opportunities: { query: string; impressions: number; clicks: number; position: number | null }[];
  hasData: boolean;
}

export async function performanceInsights(client: SupabaseClient): Promise<PerformanceInsights> {
  const [perf, queries, pautas] = await Promise.all([
    client.from('search_performance').select('source, path, clicks, impressions').like('path', '/pauta/%').limit(3000),
    client.from('search_queries').select('query, path, clicks, impressions, position').order('impressions', { ascending: false }).limit(300),
    client.from('pautas').select('slug, titulo, trilha, published_at').eq('status', 'published').lte('published_at', new Date().toISOString())
      .order('published_at', { ascending: false }).limit(300),
  ]);
  const bySlug = new Map<string, PautaPerformance>();
  for (const p of pautas.data ?? []) {
    bySlug.set(p.slug, { titulo: p.titulo, slug: p.slug, trilha: p.trilha, clicks: 0, impressions: 0, ctr: 0, discoverClicks: 0, discoverImpressions: 0 });
  }
  for (const r of perf.data ?? []) {
    const item = bySlug.get(String(r.path).replace(/^\/pauta\//, ''));
    if (!item) continue;
    item.clicks += r.clicks; item.impressions += r.impressions;
    if (r.source === 'google_discover') { item.discoverClicks += r.clicks; item.discoverImpressions += r.impressions; }
  }
  const all = [...bySlug.values()].map((p) => ({ ...p, ctr: p.impressions ? p.clicks / p.impressions : 0 }));
  const published = new Map((pautas.data ?? []).map((p) => [p.slug, Date.parse(p.published_at)]));
  const oldEnough = (slug: string) => Date.now() - (published.get(slug) ?? Date.now()) > 7 * DAY;

  const trilhaMap = new Map<string, { trilha: string; pautas: number; clicks: number; impressions: number }>();
  for (const p of all) {
    const t = trilhaMap.get(p.trilha) ?? { trilha: p.trilha, pautas: 0, clicks: 0, impressions: 0 };
    t.pautas += 1; t.clicks += p.clicks; t.impressions += p.impressions;
    trilhaMap.set(p.trilha, t);
  }
  const titles = all.map((p) => p.titulo.toLowerCase());
  return {
    winners: all.filter((p) => p.clicks > 0).sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions).slice(0, 8),
    lowCtr: all.filter((p) => p.impressions >= 100 && p.ctr < 0.02).sort((a, b) => b.impressions - a.impressions).slice(0, 6),
    ignored: all.filter((p) => p.impressions === 0 && oldEnough(p.slug)).slice(0, 8).map(({ titulo, trilha }) => ({ titulo, trilha })),
    trilhas: [...trilhaMap.values()].sort((a, b) => b.clicks - a.clicks),
    // Buscas em que o site já aparece, mas fora do topo: pauta nova (ou mais completa) pode capturar o clique.
    opportunities: (queries.data ?? [])
      // Só buscas que caem em páginas atuais (as do WordPress antigo saem do índice com o 410).
      .filter((q) => q.path && (q.path === '/' || q.path.startsWith('/pauta')))
      .filter((q) => q.impressions >= 10 && (q.position ?? 99) > 3 && (q.position ?? 0) <= 30 && !titles.some((t) => t.includes(String(q.query).toLowerCase())))
      .slice(0, 10).map((q) => ({ query: q.query, impressions: q.impressions, clicks: q.clicks, position: q.position })),
    hasData: (perf.data ?? []).length > 0,
  };
}

const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

/** Bloco de texto para o prompt de descoberta de pautas. Vazio quando ainda não há dados. */
export function discoveryBrief(ins: PerformanceInsights): string {
  if (!ins.hasData) return '';
  const lines: string[] = ['DESEMPENHO REAL DO OLHAPAUTA (Google Busca, Discover, Google News e Bing, últimos 28 dias). Use para escolher temas e ângulos com mais chance de clique:'];
  if (ins.winners.length) {
    lines.push('Pautas que MAIS trouxeram leitores (repita o tipo de tema, o recorte e a promessa, nunca o mesmo assunto sem fato novo):');
    ins.winners.forEach((p) => lines.push(`- ${p.titulo} [${p.trilha}] ${p.clicks} cliques, ${p.impressions} impressões${p.discoverClicks ? `, ${p.discoverClicks} do Discover` : ''}`));
  }
  if (ins.trilhas.some((t) => t.clicks > 0)) {
    lines.push(`Cliques por editoria: ${ins.trilhas.map((t) => `${t.trilha} ${t.clicks} (${t.pautas} pautas)`).join(', ')}.`);
  }
  if (ins.ignored.length) {
    lines.push('Pautas publicadas há mais de 7 dias SEM nenhuma impressão (evite esse tipo de tema ou recorte):');
    ins.ignored.forEach((p) => lines.push(`- ${p.titulo} [${p.trilha}]`));
  }
  if (ins.opportunities.length) {
    lines.push('Buscas em que o OlhaPauta já aparece, mas fora do topo (uma pauta com fato novo sobre elas pode ganhar o clique):');
    ins.opportunities.forEach((q) => lines.push(`- "${q.query}" (${q.impressions} impressões, posição ${q.position?.toFixed(0) ?? '?'})`));
  }
  return lines.join('\n');
}

/** Bloco de texto para o prompt de escrita: o que os títulos do site que convertem têm em comum. */
export function titleBrief(ins: PerformanceInsights): string {
  const good = ins.winners.filter((p) => p.impressions >= 20).sort((a, b) => b.ctr - a.ctr).slice(0, 5);
  if (!good.length && !ins.lowCtr.length) return '';
  const lines = ['TÍTULOS DO OLHAPAUTA COM DADO REAL DE CLIQUE (aprenda o padrão, não copie):'];
  good.forEach((p) => lines.push(`- converteu bem (${pct(p.ctr)} de cliques): ${p.titulo}`));
  ins.lowCtr.forEach((p) => lines.push(`- muita impressão e pouco clique (${pct(p.ctr)}): ${p.titulo}`));
  return lines.join('\n');
}

// ---------- Indexação no Google (URL Inspection API, grátis: 2.000 consultas por dia) ----------

const GSC_PROPERTY = 'sc-domain:olhapauta.com.br';

export interface IndexingStatus {
  checked: number;
  indexed: number;
  pending: { slug: string; titulo: string; state: string; ageHours: number }[];
}

/**
 * Situação de indexação das pautas publicadas entre 20 horas e 7 dias atrás (as mais novas ainda não deram tempo
 * ao Google). Usada no resumo diário para mostrar o gargalo e sugerir quais pedir no "Solicitar indexação".
 */
export async function indexingStatus(client: SupabaseClient, locals: unknown): Promise<IndexingStatus | null> {
  const saJson = getRuntimeEnv(locals, 'GSC_SERVICE_ACCOUNT');
  if (!saJson) return null;
  const now = Date.now();
  const { data: rows } = await client.from('pautas')
    .select('slug, titulo, published_at')
    .eq('status', 'published')
    .gte('published_at', new Date(now - 7 * 86_400_000).toISOString())
    .lte('published_at', new Date(now - 20 * 3_600_000).toISOString())
    .order('published_at', { ascending: false })
    .limit(40);
  if (!rows?.length) return { checked: 0, indexed: 0, pending: [] };
  const token = await googleAccessToken(saJson);
  const results: { slug: string; titulo: string; state: string; ageHours: number; ok: boolean }[] = [];
  const queue = [...rows];
  const worker = async () => {
    for (let row = queue.shift(); row; row = queue.shift()) {
      const res = await fetch('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ inspectionUrl: `https://olhapauta.com.br/pauta/${row.slug}`, siteUrl: GSC_PROPERTY, languageCode: 'pt-BR' }),
      });
      const data = await res.json().catch(() => ({})) as { inspectionResult?: { indexStatusResult?: { verdict?: string; coverageState?: string } } };
      const status = data.inspectionResult?.indexStatusResult;
      results.push({
        slug: row.slug, titulo: row.titulo,
        state: status?.coverageState ?? `erro HTTP ${res.status}`,
        ageHours: Math.round((now - Date.parse(row.published_at)) / 3_600_000),
        ok: status?.verdict === 'PASS',
      });
    }
  };
  await Promise.all(Array.from({ length: 5 }, worker));
  return {
    checked: results.length,
    indexed: results.filter((r) => r.ok).length,
    pending: results.filter((r) => !r.ok).sort((a, b) => b.ageHours - a.ageHours).map(({ ok: _ok, ...r }) => r),
  };
}
