import type { APIRoute } from 'astro';
import { NOINDEX_HEADERS, getServiceSupabase, isAdminAuthenticated } from '../../../lib/admin-auth';
import { autoLinkInternal } from '../../../lib/auto-links';
import { notifyIndexNow, pautaUrl } from '../../../lib/indexnow';
import type { PautaSection } from '../../../data/pautas';

/** Aplica a linkagem interna automática às pautas já publicadas (sem apagar nada; só acrescenta/remove links). */
export const POST: APIRoute = async ({ request, cookies, locals }) => {
  const auth = await isAdminAuthenticated(request, cookies, locals);
  const respond = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS } });
  if (!auth.ok) return respond({ ok: false, error: auth.error }, 401);
  const { client, error } = getServiceSupabase(locals);
  if (!client) return respond({ ok: false, error }, 500);

  const { data, error: dbErr } = await client.from('pautas')
    .select('id, slug, titulo, trilha, tags, conteudo, published_at').eq('status', 'published')
    .lte('published_at', new Date().toISOString()).order('published_at', { ascending: false });
  if (dbErr) return respond({ ok: false, error: dbErr.message }, 500);

  const rows = data ?? [];
  const candidates = rows.map((r) => ({ slug: r.slug, titulo: r.titulo, trilha: r.trilha, tags: Array.isArray(r.tags) ? r.tags : [] }));
  const report: { slug: string; added: number; removed: number }[] = [];
  const changed: string[] = [];
  for (const row of rows) {
    const result = autoLinkInternal((row.conteudo ?? []) as PautaSection[], {
      slug: row.slug, titulo: row.titulo, trilha: row.trilha, tags: Array.isArray(row.tags) ? row.tags : [], candidates,
    });
    if (!result.added.length && !result.removed.length) continue;
    const { error: upErr } = await client.from('pautas').update({ conteudo: result.conteudo }).eq('id', row.id);
    if (upErr) return respond({ ok: false, error: upErr.message, report }, 500);
    report.push({ slug: row.slug, added: result.added.length, removed: result.removed.length });
    changed.push(pautaUrl(row.slug));
  }
  const indexNowSent = changed.length ? await notifyIndexNow(changed) : false;
  return respond({ ok: true, checked: rows.length, changed: report, indexNowSent });
};
