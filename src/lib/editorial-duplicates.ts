import type { SupabaseClient } from '@supabase/supabase-js';
import { findSimilarTitle, findSimilarTopic } from './editorial-review';

export type CoveredTopic = { titulo: string; message: string };

/**
 * Mesma regra do agendamento em /api/admin/pautas: título muito parecido com as últimas 100 publicadas/agendadas,
 * ou o mesmo assunto contado com outras palavras nas últimas 3 semanas. Pauta repetida não vira nem rascunho:
 * o piloto descarta e tenta outro tema.
 */
export async function findCoveredTopic(
  client: SupabaseClient, titulo: string, tags: string[] = [], excludeId?: string
): Promise<CoveredTopic | null> {
  const archiveQuery = client.from('pautas').select('id, titulo').eq('status', 'published')
    .order('published_at', { ascending: false, nullsFirst: false }).limit(100);
  const recentQuery = client.from('pautas').select('id, titulo, tags').eq('status', 'published')
    .gte('published_at', new Date(Date.now() - 21 * 86_400_000).toISOString());
  if (excludeId) {
    archiveQuery.neq('id', excludeId);
    recentQuery.neq('id', excludeId);
  }
  const [archive, recent] = await Promise.all([archiveQuery, recentQuery]);
  if (archive.error || recent.error) return null; // sem banco, a reserva no /api/admin/pautas ainda barra a repetição

  const sameTitle = findSimilarTitle(titulo, archive.data ?? []);
  if (sameTitle) {
    return { titulo: sameTitle.titulo, message: `Já existe uma pauta publicada ou agendada com título muito parecido: "${sameTitle.titulo}".` };
  }
  const sameTopic = findSimilarTopic(titulo, (recent.data ?? []).map((row) => ({
    titulo: row.titulo as string, tags: Array.isArray(row.tags) ? (row.tags as string[]) : [],
  })), tags.join(' '));
  if (sameTopic) {
    return { titulo: sameTopic.titulo, message: `O OlhaPauta já cobriu este assunto nas últimas 3 semanas: "${sameTopic.titulo}".` };
  }
  return null;
}
