import type { SupabaseClient } from '@supabase/supabase-js';
import { FORMATOS, isFormato } from './editorial-formats';
import { findAngulo } from './editorial-angles';

type PerformanceRow = { path: string; source: string; clicks: number; impressions: number };
type Run = { pauta_id: string; angulo: string };
type Pauta = { id: string; slug: string; angulo?: string | null };

async function allRows<T>(query: (start: number, end: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const rows: T[] = [];
  const size = 500;
  while (true) {
    const { data, error } = await query(rows.length, rows.length + size - 1);
    if (error || !data) throw new Error('Falha ao consultar os dados do relatório.');
    rows.push(...data);
    if (data.length < size) return rows;
  }
}

// A sincronização já substitui os totais de cada fonte pela janela de 28 dias.
export function reportPerformance(client: SupabaseClient) {
  return allRows<PerformanceRow>((start, end) => client.from('search_performance')
    .select('source, path, clicks, impressions').like('path', '/pauta/%')
    .order('source').order('path').range(start, end));
}

export async function reportAngles(client: SupabaseClient, rows: PerformanceRow[]) {
  if (!rows.length) return [];
  const [runs, pautas] = await Promise.all([
    allRows<Run>((start, end) => client.from('autopilot_runs').select('pauta_id, angulo')
      .not('pauta_id', 'is', null).not('angulo', 'is', null).order('id').range(start, end)),
    allRows<Pauta>((start, end) => client.from('pautas').select('id, slug, angulo')
      .eq('status', 'published').lte('published_at', new Date().toISOString()).order('id').range(start, end)),
  ]);
  return angleLines(rows, runs, pautas);
}

export function angleLines(rows: PerformanceRow[], runs: Run[], pautas: Pauta[]) {
  const byId = new Map(runs.map(r => [r.pauta_id, r.angulo]));
  const bySlug = new Map(pautas.map(p => [p.slug, p.angulo ?? byId.get(p.id)]));
  const totals = new Map<string, { slugs: Set<string>; clicks: number; impressions: number }>();
  for (const row of rows) {
    const slug = row.path.match(/^\/pauta\/([^/?#]+)\/?$/)?.[1];
    if (!slug || !(row.impressions || row.clicks)) continue;
    const id = bySlug.get(slug);
    const angle = findAngulo(id) ?? (isFormato(id) ? FORMATOS[id] : undefined);
    if (!angle) continue;
    const total = totals.get(angle.nome) ?? { slugs: new Set<string>(), clicks: 0, impressions: 0 };
    total.slugs.add(slug);
    total.clicks += row.clicks;
    total.impressions += row.impressions;
    totals.set(angle.nome, total);
  }
  return [...totals].sort(([, a], [, b]) => b.clicks - a.clicks || b.impressions - a.impressions)
    .slice(0, 5).map(([name, { slugs, clicks, impressions }]) => {
      const ctr = impressions ? (100 * clicks / impressions).toFixed(2).replace('.', ',') + '%' : 'indisponível';
      return `• ${name}: ${slugs.size} ${slugs.size === 1 ? 'pauta' : 'pautas'} · ${impressions} impressões · ${clicks} cliques · CTR ${ctr}`;
    });
}
