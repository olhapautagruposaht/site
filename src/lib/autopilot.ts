import type { SupabaseClient } from '@supabase/supabase-js';
import { BRT_OFFSET_MS } from './editorial-schedule';
import { slugify } from './editorial-validator';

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
  daily_limit: 2 | 3;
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

export type AutopilotRun = {
  id: number;
  run_date: string;
  slot_id: string;
  status: 'running' | 'ok' | 'draft' | 'skipped' | 'error';
  trilha: string | null;
  titulo: string | null;
  pauta_id: string | null;
  scheduled_label: string | null;
  message: string | null;
  created_at: string;
};

const TRILHAS = ['all', 'ia', 'tecnologia', 'seguranca', 'negocios', 'guias'];

export function normalizeConfig(raw: unknown): AutopilotConfig {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const slotsIn = Array.isArray(o.slots) ? o.slots : DEFAULT_AUTOPILOT.slots;
  const slots: AutopilotSlot[] = slotsIn.slice(0, 6).flatMap((s, i) => {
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
    daily_limit: Number(o.daily_limit) === 2 ? 2 : 3,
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
    if (mine.some((r) => ['ok', 'draft', 'skipped'].includes(r.status))) return false;
    if (mine.some((r) => r.status === 'running' && now.getTime() - Date.parse(r.created_at) < 15 * 60_000)) return false;
    const errors = mine.filter((r) => r.status === 'error');
    if (errors.length >= 2) return false;
    const last = errors[0];
    if (last && now.getTime() - Date.parse(last.created_at) < 20 * 60_000) return false;
    return true;
  });
}

type Call = (path: string, body: unknown) => Promise<{ ok: boolean; status: number; data: any }>;

export type Handler = (ctx: any) => Promise<Response>;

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
  status: 'ok' | 'draft' | 'skipped' | 'error';
  titulo?: string;
  trilha?: string;
  pauta_id?: string;
  scheduled_label?: string;
  message?: string;
};

/** Produz uma pauta completa: ideia com fonte, texto revisado, capa 16:9 e agendamento no próximo horário nobre. */
export async function produceForSlot(call: Call, config: AutopilotConfig, slot: AutopilotSlot): Promise<SlotResult> {
  const found = await call('/api/admin/discover', { trilha: slot.trilha });
  if (!found.ok) return { status: 'error', message: `Ideias: ${found.data?.error ?? `HTTP ${found.status}`}` };
  const idea = (found.data.suggestions ?? []).find((s: any) => Array.isArray(s.source_urls) && s.source_urls.length);
  if (!idea) return { status: 'skipped', message: 'Nenhuma pauta com fonte e fato novo encontrada neste horário.' };

  const gen = await call('/api/admin/generate', {
    topic: `${idea.titulo}. ${idea.angulo}`,
    trilha: idea.trilha, foco: slot.foco, use_web_search: true, source_urls: idea.source_urls,
  });
  if (!gen.ok) return { status: 'error', titulo: idea.titulo, trilha: idea.trilha, message: `Texto: ${gen.data?.error ?? `HTTP ${gen.status}`}` };
  const draft = { ...gen.data.draft, slug: slugify(gen.data.draft.titulo), status: 'draft', production_id: crypto.randomUUID() };
  const blockers: string[] = [...(gen.data.review?.blockers ?? [])];

  const img = await call('/api/admin/generate-image', {
    titulo: draft.titulo, trilha: idea.trilha, prompt: draft.imagem_alt, discover_cover: true,
  });
  if (img.ok) {
    draft.imagem_url = img.data.url;
    draft.imagem_credito = 'Ilustração gerada por IA · OlhaPauta';
    if (!img.data.discoverReady) blockers.push(`Capa fora do padrão 16:9 com 1200 px (${img.data.width}×${img.data.height}).`);
  } else {
    blockers.push(`Capa não gerada: ${img.data?.error ?? `HTTP ${img.status}`}`);
  }

  if (config.mode === 'schedule' && !blockers.length && gen.data.approval) {
    const sched = await call('/api/admin/pautas', {
      ...draft, status: 'published', auto_schedule: true,
      editorial_approval: gen.data.approval, daily_limit: config.daily_limit,
    });
    if (sched.ok) {
      return {
        status: 'ok', titulo: draft.titulo, trilha: idea.trilha, pauta_id: sched.data.pauta?.id,
        scheduled_label: sched.data.scheduledLabel ?? 'publicada',
      };
    }
    blockers.push(...(sched.data?.blockers ?? [sched.data?.error ?? 'Agendamento recusado.']));
  }

  const saved = await call('/api/admin/pautas', draft);
  if (!saved.ok) return { status: 'error', titulo: draft.titulo, trilha: idea.trilha, message: `Salvar: ${saved.data?.error ?? `HTTP ${saved.status}`}` };
  return {
    status: 'draft', titulo: draft.titulo, trilha: idea.trilha, pauta_id: saved.data.pauta?.id,
    message: blockers.length ? `Salva como rascunho: ${blockers[0]}` : 'Salva como rascunho (modo rascunho).',
  };
}
