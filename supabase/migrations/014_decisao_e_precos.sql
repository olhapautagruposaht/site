alter table public.pautas
  add column if not exists veredito jsonb,
  add column if not exists brasil jsonb,
  add column if not exists acoes jsonb,
  add column if not exists angulo text;

create table if not exists public.ai_prices (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  plano text not null,
  preco_usd numeric(12,2) check (preco_usd >= 0),
  preco_brl_oficial numeric(12,2) check (preco_brl_oficial >= 0),
  url_oficial text not null check (url_oficial like 'https://%'),
  conferido_em date,
  unique (nome, plano)
);
alter table public.ai_prices enable row level security;
revoke all on public.ai_prices from public, anon, authenticated;
grant select on public.ai_prices to anon, authenticated;
grant select, insert, update on public.ai_prices to service_role;
drop policy if exists leitura_precos on public.ai_prices;
create policy leitura_precos on public.ai_prices for select to anon, authenticated using (true);

-- TODO do responsável: confirmar planos, links, mensalidades e data em /admin/precos.
-- Preços e datas começam como NULL. Reaplicar não substitui valores conferidos.
insert into public.ai_prices (nome, plano, url_oficial) values
  ('ChatGPT', 'Plus', 'https://chatgpt.com/pricing/'),
  ('ChatGPT', 'Pro', 'https://chatgpt.com/pricing/'),
  ('Claude', 'Pro', 'https://claude.com/pricing'),
  ('Claude', 'Max', 'https://claude.com/pricing'),
  ('Gemini', 'Google AI Pro', 'https://one.google.com/about/google-ai-plans/'),
  ('Gemini', 'Google AI Ultra', 'https://one.google.com/about/google-ai-plans/'),
  ('Copilot', 'Microsoft 365 Personal', 'https://www.microsoft.com/pt-br/microsoft-365/buy/compare-all-microsoft-365-products'),
  ('Perplexity', 'Pro', 'https://www.perplexity.ai/pro'),
  ('Grok', 'SuperGrok', 'https://grok.com/plans'),
  ('Midjourney', 'Basic', 'https://www.midjourney.com/plans'),
  ('Midjourney', 'Standard', 'https://www.midjourney.com/plans'),
  ('Cursor', 'Pro', 'https://cursor.com/pricing'),
  ('GitHub Copilot', 'Pro', 'https://github.com/features/copilot/plans')
on conflict (nome, plano) do nothing;

-- Preserva as regras da migration 011 e inclui os campos nas duas formas de agendamento.
create or replace function public.reserve_editorial_slot(
  p_record jsonb,
  p_edit_id uuid,
  p_slot timestamptz,
  p_daily_limit integer,
  p_archive jsonb
)
returns public.pautas
language plpgsql
security invoker
set search_path = ''
as $$
declare
  proposed public.pautas := pg_catalog.jsonb_populate_record(null::public.pautas, p_record);
  saved public.pautas;
  current_archive jsonb;
  day_start timestamptz := date_trunc('day', p_slot at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  next_day timestamptz := (date_trunc('day', p_slot at time zone 'America/Sao_Paulo') + interval '1 day') at time zone 'America/Sao_Paulo';
begin
  if p_slot is null or p_daily_limit is null or p_daily_limit not between 2 and 12
    or proposed.status is distinct from 'published' or p_archive is null then
    raise exception 'Dados de agendamento inválidos.';
  end if;

  -- Serializa reservas e impede gravações durante a conferência do calendário.
  lock table public.pautas in share row exclusive mode;

  if p_edit_id is null and proposed.id is not null then
    select * into saved from public.pautas where id = proposed.id;
    if found then return saved; end if;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'titulo', r.titulo)
    order by r.published_at desc nulls last, r.id), '[]'::jsonb)
    into current_archive
  from (
    select id, titulo, published_at from public.pautas
    where status = 'published' and id is distinct from p_edit_id
    order by published_at desc nulls last, id limit 100
  ) r;

  if current_archive <> p_archive or p_slot < clock_timestamp() + interval '10 minutes'
    or exists (
      select 1 from public.pautas
      where status = 'published' and id is distinct from p_edit_id
        and published_at > p_slot - interval '60 minutes'
        and published_at < p_slot + interval '60 minutes'
    )
    or (
      select count(*) from public.pautas
      where status = 'published' and id is distinct from p_edit_id
        and published_at >= day_start and published_at < next_day
    ) >= p_daily_limit then
    raise sqlstate 'OP409' using message = 'O calendário ou acervo mudou. Consulte novamente.';
  end if;

  if p_edit_id is null then
    insert into public.pautas (
      id, slug, trilha, trilha_label, status, destaque, titulo, subtitulo, resumo_curto,
      tldr, conteudo, faqs, tags, tempo_leitura, autor_nome, autor_cargo,
      imagem_url, imagem_alt, imagem_credito, video_url, source_urls, published_at, veredito, brasil, acoes, angulo
    ) values (
      coalesce(proposed.id, gen_random_uuid()), proposed.slug, proposed.trilha, proposed.trilha_label,
      proposed.status, proposed.destaque, proposed.titulo, proposed.subtitulo, proposed.resumo_curto,
      proposed.tldr, proposed.conteudo, proposed.faqs, proposed.tags, proposed.tempo_leitura,
      proposed.autor_nome, proposed.autor_cargo, proposed.imagem_url, proposed.imagem_alt,
      proposed.imagem_credito, proposed.video_url, proposed.source_urls, p_slot,
      proposed.veredito, proposed.brasil, proposed.acoes, proposed.angulo
    ) returning * into saved;
  else
    update public.pautas set (
      slug, trilha, trilha_label, status, destaque, titulo, subtitulo, resumo_curto,
      tldr, conteudo, faqs, tags, tempo_leitura, autor_nome, autor_cargo,
      imagem_url, imagem_alt, imagem_credito, video_url, source_urls, published_at, veredito, brasil, acoes, angulo
    ) = (
      proposed.slug, proposed.trilha, proposed.trilha_label,
      proposed.status, proposed.destaque, proposed.titulo, proposed.subtitulo, proposed.resumo_curto,
      proposed.tldr, proposed.conteudo, proposed.faqs, proposed.tags, proposed.tempo_leitura,
      proposed.autor_nome, proposed.autor_cargo, proposed.imagem_url, proposed.imagem_alt,
      proposed.imagem_credito, proposed.video_url, proposed.source_urls, p_slot,
      proposed.veredito, proposed.brasil, proposed.acoes, proposed.angulo
    ) where id = p_edit_id returning * into strict saved;
  end if;
  return saved;
end;
$$;

revoke all on function public.reserve_editorial_slot(jsonb, uuid, timestamptz, integer, jsonb) from public, anon, authenticated;
grant execute on function public.reserve_editorial_slot(jsonb, uuid, timestamptz, integer, jsonb) to service_role;
