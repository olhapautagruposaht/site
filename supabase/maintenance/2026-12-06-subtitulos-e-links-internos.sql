-- OlhaPauta | 06/12/2026
-- Subtítulos (meta description) reduzidos para no máximo 155 caracteres.
-- As duas pautas do golpe da voz clonada são tratadas em 2026-12-06-unificar-golpe-voz-clonada.sql.
-- Idempotente: pode rodar mais de uma vez. Execute no SQL Editor do projeto travyowpjigplzflvtxb.

begin;

update public.pautas set subtitulo = $sub$Cadastro passo a passo, limites reais do plano grátis e a primeira tarefa certa em ChatGPT, Claude, Otter.ai, AI Studio e Perplexity, sem cartão.$sub$ where id = 'e5e0da59-3cdf-48a8-8f4c-45a4bb47a6c6';
update public.pautas set subtitulo = $sub$Gemini Spark, Gemini Omni e agentes que rodam 24 horas mudam o que aparece na Busca, no Android e no YouTube, e o jeito de pesquisar e comprar.$sub$ where id = '3e5488af-65a9-4a88-8da1-8d25bbf5c31e';
update public.pautas set subtitulo = $sub$O Images 2.6 transforma prompts em GIFs, guarda referências visuais e libera o Dots para empresas. Veja o que já está disponível e o que fica fora do Plus.$sub$ where id = '3aaf39e8-4929-44a1-81e9-b10a190703ab';
update public.pautas set subtitulo = $sub$Levantamento do Sebrae mostra que metade dos empreendedores já usa IA generativa. Veja ferramentas grátis, passo a passo e comparativo por tarefa.$sub$ where id = '0d45391b-3378-4780-bd81-7ac6c22ec5b2';
update public.pautas set subtitulo = $sub$O que cada plano grátis entrega em código, conteúdo, slides e automação, e o ponto em que o limite trava e obriga você a pagar ou mudar de rota.$sub$ where id = 'b7fb309e-f2cf-41fb-90e6-5a59d238b9dc';
update public.pautas set subtitulo = $sub$A Apple abriu espaço para trocar o assistente padrão do iPhone e a Siri passa a rodar sobre o Gemini. Veja o impacto na rotina, na privacidade e no bolso.$sub$ where id = 'e4081d60-19d8-493a-bca3-159d4d43c137';
update public.pautas set subtitulo = $sub$A One UI 9.5 analisa o áudio da ligação no próprio celular e alerta quando a voz parece clonada por IA ou é de golpista conhecido. Nada sai do aparelho.$sub$ where id = 'be0cfe05-1f7f-40cc-ae84-6ee8a54e7213';

commit;
