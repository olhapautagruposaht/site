import type { APIRoute } from 'astro';
import { NOINDEX_HEADERS, getBotApiKeys, getServiceSupabase, isAdminAuthenticated } from '../../../lib/admin-auth';
import {
  advanceRun, brtNow, dueSlots, loadConfig, makeCaller, type AutopilotRun, type RunState, type SlotResult,
} from '../../../lib/autopilot';
import { getRuntimeEnv } from '../../../lib/env';
import { findCoveredTopic } from '../../../lib/editorial-duplicates';
import { draftAction } from '../admin/draft-actions';
import { POST as discoverRoute } from '../admin/discover';
import { POST as generateRoute } from '../admin/generate';
import { POST as imageRoute } from '../admin/generate-image';
import { POST as stockRoute } from '../admin/search-images';
import { POST as pautasRoute } from '../admin/pautas';

const BUDGET_MS = 75_000; // só começa outra etapa se a execução ainda estiver abaixo disso
const STALE_RUN_MS = 3 * 60_000; // execução "rodando" sem sinal há mais que isso pode ser retomada
const DEAD_RUN_MS = 45 * 60_000;

/**
 * Piloto automático em etapas. O Cron Trigger da Cloudflare (src/worker.ts) chama a cada 10 minutos; cada chamada avança a produção
 * (ideia → texto → capa e agendamento) por alguns minutos e guarda o estado. Nenhuma chamada espera 10 minutos.
 * Botão "Rodar agora": body { slot_id, force: true } inicia, { continue_run: true } continua.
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

  const body = (await request.json().catch(() => ({}))) as { slot_id?: string; force?: boolean; continue_run?: boolean };
  const config = await loadConfig(client);
  const now = new Date();
  const { dateKey } = brtNow(now);

  const { data: runRows, error: runError } = await client.from('autopilot_runs').select('*')
    .eq('run_date', dateKey).order('created_at', { ascending: false });
  if (runError) return respond({ ok: false, error: 'Aplique as migrations 007 e 008 no Supabase.' }, 500);
  const runs = (runRows ?? []) as AutopilotRun[];

  // Execuções que travaram de vez viram erro
  for (const run of runs.filter((r) => r.status === 'running')) {
    const last = Date.parse(run.updated_at ?? run.created_at);
    if (now.getTime() - last > DEAD_RUN_MS) {
      await client.from('autopilot_runs').update({ status: 'error', message: 'Execução travada, descartada.' }).eq('id', run.id);
      run.status = 'error';
    }
  }

  const manual = auth.via === 'cookie';
  // Temas descartados hoje por repetir assunto: a descoberta não sugere de novo.
  const discardedToday = runs.filter((r) => r.status === 'discarded' && r.titulo).map((r) => r.titulo as string);
  // Ângulos das últimas 12 pautas do piloto (qualquer dia): a escolha desconta o que se repete.
  const { data: angleRows } = await client.from('autopilot_runs').select('angulo')
    .eq('status', 'ok').not('angulo', 'is', null).order('created_at', { ascending: false }).limit(12);
  const recentAngles = (angleRows ?? []).map((r) => String(r.angulo));
  let run: AutopilotRun | undefined;

  const resumable = runs.find((r) => r.status === 'running' && r.state &&
    (manual && body.continue_run ? true : now.getTime() - Date.parse(r.updated_at ?? r.created_at) > STALE_RUN_MS));
  if (resumable) {
    run = resumable;
  } else if (manual && body.force && body.slot_id) {
    const slot = config.slots.find((x) => x.id === body.slot_id);
    if (!slot) return respond({ ok: false, error: 'Horário não encontrado.' }, 404);
    const state: RunState = { stage: 'idea', slot, attempts: 0, avoid: discardedToday, recentAngles };
    const { data } = await client.from('autopilot_runs')
      .insert({ run_date: dateKey, slot_id: slot.id, status: 'running', trilha: slot.trilha, state }).select('*').single();
    run = data as AutopilotRun;
  } else {
    if (!config.enabled) return respond({ ok: true, skipped: 'Piloto automático desligado.' });
    if (runs.some((r) => r.status === 'running')) return respond({ ok: true, skipped: 'Há uma produção em andamento.' });
    const slot = dueSlots(config, runs, now)[0];
    // Nos intervalos da produção, cada reserva consome uma das 12 tentativas do dia.
    if (!slot && !manual && config.mode === 'schedule') {
      const path = '/api/admin/draft-actions';
      const fix = makeCaller(new URL(request.url).origin, keys[0], { [path]: draftAction(true) }, { cookies, locals });
      const results: string[] = [];
      const started = Date.now();
      while (results.length < 2 && Date.now() - started < BUDGET_MS) {
        const queue = await client.from('pautas').select('id', { count: 'exact', head: true })
          .eq('status', 'published').gt('published_at', new Date().toISOString());
        if (queue.error) return respond({ ok: false, error: queue.error.message }, 503);
        if ((queue.count ?? 0) >= config.max_queue) break;
        const claim = await client.rpc('claim_autopilot_fix');
        if (claim.error) return respond({ ok: false, error: claim.error.message }, 503);
        if (!claim.data) break;
        let reason = 'Falha na correção automática.';
        try {
          const result = await fix(path, { id: claim.data, action: 'fix' });
          reason = result.data?.message || result.data?.error || reason;
        } catch (error) {
          if (error instanceof Error) reason = error.message;
        }
        const done = await client.rpc('finish_autopilot_fix', { p_id: claim.data, p_reason: reason });
        if (done.error) return respond({ ok: false, error: done.error.message }, 503);
        results.push(done.data);
      }
      return respond({ ok: true, fixes: results });
    }
    if (!slot) return respond({ ok: true, skipped: 'Nenhum horário pendente agora.' });
    const { count } = await client.from('pautas').select('id', { count: 'exact', head: true })
      .eq('status', 'published').gt('published_at', now.toISOString());
    if ((count ?? 0) >= config.max_queue) {
      await client.from('autopilot_runs').insert({
        run_date: dateKey, slot_id: slot.id, status: 'skipped', message: `Fila cheia: ${count} pautas já agendadas.`,
      });
      return respond({ ok: true, skipped: 'Fila de agendadas cheia.' });
    }
    const state: RunState = { stage: 'idea', slot, attempts: 0, avoid: discardedToday, recentAngles };
    const { data } = await client.from('autopilot_runs')
      .insert({ run_date: dateKey, slot_id: slot.id, status: 'running', trilha: slot.trilha, state }).select('*').single();
    run = data as AutopilotRun;
  }
  if (!run?.state) return respond({ ok: false, error: 'Não foi possível iniciar a produção.' }, 500);

  const call = makeCaller(new URL(request.url).origin, keys[0], {
    '/api/admin/discover': discoverRoute,
    '/api/admin/generate': generateRoute,
    '/api/admin/generate-image': imageRoute,
    '/api/admin/search-images': stockRoute,
    '/api/admin/pautas': pautasRoute,
  }, { cookies, locals });

  const started = Date.now();
  let state = run.state;
  let result: SlotResult | undefined;
  let lastError = '';
  while (!result && Date.now() - started < BUDGET_MS) {
    await client.from('autopilot_runs').update({ updated_at: new Date().toISOString() }).eq('id', run.id);
    try {
      const step = await advanceRun(call, config, state, (titulo, tags) => findCoveredTopic(client, titulo, tags));
      state = step.state;
      result = step.result;
      lastError = '';
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Falha inesperada.';
      const attempts = (state.attempts ?? 0) + 1;
      state = { ...state, attempts };
      if (attempts >= 2) {
        result = { status: 'error', titulo: state.idea?.titulo, trilha: state.idea?.trilha ?? state.slot.trilha, message: lastError };
      }
      break; // espera a próxima chamada para tentar de novo
    }
    await client.from('autopilot_runs').update({
      state, titulo: state.idea?.titulo ?? null, trilha: state.idea?.trilha ?? state.slot.trilha,
      message: `Etapa: ${state.stage === 'text' ? 'escrevendo o texto' : state.stage === 'finish' ? 'capa e agendamento' : 'buscando a notícia'}`,
      updated_at: new Date().toISOString(),
    }).eq('id', run.id);
  }

  if (!result) {
    await client.from('autopilot_runs').update({
      state, message: lastError ? `Tentando de novo: ${lastError}` : `Etapa: ${state.stage}`,
      // devolve a vaga rápido para a próxima chamada retomar
      updated_at: new Date(Date.now() - STALE_RUN_MS).toISOString(),
    }).eq('id', run.id);
    return respond({ ok: true, status: 'running', stage: state.stage, retry: lastError || undefined });
  }

  await client.from('autopilot_runs').update({
    status: result.status, titulo: result.titulo ?? state.idea?.titulo ?? null, trilha: result.trilha ?? state.slot.trilha,
    pauta_id: result.pauta_id ?? null, scheduled_label: result.scheduled_label ?? null, message: result.message ?? null,
    angulo: state.idea?.angulo_tipo ?? null,
    state: null, updated_at: new Date().toISOString(),
  }).eq('id', run.id);

  const token = getRuntimeEnv(locals, 'TELEGRAM_BOT_TOKEN');
  const chatId = getRuntimeEnv(locals, 'TELEGRAM_CHAT_ID');
  // Descartada por repetir assunto não gera aviso: o horário tenta outro tema sozinho.
  if (token && chatId && result.status !== 'skipped' && result.status !== 'discarded') {
    const label = state.slot.label;
    const text = result.status === 'ok'
      ? `✅ Piloto automático (${label}): "${result.titulo}" agendada para ${result.scheduled_label}.`
      : result.status === 'draft'
        ? `📝 Piloto automático (${label}): rascunho salvo para revisão. ${result.titulo ?? ''} ${result.message ?? ''}`
        : `⚠️ Piloto automático (${label}) falhou: ${result.message ?? 'erro'}`;
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
    }).catch(() => {});
  }

  return respond({ ok: result.status !== 'error', slot: state.slot.id, ...result });
};
