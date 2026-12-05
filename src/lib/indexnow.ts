const INDEXNOW_KEY = '9f4c2a8e1b7d4065a3c9e2f8d1b4a6c0';
const HOST = 'olhapauta.com.br';

export const pautaUrl = (slug: string) => `https://${HOST}/pauta/${encodeURIComponent(slug)}`;

export async function notifyIndexNow(urls: string[]): Promise<boolean> {
  const urlList = [...new Set(urls)].slice(0, 100);
  if (!urlList.length) return false;
  try {
    const res = await fetch('https://api.indexnow.org/indexnow', {
      method: 'POST',
      signal: AbortSignal.timeout(6000),
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        host: HOST,
        key: INDEXNOW_KEY,
        keyLocation: `https://${HOST}/${INDEXNOW_KEY}.txt`,
        urlList,
      }),
    });
    await res.body?.cancel();
    return res.ok;
  } catch {
    return false;
  }
}
