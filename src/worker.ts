/**
 * Entrada do Worker: mantém o fetch do Astro e adiciona o handler `scheduled` (Cron Trigger da Cloudflare).
 * Um único gatilho a cada 10 minutos decide o que rodar. As rotas são chamadas por dentro do próprio Worker
 * (sem sair para a internet), com uma das chaves admin do ambiente.
 */
import astro from '@astrojs/cloudflare/entrypoints/server';

type Env = Record<string, unknown> & { ADMIN_API_KEY?: string; ADMIN_API_KEYS?: string };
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
  if (!key) { console.error(`[cron] ${path}: nenhuma chave admin configurada no Worker`); return; }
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
  } catch (e) {
    console.error(`[cron] ${path} falhou: ${(e as Error).message}`);
  }
}

export default {
  fetch: astro.fetch,
  async scheduled(event: { scheduledTime: number }, env: Env, ctx: Ctx) {
    const d = new Date(event.scheduledTime);
    const m = d.getUTCMinutes();
    const jobs: Promise<void>[] = [call(env, ctx, '/api/cron/autopilot')];
    if (m % 30 === 0) jobs.push(call(env, ctx, '/api/cron/trends')); // tendências a cada 30 min
    // Avisa o IndexNow 10 min depois de cada horário de publicação (que cai em :00 ou :30, de 07:30 a 20:30 BRT).
    // O endpoint só considera pautas publicadas nos últimos 25 min, então cada pauta é avisada uma única vez.
    if (m === 10 || m === 40) {
      jobs.push(call(env, ctx, '/api/cron/publish-ping'));
    }
    ctx.waitUntil(Promise.all(jobs));
  },
};
