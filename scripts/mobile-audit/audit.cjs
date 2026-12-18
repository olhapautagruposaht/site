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
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const urls = [base];
    for (const [i, url] of urls.entries()) {
      const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
      if (!response.ok()) throw Error(url + ' HTTP ' + response.status());
      if (!i) {
        const links = await page.locator('a[href^="/pauta/"]').evaluateAll(items => items.map(a => a.href));
        urls.push(...[...new Set(links)].slice(0, 3));
        if (urls.length < 4) throw Error('Faltam pautas na página inicial.');
      }
      await page.evaluate(() => document.fonts.ready);
      if (i) await page.locator('article figure img').first().evaluate(img => img.decode());
      await page.waitForTimeout(1200);
      console.log(url, await page.evaluate(() => {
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
      await page.screenshot({ path: join(__dirname, 'out', (i ? 'pauta-' + i : 'home') + '.png') });
    }
  } finally {
    await browser.close();
  }
})();
