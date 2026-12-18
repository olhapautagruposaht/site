create table if not exists public.push_subscriptions (
  endpoint text primary key,
  p256dh text not null,
  auth text not null,
  created_at timestamptz default now(),
  last_success_at timestamptz,
  failures int default 0
);
alter table public.push_subscriptions enable row level security;
grant select, insert, update, delete on public.push_subscriptions to service_role;

-- O KV tem consistência eventual. A reserva no banco impede disparos simultâneos.
create table if not exists public.push_dispatches (
  slug text primary key,
  day_brt date not null,
  slot smallint not null check (slot between 1 and 6),
  unique (day_brt, slot)
);
alter table public.push_dispatches enable row level security;
grant select, insert on public.push_dispatches to service_role;

-- Uma gravação por página de resultados, sem recriar inscrições canceladas.
create or replace function public.record_push_results(results jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.push_subscriptions s
  using jsonb_to_recordset(results) as r(endpoint text, status int)
  where s.endpoint = r.endpoint and (r.status in (404, 410)
    or (r.status not between 200 and 299 and coalesce(s.failures, 0) >= 4));

  update public.push_subscriptions s
  set failures = case when r.status between 200 and 299 then 0 else coalesce(s.failures, 0) + 1 end,
      last_success_at = case when r.status between 200 and 299 then now() else s.last_success_at end
  from jsonb_to_recordset(results) as r(endpoint text, status int)
  where s.endpoint = r.endpoint;
end;
$$;
revoke all on function public.record_push_results(jsonb) from public, anon, authenticated;
grant execute on function public.record_push_results(jsonb) to service_role;
