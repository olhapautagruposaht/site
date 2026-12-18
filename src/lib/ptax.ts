type Cotacao = { venda: number; data: string };
let cache: { valor: Cotacao; ate: number } | undefined;

export async function ptax(): Promise<Cotacao | null> {
  if (cache && cache.ate > Date.now()) return cache.valor;
  const hoje = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const dia = new Date(hoje + 'T00:00:00Z');
  const signal = AbortSignal.timeout(3000);
  try {
    // Antes da publicação e em feriados o serviço retorna uma lista vazia.
    for (let i = 0; i < 10; i++, dia.setUTCDate(dia.getUTCDate() - 1)) {
      if ([0, 6].includes(dia.getUTCDay())) continue;
      const data = dia.toISOString().slice(0, 10);
      const parametro = data.slice(5) + '-' + data.slice(0, 4);
      const resposta = await fetch("https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoDolarDia(dataCotacao=@dataCotacao)?@dataCotacao='" + parametro + "'&$format=json", { signal });
      if (!resposta.ok) return null;
      const { value } = await resposta.json() as { value: { cotacaoVenda: number }[] };
      if (!value.length) continue;
      const venda = value[0].cotacaoVenda;
      if (!Number.isFinite(venda) || venda <= 0) return null;
      cache = { valor: { venda, data }, ate: Date.now() + 12 * 3600_000 };
      return cache.valor;
    }
  } catch { return null; }
  return null;
}

export const reais = (valor: number) => valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const dolares = (valor: number) => 'US$ ' + valor.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
