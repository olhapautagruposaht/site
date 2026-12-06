-- OlhaPauta | 06/12/2026 | Unificar as duas pautas do golpe da voz clonada
-- Mantém: /pauta/a-ligacao-de-madrugada-parecia-real-a-voz-era-clonada-e-o-pix-urgente
-- Arquiva (301 no código, src/data/redirects.ts): /pauta/a-voz-era-do-seu-filho-mas-o-pedido-de-dinheiro-nao-o-golpe-que-cresceu-400
-- Remove números sem fonte verificável (400%, 830%, "1 em cada 15", 3 e 15 segundos).
-- Usa o dado verificável: alta de 17% em estelionato por meio eletrônico (Anuário Brasileiro de Segurança Pública, via Agência Brasil).
-- Idempotente. Rode no SQL Editor do projeto travyowpjigplzflvtxb DEPOIS do deploy do código (para o 301 já existir).

begin;

-- 1) Pauta principal: subtítulo, TL;DR, FAQ e fontes
update public.pautas set
  subtitulo = $q$Poucos segundos de áudio público bastam para a IA imitar a voz de um parente. Veja como o golpe funciona, como confirmar e o que fazer se o Pix já saiu.$q$,
  tldr = $q$["Poucos segundos de áudio público, tirados de stories, vídeos e mensagens de voz, bastam para softwares de IA imitarem timbre, ritmo e emoção de uma pessoa.", "Os estelionatos por meio eletrônico subiram 17%, segundo o Anuário Brasileiro de Segurança Pública, e a Secretaria de Segurança do Rio já alerta para o golpe do roubo da voz.", "A defesa mais eficaz não é tecnológica: é uma palavra-chave combinada com a família e a regra de nunca transferir dinheiro durante uma ligação."]$q$::jsonb,
  faqs = $q$[{"pergunta": "Como saber se a voz na ligação foi clonada por inteligência artificial?", "resposta": "Não existe teste caseiro definitivo, porque a voz sintética pode soar idêntica à real. O caminho é observar o contexto: pedido urgente de dinheiro, pressão para não desligar, conta de terceiros e recusa em responder perguntas fora do roteiro. Desligar e retornar a ligação pelo número salvo na agenda continua sendo a verificação mais confiável."}, {"pergunta": "Quantos segundos de áudio um criminoso precisa para clonar uma voz?", "resposta": "Não há um número fixo. Ferramentas atuais conseguem imitações convincentes com poucos segundos de gravação limpa, e áudios mais longos e variados, com emoções e entonações diferentes, melhoram o resultado. Mensagens de voz em grupos, stories e vídeos públicos são as fontes mais usadas."}, {"pergunta": "O que fazer se eu já fiz o Pix para um golpista?", "resposta": "Avise o banco imediatamente pelo aplicativo oficial e peça a abertura do Mecanismo Especial de Devolução. Em seguida, registre boletim de ocorrência e guarde áudios, prints e dados da conta de destino. Quanto mais rápido o pedido, maior a chance de o valor ainda estar na conta de recebimento."}, {"pergunta": "O golpe da voz clonada é crime e onde registrar a ocorrência?", "resposta": "Sim. A conduta se enquadra em estelionato e, conforme o caso, pode envolver falsa identidade e associação criminosa. O registro deve ser feito em boletim de ocorrência, de preferência em delegacia especializada em crimes cibernéticos, com número de origem da chamada, áudios e comprovantes de transferência."}, {"pergunta": "Existe aplicativo que detecta voz clonada em tempo real?", "resposta": "Existem detectores experimentais e recursos de fabricantes, como o alerta que a Samsung testa na One UI 9.5, mas nenhum funciona como garantia em ligações ao vivo. Áudio comprimido e ruído ambiente atrapalham a análise. A verificação por outro canal continua sendo o método mais confiável."}, {"pergunta": "Devo apagar meus áudios e vídeos das redes sociais por causa do deepfake?", "resposta": "Não é necessário sumir das redes, mas vale reduzir exposição desnecessária e revisar a privacidade dos perfis. Evite publicar sequências longas de fala identificável em contas abertas e desconfie de ligações que pedem para você repetir frases ou confirmar dados em nome de centrais de atendimento. Se receber um áudio suspeito, não apague: ele pode servir de prova pericial."}]$q$::jsonb,
  source_urls = array(
    select distinct u from (
      select unnest(source_urls) as u
      union
      select unnest(array[
        'https://oglobo.globo.com/economia/tecnologia/noticia/2026/08/25/deepfake-caseiro-dispara-e-ira-nova-ameaca-de-golpes-e-fraudes-financeiras.ghtml',
        'https://www.estadao.com.br/tecmundo/inteligencia-artificial/412687-golpe-com-voz-clonada-por-ia-avanca-no-brasil-veja-como-se-proteger',
        'https://exame.com/tecnologia/examelab/golpes-com-ia-como-ajudar-parentes-e-amigos-a-nao-cairem-em-videos-falsos'
      ]::text[])
    ) s
  )
where id = 'e5295b91-4bab-4011-95a0-9fb09b000d38';

-- 2) Abertura: troca o 830% / "1 em cada 15" pelo dado do Anuário
update public.pautas
set conteudo = jsonb_set(conteudo, '{0,paragraphs,2}', to_jsonb($q$O volume explica por que o assunto saiu do campo do susto individual. Os casos de estelionato por meio eletrônico subiram 17%, segundo o Anuário Brasileiro de Segurança Pública citado pela [Agência Brasil](https://agenciabrasil.ebc.com.br/radioagencia-nacional/seguranca/audio/2025-10/golpe-do-roubo-da-voz-usa-itneligencia-artificial-para-enganar-vitimas). Estimativas específicas para a voz clonada variam muito entre empresas e peritos e ainda não têm base oficial, mas o padrão se repete: custo de entrada baixo para o criminoso, material de treinamento gratuito e pouco tempo para a vítima raciocinar.$q$::text))
where id = 'e5295b91-4bab-4011-95a0-9fb09b000d38' and position('830%' in (conteudo #>> '{0,paragraphs,2}')) > 0;

-- 3) Remove o "Leia também" que apontava para a pauta arquivada
update public.pautas
set conteudo = jsonb_set(conteudo, '{1,paragraphs}', (conteudo #> '{1,paragraphs}') - 3)
where id = 'e5295b91-4bab-4011-95a0-9fb09b000d38' and position('a-voz-era-do-seu-filho' in (conteudo #>> '{1,paragraphs,3}')) > 0;

-- 4) Teste por chamada de vídeo (vindo da pauta arquivada)
update public.pautas
set conteudo = jsonb_set(conteudo, '{2,subsections,0,paragraphs}', (conteudo #> '{2,subsections,0,paragraphs}') || to_jsonb($q$Outra checagem é pedir uma chamada de vídeo. Peça que a pessoa apareça, diga o seu nome e faça um movimento com a mão perto do rosto. Vídeo sintético em tempo real existe, mas é mais caro e mais instável que o áudio, e a farsa costuma desmontar nesse ponto.$q$::text))
where id = 'e5295b91-4bab-4011-95a0-9fb09b000d38' and position('chamada de vídeo' in (conteudo #>> '{2,subsections,0}')) = 0;

-- 5) Depois do Pix: MED com prazo de 80 dias e o golpe do falso suporte
update public.pautas
set conteudo = jsonb_set(conteudo, '{5,paragraphs,0}', to_jsonb($q$Se a transferência já foi feita, a corrida contra o tempo muda de lado. O Pix não tem estorno automático, mas o Mecanismo Especial de Devolução, criado pelo Banco Central, permite pedir a devolução em casos de fraude pelo aplicativo do próprio banco, em até 80 dias contados da transação. Acione o banco imediatamente pelo canal oficial do app, sem procurar telefone achado na internet. Se o dinheiro ainda estiver na conta de destino, a chance de recuperação é maior.$q$::text))
where id = 'e5295b91-4bab-4011-95a0-9fb09b000d38' and position('80 dias' in (conteudo #>> '{5}')) = 0;

update public.pautas
set conteudo = jsonb_insert(conteudo, '{5,paragraphs,2}', to_jsonb($q$Cuidado também com o segundo golpe, aplicado em cima do primeiro: o falso suporte que liga oferecendo recuperar o dinheiro mediante pagamento de uma taxa. Nenhum banco cobra para abrir um pedido de devolução.$q$::text))
where id = 'e5295b91-4bab-4011-95a0-9fb09b000d38' and position('falso suporte' in (conteudo #>> '{5}')) = 0;

-- 6) Links de outras pautas que apontavam para a arquivada (e citavam 400%)
update public.pautas
set conteudo = jsonb_set(conteudo, '{4,paragraphs,1}', to_jsonb(replace(conteudo #>> '{4,paragraphs,1}',
  $q$Vale lembrar o caso do [golpe que clonou a voz de familiares e cresceu 400%](/pauta/a-voz-era-do-seu-filho-mas-o-pedido-de-dinheiro-nao-o-golpe-que-cresceu-400)$q$,
  $q$Vale lembrar o [golpe que clona a voz de familiares para pedir Pix urgente](/pauta/a-ligacao-de-madrugada-parecia-real-a-voz-era-clonada-e-o-pix-urgente)$q$)))
where slug = '5-ferramentas-de-ia-gratis-em-2026-que-aceleram-seu-trabalho-hoje';

update public.pautas
set conteudo = jsonb_set(conteudo, '{2,paragraphs,2}', to_jsonb(replace(conteudo #>> '{2,paragraphs,2}',
  $q$O [golpe da voz clonada cresceu 400%](/pauta/a-voz-era-do-seu-filho-mas-o-pedido-de-dinheiro-nao-o-golpe-que-cresceu-400) em um intervalo curto, com abordagens cada vez mais sob medida.$q$,
  $q$O [golpe da voz clonada](/pauta/a-ligacao-de-madrugada-parecia-real-a-voz-era-clonada-e-o-pix-urgente) ganhou escala em pouco tempo, com abordagens cada vez mais sob medida.$q$)))
where slug = 'a-voz-no-whatsapp-pode-ser-falsa-o-aviso-que-a-samsung-quer-colocar-na-sua-tela';

update public.pautas
set conteudo = replace(conteudo::text,
  $q$[golpes com voz clonada que cresceram 400%](/pauta/a-voz-era-do-seu-filho-mas-o-pedido-de-dinheiro-nao-o-golpe-que-cresceu-400)$q$,
  $q$[golpes com voz clonada](/pauta/a-ligacao-de-madrugada-parecia-real-a-voz-era-clonada-e-o-pix-urgente)$q$)::jsonb
where slug = 'chatgpt-agora-faz-gif-e-leva-o-dots-para-empresas-o-que-muda-no-seu-trabalho';

-- 7) Arquiva a pauta duplicada (sai do site, sitemap, RSS e llms.txt; a URL antiga redireciona com 301)
update public.pautas set status = 'archived' where id = '14faebfb-311c-4570-82fb-973547d54a4e';

-- Conferência: deve retornar 0 linhas
select slug from public.pautas
where status = 'published'
  and (position('a-voz-era-do-seu-filho' in conteudo::text) > 0 or position('400%' in conteudo::text) > 0
       or position('830%' in conteudo::text) > 0 or position('830%' in coalesce(tldr::text, '')) > 0
       or position('830%' in coalesce(subtitulo, '')) > 0);

commit;
