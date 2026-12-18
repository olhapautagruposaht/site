import { safeParse } from 'valibot';
import { camposEditoriais } from '../../../lib/editorial-extras';
import type { APIRoute } from 'astro';
import {
  NOINDEX_HEADERS,
  getAdminApiKey,
  getAdminSecret,
  getServiceSupabase,
  isAdminAuthenticated,
} from '../../../lib/admin-auth';
import {
  TRILHA_LABELS,
  evaluatePautaQuality,
  slugify, titleSlug,
  type PautaPayload,
} from '../../../lib/editorial-validator';
import {
  findNextPrimeSlot,
  formatBrtDateTime,
  getEditorialRhythmMetrics,
} from '../../../lib/editorial-schedule';
import { verifyEditorialApproval } from '../../../lib/editorial-approval';
import { normalizeDailyLimit } from '../../../lib/editorial-schedule';
import { loadConfig } from '../../../lib/autopilot';
import { findSimilarTitle, findSimilarTopic } from '../../../lib/editorial-review';
import { verifyPublicCover } from '../../../lib/cover-quality';

import { notifyIndexNow, pautaUrl } from '../../../lib/indexnow';
import { autoLinkInternal } from '../../../lib/auto-links';
import type { PautaSection } from '../../../data/pautas';

export const GET: APIRoute = async ({ request, cookies, locals, url }) => {
  const auth = await isAdminAuthenticated(request, cookies, locals);
  if (!auth.ok) {
    return new Response(JSON.stringify({ ok: false, error: auth.error }), {
      status: 401,
      headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
    });
  }

  const { client, error } = getServiceSupabase(locals);
  if (!client) {
    return new Response(JSON.stringify({ ok: false, error }), {
      status: 500,
      headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
    });
  }

  const id = url.searchParams.get('id');
  if (id) {
    const { data, error: dbErr } = await client.from('pautas').select('*').eq('id', id).maybeSingle();
    if (dbErr) {
      return new Response(JSON.stringify({ ok: false, error: dbErr.message }), {
        status: 500,
        headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
      });
    }
    return new Response(JSON.stringify({ ok: true, pauta: data }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
    });
  }

  const { data, error: dbErr } = await client
    .from('pautas')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);

  if (dbErr) {
    return new Response(JSON.stringify({ ok: false, error: dbErr.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
    });
  }

  return new Response(JSON.stringify({ ok: true, pautas: data || [] }), {
    status: 200,
    headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
  });
};

export const POST: APIRoute = async ({ request, cookies, locals }) => {
  const auth = await isAdminAuthenticated(request, cookies, locals);
  if (!auth.ok) {
    return new Response(JSON.stringify({ ok: false, error: auth.error }), {
      status: 401,
      headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
    });
  }

  const { client, error } = getServiceSupabase(locals);
  if (!client) {
    return new Response(JSON.stringify({ ok: false, error }), {
      status: 500,
      headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
    });
  }

  try {
    const payload = (await request.json()) as PautaPayload & {
      force?: boolean;
      scheduled_at?: string | null;
      auto_schedule?: boolean;
      autopilot_fix?: boolean;
      daily_limit?: number;
      editorial_approval?: string;
      production_id?: string;
    };
    const status = payload.status || 'draft';
    const quality = evaluatePautaQuality(payload);

    const productionId = !payload.id && typeof payload.production_id === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payload.production_id)
      ? payload.production_id.toLowerCase() : undefined;
    const autoSchedule = status === 'published' && payload.auto_schedule;
    const jsonError = (error: string, status: number, blockers?: string[], extra: Record<string, unknown> = {}) =>
      new Response(JSON.stringify({ ok: false, error, blockers, quality, ...extra }), {
        status, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
      });
    const campos = safeParse(camposEditoriais, payload);
    if (!campos.success) {
      const campo = campos.issues[0].path?.[0]?.key;
      return jsonError(`Confira o campo ${campo}. Use um motivo de até 140 caracteres e dois ou três passos se preencher as ações. Evite travessões.`, 422);
    }
    if (campos.output.angulo === 'golpe-agora' && campos.output.veredito && campos.output.veredito.selo !== 'fuja') {
      return jsonError('Para golpes, use o selo Fuja.', 422);
    }
    const lookupProduction = async () => productionId
      ? client.from('pautas').select('*').eq('id', productionId).maybeSingle()
      : { data: null, error: null };
    const existingProduction = await lookupProduction();
    if (existingProduction.error) return jsonError('Não foi possível consultar a produção anterior.', 503);

    let scheduledDate: Date | null = null;
    let scheduledLabel: string | null = null;
    if (!existingProduction.data && autoSchedule) {
      const blockers = [...quality.blockers];
      if ((payload.imagem_alt ?? '').trim().length < 15) {
        blockers.push('A capa precisa de uma descrição alternativa para o agendamento automático.');
      }
      const secret = getAdminSecret(locals) || getAdminApiKey(locals);
      if (!secret || !await verifyEditorialApproval(payload, payload.editorial_approval, secret)) {
        blockers.push('O texto precisa da revisão automática válida para agendar em lote.');
      }
      if (!blockers.length && !await verifyPublicCover(
        payload.imagem_url, client.storage.from('pautas-images').getPublicUrl('').data.publicUrl
      )) {
        blockers.push('A capa precisa estar acessível e ter pelo menos 1200 px de largura em formato próximo de 16:9.');
      }
      if (blockers.length) return jsonError(blockers[0], 422, blockers);
    } else if (!existingProduction.data && status === 'published' && payload.scheduled_at) {
      const parsed = new Date(payload.scheduled_at);
      if (Number.isNaN(parsed.getTime())) {
        return new Response(
          JSON.stringify({ ok: false, error: 'Data de agendamento inválida.' }),
          { status: 400, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS } }
        );
      }
      if (parsed.getTime() > Date.now() + 60 * 1000) {
        scheduledDate = parsed;
        scheduledLabel = formatBrtDateTime(parsed.toISOString());
      }
    }

    // Only human cookie session can override Quality Gate; external API keys must pass cleanly
    const canForce = auth.via === 'cookie' && Boolean(payload.force);
    if (!existingProduction.data && status === 'published' && quality.blockers.length > 0 && !canForce) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: 'Pauta reprovada no Quality Gate antes de publicar.',
          blockers: quality.blockers,
          quality,
        }),
        { status: 422, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS } }
      );
    }

    const videoUrl = payload.video_url?.trim();
    if (videoUrl && !/(youtube\.com\/(watch\?v=|embed\/|shorts\/)|youtu\.be\/)/.test(videoUrl) &&
        !/^https:\/\/.+\.webm(\?.*)?$/i.test(videoUrl)) {
      const message = 'Vídeo precisa ser um link do YouTube ou um arquivo .webm (HTTPS).';
      return jsonError(message, 422, [message]);
    }

    // Discover / Google Imagens: toda pauta publicada precisa de capa própria (Storage), >= 1200px e 16:9.
    // Sem override: links de terceiros expiram (Pixabay) e capas fora do padrão perdem o card grande.
    if (!existingProduction.data && status === 'published' && !autoSchedule && !await verifyPublicCover(
      (payload.imagem_url || '').trim(), client.storage.from('pautas-images').getPublicUrl('').data.publicUrl
    )) {
      const message = 'A capa precisa estar salva no Storage do OlhaPauta, com pelo menos 1200 px de largura e formato 16:9. Use "Importar" na busca de imagens ou envie o arquivo.';
      return jsonError(message, 422, [message]);
    }

    const trilha = payload.trilha || 'ia';
    const slug = (payload.slug ? slugify(payload.slug) : titleSlug(payload.titulo || '')) || `pauta-${Date.now()}`;

    const record: Record<string, unknown> = {
      ...campos.output,
      ...(productionId ? { id: productionId } : {}),
      slug,
      trilha,
      trilha_label: payload.trilha_label || TRILHA_LABELS[trilha] || 'IA',
      status,
      destaque: Boolean(payload.destaque),
      titulo: (payload.titulo || '').trim(),
      subtitulo: (payload.subtitulo || '').trim(),
      resumo_curto: (payload.resumo_curto || payload.subtitulo || '').trim(),
      tldr: Array.isArray(payload.tldr) ? payload.tldr.filter((t) => t && t.trim()) : [],
      conteudo: Array.isArray(payload.conteudo) ? payload.conteudo : [],
      faqs: Array.isArray(payload.faqs)
        ? payload.faqs.filter((f) => f?.pergunta?.trim() && f?.resposta?.trim())
        : [],
      tags: Array.isArray(payload.tags) ? payload.tags.map((t) => t.trim().toUpperCase()).filter(Boolean) : [],
      tempo_leitura: payload.tempo_leitura || quality.estimatedReadTime,
      autor_nome: (payload.autor_nome || 'Jonathas Costa').trim(),
      autor_cargo: (payload.autor_cargo || 'Fundador & Editor').trim(),
      imagem_url: (payload.imagem_url || '').trim(),
      imagem_alt: (payload.imagem_alt || payload.titulo || '').trim(),
      imagem_credito: (payload.imagem_credito || 'Editorial OlhaPauta').trim(),
      video_url: payload.video_url?.trim() || null,
      source_urls: Array.isArray(payload.source_urls)
        ? payload.source_urls.map((u) => u.trim()).filter(Boolean)
        : [],
    };

    // Origem: quem enviou (painel, grok, cockpit, n8n...). Só grava se a migration 006 já criou a coluna.
    if (!existingProduction.data && !payload.id) {
      const probe = await client.from('pautas').select('origem').limit(1);
      if (!probe.error) record.origem = auth.via === 'cookie' ? 'painel' : (auth.bot || 'api');
    }

    // Linkagem interna automática ao publicar: garante 2+ links válidos e remove links para pautas que não existem.
    let autoLinks = 0;
    if (!existingProduction.data && (status === 'published' || status === 'review')) {
      const { data: library } = await client.from('pautas')
        .select('slug, titulo, trilha, tags, published_at').eq('status', 'published')
        .lte('published_at', new Date().toISOString()).order('published_at', { ascending: false }).limit(200);
      const linking = autoLinkInternal(record.conteudo as PautaSection[], {
        slug, titulo: String(record.titulo), trilha, tags: record.tags as string[],
        candidates: (library ?? []).map((row) => ({
          slug: row.slug, titulo: row.titulo, trilha: row.trilha, tags: Array.isArray(row.tags) ? row.tags : [],
        })),
      });
      record.conteudo = linking.conteudo;
      autoLinks = linking.added.length;
    }

    let result: Awaited<ReturnType<typeof lookupProduction>> | undefined = existingProduction.data ? existingProduction : undefined;
    let replayed = Boolean(result);
    let previousUrl: string | undefined;
    if (payload.id) {
      const { data: existingRow, error: previousError } = await client
        .from('pautas').select('slug, status, published_at').eq('id', payload.id).maybeSingle();
      if (previousError) throw new Error('Não foi possível carregar a versão anterior da pauta.');
      if (existingRow?.status === 'published' && existingRow.published_at &&
          new Date(existingRow.published_at).getTime() <= Date.now()) {
        previousUrl = pautaUrl(existingRow.slug);
      }
      if (status === 'published' && !autoSchedule) {
        if (scheduledDate) {
          record.published_at = scheduledDate.toISOString();
        } else {
          const existingTs = existingRow?.published_at ? new Date(existingRow.published_at).getTime() : 0;
          // Se ainda não tinha data ou estava agendada para o futuro e o editor clicou "Publicar agora", publica já
          if (!existingRow?.published_at || existingTs > Date.now()) {
            record.published_at = new Date().toISOString();
          }
        }
      }
    } else if (!result && status === 'published' && !autoSchedule) {
      record.published_at = scheduledDate ? scheduledDate.toISOString() : new Date().toISOString();
    }

    if (!result && autoSchedule) {
      const dailyLimit = payload.daily_limit == null
        ? (await loadConfig(client)).daily_limit
        : normalizeDailyLimit(payload.daily_limit);
      for (let attempt = 0; attempt < 4; attempt++) {
        const archiveQuery = client.from('pautas').select('titulo, id')
          .eq('status', 'published').order('published_at', { ascending: false, nullsFirst: false })
          .order('id', { ascending: true }).limit(100);
        const calendarQuery = client.from('pautas').select('published_at').eq('status', 'published')
          .gte('published_at', new Date(Date.now() - 86_400_000).toISOString());
        if (payload.id) {
          archiveQuery.neq('id', payload.id);
          calendarQuery.neq('id', payload.id);
        }
        const [archive, calendar] = await Promise.all([archiveQuery, calendarQuery]);
        if (archive.error || calendar.error) return jsonError('Não foi possível consultar o calendário editorial.', 503);
        const duplicate = findSimilarTitle(payload.titulo, archive.data ?? []);
        if (duplicate) {
          const message = 'Já existe uma pauta publicada ou agendada com título muito parecido.';
          return jsonError(message, 422, [message], { duplicate: true });
        }
        // Mesmo assunto contado com outras palavras nas últimas 3 semanas (ex.: duas pautas sobre o mesmo ranking).
        if (attempt === 0) {
          const recentQuery = client.from('pautas').select('id, titulo, tags').eq('status', 'published')
            .gte('published_at', new Date(Date.now() - 21 * 86_400_000).toISOString());
          if (payload.id) recentQuery.neq('id', payload.id);
          const recent = await recentQuery;
          const sameTopic = findSimilarTopic(payload.titulo, (recent.data ?? []).map((row) => ({
            titulo: row.titulo, tags: Array.isArray(row.tags) ? row.tags : [],
          })), (payload.tags ?? []).join(' '));
          if (sameTopic) {
            const message = `O OlhaPauta já cobriu este assunto nas últimas 3 semanas: "${sameTopic.titulo}". Escolha outro ângulo ou atualize a pauta existente.`;
            return jsonError(message, 422, [message], { duplicate: true });
          }
        }
        // Leave room for the network round trip before the database enforces its 10-minute minimum.
        const slot = findNextPrimeSlot(
          (calendar.data ?? []).map((row) => row.published_at), dailyLimit, new Date(Date.now() + 15_000)
        );
        if (!slot) return jsonError('Calendário cheio pelos próximos 30 dias.', 409);
        const reservation = await client.rpc(payload.autopilot_fix ? 'schedule_autopilot_fix' : 'reserve_editorial_slot', {
          p_record: record,
          p_edit_id: payload.id || null,
          p_slot: slot.iso,
          p_daily_limit: dailyLimit,
          p_archive: archive.data ?? [],
        }).single();
        if (reservation.error?.code === 'OP409') {
          continue;
        }
        if (reservation.error?.code === '23505') {
          const previous = await lookupProduction();
          if (previous.data) {
            result = previous;
            replayed = true;
            break;
          }
          return jsonError('O endereço desta pauta já está em uso.', 409);
        }
        if (reservation.error) return jsonError('Não foi possível reservar o horário no calendário.', 503);
        result = reservation as typeof existingProduction;
        replayed = result.data?.published_at !== slot.iso &&
          Date.parse(result.data?.published_at ?? '') !== Date.parse(slot.iso);
        break;
      }
      if (!result) return jsonError('O calendário mudou durante a reserva. Tente novamente.', 409);
    }

    if (!result) {
      if (payload.id) {
        result = await client.from('pautas').update(record).eq('id', payload.id).select('*').single();
      } else {
        result = await client.from('pautas').insert(record).select('*').single();
        if (productionId && result.error?.code === '23505') {
          const previous = await lookupProduction();
          if (previous.data) {
            result = previous;
            replayed = true;
          } else if (status === 'draft' && !previous.error) {
            const suffix = `-${productionId}`;
            const uniqueSlug = slug.slice(0, 96 - suffix.length).replace(/-+$/, '') + suffix;
            result = await client.from('pautas').insert({ ...record, slug: uniqueSlug }).select('*').single();
            if (result.error?.code === '23505') {
              const retry = await lookupProduction();
              if (retry.data) {
                result = retry;
                replayed = true;
              }
            }
          }
        }
      }
    }

    if (result.error || !result.data) {
      const message = result.error?.message ?? 'Não foi possível recuperar a pauta salva.';
      return jsonError(message, result.error?.code === '23505' ? 409 : 400);
    }

    const actualSchedule = result.data.status === 'published' && result.data.published_at
      ? new Date(result.data.published_at) : null;
    if (actualSchedule && actualSchedule.getTime() > Date.now()) {
      scheduledDate = actualSchedule;
      scheduledLabel = formatBrtDateTime(actualSchedule.toISOString());
    } else {
      scheduledDate = null;
      scheduledLabel = null;
    }

    const changedUrls = previousUrl ? [previousUrl] : [];
    if (!replayed && result.data.status === 'published' && !scheduledDate) {
      changedUrls.push(pautaUrl(result.data.slug));
    }
    const indexNowSent = changedUrls.length > 0 && await notifyIndexNow([...changedUrls, 'https://olhapauta.com.br/']);

    const { data: schedRows } = await client
      .from('pautas')
      .select('status, published_at')
      .eq('status', 'published')
      .order('published_at', { ascending: false })
      .limit(150);
    const rhythm = getEditorialRhythmMetrics(schedRows || [], new Date(), (await loadConfig(client)).daily_limit);

    return new Response(
      JSON.stringify({
        ok: true,
        pauta: result.data,
        quality,
        scheduled: Boolean(scheduledDate),
        scheduledAt: scheduledDate ? scheduledDate.toISOString() : null,
        scheduledLabel,
        indexNowSent,
        autoLinks,
        rhythm,
        url: `https://olhapauta.com.br/pauta/${result.data.slug}`,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Erro ao salvar pauta.' }),
      { status: 400, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS } }
    );
  }
};

export const DELETE: APIRoute = async ({ request, cookies, locals, url }) => {
  const auth = await isAdminAuthenticated(request, cookies, locals);
  if (!auth.ok) {
    return new Response(JSON.stringify({ ok: false, error: auth.error }), {
      status: 401,
      headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
    });
  }

  const { client, error } = getServiceSupabase(locals);
  if (!client) {
    return new Response(JSON.stringify({ ok: false, error }), {
      status: 500,
      headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
    });
  }

  const id = url.searchParams.get('id');
  if (!id) {
    return new Response(JSON.stringify({ ok: false, error: 'ID não informado.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
    });
  }

  const { data: removed, error: dbErr } = await client.from('pautas').delete().eq('id', id)
    .select('slug, status, published_at').maybeSingle();
  if (dbErr) {
    return new Response(JSON.stringify({ ok: false, error: dbErr.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
    });
  }

  const wasPublic = removed?.status === 'published' && removed.published_at &&
    new Date(removed.published_at).getTime() <= Date.now();
  const indexNowSent = Boolean(wasPublic && await notifyIndexNow([pautaUrl(removed.slug), 'https://olhapauta.com.br/']));
  return new Response(JSON.stringify({ ok: true, indexNowSent }), {
    status: 200,
    headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
  });
};
