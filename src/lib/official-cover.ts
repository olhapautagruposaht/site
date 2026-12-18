import { parseHTML } from 'linkedom';
import { inspectCover } from './cover-quality';
import { assertSafeExternalUrl, detectImageMimeFromMagicBytes, readResponseBytesWithLimit } from './security';

// Hosts exatos por organização. Um redirecionamento não pode trocar de organização.
type Source = { name: string; pages: string[]; path?: string; assets?: string[] };
const sources: Source[] = [
  { name: 'OpenAI', pages: ['openai.com', 'www.openai.com'], assets: ['cdn.openai.com'] },
  { name: 'Google', pages: ['blog.google'], assets: ['blog.googleusercontent.com'] },
  { name: 'Google DeepMind', pages: ['deepmind.google'], assets: ['deepmind.google.com'] },
  { name: 'Anthropic', pages: ['anthropic.com', 'www.anthropic.com'] },
  { name: 'Apple', pages: ['apple.com', 'www.apple.com'], path: '/newsroom' },
  { name: 'Samsung', pages: ['news.samsung.com'], assets: ['img.global.news.samsung.com'] },
  { name: 'Meta', pages: ['about.fb.com'] },
  { name: 'Microsoft', pages: ['blogs.microsoft.com', 'news.microsoft.com'] },
  { name: 'NVIDIA', pages: ['nvidia.com', 'www.nvidia.com'], path: '/newsroom', assets: ['images.nvidia.com'] },
  { name: 'NVIDIA', pages: ['nvidianews.nvidia.com'], assets: ['images.nvidia.com', 'www.nvidia.com'] },
  { name: 'AWS', pages: ['aws.amazon.com'], path: '/blogs', assets: ['d1.awsstatic.com'] },
  { name: 'xAI', pages: ['x.ai', 'www.x.ai'] },
  { name: 'Mistral AI', pages: ['mistral.ai', 'www.mistral.ai'] },
  { name: 'Governo Federal', pages: ['gov.br', 'www.gov.br'] },
];

function authorized(url: URL, source: Source, image: boolean) {
  const hosts = image ? [...source.pages, ...(source.assets ?? [])] : source.pages;
  if (!hosts.includes(url.hostname) || url.port || url.username || url.password) return false;
  if (!image && source.path && url.pathname !== source.path && !url.pathname.startsWith(source.path + '/')) return false;
  assertSafeExternalUrl(url.href, { allowHosts: hosts });
  return true;
}

async function download(url: URL, source: Source, image: boolean) {
  for (let hop = 0; hop <= 2 && authorized(url, source, image); hop++) {
    const res = await fetch(url, {
      redirect: 'manual', signal: AbortSignal.timeout(5000),
      headers: { 'User-Agent': 'OlhaPautaCMS/1.0 (+https://olhapauta.com.br)' },
    });
    if (res.ok) return { url, bytes: await readResponseBytesWithLimit(res, (image ? 10 : 2) * 1024 * 1024) };
    await res.body?.cancel();
    const location = res.headers.get('location');
    if (!location || res.status < 300 || res.status >= 400) break;
    url = new URL(location, url);
  }
  return null;
}

export async function officialCover(urls: string[]) {
  for (const raw of new Set(urls)) {
    try {
      const url = new URL(raw);
      const source = sources.find(s => authorized(url, s, false));
      if (!source) continue;
      const page = await download(url, source, false);
      if (!page) continue;
      const { document } = parseHTML(new TextDecoder().decode(page.bytes));
      const meta = new Map<string, string>();
      for (const tag of document.querySelectorAll('head meta[content]')) {
        const key = (tag.getAttribute('property') || tag.getAttribute('name'))?.toLowerCase();
        if (key && !meta.has(key)) meta.set(key, tag.getAttribute('content')!.trim());
      }
      const seen = new Set<string>();
      for (const key of ['og:image', 'twitter:image', 'twitter:image:src']) {
        const src = meta.get(key);
        if (!src || seen.has(src)) continue;
        seen.add(src);
        try {
          const file = await download(new URL(src, page.url), source, true);
          if (!file) continue;
          const mime = detectImageMimeFromMagicBytes(file.bytes);
          if (!mime || !(inspectCover(file.bytes).width >= 1200)) continue;
          const alt = meta.get(key.replace(/:src$/, '') + ':alt');
          const pt = document.documentElement.getAttribute('lang')?.toLowerCase().startsWith('pt');
          return {
            bytes: file.bytes, mime, credit: `Divulgação/${source.name}`,
            alt: pt && alt && alt.length >= 15 ? alt : `Imagem de divulgação de ${source.name}`,
          };
        } catch { /* Tenta a próxima imagem da página. */ }
      }
    } catch { /* Uma fonte indisponível não impede o uso das demais. */ }
  }
  return null;
}
