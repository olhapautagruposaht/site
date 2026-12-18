const LEGACY_CREDITS = [
  'Ilustração gerada por IA · OlhaPauta',
  'Imagem gerada por IA | OlhaPauta',
  'Ilustração Editorial OlhaPauta',
  'Editorial OlhaPauta',
];
const STOCK_BEFORE = '2026-12-10T03:00:00Z';
export const LEGACY_COVER_FILTER = `imagem_credito.in.(${LEGACY_CREDITS.map((c) => `"${c}"`).join(',')}),and(imagem_credito.ilike.*Pixabay*,published_at.lt.${STOCK_BEFORE}),and(imagem_credito.ilike.*Pexels*,published_at.lt.${STOCK_BEFORE})`;
