/**
 * Entrada do Worker: mantém o fetch do Astro e adiciona o handler `scheduled` (Cron Trigger da Cloudflare).
 * Um único gatilho a cada 10 minutos decide o que rodar. As rotas são chamadas por dentro do próprio Worker
 * (sem sair para a internet), com uma das chaves admin do ambiente.
 */
import astro from '@astrojs/cloudflare/entrypoints/server';
import { withEdgeCache } from './lib/edge-cache';

type KV = { get(key: string): Promise<string | null>; put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void> };
type Env = Record<string, unknown> & {
  ADMIN_API_KEY?: string; ADMIN_API_KEYS?: string; TELEGRAM_BOT_TOKEN?: string; TELEGRAM_CHAT_ID?: string; SESSION?: KV;
};

/**
 * Alerta no Telegram quando uma rota do cron falha (HTTP 5xx ou exceção). No máximo um aviso por rota a cada hora,
 * guardado no KV, para uma falha que se repete a cada 10 minutos não virar spam.
 */
async function alert(env: Env, path: string, detail: string): Promise<void> {
  const token = typeof env.TELEGRAM_BOT_TOKEN === 'string' ? env.TELEGRAM_BOT_TOKEN : '';
  const chatId = typeof env.TELEGRAM_CHAT_ID === 'string' ? env.TELEGRAM_CHAT_ID : '';
  if (!token || !chatId) return;
  const lockKey = `alert:${path}`;
  try {
    if (env.SESSION && await env.SESSION.get(lockKey)) return;
    await env.SESSION?.put(lockKey, '1', { expirationTtl: 3600 });
  } catch { /* sem KV: alerta assim mesmo */ }
  const text = `⚠️ OlhaPauta: o cron ${path} falhou.\n${detail.slice(0, 500)}\nPróximo aviso desta rota em até 1h se continuar falhando.`;
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(5000),
    });
  } catch (e) {
    console.error(`[cron] alerta do Telegram falhou: ${(e as Error).message}`);
  }
}
type Ctx = { waitUntil(p: Promise<unknown>): void; passThroughOnException?(): void };

function pickKey(env: Env): string {
  if (typeof env.ADMIN_API_KEY === 'string' && env.ADMIN_API_KEY) return env.ADMIN_API_KEY;
  try {
    const parsed = JSON.parse(String(env.ADMIN_API_KEYS ?? ''));
    const list = Array.isArray(parsed) ? parsed.map((x) => x?.key ?? x?.value) : Object.values(parsed);
    const found = list.find((v) => typeof v === 'string' && v.length >= 24);
    if (typeof found === 'string') return found;
  } catch { /* sem chaves válidas */ }
  return '';
}

async function call(env: Env, ctx: Ctx, path: string): Promise<void> {
  const key = pickKey(env);
  if (!key) {
    console.error(`[cron] ${path}: nenhuma chave admin configurada no Worker`);
    await alert(env, path, 'Nenhuma chave admin (ADMIN_API_KEY) configurada no Worker.');
    return;
  }
  const request = new Request(`https://olhapauta.com.br${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: '{}',
  });
  const started = Date.now();
  try {
    const res = await astro.fetch(request, env, ctx);
    const text = (await res.text()).slice(0, 300);
    console.log(`[cron] ${path} -> ${res.status} em ${Date.now() - started}ms ${text}`);
    if (res.status >= 500) await alert(env, path, `HTTP ${res.status}: ${text}`);
  } catch (e) {
    console.error(`[cron] ${path} falhou: ${(e as Error).message}`);
    await alert(env, path, (e as Error).message);
  }
}

export default {
  // Páginas públicas passam pelo cache de borda (src/lib/edge-cache.ts); admin e API vão direto ao Astro.
  fetch(request: Request, env: Env, ctx: Ctx) {
    return withEdgeCache(request, ctx, (req) => astro.fetch(req, env as never, ctx as never));
  },
  async scheduled(event: { scheduledTime: number }, env: Env, ctx: Ctx) {
    const d = new Date(event.scheduledTime);
    const m = d.getUTCMinutes();
    const jobs: Promise<void>[] = [call(env, ctx, '/api/cron/autopilot')];
    if (m % 30 === 0) jobs.push(call(env, ctx, '/api/cron/trends')); // tendências a cada 30 min
    // Avisa o IndexNow 10 min depois de cada horário de publicação (que cai em :00 ou :30, de 07:30 a 20:30 BRT).
    // O endpoint considera as pautas publicadas nos últimos 30 min; o envio às redes tem trava no KV contra repetição.
    if (m === 10 || m === 40) {
      jobs.push(call(env, ctx, '/api/cron/publish-ping'));
    }
    // Desempenho no Google Search Console e no Bing: 1x por dia, 06:20 BRT (antes do primeiro horário do piloto).
    const h = d.getUTCHours();
    if (h === 9 && m === 20) jobs.push(call(env, ctx, '/api/cron/search-performance'));
    // Troca das capas antigas: a cada 20 min entre 21h e 4h BRT, logo após a cota diária de imagens renovar.
    if (h < 7 && m % 20 === 0) jobs.push(call(env, ctx, '/api/cron/covers'));
    // Resumo diário no Telegram às 23h30 BRT.
    if (h === 2 && m === 30) jobs.push(call(env, ctx, '/api/cron/daily-report'));
    ctx.waitUntil(Promise.all(jobs));
  },
};
