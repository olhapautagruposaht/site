-- OlhaPauta v8: esforço de raciocínio da IA + etapas do piloto automático (idempotente)
alter table public.admin_settings add column if not exists ai_effort text not null default 'auto'; -- auto | off | low | medium | high
alter table public.autopilot_runs add column if not exists state jsonb;
alter table public.autopilot_runs add column if not exists updated_at timestamptz not null default now();
