import type { APIRoute } from 'astro';
import { NOINDEX_HEADERS, getServiceSupabase, isAdminAuthenticated } from '../../../lib/admin-auth';
import { evaluatePautaQuality, type PautaPayload } from '../../../lib/editorial-validator';
import { findCoveredTopic } from '../../../lib/editorial-duplicates';
import { findNextPrimeSlot, formatBrtDateTime, normalizeDailyLimit } from '../../../lib/editorial-schedule';
import { loadConfig } from '../../../lib/autopilot';
import { verifyPublicCover } from '../../../lib/cover-quality';
import { notifyIndexNow, pautaUrl } from '../../../lib/indexnow';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
  });

// Publica todos os rascunhos de uma vez ("now") ou distribui nos horários nobres ("schedule").
// Rascunhos que não passam no Quality Gate ou sem capa válida são pulados e listados no retorno.
export const POST: APIRoute = async ({ request, cookies, locals }) => {
  const auth = await isAdminAuthenticated(request, cookies, locals);
  if (!auth.ok) return json({ ok: false, error: auth.error }, 401);
  const { client, error } = getServiceSupabase(locals);
  if (!client) return json({ ok: false, error }, 500);

  let body: { mode?: string; daily_limit?: number; ids?: string[] } = {};
  try { body = await request.json(); } catch {}
  const mode = body.mode === 'now' ? 'now' : body.mode === 'schedule' ? 'schedule' : null;
  if (!mode) return json({ ok: false, error: 'Modo inválido.' }, 400);
  // Sem valor explícito, segue a meta diária configurada no piloto automático.
  const dailyLimit = body.daily_limit == null
    ? (await loadConfig(client)).daily_limit
    : normalizeDailyLimit(body.daily_limit);

  let query = client.from('pautas').select('*').eq('status', 'draft').order('created_at', { ascending: true });
  if (Array.isArray(body.ids) && body.ids.length) query = query.in('id', body.ids);
  const { data: drafts, error: draftErr } = await query;
  if (draftErr) return json({ ok: false, error: draftErr.message }, 500);
  if (!drafts?.length) return json({ ok: true, done: [], skipped: [], message: 'Nenhum rascunho.' });

  const { data: cal, error: calErr } = await client.from('pautas').select('published_at')
    .eq('status', 'published').gte('published_at', new Date(Date.now() - 86_400_000).toISOString());
  if (calErr) return json({ ok: false, error: calErr.message }, 503);
  const taken: string[] = (cal ?? []).map((r) => r.published_at).filter(Boolean);

  const storageUrl = client.storage.from('pautas-images').getPublicUrl('').data.publicUrl;
  const done: { id: string; titulo: string; slug: string; when: string }[] = [];
  const skipped: { id: string; titulo: string; reason: string }[] = [];
  const urls: string[] = [];

  for (const d of drafts) {
    const quality = evaluatePautaQuality(d as PautaPayload);
    if (quality.blockers.length) {
      skipped.push({ id: d.id, titulo: d.titulo, reason: quality.blockers[0] });
      continue;
    }
    // Assunto repetido não vai ao ar nem agendando em lote (regra do piloto: repetida é descartada).
    const covered = await findCoveredTopic(client, d.titulo, d.tags ?? [], d.id);
    if (covered) {
      skipped.push({ id: d.id, titulo: d.titulo, reason: `Repete assunto: ${covered.titulo}` });
      continue;
    }
    if (!await verifyPublicCover((d.imagem_url || '').trim(), storageUrl)) {
      skipped.push({ id: d.id, titulo: d.titulo, reason: 'Capa fora do padrão (Storage, 1200 px, 16:9).' });
      continue;
    }

    let publishedAt = new Date();
    if (mode === 'schedule') {
      const slot = findNextPrimeSlot(taken, dailyLimit, new Date(Date.now() + 15_000));
      if (!slot) {
        skipped.push({ id: d.id, titulo: d.titulo, reason: 'Calendário cheio pelos próximos 30 dias.' });
        continue;
      }
      publishedAt = new Date(slot.iso);
    }

    const { error: upErr } = await client.from('pautas')
      .update({ status: 'published', published_at: publishedAt.toISOString() })
      .eq('id', d.id).eq('status', 'draft');
    if (upErr) {
      skipped.push({ id: d.id, titulo: d.titulo, reason: upErr.message });
      continue;
    }
    taken.push(publishedAt.toISOString());
    if (mode === 'now') urls.push(pautaUrl(d.slug));
    done.push({
      id: d.id, titulo: d.titulo, slug: d.slug,
      when: mode === 'now' ? 'agora' : formatBrtDateTime(publishedAt.toISOString()),
    });
  }

  const indexNowSent = urls.length > 0 && await notifyIndexNow([...urls, 'https://olhapauta.com.br/']);
  return json({ ok: true, mode, done, skipped, indexNowSent });
};
