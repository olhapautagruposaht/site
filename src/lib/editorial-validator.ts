import type { CamposEditoriais } from '../lib/editorial-extras';
import type { PautaSection, PautaFaq, TrilhaSlug } from '../data/pautas';
import { checkEditorialStyle } from './editorial-style';

export interface PautaPayload extends CamposEditoriais {
  id?: string;
  slug?: string;
  trilha: TrilhaSlug;
  trilha_label?: string;
  status?: 'draft' | 'review' | 'published' | 'archived';
  destaque?: boolean;
  titulo: string;
  subtitulo: string;
  resumo_curto: string;
  tldr: string[];
  conteudo: PautaSection[];
  faqs?: PautaFaq[];
  tags?: string[];
  tempo_leitura?: string;
  autor_nome?: string;
  autor_cargo?: string;
  imagem_url: string;
  imagem_alt: string;
  imagem_credito?: string;
  video_url?: string | null;
  source_urls?: string[];
}

export interface QualityCheckItem {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

export interface QualityReport {
  score: number;
  wordCount: number;
  estimatedReadTime: string;
  checks: QualityCheckItem[];
  blockers: string[];
}

const AI_CLICHES = [
  'no cenário atual',
  'é importante ressaltar',
  'vale ressaltar',
  'vale destacar',
  'em suma',
  'mergulhar fundo',
  'revolucionário',
  'divisor de águas',
  'neste artigo vamos',
  'em um mundo cada vez mais',
];

export const TRILHA_LABELS: Record<TrilhaSlug, string> = {
  ia: 'IA',
  tecnologia: 'Tecnologia',
  seguranca: 'Segurança',
  negocios: 'Negócios',
  guias: 'Guias',
};

const SLUG_STOP = new Set(['a', 'o', 'as', 'os', 'de', 'da', 'do', 'das', 'dos', 'e', 'em', 'no', 'na', 'nos', 'nas', 'para', 'por', 'com', 'que', 'um', 'uma', 'se', 'ao', 'aos', 'mas', 'ja', 'seu', 'sua']);

/**
 * Endereço de pauta nova a partir do título: sem palavras vazias e com até 70 caracteres, cortado em palavra inteira.
 * Endereços longos (100+ caracteres) ficam cortados na busca e pioram o clique. Pautas já publicadas mantêm o slug.
 */
export function titleSlug(title: string): string {
  const words = slugify(title).split('-').filter(Boolean);
  const kept = words.filter((w, i) => i === 0 || !SLUG_STOP.has(w));
  let out = '';
  for (const w of kept) {
    if ((out ? out.length + 1 : 0) + w.length > 70) break;
    out = out ? `${out}-${w}` : w;
  }
  return out || slugify(title).slice(0, 70);
}

export function slugify(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 96);
}

export function extractAllText(p: Partial<PautaPayload>): string {
  const parts: string[] = [
    p.titulo || '',
    p.subtitulo || '',
    p.resumo_curto || '',
    ...(p.tldr || []),
  ];

  for (const sec of p.conteudo || []) {
    if (sec.heading) parts.push(sec.heading);
    parts.push(...(sec.paragraphs || []));
    if (sec.quote) parts.push(sec.quote);
    if (sec.callout?.text) parts.push(sec.callout.text);
    parts.push(...(sec.bullets || []));
    for (const sub of sec.subsections || []) {
      if (sub.heading) parts.push(sub.heading);
      parts.push(...(sub.paragraphs || []));
    }
  }

  for (const faq of p.faqs || []) {
    parts.push(faq.pergunta || '', faq.resposta || '');
  }

  return parts.join(' ').trim();
}

export function evaluatePautaQuality(p: Partial<PautaPayload>): QualityReport {
  const fullText = extractAllText(p);
  const words = fullText ? fullText.split(/\s+/).filter(Boolean).length : 0;
  const estimatedReadTime = `${Math.max(2, Math.ceil(words / 220))} MIN`;

  const checks: QualityCheckItem[] = [];
  const blockers: string[] = [];

  // 1. Travessões (Regra anti-IA obrigatória)
  const hasDashes = /[—–]/.test(fullText);
  checks.push({
    id: 'no-dashes',
    label: 'Zero travessões (— / –)',
    status: hasDashes ? 'fail' : 'pass',
    detail: hasDashes ? 'Remova travessões (use vírgula, dois-pontos ou ponto final).' : 'Limpo.',
  });
  if (hasDashes) blockers.push('O texto contém travessões (— ou –), proibidos pela regra editorial.');

  // 2. Clichês de IA
  const lowerText = fullText.toLowerCase();
  const foundCliches = AI_CLICHES.filter((c) => lowerText.includes(c));
  checks.push({
    id: 'no-cliches',
    label: 'Linguagem humana (sem clichês de IA)',
    status: foundCliches.length === 0 ? 'pass' : 'warn',
    detail:
      foundCliches.length === 0
        ? 'Nenhum clichê detectado.'
        : `Clichês detectados: ${foundCliches.join(', ')}.`,
  });

  // 3. Título (H1 único + Discover)
  const titleLen = (p.titulo || '').trim().length;
  checks.push({
    id: 'title',
    label: 'Título (H1 único · 55 a 90 caracteres)',
    status: titleLen >= 50 && titleLen <= 95 ? 'pass' : titleLen >= 15 ? 'warn' : 'fail',
    detail: `${titleLen} caracteres.`,
  });
  if (titleLen < 15) blockers.push('Título muito curto ou vazio.');

  // 4. Subtítulo / Meta description
  const subLen = (p.subtitulo || '').trim().length;
  checks.push({
    id: 'subtitle',
    label: 'Subtítulo / Meta Description',
    status: subLen >= 90 && subLen <= 160 ? 'pass' : subLen >= 40 ? 'warn' : 'fail',
    detail: subLen > 160
      ? `${subLen} caracteres. Acima de 160 o Google corta a descrição na busca.`
      : `${subLen} caracteres (ideal 90 a 160).`,
  });
  if (subLen < 30) blockers.push('Subtítulo obrigatório.');

  // 5. Capa 16:9 + Alt (Google Discover)
  const hasImage = Boolean((p.imagem_url || '').trim());
  const hasAlt = (p.imagem_alt || '').trim().length >= 15;
  checks.push({
    id: 'cover',
    label: 'Arquivo e texto alternativo da capa',
    status: hasImage && hasAlt ? 'pass' : hasImage ? 'warn' : 'fail',
    detail: !hasImage
      ? 'Envie uma imagem 16:9 (>= 1200px).'
      : hasAlt
        ? 'Campos preenchidos. O agendamento automático verifica as dimensões do arquivo.'
        : 'Preencha um texto Alt descritivo (>= 15 caracteres).',
  });
  if (!hasImage) blockers.push('Imagem de capa 16:9 é obrigatória.');

  // 6. Profundidade & Seções H2 (Anti thin-content + AdSense)
  const h2Count = (p.conteudo || []).filter((s) => (s.heading || '').trim().length > 0).length;
  checks.push({
    id: 'depth',
    label: 'Estrutura mínima do CMS',
    status: words >= 250 && h2Count >= 1 ? 'pass' : 'fail',
    detail: `${words} palavras · ${h2Count} seções H2.`,
  });
  if (words < 250 || h2Count < 1) {
    blockers.push('Conteúdo muito curto (mínimo 250 palavras e 1 seção H2 para publicar).');
  }

  // 7. Bloco "O que você precisa saber" (AIO / GEO)
  const tldrCount = (p.tldr || []).filter((t) => t.trim().length > 10).length;
  checks.push({
    id: 'tldr',
    label: 'O que você precisa saber (3 pontos)',
    status: tldrCount >= 3 ? 'pass' : tldrCount >= 1 ? 'warn' : 'fail',
    detail: `${tldrCount} de 3 pontos preenchidos.`,
  });

  // 8. Links internos (retenção e autoridade tópica). O publicar completa sozinho; aqui só avisamos.
  const bodyText = (p.conteudo || []).flatMap((sec) => [
    ...(sec.paragraphs || []), ...(sec.bullets || []),
    ...(sec.subsections || []).flatMap((sub) => sub.paragraphs || []),
  ]).join('\n');
  const internalCount = new Set(bodyText.match(/\]\(\/pauta\/[a-z0-9-]+\)/g) || []).size;
  checks.push({
    id: 'internal-links',
    label: 'Links internos (2 ou mais)',
    status: internalCount >= 2 ? 'pass' : 'warn',
    detail: internalCount >= 2
      ? `${internalCount} links para outras pautas.`
      : `${internalCount} link(s). Ao publicar, o OlhaPauta completa até 2 automaticamente.`,
  });

  // 9. Estilo: tiques de IA, título, parágrafos longos e abertura repetida (src/lib/editorial-style.ts)
  const style = checkEditorialStyle(p);
  checks.push({
    id: 'style',
    label: 'Texto com cara de humano (estilo e ritmo)',
    status: style.blockers.length ? 'fail' : style.fixes.length ? 'warn' : 'pass',
    detail: style.fixes.length ? style.fixes.join(' ') : 'Sem tiques de IA, título enxuto e parágrafos curtos.',
  });

  const passed = checks.filter((c) => c.status === 'pass').length;
  const warned = checks.filter((c) => c.status === 'warn').length;
  const score = Math.round(((passed + warned * 0.5) / checks.length) * 100);

  return {
    score,
    wordCount: words,
    estimatedReadTime,
    checks,
    blockers,
  };
}
