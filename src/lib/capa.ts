import { TRILHAS, type Pauta } from '../data/pautas';
import { findAngulo } from './editorial-angles';

export function montarCapa(recentes: Pauta[], ranking: Pauta[]) {
  const nota = (p: Pauta) => findAngulo(p.angulo)?.nivel ?? 0;
  const manchete = recentes.find(p => p.destaque) ?? [...recentes].sort((a, b) => nota(b) - nota(a))[0];
  const usadas = new Set<string>();
  const fotos = new Set<string>();
  const card = (pauta: Pauta) => {
    usadas.add(pauta.slug);
    // A mesma foto de banco importada para pautas diferentes ganha URLs diferentes: o crédito identifica a foto.
    const credito = pauta.imagem.credito ?? '';
    const foto = /pixabay|pexels|unsplash/i.test(credito) ? credito : pauta.imagem.url.split('?')[0];
    const semFoto = fotos.has(foto);
    fotos.add(foto);
    return { pauta, semFoto };
  };
  if (manchete) card(manchete);
  const selecionar = (lista: Pauta[], limite = 3) => {
    const itens = [];
    for (const p of lista) {
      if (!usadas.has(p.slug)) itens.push(card(p));
      if (itens.length === limite) break;
    }
    return itens;
  };
  const destaques = selecionar(recentes);
  const lidas = (ranking.some(p => !usadas.has(p.slug)) ? ranking : recentes)
    .filter(p => !usadas.has(p.slug)).slice(0, 5);
  lidas.forEach(p => usadas.add(p.slug));
  const semana = Date.now() - 7 * 86400000;
  const golpes = recentes.filter(p => Date.parse(p.dataISO) >= semana && (p.angulo === 'golpe-agora' ||
    (p.trilha === 'seguranca' && /\b(golpes?|fraudes?|phishing|estelionato|deepfakes?|clonagem de voz)\b/i.test(p.titulo + ' ' + p.subtitulo))));
  const blocos = [
    { titulo: 'Golpes da semana', href: '/radar-de-golpes', itens: selecionar(golpes) },
    { titulo: 'Vale a pena?', href: '/vale-a-pena', itens: selecionar(recentes.filter(p => p.veredito)) },
    ...['guias', 'ia', 'tecnologia', 'seguranca', 'negocios'].map(slug => ({
      titulo: TRILHAS.find(t => t.slug === slug)!.nome, href: '/pautas/' + slug,
      itens: selecionar(recentes.filter(p => p.trilha === slug)),
    })),
    { titulo: 'Mais pautas', href: '/pagina/2', itens: selecionar(recentes.slice(0, 12), 12) },
  ].filter(b => b.itens.length);
  return { manchete, destaques, lidas, blocos };
}
