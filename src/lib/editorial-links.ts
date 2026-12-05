export function editorialHref(raw: string): string | null {
  if (/^\/pautas?\/[a-z0-9-]+$/.test(raw)) return raw;
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
  } catch {}
  return null;
}

// The CMS supports inline links with a plain label and an unspaced destination.
export function editorialLinks(text: string) {
  const links: { start: number; end: number; label: string; rawHref: string }[] = [];
  const startPattern = /\[([^\[\]\n]+)\]\(/g;
  for (let match = startPattern.exec(text); match; match = startPattern.exec(text)) {
    const from = startPattern.lastIndex;
    let cursor = from;
    let depth = 0;
    for (; cursor < text.length; cursor++) {
      const character = text[cursor];
      if (/\s/.test(character)) break;
      if (character === '(') depth++;
      if (character === ')' && depth-- === 0) {
        if (cursor > from) links.push({
          start: match.index, end: cursor + 1, label: match[1], rawHref: text.slice(from, cursor),
        });
        startPattern.lastIndex = cursor + 1;
        break;
      }
    }
  }
  return links;
}
