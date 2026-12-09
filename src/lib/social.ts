/**
 * Distribuição automática quando uma pauta entra no ar (chamado pelo cron publish-ping).
 * Cada rede só funciona com as credenciais configuradas no Worker; sem elas, nada é enviado.
 *
 * - Canal do Telegram: TELEGRAM_BOT_TOKEN + TELEGRAM_CHANNEL_ID (ex.: @olhapauta; o bot precisa ser admin do canal).
 * - Bluesky: BLUESKY_HANDLE + BLUESKY_APP_PASSWORD (senha de app criada em Configurações > Senhas de app).
 *
 * Cada pauta é enviada uma única vez por rede: o envio fica marcado no KV por 30 dias.
 */
import { env as cfEnv } from 'cloudflare:workers';
import { getRuntimeEnv } from './env';

export interface SocialPauta {
  slug: string;
  titulo: string;
  resumo_curto?: string | null;
  imagem_url?: string | null;
}

type KV = { get(key: string): Promise<string | null>; put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void> };

const SITE = 'https://olhapauta.com.br';
const kv = (): KV | undefined => (cfEnv as Record<string, unknown>)?.SESSION as KV | undefined;

async function once(network: string, slug: string, send: () => Promise<boolean>): Promise<'sent' | 'skipped' | 'failed'> {
  const key = `social:${network}:${slug}`;
  const store = kv();
  try {
    if (store && await store.get(key)) return 'skipped';
  } catch { /* sem KV: segue, a janela do cron já evita repetição */ }
  const ok = await send().catch((e) => {
    console.error(`[social] ${network} ${slug}: ${(e as Error).message}`);
    return false;
  });
  if (ok) await store?.put(key, new Date().toISOString(), { expirationTtl: 30 * 86_400 }).catch(() => {});
  return ok ? 'sent' : 'failed';
}

const utm = (slug: string, source: string) =>
  `${SITE}/pauta/${slug}?utm_source=${source}&utm_medium=social&utm_campaign=distribuicao`;

async function sendTelegram(pauta: SocialPauta): Promise<boolean> {
  const token = getRuntimeEnv(null, 'TELEGRAM_BOT_TOKEN');
  const channel = getRuntimeEnv(null, 'TELEGRAM_CHANNEL_ID');
  if (!token || !channel) return false;
  const url = utm(pauta.slug, 'telegram');
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const caption = `<b>${esc(pauta.titulo)}</b>\n\n${esc(pauta.resumo_curto ?? '')}\n\n<a href="${url}">Ler no OlhaPauta</a>`.slice(0, 1000);
  const method = pauta.imagem_url ? 'sendPhoto' : 'sendMessage';
  const body = pauta.imagem_url
    ? { chat_id: channel, photo: pauta.imagem_url, caption, parse_mode: 'HTML' }
    : { chat_id: channel, text: caption, parse_mode: 'HTML' };
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  return res.ok;
}

async function sendBluesky(pauta: SocialPauta): Promise<boolean> {
  const handle = getRuntimeEnv(null, 'BLUESKY_HANDLE');
  const password = getRuntimeEnv(null, 'BLUESKY_APP_PASSWORD');
  if (!handle || !password) return false;
  const pds = 'https://bsky.social/xrpc';
  const session = await fetch(`${pds}/com.atproto.server.createSession`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: handle, password }),
    signal: AbortSignal.timeout(8000),
  });
  if (!session.ok) return false;
  const { accessJwt, did } = await session.json() as { accessJwt: string; did: string };
  const auth = { Authorization: `Bearer ${accessJwt}` };

  // Cartão de link com a capa (limite do Bluesky: 1 MB por imagem; sem capa, o cartão sai só com texto).
  let thumb: unknown;
  if (pauta.imagem_url) {
    try {
      const img = await fetch(pauta.imagem_url, { signal: AbortSignal.timeout(8000) });
      const bytes = await img.arrayBuffer();
      if (img.ok && bytes.byteLength < 950_000) {
        const up = await fetch(`${pds}/com.atproto.repo.uploadBlob`, {
          method: 'POST',
          headers: { ...auth, 'Content-Type': img.headers.get('content-type') ?? 'image/webp' },
          body: bytes,
          signal: AbortSignal.timeout(8000),
        });
        if (up.ok) thumb = ((await up.json()) as { blob: unknown }).blob;
      }
    } catch { /* segue sem capa */ }
  }

  const resumo = (pauta.resumo_curto ?? '').trim();
  let text = resumo ? `${pauta.titulo}\n\n${resumo}` : pauta.titulo;
  if ([...text].length > 290) text = `${[...text].slice(0, 287).join('')}…`;
  const url = utm(pauta.slug, 'bluesky');
  const res = await fetch(`${pds}/com.atproto.repo.createRecord`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      repo: did,
      collection: 'app.bsky.feed.post',
      record: {
        $type: 'app.bsky.feed.post',
        text,
        langs: ['pt'],
        createdAt: new Date().toISOString(),
        embed: {
          $type: 'app.bsky.embed.external',
          external: { uri: url, title: pauta.titulo, description: resumo.slice(0, 280), ...(thumb ? { thumb } : {}) },
        },
      },
    }),
    signal: AbortSignal.timeout(8000),
  });
  return res.ok;
}

export async function distributePautas(pautas: SocialPauta[]) {
  const results: Record<string, Record<string, string>> = {};
  for (const pauta of pautas) {
    results[pauta.slug] = {
      telegram: getRuntimeEnv(null, 'TELEGRAM_CHANNEL_ID') ? await once('telegram', pauta.slug, () => sendTelegram(pauta)) : 'off',
      bluesky: getRuntimeEnv(null, 'BLUESKY_HANDLE') ? await once('bluesky', pauta.slug, () => sendBluesky(pauta)) : 'off',
    };
  }
  return results;
}
