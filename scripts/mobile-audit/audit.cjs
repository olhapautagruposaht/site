const { homedir } = require('node:os');
const { existsSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const installed = join(homedir(), '.agents/skills/playwright-skill/node_modules/playwright');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || (existsSync(installed) ? installed : 'playwright'));
const base = process.env.AUDIT_URL || 'https://olhapauta.com.br';

function browserPath() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const cache = join(homedir(), '.cache/ms-playwright');
  if (!existsSync(cache)) return;
  return readdirSync(cache).filter(name => name.startsWith('chromium_headless_shell-'))
    .sort().reverse().map(name => join(cache, name, 'chrome-headless-shell-linux64/chrome-headless-shell'))
    .find(path => existsSync(path));
}

(async () => {
  const browser = await chromium.launch({ executablePath: browserPath() });
  try {
    for (const [width, height] of [[390, 844], [1440, 900]]) {
      const page = await browser.newPage({ viewport: { width, height }, isMobile: width === 390, hasTouch: width === 390 });
      await page.addInitScript(() => localStorage.setItem('op-cookie-consent', 'essential'));
      const urls = [base];
      for (const [i, url] of urls.entries()) {
        const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
        if (!response.ok()) throw Error(url + ' HTTP ' + response.status());
        if (!i) {
          const links = await page.locator('article a[href^="/pauta/"]').evaluateAll(items => items.map(a => a.href));
          if (!links.length) throw Error('Faltam pautas na página inicial.');
          urls.push(links[0], new URL('/autor/jonathas-costa', base).href);
        }
        await page.evaluate(() => document.fonts.ready);
        await page.locator(i === 1 ? 'article figure img' : 'article img').first()
          .evaluate(img => img.decode().catch(() => console.warn('Imagem indisponível')));
        await page.waitForTimeout(1200);
        if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) console.warn('Rolagem horizontal', width, url);
        console.log(width, url, await page.evaluate(() => {
          const bottom = selector => Math.round(document.querySelector(selector)?.getBoundingClientRect().bottom);
          const p = document.querySelector('#article-opening p, #article-body p');
          if (!p) return { titulo: bottom('h1') };
          const phrase = new Intl.Segmenter('pt-BR', { granularity: 'sentence' }).segment(p.textContent).containing(0);
          const range = document.createRange();
          range.selectNodeContents(p);
          let remaining = phrase.segment.trimEnd().length;
          const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
          while (walker.nextNode()) {
            const node = walker.currentNode;
            if (remaining <= node.length) {
              range.setEnd(node, remaining);
              break;
            }
            remaining -= node.length;
          }
          return { titulo: bottom('h1'), capa: bottom('article figure img'), fimDaFrase: Math.ceil(range.getBoundingClientRect().bottom) };
        }));
        const nome = ['home', 'pauta', 'autor'][i];
        await page.screenshot({ path: join(__dirname, 'out', `${nome}-${width}x${height}.png`) });
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
})();
