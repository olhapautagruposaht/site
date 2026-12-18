// Coletor local do radar do OlhaPauta. Roda neste servidor pelo cron (de hora em hora).
// O Worker da Cloudflare às vezes é barrado pelo Google Notícias; daqui o feed responde. Baixa os mesmos feeds
// do radar e envia o XML cru para /api/signals/ingest, que usa o mesmo leitor e a mesma pontuação do site.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const env = Object.fromEntries(
  readFileSync(join(here, '.env'), 'utf8').split('\n')
    .map((l) => l.trim()).filter((l) => l && !l.startsWith('#') && l.includes('='))
    .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()])
);
if (!env.RADAR_COLLECTOR_KEY) throw new Error('Falta RADAR_COLLECTOR_KEY em scripts/radar-collector/.env');
const SITE = env.OLHAPAUTA_URL || 'https://olhapauta.com.br';

// Mesmas buscas de NEWS_QUERIES em src/lib/trends.ts (mantenha as duas listas iguais).
const NEWS_QUERIES = [
  'golpe OR fraude OR vazamento OR deepfake',
  'ChatGPT OR OpenAI OR Gemini OR "inteligência artificial"',
  'WhatsApp OR iPhone OR Android OR Samsung',
  'Pix OR "Banco Central" OR Nubank golpe',
  'empresas "inteligência artificial" OR startup OR demissões tecnologia',
];
const url = (q) => `https://news.google.com/rss/search?q=${encodeURIComponent(`${q} when:1d`)}&hl=pt-BR&gl=BR&ceid=BR:pt-419`;

const feeds = [];
for (const q of NEWS_QUERIES) {
  try {
    const res = await fetch(url(q), { headers: { 'User-Agent': 'OlhaPautaTrendWatch/1.0 (+https://olhapauta.com.br)' }, signal: AbortSignal.timeout(15000) });
    if (res.ok) feeds.push(await res.text());
    else console.error(`[radar] google-news HTTP ${res.status}: ${q}`);
  } catch (e) {
    console.error(`[radar] google-news falhou: ${q}: ${e.message}`);
  }
  await new Promise((r) => setTimeout(r, 1500));
}
if (!feeds.length) {
  console.error(`[radar] ${new Date().toISOString()} nenhum feed do Google Notícias respondeu`);
  process.exit(1);
}

const res = await fetch(`${SITE}/api/signals/ingest`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.RADAR_COLLECTOR_KEY}` },
  body: JSON.stringify({ source: 'google-news', feeds }),
  signal: AbortSignal.timeout(60000),
});
const out = await res.json().catch(() => ({}));
console.log(`[radar] ${new Date().toISOString()} feeds=${feeds.length} resposta=${res.status} ${JSON.stringify(out)}`);
if (!res.ok) process.exit(1);
