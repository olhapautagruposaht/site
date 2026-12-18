/**
 * Repertório de ângulos do OlhaPauta, com nota de força (0 a 10) para parar o dedo do leitor no Discover e no feed.
 * O mesmo fato pode ser contado por vários ângulos: a descoberta escolhe o de maior nota que os fatos sustentam
 * honestamente, e o piloto desconta ângulo usado há pouco para o site não ficar repetitivo.
 * Cada ângulo diz como fazer o título, a primeira frase e a capa (a foto também precisa parar o clique).
 */
export type Angulo = {
  id: string;
  nome: string;
  nivel: number;
  /** Quando o ângulo é honesto: o fato precisa ter isto. */
  quando: string;
  titulo: string;
  abertura: string;
  capa: string;
};

export const ANGULOS: Angulo[] = [
  {
    id: 'bolso', nome: 'Dinheiro no seu bolso', nivel: 10,
    quando: 'há preço, cobrança, economia, multa ou valor em reais que atinge o leitor',
    titulo: 'o valor ou a mudança na conta do leitor logo no começo (ex.: "ChatGPT passa a cobrar R$ X por recurso que era grátis")',
    abertura: 'quanto o leitor paga, ganha ou perde, e a partir de quando',
    capa: 'pessoa comum olhando o celular ou a fatura com expressão de surpresa ou preocupação, objeto concreto do dinheiro em destaque',
  },
  {
    id: 'golpe-agora', nome: 'Golpe acontecendo agora', nivel: 10,
    quando: 'há golpe, fraude ou ataque com IA em circulação, com modo de operação conhecido',
    titulo: 'como o golpe chega até a pessoa (ex.: "Golpe usa voz clonada do filho para pedir Pix de madrugada")',
    abertura: 'a cena do golpe como a vítima vive, seguida de como reconhecer',
    capa: 'cena tensa e realista: mão segurando celular com chamada ou mensagem suspeita, rosto apreensivo, luz de noite',
  },
  {
    id: 'mudanca-no-app', nome: 'Muda no app que você usa', nivel: 9.5,
    quando: 'muda algo no WhatsApp, Instagram, Gmail, iPhone, Android, Windows ou outro produto de uso diário',
    titulo: 'o que muda na tela ou na rotina do leitor (ex.: "WhatsApp vai mostrar resumo de IA nas conversas em grupo")',
    abertura: 'o que a pessoa vai ver diferente no aparelho dela e quando',
    capa: 'pessoa usando o app no dia a dia (ônibus, sofá, trabalho), celular em primeiro plano, sem logotipo inventado',
  },
  {
    id: 'gratis-que-substitui', nome: 'Grátis que substitui o pago', nivel: 9.5,
    quando: 'uma ferramenta grátis resolve o que antes exigia assinatura, com limite conhecido',
    titulo: 'a tarefa que fica de graça e com qual ferramenta (ex.: "Gemini grátis já resume PDF de 100 páginas")',
    abertura: 'a tarefa concreta resolvida sem pagar e o limite que importa',
    capa: 'pessoa aliviada resolvendo uma tarefa no notebook, cena de trabalho real e iluminada',
  },
  {
    id: 'comparativo', nome: 'Lado a lado com veredito', nivel: 9.5,
    quando: 'há dados comparáveis de duas ou mais ferramentas (preço, limite, teste de terceiros)',
    titulo: 'quem ganha em quê, sem empate morno (ex.: "Claude escreve melhor e ChatGPT faz mais imagens no mesmo preço")',
    abertura: 'o veredito para o caso mais comum do leitor e o dado que sustenta',
    capa: 'duas telas ou dois aparelhos lado a lado com uma pessoa decidindo, composição simétrica',
  },
  {
    id: 'seu-trabalho', nome: 'Seu emprego e sua carreira', nivel: 9,
    quando: 'afeta vagas, salário, demissão, contratação ou a forma de trabalhar',
    titulo: 'o efeito no trabalho de quem lê, com a função nomeada',
    abertura: 'quem é afetado no trabalho e o que muda na rotina ou no salário',
    capa: 'profissional brasileiro no ambiente de trabalho com expressão pensativa, ferramenta de IA na tela',
  },
  {
    id: 'seus-dados', nome: 'O que fazem com seus dados', nivel: 9,
    quando: 'envolve privacidade, uso de dados para treino de IA, vazamento ou configuração para desligar',
    titulo: 'o que a empresa faz com os dados e como o leitor se protege',
    abertura: 'o dado do leitor que está em jogo e o caminho para desligar ou conferir',
    capa: 'close de mãos no celular com tela de configurações de privacidade, luz suave, sensação de controle',
  },
  {
    id: 'passo-a-passo', nome: 'Como fazer em poucos minutos', nivel: 9,
    quando: 'há um procedimento verificável que o leitor pode executar hoje',
    titulo: 'o resultado e o tempo ou o esforço (ex.: "Como fazer o Copilot montar sua planilha de gastos em 5 minutos")',
    abertura: 'o resultado que a pessoa vai ter e o que precisa antes de começar',
    capa: 'pessoa concentrada seguindo um tutorial no computador, tela com resultado visível',
  },
  {
    id: 'detalhe-escondido', nome: 'O detalhe que ninguém contou', nivel: 8.5,
    quando: 'o documento, os termos ou o anúncio têm um detalhe relevante pouco divulgado',
    titulo: 'o detalhe concreto que pesa para o leitor, sem "você não vai acreditar"',
    abertura: 'o detalhe escondido e onde ele está escrito',
    capa: 'lupa ou mão destacando trecho de documento ou de tela, foco seletivo',
  },
  {
    id: 'erro-comum', nome: 'O erro que quase todo mundo comete', nivel: 8.5,
    quando: 'há uma prática comum que dá resultado ruim e uma forma melhor documentada',
    titulo: 'o erro e a consequência (ex.: "Colar dado de cliente no ChatGPT pode virar problema na LGPD")',
    abertura: 'o erro como ele acontece no dia a dia e o custo dele',
    capa: 'pessoa percebendo um erro na tela, mão na testa, ambiente de escritório',
  },
  {
    id: 'chegou-ao-brasil', nome: 'Chegou ao Brasil', nivel: 8,
    quando: 'lançamento, liberação ou preço oficial no Brasil',
    titulo: 'o que chegou, para quem e quanto custa aqui',
    abertura: 'quem já pode usar no Brasil, como ativar e o preço em reais',
    capa: 'brasileiro abrindo o recurso novo no celular em cenário reconhecível do Brasil',
  },
  {
    id: 'numero-que-muda', nome: 'O número que muda a conversa', nivel: 8,
    quando: 'um único dado forte e confiável muda a percepção do leitor sobre um tema',
    titulo: 'um número só, com o que ele significa para o leitor',
    abertura: 'o número, de onde vem e por que ele importa para quem lê',
    capa: 'cena humana que dá escala ao número (multidão, fila, tela cheia), sem gráfico genérico',
  },
  {
    id: 'historia-real', nome: 'Uma história real como porta de entrada', nivel: 7.5,
    quando: 'a fonte traz um caso real de pessoa, empresa ou cidade identificada',
    titulo: 'o personagem e o que aconteceu com ele',
    abertura: 'a cena vivida pelo personagem, depois o fato geral',
    capa: 'retrato realista do tipo de pessoa do caso no ambiente dela, emoção visível',
  },
  {
    id: 'prazo', nome: 'Prazo e data que importam', nivel: 7.5,
    quando: 'há data limite, início de cobrança, fim de recurso ou prazo legal',
    titulo: 'a data e o que acontece nela',
    abertura: 'o que muda na data e o que o leitor precisa fazer antes',
    capa: 'calendário ou relógio junto de pessoa com celular, sensação de urgência sem exagero',
  },
  {
    id: 'explicador', nome: 'O que é e por que todo mundo fala disso', nivel: 7,
    quando: 'tema em alta que o leitor comum ainda não entende',
    titulo: 'o termo e a utilidade para o leitor, sem "entenda"',
    abertura: 'a definição em uma frase simples e onde a pessoa já encontra isso',
    capa: 'cena cotidiana onde o conceito aparece, pessoa curiosa',
  },
  {
    id: 'disputa-big-tech', nome: 'Disputa entre gigantes', nivel: 6.5,
    quando: 'briga entre empresas de IA com consequência direta para o usuário',
    titulo: 'a consequência da disputa para o usuário, não a disputa em si',
    abertura: 'o que muda para quem usa os produtos por causa da disputa',
    capa: 'dois aparelhos ou duas telas em confronto visual, pessoa no meio escolhendo',
  },
  {
    id: 'teste-documentado', nome: 'Na prática', nivel: 8.5,
    quando: 'a fonte documenta método, condições e resultado de um teste',
    titulo: 'atribua o teste à fonte, nunca diga que testamos',
    abertura: 'resultado observado, autoria e limite do teste',
    capa: 'aparelho em uso no ambiente do teste',
  },
  {
    id: 'antes-depois', nome: 'Antes e depois', nivel: 8,
    quando: 'há registros comparáveis nos dois momentos',
    titulo: 'a diferença concreta entre as versões',
    abertura: 'o que o usuário fazia antes e o que faz hoje',
    capa: 'duas versões do mesmo aparelho',
  },
  {
    id: 'duvidas-frequentes', nome: 'Perguntas frequentes', nivel: 7,
    quando: 'as fontes registram dúvidas recorrentes de usuários',
    titulo: 'a pergunta mais útil, sem alegar unanimidade',
    abertura: 'resposta direta e condição que muda a resposta',
    capa: 'pessoa consultando a tela do celular',
  },
  {
    id: 'mito-verdade', nome: 'Mito ou verdade', nivel: 8,
    quando: 'há uma alegação em circulação e evidência capaz de verificá-la',
    titulo: 'a resposta verificada sem amplificar o boato',
    abertura: 'a conclusão e o dado que a sustenta',
    capa: 'detalhe verificável do produto em questão',
  },
  {
    id: 'cinco-coisas', nome: 'Cinco coisas', nivel: 7,
    quando: 'existem exatamente cinco pontos distintos e relevantes documentados',
    titulo: 'o benefício de conhecer os cinco pontos',
    abertura: 'o ponto que mais afeta o leitor',
    capa: 'o item mais importante em primeiro plano',
  },
  {
    id: 'ganha-perde', nome: 'Quem ganha e quem perde', nivel: 8,
    quando: 'há efeitos opostos comprovados para grupos diferentes',
    titulo: 'nomeie os grupos afetados',
    abertura: 'a consequência para cada grupo, sem especular',
    capa: 'duas pessoas em situações de uso distintas',
  },
  {
    id: 'alternativa-brasileira', nome: 'Alternativa brasileira', nivel: 8.5,
    quando: 'há produto brasileiro verificável que resolve a mesma tarefa',
    titulo: 'a tarefa e o nome da opção nacional',
    abertura: 'o que ela substitui e onde a comparação termina',
    capa: 'pessoa usando o produto em contexto brasileiro',
  },
  {
    id: 'primeiro-contato', nome: 'Primeiro contato', nivel: 7.5,
    quando: 'a documentação mostra o caminho exato na interface',
    titulo: 'onde começar e qual tarefa será concluída',
    abertura: 'o primeiro clique, plataforma e requisitos',
    capa: 'mão prestes a tocar na tela do aparelho',
  },
];

const BY_ID = new Map([...ANGULOS].sort((a, b) => b.nivel - a.nivel).map((a) => [a.id, a]));
export const findAngulo = (id: unknown) => (typeof id === 'string' ? BY_ID.get(id) : undefined);

/** Lista para o prompt da descoberta, do mais forte para o mais fraco. */
export function anglesForDiscovery(recent: string[] = []): string {
  const used = recent.length ? `\nÂngulos usados nas últimas pautas (evite repetir os mesmos): ${recent.join(', ')}.` : '';
  return `REPERTÓRIO DE ÂNGULOS (nota de força para parar o clique; use o id em "angulo_tipo"):
${ANGULOS.map((a) => `- ${a.id} (nota ${a.nivel}): ${a.nome}. Só quando ${a.quando}.`).join('\n')}
Para cada sugestão, escolha o ângulo de MAIOR nota que os fatos sustentam honestamente. Nunca force um ângulo que o fato não tem. Varie os ângulos entre as sugestões.${used}`;
}

/** Instrução de escrita para o ângulo escolhido: título, primeira frase e capa. */
export function angleInstruction(id: unknown): string {
  const a = findAngulo(id);
  if (!a) return '';
  return `ÂNGULO DESTA MATÉRIA: ${a.nome} (nota ${a.nivel}). Só use quando ${a.quando}. Título: ${a.titulo}. Primeira frase: ${a.abertura}. Capa (imagem_alt): ${a.capa}. Se os fatos não sustentarem este ângulo, use o fato mais forte sem exagerar.`;
}

/** Nota para escolher entre sugestões: força do ângulo menos repetição recente. */
export function angleScore(id: unknown, recent: string[]): number {
  const a = findAngulo(id);
  const base = a?.nivel ?? 6;
  const uses = recent.filter((r) => r === id).length;
  return base - 1.5 * uses;
}
