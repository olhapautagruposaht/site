import type { APIRoute } from 'astro';
import { NOINDEX_HEADERS, getBotApiKeys, getServiceSupabase, isAdminAuthenticated } from '../../../lib/admin-auth';
import { brtNow, dueSlots, loadConfig, makeCaller, produceForSlot, type AutopilotRun } from '../../../lib/autopilot';
import { getRuntimeEnv } from '../../../lib/env';
import { POST as discoverRoute } from '../admin/discover';
import { POST as generateRoute } from '../admin/generate';
import { POST as imageRoute } from '../admin/generate-image';
import { POST as pautasRoute } from '../admin/pautas';

/**
 * Piloto automático: chamado a cada 20 min pelo GitHub Actions. Produz no máximo UMA pauta por chamada
 * (o horário vencido mais antigo) para caber no tempo de execução. "force" + slot_id roda um horário agora.
 */
export const POST: APIRoute = async ({ request, cookies, locals }) => {
  const respond = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS } });
  const auth = await isAdminAuthenticated(request, cookies, locals);
  if (!auth.ok) return respond({ ok: false, error: auth.error }, 401);
  const { client, error } = getServiceSupabase(locals);
  if (!client) return respond({ ok: false, error }, 500);

  const keys = Object.values(getBotApiKeys(locals));
  if (!keys.length) return respond({ ok: false, error: 'Configure ADMIN_API_KEY ou ADMIN_API_KEYS no Worker.' }, 500);

  const body = (await request.json().catch(() => ({}))) as { slot_id?: string; force?: boolean };
  const config = await loadConfig(client);
  const now = new Date();
  const { dateKey } = brtNow(now);

  const { data: runRows, error: runError } = await client.from('autopilot_runs').select('*')
    .eq('run_date', dateKey).order('created_at', { ascending: false });
  if (runError) return respond({ ok: false, error: 'Rode a migration 007_autopilot.sql no Supabase.' }, 500);
  const runs = (runRows ?? []) as AutopilotRun[];

  let slot;
  if (body.force && body.slot_id && auth.via === 'cookie') {
    slot = config.slots.find((s) => s.id === body.slot_id);
    if (!slot) return respond({ ok: false, error: 'Horário não encontrado.' }, 404);
  } else {
    if (!config.enabled) return respond({ ok: true, skipped: 'Piloto automático desligado.' });
    slot = dueSlots(config, runs, now)[0];
    if (!slot) return respond({ ok: true, skipped: 'Nenhum horário pendente agora.' });

    const { count } = await client.from('pautas').select('id', { count: 'exact', head: true })
      .eq('status', 'published').gt('published_at', now.toISOString());
    if ((count ?? 0) >= config.max_queue) {
      await client.from('autopilot_runs').insert({
        run_date: dateKey, slot_id: slot.id, status: 'skipped', message: `Fila cheia: ${count} pautas já agendadas.`,
      });
      return respond({ ok: true, skipped: 'Fila de agendadas cheia.' });
    }
  }

  const { data: started } = await client.from('autopilot_runs')
    .insert({ run_date: dateKey, slot_id: slot.id, status: 'running', trilha: slot.trilha }).select('id').single();

  const call = makeCaller(new URL(request.url).origin, keys[0], {
    '/api/admin/discover': discoverRoute,
    '/api/admin/generate': generateRoute,
    '/api/admin/generate-image': imageRoute,
    '/api/admin/pautas': pautasRoute,
  }, { cookies, locals });
  let result;
  try {
    result = await produceForSlot(call, config, slot);
  } catch (err) {
    result = { status: 'error' as const, message: err instanceof Error ? err.message : 'Falha inesperada.' };
  }

  if (started?.id) {
    await client.from('autopilot_runs').update({
      status: result.status, titulo: result.titulo ?? null, trilha: result.trilha ?? slot.trilha,
      pauta_id: result.pauta_id ?? null, scheduled_label: result.scheduled_label ?? null, message: result.message ?? null,
    }).eq('id', started.id);
  }

  const token = getRuntimeEnv(locals, 'TELEGRAM_BOT_TOKEN');
  const chatId = getRuntimeEnv(locals, 'TELEGRAM_CHAT_ID');
  if (token && chatId && result.status !== 'skipped') {
    const text = result.status === 'ok'
      ? `✅ Piloto automático (${slot.label}): "${result.titulo}" agendada para ${result.scheduled_label}.`
      : result.status === 'draft'
        ? `📝 Piloto automático (${slot.label}): rascunho salvo para revisão. ${result.titulo ?? ''} ${result.message ?? ''}`
        : `⚠️ Piloto automático (${slot.label}) falhou: ${result.message ?? 'erro'}`;
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
    }).catch(() => {});
  }

  return respond({ ok: result.status !== 'error', slot: slot.id, ...result });
};
