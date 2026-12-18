import type { CamposEditoriais } from '../lib/editorial-extras';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { PAUTAS, type Pauta, type TrilhaSlug } from '../data/pautas';

const supabaseUrl = import.meta.env.PUBLIC_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.PUBLIC_SUPABASE_ANON_KEY;

export const supabase: SupabaseClient | null =
  supabaseUrl && supabaseAnonKey ? createClient(supabaseUrl, supabaseAnonKey) : null;

interface PautaRow extends CamposEditoriais {
  numero: number;
  slug: string;
  trilha: TrilhaSlug;
  trilha_label: string;
  titulo: string;
  subtitulo: string;
  resumo_curto: string;
  tldr: string[];
  published_at: string | null;
  created_at: string;
  updated_at?: string;
  tempo_leitura: string;
  autor_nome: string;
  autor_cargo: string;
  imagem_url: string;
  imagem_alt: string;
  imagem_credito: string;
  video_url?: string | null;
  source_urls?: string[];
  tags: string[];
  destaque: boolean;
  conteudo: Pauta['conteudo'];
  faqs?: Pauta['faqs'];
}

function mapRowToPauta(row: PautaRow): Pauta {
  const iso = row.published_at ?? row.created_at;
  const formattedShort = new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
    .format(new Date(iso))
    .replace(/\./g, '')
    .toUpperCase();

  return {
    veredito: row.veredito,
    brasil: row.brasil,
    acoes: row.acoes,
    angulo: row.angulo,
    numero: String(row.numero).padStart(3, '0'),
    slug: row.slug,
    trilha: row.trilha,
    trilhaLabel: row.trilha_label,
    titulo: row.titulo,
    subtitulo: row.subtitulo,
    resumoCurto: row.resumo_curto,
    tldr: Array.isArray(row.tldr) ? row.tldr : [],
    dataPublicacao: formattedShort,
    dataISO: iso,
    atualizadoISO: row.updated_at && Date.parse(row.updated_at) > Date.parse(iso) ? row.updated_at : undefined,
    tempoLeitura: row.tempo_leitura,
    autor: {
      nome: row.autor_nome || 'Redação OlhaPauta',
      cargo: row.autor_cargo || 'Equipe editorial',
    },
    imagem: {
      url: row.imagem_url,
      alt: row.imagem_alt,
      credito: row.imagem_credito,
    },
    videoUrl: row.video_url || undefined,
    sourceUrls: Array.isArray(row.source_urls) ? row.source_urls : undefined,
    tags: Array.isArray(row.tags) ? row.tags : [],
    destaque: row.destaque,
    conteudo: Array.isArray(row.conteudo) ? row.conteudo : [],
    faqs: Array.isArray(row.faqs) ? row.faqs : undefined,
  };
}

/** Pautas completas (com texto). Só para feeds que precisam do texto; páginas usam fetchPautaList. */
export async function fetchPublishedPautas(limit = 100): Promise<Pauta[]> {
  if (!supabase) return PAUTAS;

  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from('pautas')
    .select('*')
    .eq('status', 'published')
    .lte('published_at', nowIso)
    .order('published_at', { ascending: false })
    .limit(limit);

  if (error || !data || data.length === 0) {
    return PAUTAS;
  }

  return (data as PautaRow[]).map(mapRowToPauta);
}

/**
 * Colunas das listas (home, editorias, paginação, relacionadas, busca, sitemaps): tudo menos o texto da pauta.
 * As listas não baixam mais `conteudo` e `faqs`, que são a maior parte do peso de cada linha.
 */
const LIST_COLUMNS =
  'numero, slug, trilha, trilha_label, titulo, subtitulo, resumo_curto, published_at, created_at, updated_at, tempo_leitura, autor_nome, autor_cargo, imagem_url, imagem_alt, imagem_credito, tags, destaque, veredito, angulo';

// Memória curta por isolate do Worker: o layout e a página pedem a mesma lista na mesma visita.
const LIST_MEMO_MS = 20_000;
const listMemo = new Map<string, { at: number; value: Promise<{ items: Pauta[]; total: number }> }>();

export interface PautaListOptions {
  limit?: number;
  offset?: number;
  comVeredito?: boolean;
  autorNome?: string;
  trilha?: TrilhaSlug;
}

/** Lista leve de pautas publicadas e já no ar, da mais nova para a mais antiga, com o total para paginação. */
export async function fetchPautaPage(opts: PautaListOptions = {}): Promise<{ items: Pauta[]; total: number }> {
  const limit = Math.min(Math.max(opts.limit ?? 60, 1), 1000);
  const offset = Math.max(opts.offset ?? 0, 0);
  const local = () => {
    const all = PAUTAS.filter(p => (!opts.trilha || p.trilha === opts.trilha) &&
      (!opts.comVeredito || p.veredito) && (!opts.autorNome || p.autor.nome === opts.autorNome));
    return { items: all.slice(offset, offset + limit), total: all.length };
  };
  if (!supabase) return local();
  const memoKey = `${limit}:${offset}:${opts.trilha ?? ''}:${!!opts.comVeredito}:${opts.autorNome ?? ''}`;
  const cached = listMemo.get(memoKey);
  if (cached && Date.now() - cached.at < LIST_MEMO_MS) return cached.value;

  const value = (async () => {
    let query = supabase!
      .from('pautas')
      .select(LIST_COLUMNS, { count: 'exact' })
      .eq('status', 'published')
      .lte('published_at', new Date().toISOString())
      .order('published_at', { ascending: false })
      .range(offset, offset + limit - 1);
    if (opts.autorNome) query = query.eq('autor_nome', opts.autorNome);
    if (opts.comVeredito) query = query.not('veredito', 'is', null);
    if (opts.trilha) query = query.eq('trilha', opts.trilha);
    const { data, error, count } = await query;
    if (error || !data) {
      listMemo.delete(memoKey);
      return local();
    }
    return { items: (data as unknown as PautaRow[]).map(mapRowToPauta), total: count ?? data.length };
  })();
  listMemo.set(memoKey, { at: Date.now(), value });
  if (listMemo.size > 50) listMemo.delete(listMemo.keys().next().value!);
  return value;
}

export async function fetchPautaList(opts: PautaListOptions = {}): Promise<Pauta[]> {
  return (await fetchPautaPage(opts)).items;
}

/** Uma pauta completa (com texto), só se publicada e já no ar. */
export async function fetchPautaBySlug(slug: string): Promise<Pauta | null> {
  if (!supabase) return PAUTAS.find((p) => p.slug === slug) ?? null;
  const { data, error } = await supabase
    .from('pautas')
    .select('*')
    .eq('status', 'published')
    .eq('slug', slug)
    .lte('published_at', new Date().toISOString())
    .maybeSingle();
  if (error) return PAUTAS.find((p) => p.slug === slug) ?? null;
  return data ? mapRowToPauta(data as PautaRow) : null;
}

export async function fetchPautasByTrilha(trilha: TrilhaSlug, limit = 60): Promise<Pauta[]> {
  return fetchPautaList({ trilha, limit });
}

let ranking: { ate: number; pautas: Pauta[] } | undefined;

/** A função pública só devolve os endereços publicados. As métricas continuam privadas. */
export async function maisLidas(): Promise<Pauta[]> {
  if (!supabase) return [];
  if (ranking && ranking.ate > Date.now()) return ranking.pautas;
  const { data } = await supabase.rpc('mais_lidas_semana');
  const slugs: string[] = data ?? [];
  let pautas: Pauta[] = [];
  if (slugs.length) {
    const resultado = await supabase.from('pautas').select(LIST_COLUMNS)
      .in('slug', slugs).eq('status', 'published').lte('published_at', new Date().toISOString());
    pautas = ((resultado.data ?? []) as unknown as PautaRow[]).map(mapRowToPauta)
      .sort((a, b) => slugs.indexOf(a.slug) - slugs.indexOf(b.slug));
  }
  ranking = { ate: Date.now() + 300_000, pautas };
  return pautas;
}
