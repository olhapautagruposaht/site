import type { APIRoute } from 'astro';
import { NOINDEX_HEADERS, getServiceSupabase, isAdminAuthenticated } from '../../../lib/admin-auth';
import { getRuntimeEnv } from '../../../lib/env';
import { runTrendWatch } from '../../../lib/trends';

/** Watchdog de tendências: chamado a cada 30 minutos pelo GitHub Actions (.github/workflows/editorial-cron.yml). */
export const POST: APIRoute = async ({ request, cookies, locals }) => {
  const respond = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS } });
  const auth = await isAdminAuthenticated(request, cookies, locals);
  if (!auth.ok) return respond({ ok: false, error: auth.error }, 401);
  const { client, error } = getServiceSupabase(locals);
  if (!client) return respond({ ok: false, error }, 500);

  const token = getRuntimeEnv(locals, 'TELEGRAM_BOT_TOKEN');
  const chatId = getRuntimeEnv(locals, 'TELEGRAM_CHAT_ID');
  try {
    const result = await runTrendWatch(client, {
      youtubeKey: getRuntimeEnv(locals, 'YOUTUBE_API_KEY'),
      bluesky: getRuntimeEnv(locals, 'BLUESKY_HANDLE') && getRuntimeEnv(locals, 'BLUESKY_APP_PASSWORD')
        ? { handle: getRuntimeEnv(locals, 'BLUESKY_HANDLE')!, password: getRuntimeEnv(locals, 'BLUESKY_APP_PASSWORD')! }
        : undefined,
      telegram: token && chatId ? { token, chatId } : undefined,
    });
    return respond({ ok: true, ...result });
  } catch (err) {
    return respond({ ok: false, error: err instanceof Error ? err.message : 'Falha no watchdog.' }, 500);
  }
};
