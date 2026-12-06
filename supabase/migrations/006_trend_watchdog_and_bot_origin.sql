-- OlhaPauta v6: watchdog de tendências + origem das pautas enviadas por bots
-- Execute no SQL Editor do projeto Supabase: travyowpjigplzflvtxb (idempotente)

-- 1) Sinais de tendência coletados a cada 30 minutos (Google Trends, Google Notícias, Wikipedia, Hacker News, YouTube)
create table if not exists public.trend_signals (
  id bigint generated always as identity primary key,
  source text not null,                       -- google-trends | google-news | wikipedia | hackernews | youtube
  term text not null,                         -- assunto normalizado (chave de deduplicação por fonte)
  title text not null,                        -- texto exibido
  url text,
  trilha text,                                -- ia | tecnologia | seguranca | negocios | guias (null = fora do eixo)
  traffic integer not null default 0,         -- volume aproximado informado pela fonte
  relevance real not null default 0,          -- aderência às editorias (0 a 1)
  score real not null default 0,              -- nota final (velocidade x volume x aderência x novidade)
  covered_by text,                            -- slug da pauta que já cobre o assunto, se houver
  seen_count integer not null default 1,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  alerted_at timestamptz,
  meta jsonb not null default '{}'::jsonb,
  unique (source, term)
);

create index if not exists trend_signals_recent_idx on public.trend_signals (last_seen desc, score desc);

alter table public.trend_signals enable row level security;
-- Sem policies: só o service role (Worker) lê e escreve.

-- 2) Quem enviou a pauta (painel, grok, cockpit, n8n...). Preenchido pela API a partir da chave usada.
alter table public.pautas add column if not exists origem text;

-- 3) Limpeza: sinais com mais de 14 dias
create or replace function public.prune_trend_signals()
returns void
language sql
security invoker
set search_path = ''
as $$
  delete from public.trend_signals where last_seen < now() - interval '14 days';
$$;
