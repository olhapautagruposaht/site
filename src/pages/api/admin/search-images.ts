import type { APIRoute } from 'astro';
import { stockQueries, stockScore } from '../../../lib/cover-direction';
import { officialCover } from '../../../lib/official-cover';
import { inspectCover } from '../../../lib/cover-quality';
import { storeImage } from '../../../lib/image-variants';
import {
  NOINDEX_HEADERS,
  getServiceSupabase,
  isAdminAuthenticated,
} from '../../../lib/admin-auth';
import { slugify } from '../../../lib/editorial-validator';
import {
  assertSafeExternalUrl,
  detectImageMimeFromMagicBytes,
  readResponseBytesWithLimit,
} from '../../../lib/security';

const ALLOWED_IMAGE_HOSTS = [
  'images.pexels.com',
  'pixabay.com',
  'cdn.pixabay.com',
  'upload.wikimedia.org',
  'thumb.wikimedia.org',
  'commons.wikimedia.org',
];
const MAX_IMPORT_BYTES = 10 * 1024 * 1024;

function translatePtQuery(q: string): string {
  const normalized = q.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const dict: Record<string, string> = {
    ciberseguranca: 'cybersecurity',
    seguranca: 'cybersecurity technology',
    'inteligencia artificial': 'artificial intelligence technology',
    ia: 'artificial intelligence',
    tecnologia: 'modern technology',
    negocios: 'modern business office technology',
    empresa: 'corporate office laptop',
    celular: 'smartphone technology',
    golpe: 'cybersecurity digital lock',
    privacidade: 'digital privacy cybersecurity',
    servidor: 'data center server',
    trabalho: 'modern workspace laptop',
    robo: 'robot technology',
  };
  return dict[normalized] || q.trim();
}

function stripTags(html?: string): string {
  return (html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

// Os bancos também devolvem títulos e etiquetas em inglês. Só descreve elementos identificados na foto.
function photoAlt(description: string, credit: string) {
  const subjects: [RegExp, string][] = [
    [/\b(smartphone|phone|iphone|celular|telefone)\b/i, 'celular'],
    [/\b(laptop|notebook|macbook)\b/i, 'notebook'],
    [/\b(computer|computador|desktop)\b/i, 'computador'],
    [/\b(tablet|ipad)\b/i, 'tablet'],
    [/\b(keyboard|teclado)\b/i, 'teclado'],
    [/\b(office|escritório)\b/i, 'escritório'],
    [/\b(server|servers|servidores|data center)\b/i, 'servidores'],
    [/\b(robot|robotics|robô)\b/i, 'robótica'],
    [/\b(woman|man|person|people|mulher|homem|pessoa)\b/i, 'pessoa'],
  ];
  const items = subjects.filter(([pattern]) => pattern.test(description)).map(([, label]) => label);
  return items.length ? `Foto ilustrativa com ${items.slice(0, 2).join(' e ')}` : `Imagem ilustrativa de ${credit}`;
}

function isCommercialFreeLicense(license: string): boolean {
  return /^(?:cc0|public domain|cc[ -]by(?:[ -]sa)?)(?: \d+\.\d+)?$/i.test(license);
}

function buildSearchTerms(titulo: string, trilha: string, customQuery?: string): string[] {
  if (customQuery?.trim()) return [translatePtQuery(customQuery)];
  const lower = `${titulo} ${trilha}`.toLowerCase();
  const map: [RegExp, string[]][] = [
    [/openai|chatgpt|gpt/, ['artificial intelligence', 'data center', 'server room']],
    [/google|gemini/, ['Googleplex', 'data center', 'technology office']],
    [/apple|iphone|mac/, ['Apple Park', 'iPhone', 'MacBook']],
    [/whatsapp|celular|smartphone|android/, ['smartphone', 'mobile phone', 'hand holding phone']],
    [/seguran|golpe|deepfake|cyber|hacker|privacidade|vazamento|ransomware/, ['cybersecurity', 'server room', 'network rack']],
    [/chip|gpu|nvidia|hardware|datacenter|servidor/, ['data center', 'microchip', 'server room']],
    [/agente|autonom|automac|trabalho|empresa|negocio|saas/, ['modern office', 'laptop desk', 'software developer']],
    [/robo|robot/, ['humanoid robot', 'robotics laboratory', 'robot']],
    [/ia|inteligencia artificial|modelo|llm/, ['data center', 'supercomputer', 'server room']],
  ];
  for (const [re, terms] of map) {
    if (re.test(lower)) return terms;
  }
  return ['data center', 'modern office', 'laptop'];
}

async function downloadStock(url: string, discover: boolean) {
  const safeUrl = assertSafeExternalUrl(url, {
    allowHosts: ALLOWED_IMAGE_HOSTS,
  });

  // Valida cada redirecionamento antes de seguir para o próximo host.
  let currentUrl = safeUrl.toString();
  let imgRes: Response | null = null;
  for (let hop = 0; hop < 3; hop++) {
    imgRes = await fetch(currentUrl, {
      redirect: 'manual',
      signal: AbortSignal.timeout(12000),
      headers: { 'User-Agent': 'OlhaPautaCMS/1.0 (+https://olhapauta.com.br)' },
    });
    if (imgRes.status >= 300 && imgRes.status < 400) {
      await imgRes.body?.cancel();
      const loc = imgRes.headers.get('location');
      if (!loc) break;
      const nextSafe = assertSafeExternalUrl(new URL(loc, currentUrl).toString(), {
        allowHosts: ALLOWED_IMAGE_HOSTS,
      });
      currentUrl = nextSafe.toString();
      continue;
    }
    break;
  }

  if (!imgRes?.ok) throw new Error('Não foi possível baixar a imagem.');
  const bytes = await readResponseBytesWithLimit(imgRes, MAX_IMPORT_BYTES);
  const mime = detectImageMimeFromMagicBytes(bytes);
  if (!mime) throw new Error('O arquivo baixado não é uma imagem válida.');
  if (discover && inspectCover(bytes).width < 1200) throw new Error('Imagem inválida ou com menos de 1200 px.');
  return { bytes, mime };
}

export const POST: APIRoute = async ({ request, cookies, locals }) => {
  const auth = await isAdminAuthenticated(request, cookies, locals);
  if (!auth.ok) {
    return new Response(JSON.stringify({ ok: false, error: auth.error }), {
      status: 401,
      headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
    });
  }

  try {
    const body = await request.json();

    if (body?.importUrl || Array.isArray(body?.source_urls)) {
      const { client, error } = getServiceSupabase(locals);
      if (!client) {
        return new Response(JSON.stringify({ ok: false, error }), {
          status: 500,
          headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
        });
      }

      const official = Array.isArray(body.source_urls) ? await officialCover(body.source_urls) : null;
      const file = official ?? (body.importUrl ? await downloadStock(String(body.importUrl), Boolean(body.discover_cover)) : null);
      if (!file) return Response.json({ ok: false }, { headers: NOINDEX_HEADERS });

      const now = new Date();
      const baseName = slugify(String(body.titulo || 'capa-editorial')).slice(0, 48) || 'capa';
      const basePath = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}/${Date.now()}-${baseName}`;
      const { path, error: upErr } = await storeImage(client, file.bytes, basePath, file.mime, { cover: true, requireWebp: Boolean(official || body.discover_cover) });

      if (upErr) {
        return new Response(JSON.stringify({ ok: false, error: upErr }), {
          status: 500,
          headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
        });
      }

      const { data: pub } = client.storage.from('pautas-images').getPublicUrl(path);
      return new Response(JSON.stringify({ ok: true, url: pub.publicUrl, credit: official?.credit, alt: official?.alt }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
      });
    }

    // O piloto consulta cada provedor separadamente. A busca manual mantém a ordem anterior.
    const titulo = String(body?.titulo || '').trim();
    const trilha = String(body?.trilha || 'ia').trim();
    const queries = body.provider === 'wikimedia' || body.query?.trim()
      ? buildSearchTerms(titulo, trilha, body.query)
      : stockQueries(titulo, trilha);

    const { client } = getServiceSupabase(locals);
    let pexelsKey = '';
    let pixabayKey = '';
    if (client && body.provider !== 'wikimedia') {
      const { data: cfg } = await client
        .from('admin_settings')
        .select('provider_keys')
        .eq('id', 'default')
        .maybeSingle();
      const vault = (cfg?.provider_keys as Record<string, string> | null) || {};
      pexelsKey = vault.pexels?.trim() || '';
      pixabayKey = vault.pixabay?.trim() || '';
    }

    if (pixabayKey && (!body.provider || body.provider === 'pixabay')) {
      const q = queries[0];
      const pbUrl = new URL('https://pixabay.com/api/');
      pbUrl.searchParams.set('key', pixabayKey);
      pbUrl.searchParams.set('q', q);
      pbUrl.searchParams.set('image_type', 'photo');
      pbUrl.searchParams.set('orientation', 'horizontal');
      pbUrl.searchParams.set('min_width', '1280');
      pbUrl.searchParams.set('safesearch', 'true');
      pbUrl.searchParams.set('per_page', '9');

      const pbRes = await fetch(pbUrl.toString(), { signal: AbortSignal.timeout(8000) });
      if (pbRes.ok) {
        const pbData = (await pbRes.json()) as {
          hits?: {
            largeImageURL?: string;
            webformatURL?: string;
            previewURL?: string;
            imageWidth?: number;
            imageHeight?: number;
            user?: string;
            tags?: string;
          }[];
        };
        const results = (pbData.hits || [])
          .filter((h) => {
            if (!h.largeImageURL || (h.imageWidth || 0) <= (h.imageHeight || 0)) return false;
            try {
              assertSafeExternalUrl(h.largeImageURL, { allowHosts: ALLOWED_IMAGE_HOSTS });
              return true;
            } catch {
              return false;
            }
          })
          .sort((a, b) => stockScore(b.tags || '') - stockScore(a.tags || ''))
          .slice(0, 6)
          .map((h) => {
            const shortTags = (h.tags || '')
              .split(',')
              .map((t) => t.trim())
              .filter(Boolean)
              .slice(0, 3)
              .join(', ');
            return {
              title: shortTags || titulo || q,
              url: h.largeImageURL || '',
              thumbUrl: h.webformatURL || h.previewURL || h.largeImageURL || '',
              width: h.imageWidth || 1280,
              height: h.imageHeight || 720,
              license: 'Pixabay Free',
              credit: `Foto: ${h.user || 'Pixabay'} / Pixabay`,
              suggestedAlt: photoAlt(h.tags || '', h.user || 'Pixabay'),
            };
          });
        if (results.length > 0) {
          return new Response(JSON.stringify({ ok: true, query: q, source: 'pixabay', results }), {
            status: 200,
            headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
          });
        }
      }
    }

    if (pexelsKey && (!body.provider || body.provider === 'pexels')) {
      const q = queries[0];
      const pxUrl = new URL('https://api.pexels.com/v1/search');
      pxUrl.searchParams.set('query', q);
      pxUrl.searchParams.set('orientation', 'landscape');
      pxUrl.searchParams.set('size', 'large');
      pxUrl.searchParams.set('per_page', '9');

      const pxRes = await fetch(pxUrl.toString(), {
        signal: AbortSignal.timeout(8000),
        headers: { Authorization: pexelsKey },
      });

      if (pxRes.ok) {
        const pxData = (await pxRes.json()) as {
          photos?: {
            width: number;
            height: number;
            photographer: string;
            alt?: string;
            src: { large2x?: string; landscape?: string; original?: string };
          }[];
        };
        const results = (pxData.photos || [])
          .filter((p) => p.width >= 1200 && p.width > p.height)
          .sort((a, b) => stockScore(b.alt || '') - stockScore(a.alt || ''))
          .slice(0, 6)
          .map((p) => ({
            title: p.alt || titulo || q,
            url: p.src.large2x || p.src.original || p.src.landscape || '',
            width: p.width,
            height: p.height,
            license: 'Pexels Free',
            credit: `Foto: ${p.photographer} / Pexels`,
            suggestedAlt: photoAlt(p.alt || '', p.photographer || 'Pexels'),
          }))
          .filter((r) => Boolean(r.url));

        if (results.length > 0) {
          return new Response(JSON.stringify({ ok: true, query: q, source: 'pexels', results }), {
            status: 200,
            headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
          });
        }
      }
    }

    if (body.provider && body.provider !== 'wikimedia') {
      return Response.json({ ok: true, results: [] }, { headers: NOINDEX_HEADERS });
    }

    const searchWikimedia = async (q: string) => {
      const apiUrl = new URL('https://commons.wikimedia.org/w/api.php');
      apiUrl.searchParams.set('action', 'query');
      apiUrl.searchParams.set('generator', 'search');
      apiUrl.searchParams.set('gsrnamespace', '6');
      apiUrl.searchParams.set('gsrsearch', `${q} filetype:bitmap`);
      apiUrl.searchParams.set('gsrlimit', '24');
      apiUrl.searchParams.set('prop', 'imageinfo');
      apiUrl.searchParams.set('iiprop', 'url|size|extmetadata|mime');
      apiUrl.searchParams.set('iiurlwidth', '1600');
      apiUrl.searchParams.set('format', 'json');

      const res = await fetch(apiUrl.toString(), {
        signal: AbortSignal.timeout(8000),
        headers: { 'User-Agent': 'OlhaPautaCMS/1.0 (+https://olhapauta.com.br)' },
      });
      if (!res.ok) throw new Error(`Wikimedia HTTP ${res.status}`);
      const data = (await res.json()) as {
        query?: {
          pages?: Record<
            string,
            {
              title?: string;
              imageinfo?: {
                url?: string;
                thumburl?: string;
                width?: number;
                height?: number;
                mime?: string;
                extmetadata?: {
                  LicenseShortName?: { value?: string };
                  Artist?: { value?: string };
                };
              }[];
            }
          >;
        };
      };

      const pages = Object.values(data.query?.pages || {});
      return pages
        .map((p) => {
          const info = p.imageinfo?.[0];
          if (!info?.url || !info.width || !info.height) return null;
          if (info.mime && !['image/jpeg', 'image/png', 'image/webp'].includes(info.mime)) return null;
          const ratio = info.width / info.height;
          if (info.width < 1200 || ratio < 1.2 || ratio > 2.4) return null;

          const license = stripTags(info.extmetadata?.LicenseShortName?.value || '');
          if (!isCommercialFreeLicense(license)) return null;

          const artist = stripTags(info.extmetadata?.Artist?.value).replace(/[–—]/g, '-');
          if (!artist) return null;
          const cleanFileTitle = (p.title || '').replace(/^File:/i, '').replace(/\.[^.]+$/, '');
          const suggestedAlt = photoAlt(cleanFileTitle.replace(/_/g, ' '), artist);

          return {
            title: cleanFileTitle,
            url: info.thumburl || info.url,
            width: info.width,
            height: info.height,
            license,
            credit: `Foto: ${artist} / ${license} (Wikimedia Commons)`,
            suggestedAlt,
          };
        })
        .filter(Boolean)
        .slice(0, 6);
    };

    let usedQuery = queries[0];
    let results: unknown[] = [];
    for (const q of queries) {
      usedQuery = q;
      results = await searchWikimedia(q).catch(() => []);
      if (results.length) break;
    }

    return new Response(JSON.stringify({ ok: true, query: usedQuery, source: 'wikimedia', results }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Erro ao buscar imagens.' }),
      { status: 500, headers: { 'Content-Type': 'application/json', ...NOINDEX_HEADERS } }
    );
  }
};
