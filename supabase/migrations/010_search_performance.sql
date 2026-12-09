-- Desempenho real das pautas no Google (Busca, Discover, Google News) e no Bing, últimos 28 dias.
-- Atualizado uma vez por dia pelo cron /api/cron/search-performance; alimenta a escolha de pautas do piloto.
create table if not exists public.search_performance (
  source text not null check (source in ('google_web', 'google_discover', 'google_news', 'bing')),
  path text not null,
  clicks integer not null default 0,
  impressions integer not null default 0,
  ctr real not null default 0,
  position real,
  period_start date not null,
  period_end date not null,
  updated_at timestamptz not null default now(),
  primary key (source, path)
);

-- Consultas de busca (Google Busca e Bing) com a página que mais apareceu para cada uma.
create table if not exists public.search_queries (
  source text not null check (source in ('google_web', 'bing')),
  query text not null,
  path text,
  clicks integer not null default 0,
  impressions integer not null default 0,
  ctr real not null default 0,
  position real,
  period_end date not null,
  updated_at timestamptz not null default now(),
  primary key (source, query)
);

create index if not exists search_performance_clicks_idx on public.search_performance (clicks desc);
create index if not exists search_queries_impressions_idx on public.search_queries (impressions desc);

-- Só o service role (Worker) lê e escreve.
alter table public.search_performance enable row level security;
alter table public.search_queries enable row level security;
