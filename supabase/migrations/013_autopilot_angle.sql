-- OlhaPauta: ângulo editorial (src/lib/editorial-angles.ts) de cada produção do piloto, para variar os ângulos.
alter table public.autopilot_runs add column if not exists angulo text;
