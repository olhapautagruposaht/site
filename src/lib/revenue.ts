import { getRuntimeEnv } from './env';
import { googleAccessToken } from './search-performance';

/**
 * Leitores (Google Analytics 4) e receita (AdSense) do dia, para o resumo diário no Telegram.
 *
 * Analytics: a mesma conta de serviço do Search Console (GSC_SERVICE_ACCOUNT), com acesso de Leitor na
 * propriedade do GA4. GA4_PROPERTY_ID é opcional: sem ele, acha a propriedade pelo código de medição do site.
 *
 * AdSense: o Google não aceita conta de serviço no AdSense, então usa OAuth da conta do dono
 * (ADSENSE_CLIENT_ID, ADSENSE_CLIENT_SECRET e ADSENSE_REFRESH_TOKEN, só leitura).
 *
 * Tudo é opcional: sem as credenciais, a função devolve null e o resumo segue sem a seção.
 */

export interface ReadersToday {
  sessions: number;
  pageViews: number;
  pagesPerSession: number;
  avgSessionSeconds: number;
  topPages: { path: string; views: number }[];
}

export interface RevenueToday {
  currency: string;
  today: number;
  pageRpm: number;
  pageViews: number;
  monthToDate: number;
}

const num = (v: unknown) => Number(v ?? 0) || 0;

// Código de medição do site (o mesmo do BaseLayout). A propriedade certa é a que tem um fluxo com esse código:
// a conta de serviço pode enxergar propriedades de outros sites.
const SITE_MEASUREMENT_ID = import.meta.env.PUBLIC_GA_MEASUREMENT_ID || 'G-FYRPWM4X4W';

async function ga4PropertyId(token: string, configured: string): Promise<string> {
  if (configured) return configured.replace(/^properties\//, '');
  const auth = { headers: { Authorization: `Bearer ${token}` } };
  const res = await fetch('https://analyticsadmin.googleapis.com/v1beta/accountSummaries', auth);
  const data = await res.json() as { accountSummaries?: { propertySummaries?: { property: string }[] }[]; error?: { message?: string } };
  if (!res.ok) throw new Error(`Analytics: ${data.error?.message ?? res.status}`);
  const props = (data.accountSummaries ?? []).flatMap((a) => a.propertySummaries ?? []);
  for (const p of props) {
    const streams = await fetch(`https://analyticsadmin.googleapis.com/v1beta/${p.property}/dataStreams`, auth)
      .then((r) => r.json() as Promise<{ dataStreams?: { webStreamData?: { measurementId?: string } }[] }>)
      .catch(() => ({ dataStreams: [] }));
    if ((streams.dataStreams ?? []).some((st) => st.webStreamData?.measurementId === SITE_MEASUREMENT_ID)) {
      return p.property.replace(/^properties\//, '');
    }
  }
  throw new Error(`Analytics: a conta de serviço ainda não tem acesso à propriedade do OlhaPauta (${SITE_MEASUREMENT_ID}).`);
}

async function ga4Report(token: string, propertyId: string, body: unknown) {
  const res = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json() as { rows?: { dimensionValues?: { value: string }[]; metricValues?: { value: string }[] }[]; error?: { message?: string } };
  if (!res.ok) throw new Error(`Analytics: ${data.error?.message ?? res.status}`);
  return data.rows ?? [];
}

export async function readersToday(locals: unknown): Promise<ReadersToday | null> {
  const saJson = getRuntimeEnv(locals, 'GSC_SERVICE_ACCOUNT');
  if (!saJson) return null;
  const token = await googleAccessToken(saJson, 'https://www.googleapis.com/auth/analytics.readonly');
  const propertyId = await ga4PropertyId(token, getRuntimeEnv(locals, 'GA4_PROPERTY_ID') ?? '');
  const dateRanges = [{ startDate: 'today', endDate: 'today' }];
  const [totals, pages] = await Promise.all([
    ga4Report(token, propertyId, {
      dateRanges,
      metrics: [{ name: 'sessions' }, { name: 'screenPageViews' }, { name: 'screenPageViewsPerSession' }, { name: 'averageSessionDuration' }],
    }),
    ga4Report(token, propertyId, {
      dateRanges,
      dimensions: [{ name: 'pagePath' }],
      metrics: [{ name: 'screenPageViews' }],
      orderBys: [{ metric: { metricName: 'screenPageViews' }, desc: true }],
      limit: 3,
    }),
  ]);
  const m = totals[0]?.metricValues ?? [];
  return {
    sessions: num(m[0]?.value),
    pageViews: num(m[1]?.value),
    pagesPerSession: num(m[2]?.value),
    avgSessionSeconds: num(m[3]?.value),
    topPages: pages.map((r) => ({ path: r.dimensionValues?.[0]?.value ?? '', views: num(r.metricValues?.[0]?.value) })),
  };
}

async function adsenseToken(locals: unknown): Promise<string | null> {
  const clientId = getRuntimeEnv(locals, 'ADSENSE_CLIENT_ID');
  const clientSecret = getRuntimeEnv(locals, 'ADSENSE_CLIENT_SECRET');
  const refreshToken = getRuntimeEnv(locals, 'ADSENSE_REFRESH_TOKEN');
  if (!clientId || !clientSecret || !refreshToken) return null;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken }),
  });
  const data = await res.json() as { access_token?: string; error_description?: string; error?: string };
  if (!data.access_token) throw new Error(`AdSense: autorização recusada (${data.error_description ?? data.error ?? res.status})`);
  return data.access_token;
}

async function adsenseReport(token: string, account: string, dateRange: string, metrics: string[]) {
  const url = new URL(`https://adsense.googleapis.com/v2/${account}/reports:generate`);
  url.searchParams.set('dateRange', dateRange);
  for (const m of metrics) url.searchParams.append('metrics', m);
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  const data = await res.json() as { totals?: { cells?: { value?: string }[] }; headers?: { currencyCode?: string }[]; error?: { message?: string } };
  if (!res.ok) throw new Error(`AdSense: ${data.error?.message ?? res.status}`);
  return { cells: (data.totals?.cells ?? []).map((c) => num(c.value)), currency: data.headers?.find((h) => h.currencyCode)?.currencyCode ?? '' };
}

export async function revenueToday(locals: unknown): Promise<RevenueToday | null> {
  const token = await adsenseToken(locals);
  if (!token) return null;
  const accRes = await fetch('https://adsense.googleapis.com/v2/accounts', { headers: { Authorization: `Bearer ${token}` } });
  const accData = await accRes.json() as { accounts?: { name: string }[]; error?: { message?: string } };
  if (!accRes.ok) throw new Error(`AdSense: ${accData.error?.message ?? accRes.status}`);
  const account = accData.accounts?.[0]?.name;
  if (!account) throw new Error('AdSense: nenhuma conta encontrada.');
  const [today, month] = await Promise.all([
    adsenseReport(token, account, 'TODAY', ['ESTIMATED_EARNINGS', 'PAGE_VIEWS_RPM', 'PAGE_VIEWS']),
    adsenseReport(token, account, 'MONTH_TO_DATE', ['ESTIMATED_EARNINGS']),
  ]);
  return {
    currency: today.currency || month.currency,
    today: today.cells[0] ?? 0,
    pageRpm: today.cells[1] ?? 0,
    pageViews: today.cells[2] ?? 0,
    monthToDate: month.cells[0] ?? 0,
  };
}

export const money = (value: number, currency: string) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: currency || 'BRL' }).format(value);
