/**
 * Pautas unificadas ou removidas: slug antigo -> slug que absorveu o conteúdo (301 permanente).
 * Mantenha as entradas para sempre: links externos e o índice do Google continuam apontando para a URL antiga.
 */
export const PAUTA_REDIRECTS: Record<string, string> = {
  // 06/12/2026: duas pautas sobre o mesmo golpe disputavam a mesma busca com números conflitantes.
  'a-voz-era-do-seu-filho-mas-o-pedido-de-dinheiro-nao-o-golpe-que-cresceu-400':
    'a-ligacao-de-madrugada-parecia-real-a-voz-era-clonada-e-o-pix-urgente',
};
