-- Os totais de 28 dias continuam disponíveis para os relatórios do piloto.
alter table public.search_performance
  add column if not exists week_clicks integer,
  add column if not exists week_impressions integer,
  add column if not exists week_end date;

create or replace function public.mais_lidas_semana()
returns setof text language sql stable security definer set search_path = '' as $$
  select p.slug::text
  from public.search_performance s join public.pautas p on s.path = '/pauta/' || p.slug
  where p.status = 'published' and p.published_at <= now()
    and s.week_end between current_date - 2 and current_date
  group by p.slug
  having sum(s.week_clicks + s.week_impressions) > 0
  order by sum(s.week_clicks + s.week_impressions) desc, sum(s.week_clicks) desc, p.slug
  limit 12;
$$;
revoke all on function public.mais_lidas_semana() from public;
grant execute on function public.mais_lidas_semana() to anon, authenticated, service_role;

create table if not exists public.autopilot_fixes (
  pauta_id uuid primary key,
  started_at timestamptz not null default now(),
  draft_version timestamptz not null,
  result text not null default 'running' check (result in ('running','scheduled','archived','changed')),
  reason text
);
alter table public.autopilot_fixes enable row level security;
revoke all on public.autopilot_fixes from public, anon, authenticated;
grant select, insert, update on public.autopilot_fixes to service_role;
create index if not exists autopilot_fixes_started on public.autopilot_fixes(started_at);

-- Só arquiva a versão reservada. Se o editor interveio, preserva a alteração.
create or replace function public.finish_autopilot_fix(p_id uuid, p_reason text)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  f public.autopilot_fixes;
  outcome text;
begin
  select * into strict f from public.autopilot_fixes where pauta_id = p_id for update;
  if f.result <> 'running' then return f.result; end if;
  update public.pautas set status = 'archived'
    where id = p_id and status = 'draft' and updated_at = f.draft_version
      and exists (select 1 from public.autopilot_runs where pauta_id = p_id::text and status = 'draft');
  outcome := case when found then 'archived' else 'changed' end;
  update public.autopilot_fixes set result = outcome, reason = left(p_reason, 600) where pauta_id = p_id;
  if outcome = 'archived' then
    update public.autopilot_runs set message = 'Arquivada: ' || left(p_reason, 600)
      where pauta_id = p_id::text and status = 'draft';
  end if;
  return outcome;
end;
$$;

create or replace function public.claim_autopilot_fix()
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  today_brt timestamptz := date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  candidate uuid;
begin
  -- Serializa a contagem diária e a reserva, sem manter a trava durante a chamada de IA.
  perform pg_advisory_xact_lock(1501531);
  for candidate in select pauta_id from public.autopilot_fixes
      where result = 'running' and started_at < now() - interval '30 minutes' loop
    perform public.finish_autopilot_fix(candidate, 'Tentativa automática interrompida.');
  end loop;
  if (select count(*) from public.autopilot_fixes where started_at >= today_brt) >= 12 then return null; end if;
  insert into public.autopilot_fixes(pauta_id, draft_version)
    select p.id, p.updated_at from public.pautas p
    join public.autopilot_runs r on r.pauta_id = p.id::text
    where p.status = 'draft' and r.status = 'draft'
      and r.message is distinct from 'Salva como rascunho (modo rascunho).'
      and not exists (select 1 from public.autopilot_fixes f where f.pauta_id = p.id)
    order by r.created_at desc limit 1
    on conflict do nothing returning pauta_id into candidate;
  return candidate;
end;
$$;

-- A reserva original da migration 014 e o registro de sucesso formam uma única transação.
create or replace function public.schedule_autopilot_fix(
  p_record jsonb, p_edit_id uuid, p_slot timestamptz, p_daily_limit integer, p_archive jsonb
) returns public.pautas language plpgsql security invoker set search_path = '' as $$
declare
  saved public.pautas;
  f public.autopilot_fixes;
begin
  select * into strict f from public.autopilot_fixes
    where pauta_id = p_edit_id and result = 'running' for update;
  lock table public.pautas in share row exclusive mode;
  if not exists (select 1 from public.pautas where id = p_edit_id and status = 'draft' and updated_at = f.draft_version)
    or not exists (select 1 from public.autopilot_runs where pauta_id = p_edit_id::text and status = 'draft') then
    raise exception 'O rascunho mudou durante a correção.';
  end if;
  saved := public.reserve_editorial_slot(p_record, p_edit_id, p_slot, p_daily_limit, p_archive);
  update public.autopilot_fixes set result = 'scheduled' where pauta_id = p_edit_id;
  return saved;
end;
$$;

revoke all on function public.claim_autopilot_fix(), public.finish_autopilot_fix(uuid,text),
  public.schedule_autopilot_fix(jsonb,uuid,timestamptz,integer,jsonb) from public, anon, authenticated;
grant execute on function public.claim_autopilot_fix(), public.finish_autopilot_fix(uuid,text),
  public.schedule_autopilot_fix(jsonb,uuid,timestamptz,integer,jsonb) to service_role;
