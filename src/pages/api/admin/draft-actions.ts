import type { APIRoute } from 'astro';
import { NOINDEX_HEADERS, getBotApiKeys, getServiceSupabase, isAdminAuthenticated } from '../../../lib/admin-auth';
import { REDACAO_CARGO, REDACAO_NOME } from '../../../data/site';
import { isDuplicateBlocker, loadConfig, makeCaller } from '../../../lib/autopilot';
import { findCoveredTopic } from '../../../lib/editorial-duplicates';
import { titleSlug } from '../../../lib/editorial-validator';
import { POST as generateRoute } from './generate';
import { POST as pautasRoute } from './pautas';

/**
 * Ações de um rascunho no /admin:
 * - archive: tira da lista (status arquivada; nada é apagado).
 * - fix: reescreve com IA usando as fontes do rascunho; se passar na revisão, agenda no próximo horário livre,
 *   senão guarda a versão melhorada como rascunho com o novo motivo. Assunto repetido é arquivado.
 */
export const draftAction = (automatic = false): APIRoute => async ({ request, cookies, locals }) => {
  const respond = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS } });
  const auth = await isAdminAuthenticated(request, cookies, locals);
  if (!auth.ok) return respond({ ok: false, error: auth.error }, 401);
  const { client, error } = getServiceSupabase(locals);
  if (!client) return respond({ ok: false, error }, 500);

  const body = (await request.json().catch(() => ({}))) as { id?: string; action?: string };
  if (!body.id || !['archive', 'fix'].includes(body.action ?? '')) return respond({ ok: false, error: 'Informe id e ação.' }, 400);

  const { data: draft, error: loadErr } = await client.from('pautas').select('*').eq('id', body.id).maybeSingle();
  if (loadErr) return respond({ ok: false, error: loadErr.message }, 503);
  if (!draft || draft.status !== 'draft') return respond({ ok: false, error: 'Rascunho não encontrado.' }, 404);

  const setReason = (message: string) =>
    client.from('autopilot_runs').update({ message }).eq('pauta_id', String(draft.id)).eq('status', 'draft');
  const archive = async (reason?: string) => {
    // No cron, a função finish_autopilot_fix arquiva e registra o motivo na mesma transação.
    if (automatic) return respond({ ok: true, result: 'archive', message: reason });
    const { error: upErr } = await client.from('pautas').update({ status: 'archived' }).eq('id', draft.id).eq('status', 'draft');
    if (upErr) return respond({ ok: false, error: upErr.message }, 500);
    return respond({ ok: true, result: 'archived', message: reason ?? 'Arquivada.' });
  };

  if (body.action === 'archive') return archive();

  const covered = await findCoveredTopic(client, draft.titulo, draft.tags ?? [], draft.id);
  if (covered) return archive(`Arquivada por repetir assunto. ${covered.message}`);

  const keys = Object.values(getBotApiKeys(locals));
  if (!keys.length) return respond({ ok: false, error: 'Configure ADMIN_API_KEY no Worker.' }, 500);
  const call = makeCaller(new URL(request.url).origin, keys[0], {
    '/api/admin/generate': generateRoute,
    '/api/admin/pautas': pautasRoute,
  }, { cookies, locals });

  const gen = await call('/api/admin/generate', {
    topic: `${draft.titulo}. ${draft.subtitulo ?? ''}`.slice(0, 1000),
    trilha: draft.trilha, angulo_tipo: draft.angulo, formato: draft.angulo, foco: 'discover', use_web_search: true, source_urls: draft.source_urls ?? [],
  });
  if (!gen.ok) return respond({ ok: false, error: `Reescrita: ${gen.data?.error ?? `HTTP ${gen.status}`}` }, 502);

  // Preserva a capa e mantém a assinatura da Redação nas correções do piloto.
  const merged = {
    veredito: null, brasil: null, acoes: null,
    ...gen.data.draft,
    id: draft.id,
    slug: titleSlug(gen.data.draft.titulo) || draft.slug,
    imagem_url: draft.imagem_url, imagem_alt: draft.imagem_alt, imagem_credito: draft.imagem_credito,
    autor_nome: automatic ? REDACAO_NOME : draft.autor_nome,
    autor_cargo: automatic ? REDACAO_CARGO : draft.autor_cargo,
    autopilot_fix: automatic,
    source_urls: gen.data.draft.source_urls?.length ? gen.data.draft.source_urls : draft.source_urls,
  };
  const blockers: string[] = gen.data.review?.blockers ?? [];

  const duplicate = blockers.find(isDuplicateBlocker);
  if (duplicate) return archive(duplicate);
  if (!blockers.length && gen.data.approval) {
    const sched = await call('/api/admin/pautas', {
      ...merged, status: 'published', auto_schedule: true, editorial_approval: gen.data.approval,
      daily_limit: (await loadConfig(client)).daily_limit,
    });
    if (sched.ok) {
      await setReason(`Corrigida com IA e agendada para ${sched.data.scheduledLabel ?? 'o próximo horário'}.`);
      return respond({ ok: true, result: 'scheduled', message: `Corrigida e agendada: ${sched.data.scheduledLabel ?? ''}` });
    }
    if (sched.data?.duplicate) return archive(`Arquivada por repetir assunto. ${sched.data.error ?? ''}`);
    blockers.push(...(sched.data?.blockers ?? [sched.data?.error ?? 'Agendamento recusado.']));
  }

  if (automatic) return archive(blockers[0] || 'Revisão sem aprovação.');
  const saved = await call('/api/admin/pautas', { ...merged, status: 'draft' });
  if (!saved.ok) return respond({ ok: false, error: `Salvar: ${saved.data?.error ?? `HTTP ${saved.status}`}` }, 502);
  const reason = `Salva como rascunho: ${blockers[0] ?? 'revisão pendente.'}`;
  await setReason(reason);
  return respond({ ok: true, result: 'draft', message: `Texto melhorado, mas ainda parado. ${blockers[0] ?? ''}`, blockers });
};

export const POST = draftAction();
