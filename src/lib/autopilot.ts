import type { SupabaseClient } from '@supabase/supabase-js';
import { BRT_OFFSET_MS, normalizeDailyLimit, type DailyLimit } from './editorial-schedule';
import { titleSlug } from './editorial-validator';
import { ORDEM_FORMATOS } from './editorial-formats';
import { AI_COVER_CREDIT } from './cover-direction';
import { REDACAO_CARGO, REDACAO_NOME } from '../data/site';
import type { CoveredTopic } from './editorial-duplicates';
import { angleScore } from './editorial-angles';

export type AutopilotSlot = {
  id: string;
  label: string;
  time: string; // HH:MM em Brasília: quando a IA começa a produzir
  trilha: 'all' | 'ia' | 'tecnologia' | 'seguranca' | 'negocios' | 'guias';
  foco: 'discover' | 'search';
  enabled: boolean;
};

export type AutopilotConfig = {
  enabled: boolean;
  mode: 'schedule' | 'draft';
  daily_limit: DailyLimit;
  max_queue: number;
  slots: AutopilotSlot[];
};

export const DEFAULT_AUTOPILOT: AutopilotConfig = {
  enabled: false,
  mode: 'schedule',
  daily_limit: 3,
  max_queue: 6,
  slots: [
    { id: 'manha', label: 'Manhã', time: '05:30', trilha: 'all', foco: 'discover', enabled: true },
    { id: 'tarde', label: 'Tarde', time: '10:30', trilha: 'all', foco: 'discover', enabled: true },
    { id: 'noite', label: 'Noite', time: '15:30', trilha: 'all', foco: 'discover', enabled: true },
  ],
};

export type RunState = {
  stage: 'idea' | 'text' | 'finish';
  slot: AutopilotSlot;
  idea?: { titulo: string; angulo: string; angulo_tipo?: string; trilha: string; source_urls: string[] };
  draft?: any;
  blockers?: string[];
  approval?: string | null;
  attempts?: number;
  textTries?: number;
  /** Títulos já descartados hoje por repetir assunto: a descoberta evita sugerir de novo. */
  avoid?: string[];
  /** Ângulos das últimas pautas do piloto: a escolha desconta o que se repete. */
  recentAngles?: string[];
};

export type AutopilotRun = {
  id: number;
  run_date: string;
  slot_id: string;
  status: 'running' | 'ok' | 'draft' | 'discarded' | 'skipped' | 'error';
  trilha: string | null;
  titulo: string | null;
  pauta_id: string | null;
  scheduled_label: string | null;
  message: string | null;
  created_at: string;
  updated_at?: string | null;
  state?: RunState | null;
};

const TRILHAS = ['all', 'ia', 'tecnologia', 'seguranca', 'negocios', 'guias'];

export function normalizeConfig(raw: unknown): AutopilotConfig {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const slotsIn = Array.isArray(o.slots) ? o.slots : DEFAULT_AUTOPILOT.slots;
  const slots: AutopilotSlot[] = slotsIn.slice(0, 12).flatMap((s, i) => {
    const x = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
    const time = String(x.time ?? '');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return [];
    return [{
      id: String(x.id ?? `slot${i + 1}`).replace(/[^a-z0-9_-]/gi, '').slice(0, 24) || `slot${i + 1}`,
      label: String(x.label ?? `Horário ${i + 1}`).slice(0, 32),
      time,
      trilha: (TRILHAS.includes(String(x.trilha)) ? x.trilha : 'all') as AutopilotSlot['trilha'],
      foco: x.foco === 'search' ? 'search' : 'discover',
      enabled: x.enabled !== false,
    }];
  });
  return {
    enabled: Boolean(o.enabled),
    mode: o.mode === 'draft' ? 'draft' : 'schedule',
    daily_limit: normalizeDailyLimit(o.daily_limit),
    max_queue: Math.max(1, Math.min(20, Math.round(Number(o.max_queue) || 6))),
    slots: slots.length ? slots : DEFAULT_AUTOPILOT.slots,
  };
}

export async function loadConfig(client: SupabaseClient): Promise<AutopilotConfig> {
  const { data } = await client.from('autopilot_config').select('*').eq('id', 'default').maybeSingle();
  return data ? normalizeConfig(data) : DEFAULT_AUTOPILOT;
}

export const brtNow = (now = new Date()) => {
  const shifted = new Date(now.getTime() + BRT_OFFSET_MS);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    dateKey: `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`,
    minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
  };
};

const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** Horários cuja hora já passou hoje (até 5h de tolerância) e que ainda não rodaram com sucesso. */
export function dueSlots(config: AutopilotConfig, runs: AutopilotRun[], now = new Date()): AutopilotSlot[] {
  const { dateKey, minutes } = brtNow(now);
  return config.slots.filter((slot) => {
    if (!slot.enabled) return false;
    const start = toMinutes(slot.time);
    if (minutes < start || minutes > start + 300) return false;
    const mine = runs.filter((r) => r.run_date === dateKey && r.slot_id === slot.id);
    if (mine.some((r) => ['ok', 'skipped'].includes(r.status))) return false;
    // Pauta travada na revisão vira rascunho; no modo agendar, o horário tenta mais uma vez com outro tema
    // (a descoberta já evita o assunto do rascunho). No máximo 2 rascunhos por horário.
    const drafts = mine.filter((r) => r.status === 'draft').length;
    if (drafts >= 2 || (drafts && config.mode === 'draft')) return false;
    // Pauta descartada por repetir assunto não conta como rascunho: o horário tenta outro tema, até 3 vezes.
    if (mine.filter((r) => r.status === 'discarded').length >= 3) return false;
    if (mine.some((r) => r.status === 'running')) return false;
    const errors = mine.filter((r) => r.status === 'error');
    if (errors.length >= 2) return false;
    const last = errors[0];
    if (last && now.getTime() - Date.parse(last.created_at) < 20 * 60_000) return false;
    return true;
  });
}

type Call = (path: string, body: unknown) => Promise<{ ok: boolean; status: number; data: any }>;

export type Handler = (ctx: any) => Response | Promise<Response>;

/** Chama os handlers das rotas diretamente (um Worker não consegue fazer fetch no próprio domínio: dá erro 522). */
export function makeCaller(origin: string, apiKey: string, handlers: Record<string, Handler>, ctx: { cookies: unknown; locals: unknown }): Call {
  return async (path, body) => {
    const handler = handlers[path];
    if (!handler) return { ok: false, status: 404, data: { error: `Rota ${path} indisponível.` } };
    const request = new Request(`${origin}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
    });
    const res = await handler({ request, cookies: ctx.cookies, locals: ctx.locals, url: new URL(request.url) });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && data?.ok !== false, status: res.status, data };
  };
}

export type SlotResult = {
  status: 'ok' | 'draft' | 'discarded' | 'skipped' | 'error';
  titulo?: string;
  trilha?: string;
  pauta_id?: string;
  scheduled_label?: string;
  message?: string;
};

/**
 * A produção é dividida em etapas curtas (ideia, texto, capa+agendamento). Cada chamada do cron avança uma ou mais
 * etapas dentro de um orçamento de tempo e guarda o estado no banco, então nenhuma requisição fica minutos pendurada.
 */
/** Mensagens de bloqueio que significam assunto repetido (revisão, reserva no calendário). */
export const isDuplicateBlocker = (message: string) =>
  /título (muito )?parecido|já cobriu este assunto/i.test(message);

export async function advanceRun(
  call: Call, config: AutopilotConfig, state: RunState,
  checkDuplicate?: (titulo: string, tags: string[]) => Promise<CoveredTopic | null>
): Promise<{ state: RunState; result?: SlotResult }> {
  const slot = state.slot;
  const discard = (titulo: string | undefined, trilha: string | undefined, message: string): SlotResult =>
    ({ status: 'discarded', titulo, trilha, message: `Descartada por repetir assunto. ${message}` });

  if (state.stage === 'idea') {
    const recent = state.recentAngles ?? [];
    const found = await call('/api/admin/discover', { trilha: slot.trilha, avoid: state.avoid ?? [], recent_angles: recent });
    if (!found.ok) throw new Error(`Ideias: ${found.data?.error ?? `HTTP ${found.status}`}`);
    // Entre as sugestões com fonte, a de ângulo mais forte e menos repetido nas últimas pautas.
    const idea = (found.data.suggestions ?? [])
      .filter((x: any) => Array.isArray(x.source_urls) && x.source_urls.length)
      .map((x: any, i: number) => ({ x, score: angleScore(x.angulo_tipo, recent) - i * 0.1 }))
      .sort((a: any, b: any) => b.score - a.score)[0]?.x;
    if (!idea) return { state, result: { status: 'skipped', message: 'Nenhuma pauta com fonte e fato novo encontrada neste horário.' } };
    return { state: { ...state, stage: 'text', attempts: 0, idea: { titulo: idea.titulo, angulo: idea.angulo, angulo_tipo: idea.angulo_tipo, trilha: idea.trilha, source_urls: idea.source_urls } } };
  }

  const idea = state.idea!;
  if (state.stage === 'text') {
    // Cada horário escreve num formato diferente (notícia, alerta, guia, explicador, comparativo, análise).
    const position = Math.max(0, config.slots.findIndex((s) => s.id === slot.id));
    const formato = ORDEM_FORMATOS[position % ORDEM_FORMATOS.length];
    const gen = await call('/api/admin/generate', {
      topic: `${idea.titulo}. ${idea.angulo}`, trilha: idea.trilha, foco: slot.foco, formato, angulo_tipo: idea.angulo_tipo,
      use_web_search: true, source_urls: idea.source_urls,
    });
    if (!gen.ok) throw new Error(`Texto: ${gen.data?.error ?? `HTTP ${gen.status}`}`);
    // Assunto repetido não vira rascunho nem gasta capa: descarta e o horário tenta outro tema.
    const covered = await checkDuplicate?.(gen.data.draft?.titulo ?? idea.titulo, gen.data.draft?.tags ?? []);
    if (covered) return { state, result: discard(gen.data.draft?.titulo ?? idea.titulo, idea.trilha, covered.message) };
    const reviewDup = (gen.data.review?.blockers ?? []).find((b: string) => isDuplicateBlocker(b));
    if (reviewDup) return { state, result: discard(gen.data.draft?.titulo ?? idea.titulo, idea.trilha, reviewDup) };
    // A revisão automática é um segundo olhar do modelo e varia entre execuções: reprovou, tenta escrever de novo uma vez.
    if ((gen.data.review?.blockers?.length ?? 0) > 0 && (state.textTries ?? 0) < 1) {
      return { state: { ...state, stage: 'text', attempts: 0, textTries: (state.textTries ?? 0) + 1 } };
    }
    const draft = { ...gen.data.draft, slug: titleSlug(gen.data.draft.titulo), status: 'draft', production_id: crypto.randomUUID() };
    return {
      state: { ...state, stage: 'finish', attempts: 0, draft, blockers: [...(gen.data.review?.blockers ?? [])], approval: gen.data.approval ?? null },
    };
  }

  // Pauta do piloto automático sai assinada pela Redação (ver /politica-editorial#como-produzimos).
  const draft = { ...state.draft, autor_nome: REDACAO_NOME, autor_cargo: REDACAO_CARGO };
  const blockers = [...(state.blockers ?? [])];
  if (!draft.imagem_url) {
    const search = (body: object) => call('/api/admin/search-images', {
      titulo: draft.titulo, trilha: idea.trilha, discover_cover: true, ...body,
    });
    const useCover = (source: string, url: string, credit: string, alt: string) => {
      draft.imagem_url = url;
      draft.imagem_credito = credit.replace(/[–—]/g, '-');
      draft.imagem_alt = alt.replace(/[–—]/g, ', ').replace(/\s+/g, ' ').trim();
      console.info('[piloto] Capa selecionada', source, draft.slug);
    };
    if (draft.source_urls?.length) {
      const official = await search({ source_urls: draft.source_urls });
      if (official.ok && official.data?.url) {
        useCover('fonte oficial', official.data.url, official.data.credit, official.data.alt);
      }
    }
    for (const provider of ['wikimedia', 'pexels', 'pixabay']) {
      if (draft.imagem_url) break;
      const stock = await search({ provider });
      if (!stock.ok) continue;
      for (const pick of (stock.data?.results ?? []).slice(0, 3)) {
        const imported = await search({ importUrl: pick.url });
        if (!imported.ok || !imported.data?.url) continue;
        useCover(provider, imported.data.url, pick.credit, pick.suggestedAlt);
        break;
      }
    }
    if (!draft.imagem_url) {
      const img = await call('/api/admin/generate-image', {
        titulo: draft.titulo, trilha: idea.trilha, prompt: draft.imagem_alt, resumo: draft.subtitulo, discover_cover: true,
      });
      if (img.ok && img.data?.url) {
        useCover('IA', img.data.url, AI_COVER_CREDIT, img.data.alt || draft.imagem_alt || draft.titulo);
        if (!img.data.discoverReady) blockers.push(`Capa fora do padrão 16:9 com 1200 px (${img.data.width}×${img.data.height}).`);
      } else {
        blockers.push(`Capa não gerada: ${img.data?.error ?? `HTTP ${img.status}`}`);
      }
    }
  }

  if (config.mode === 'schedule' && !blockers.length && state.approval) {
    const sched = await call('/api/admin/pautas', {
      ...draft, status: 'published', auto_schedule: true, editorial_approval: state.approval, daily_limit: config.daily_limit,
    });
    if (sched.ok) {
      return {
        state,
        result: { status: 'ok', titulo: draft.titulo, trilha: idea.trilha, pauta_id: sched.data.pauta?.id, scheduled_label: sched.data.scheduledLabel ?? 'publicada' },
      };
    }
    if (sched.data?.duplicate) return { state, result: discard(draft.titulo, idea.trilha, sched.data?.error ?? '') };
    blockers.push(...(sched.data?.blockers ?? [sched.data?.error ?? 'Agendamento recusado.']));
  }
  const dupBlocker = blockers.find(isDuplicateBlocker);
  if (dupBlocker) return { state, result: discard(draft.titulo, idea.trilha, dupBlocker) };

  const saved = await call('/api/admin/pautas', draft);
  if (!saved.ok) throw new Error(`Salvar: ${saved.data?.error ?? `HTTP ${saved.status}`}`);
  return {
    state,
    result: {
      status: 'draft', titulo: draft.titulo, trilha: idea.trilha, pauta_id: saved.data.pauta?.id,
      message: blockers.length ? `Salva como rascunho: ${blockers[0]}` : 'Salva como rascunho (modo rascunho).',
    },
  };
}
