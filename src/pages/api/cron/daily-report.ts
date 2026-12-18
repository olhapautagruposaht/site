import type { APIRoute } from 'astro';
import { NOINDEX_HEADERS, getServiceSupabase, isAdminAuthenticated } from '../../../lib/admin-auth';
import { getRuntimeEnv } from '../../../lib/env';
import { reportAngles, reportPerformance } from '../../../lib/angle-report';
import { LEGACY_COVER_FILTER } from '../../../lib/legacy-covers';
import { money, readersToday, revenueToday } from '../../../lib/revenue';
import { indexingStatus } from '../../../lib/search-performance';

/**
 * Resumo diário no Telegram (23h30 de Brasília), para acompanhar o OlhaPauta sem abrir o site:
 * pautas publicadas hoje, agendadas para amanhã, rascunhos e falhas do piloto, desempenho no Google
 * e novos assinantes. Só envia com TELEGRAM_BOT_TOKEN e TELEGRAM_CHAT_ID configurados no Worker.
 */
const respond = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS } });

const brtDayBounds = (offsetDays = 0) => {
  const now = new Date(Date.now() - 3 * 3600_000);
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offsetDays, 3, 0);
  return { start: new Date(start).toISOString(), end: new Date(start + 86_400_000).toISOString(), key: new Date(start).toISOString().slice(0, 10) };
};

export const POST: APIRoute = async ({ request, cookies, locals }) => {
  const auth = await isAdminAuthenticated(request, cookies, locals);
  if (!auth.ok) return respond({ ok: false, error: auth.error }, 401);
  const { client, error } = getServiceSupabase(locals);
  if (!client) return respond({ ok: false, error }, 500);

  const today = brtDayBounds(0);
  const tomorrow = brtDayBounds(1);
  const [published, scheduled, runs, perf, subs, pushSubs, oldCovers, fixes] = await Promise.all([
    client.from('pautas').select('titulo, slug').eq('status', 'published').gte('published_at', today.start).lt('published_at', today.end).lte('published_at', new Date().toISOString()),
    client.from('pautas').select('id', { count: 'exact', head: true }).eq('status', 'published').gte('published_at', tomorrow.start).lt('published_at', tomorrow.end),
    client.from('autopilot_runs').select('status, message').eq('run_date', today.key),
    reportPerformance(client).catch(err => { console.warn('[resumo]', err.message); return []; }),
    client.from('newsletter_subscribers').select('id', { count: 'exact', head: true }).gte('created_at', today.start),
    client.from('push_subscriptions').select('endpoint', { count: 'exact', head: true }),
    client.from('pautas').select('id', { count: 'exact', head: true }).eq('status', 'published').or(LEGACY_COVER_FILTER),
    client.from('autopilot_fixes').select('result').gte('started_at', today.start).lt('started_at', today.end),
  ]);

  // Leitores (Analytics) e receita (AdSense): opcionais; uma falha vira uma linha de aviso, não derruba o resumo.
  const [angles, readers, revenue, indexing] = await Promise.all([
    reportAngles(client, perf).catch(err => { console.warn('[resumo] Ângulos', err.message); return []; }),
    readersToday(locals).catch((e: Error) => e),
    revenueToday(locals).catch((e: Error) => e),
    indexingStatus(client, locals).catch((e: Error) => e),
  ]);
  // Indexação: o gargalo de um site novo. Lista as pautas paradas para o "Solicitar indexação" do Search Console.
  const indexLines: string[] = [];
  if (indexing instanceof Error) indexLines.push(`⚠️ Indexação: ${indexing.message.slice(0, 160)}`);
  else if (indexing && indexing.checked) {
    indexLines.push(`🔎 Indexação no Google: ${indexing.indexed} de ${indexing.checked} pautas de 1 a 7 dias`);
    const stuck = indexing.pending.slice(0, 5);
    if (stuck.length) {
      indexLines.push('Peça indexação no Search Console (Inspeção de URL → Solicitar indexação):');
      for (const p of stuck) indexLines.push(`• ${p.ageHours}h · ${p.state} · https://olhapauta.com.br/pauta/${p.slug}`);
    }
  }
  const mmss = (s: number) => `${Math.floor(s / 60)}min${String(Math.round(s % 60)).padStart(2, '0')}`;
  const moneyLines: string[] = [];
  if (revenue instanceof Error) moneyLines.push(`⚠️ ${revenue.message.slice(0, 160)}`);
  else if (revenue) moneyLines.push(
    `💰 AdSense hoje: ${money(revenue.today, revenue.currency)} · RPM ${money(revenue.pageRpm, revenue.currency)} · mês: ${money(revenue.monthToDate, revenue.currency)}`,
  );
  if (readers instanceof Error) moneyLines.push(`⚠️ ${readers.message.slice(0, 160)}`);
  else if (readers) moneyLines.push(
    `👥 Leitores hoje: ${readers.sessions} visitas · ${readers.pageViews} páginas · ${readers.pagesPerSession.toFixed(2).replace('.', ',')} páginas por visita · ${mmss(readers.avgSessionSeconds)} por visita`,
    ...readers.topPages.filter((p) => p.views > 0).map((p) => `• ${p.views} views · ${p.path.length > 70 ? `${p.path.slice(0, 70)}…` : p.path}`),
  );

  const count = (status: string) => (runs.data ?? []).filter((r) => r.status === status).length;
  const rows = perf;
  const sum = (source: string, field: 'clicks' | 'impressions') => rows.filter((r) => r.source === source).reduce((a, r) => a + r[field], 0);
  const bySlug = new Map<string, number>();
  for (const r of rows) bySlug.set(r.path, (bySlug.get(r.path) ?? 0) + r.clicks);
  const top = [...bySlug.entries()].filter(([, c]) => c > 0).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const errors = (runs.data ?? []).filter((r) => r.status === 'error').map((r) => r.message).filter(Boolean).slice(0, 2);

  const lines = [
    `📰 OlhaPauta, resumo de ${today.key.split('-').reverse().join('/')}`,
    '',
    `Publicadas hoje: ${published.data?.length ?? 0}`,
    `Agendadas para amanhã: ${scheduled.count ?? 0}`,
    `Piloto: ${count('ok')} agendadas, ${count('draft')} rascunhos, ${count('discarded')} descartadas por repetir assunto, ${count('error')} falhas, ${count('skipped')} puladas`,
    fixes.error ? 'Correções automáticas indisponíveis.' :
      `Rascunhos corrigidos sozinhos: ${fixes.data.filter(f => f.result === 'scheduled').length} agendados, ${fixes.data.filter(f => f.result === 'archived').length} arquivados`,
    ...(errors.length ? [`Falhas: ${errors.join(' | ').slice(0, 300)}`] : []),
    ...(moneyLines.length ? ['', ...moneyLines] : []),
    ...(indexLines.length ? ['', ...indexLines] : []),
    '',
    `Google (28 dias): Discover ${sum('google_discover', 'clicks')} cliques / ${sum('google_discover', 'impressions')} impressões · Busca ${sum('google_web', 'clicks')} / ${sum('google_web', 'impressions')} · News ${sum('google_news', 'clicks')}`,
    ...(top.length ? ['Mais clicadas:', ...top.map(([path, c]) => `• ${c} cliques · olhapauta.com.br${path}`)] : []),
    '',
    ...(angles.length ? ['Ângulos (28 dias)', ...angles, ''] : []),
    `Novos assinantes hoje: ${subs.count ?? 0}`,
    `Inscritos no alerta do navegador: ${pushSubs.count ?? "indisponível"}`,
    ...((oldCovers.count ?? 0) > 0 ? [`Capas antigas na fila de troca: ${oldCovers.count}`] : []),
  ];
  // Bloco pronto para colar no canal do WhatsApp (que não tem API oficial para envio automático).
  const forWhatsApp = (published.data ?? []).slice(0, 4);
  if (forWhatsApp.length) {
    lines.push('', '• • •', '📲 Para o canal do WhatsApp (copie daqui para baixo):', '', '*Hoje no OlhaPauta*', '');
    for (const p of forWhatsApp) lines.push(`🔴 ${p.titulo}`, `https://olhapauta.com.br/pauta/${p.slug}`, '');
  }
  const text = lines.join('\n').replace(/[–—]/g, '-');

  const token = getRuntimeEnv(locals, 'TELEGRAM_BOT_TOKEN');
  const chatId = getRuntimeEnv(locals, 'TELEGRAM_CHAT_ID');
  if (new URL(request.url).searchParams.has('dry')) return respond({ ok: true, enviado: false, motivo: 'teste (dry)', text });
  if (!token || !chatId) return respond({ ok: true, enviado: false, motivo: 'Telegram não configurado', text });
  // O Telegram aceita até 4096 caracteres por mensagem. Se necessário, separa o bloco para WhatsApp.
  const divider = text.indexOf('• • •');
  const parts = text.length > 4096 && divider > 0 ? [text.slice(0, divider), text.slice(divider)] : [text];
  for (const part of parts) {
    const sent = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: part, disable_web_page_preview: true }),
    });
    if (!sent.ok) return respond({ ok: false, enviado: false, text });
  }
  return respond({ ok: true, enviado: true, text });
};
