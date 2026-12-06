-- OlhaPauta v7: piloto automático editorial (programação diária de pautas)
-- Execute no SQL Editor do projeto Supabase (idempotente)

create table if not exists public.autopilot_config (
  id text primary key default 'default',
  enabled boolean not null default false,
  mode text not null default 'schedule',          -- schedule (agenda/publica se passar na revisão) | draft (sempre salva rascunho)
  daily_limit integer not null default 3,         -- 2 ou 3 horários nobres por dia
  max_queue integer not null default 6,           -- não produz se já houver tantas pautas agendadas
  slots jsonb not null default '[]'::jsonb,       -- [{id,label,time,trilha,foco,enabled}]
  updated_at timestamptz not null default now()
);

create table if not exists public.autopilot_runs (
  id bigint generated always as identity primary key,
  run_date text not null,                         -- AAAA-MM-DD em Brasília
  slot_id text not null,
  status text not null,                           -- running | ok | draft | skipped | error
  trilha text,
  titulo text,
  pauta_id text,
  scheduled_label text,
  message text,
  created_at timestamptz not null default now()
);

create index if not exists autopilot_runs_day_idx on public.autopilot_runs (run_date, slot_id, created_at desc);

alter table public.autopilot_config enable row level security;
alter table public.autopilot_runs enable row level security;
-- Sem policies: só o service role (Worker) lê e escreve.
