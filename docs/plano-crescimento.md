# Plano de crescimento do OlhaPauta

Escrito em 18/12/2026. Para executar numa próxima sessão, peça: "execute o plano de vídeos do docs/plano-crescimento.md".

## Diagnóstico (18/12/2026)

- O site está tecnicamente certo: 72 de 95 páginas indexadas, NewsArticle, news-sitemap, AdSense e ads.txt corretos.
- Falta público: 89 impressões e 0 cliques no Google em 28 dias. O domínio tem 2 anos, mas a autoridade era de outro assunto.
- Anúncio pago para levar gente às matérias dá prejuízo com AdSense (custa de 10 a 30 vezes o que rende). Só faz sentido com verba pequena para ganhar seguidor em canal próprio.
- Restrição: custo zero de infraestrutura. O servidor Linux (CasaOS) fica sempre ligado e pode rodar tarefas pesadas.

## 1. Vídeo narrado automático no Instagram, Facebook e X (maior alavanca)

Objetivo: cada pauta boa que sai no site vira um vídeo vertical de 30 a 45 segundos, narrado em português, com storytelling e gancho forte nos 2 primeiros segundos, postado sozinho no Instagram (Reels), no Facebook (Reels da Página) e, se o limite grátis permitir, no X.

Fluxo, todo neste servidor, por cron (ex.: 3 vezes ao dia):

1. **Escolher a pauta**: as publicadas nas últimas horas com melhor nota (guia, golpe e consequência prática primeiro). Pular pauta que já virou vídeo (guardar o slug numa tabela `social_videos` no Supabase).
2. **Roteiro**: a IA já configurada no admin (admin_settings) escreve 5 ou 6 frases curtas: gancho nos 2 primeiros segundos, o fato, o que muda para a pessoa, e "matéria completa no link da bio". Só fatos da pauta.
3. **Narração grátis**: Piper TTS (open source, roda na CPU, voz pt_BR como "faber"). Instalar uma vez no servidor; gera o áudio em segundos.
4. **Vídeo**: ffmpeg em 1080x1920 com a capa da pauta (recorte vertical e zoom lento), legenda grande palavra a palavra (ASS) sincronizada com a narração, marca OlhaPauta e trilha de fundo baixa (biblioteca livre de direitos).
5. **Hospedagem temporária**: subir o MP4 no Storage do Supabase (bucket público) só até o Instagram baixar, e apagar depois (o plano grátis tem 1 GB).
6. **Publicar** (Instagram e Facebook usam o mesmo app e o mesmo token da Meta; X à parte):
   - Instagram: Graph API (grátis). `POST /{ig-user-id}/media` com `media_type=REELS`, `video_url`, `caption` (título, 3 linhas e hashtags) e depois `/{ig-user-id}/media_publish` quando o status ficar `FINISHED`.
   - Facebook: Reels da Página pela Graph API (`/{page-id}/video_reels`, upload em 3 etapas: start, upload, finish), com a mesma legenda.
   - X: API oficial no plano grátis permite postar (só escrita, com limite mensal baixo; conferir o limite atual antes). Subir o vídeo pelo upload de mídia e postar com o link da pauta. Sem raspagem.
   - Depois: YouTube Shorts (API grátis) e TikTok (API com aprovação).
7. **Roteiro com storytelling**: gancho (cena ou consequência que surpreende) → o fato → o que muda para você → convite para a matéria. Mesmas regras de voz humana do site (docs: src/lib/ai-generator.ts, bloco VOZ HUMANA E RETENÇÃO).

Pré-requisitos do dono:
- Conta do Instagram do OlhaPauta como Profissional (Criador ou Empresa), ligada a uma Página do Facebook.
- App na Meta for Developers com `instagram_content_publish`, e um token de longa duração. O projeto mini-saas-financeiro já publica no Instagram com a Graph API (scripts/publicar-agendado.mjs): dá para seguir o mesmo modelo, com credenciais próprias do OlhaPauta.
- Link da bio apontando para uma página de "últimas pautas" com UTM (utm_source=instagram).

## 2. Grupos de Facebook, WhatsApp e comunidades

Funciona, mas só feito por pessoa e com valor:
- A Meta desligou a API de postagem em grupos em 2024; automatizar é contra os termos e derruba a conta.
- Quase todo grupo bom proíbe link solto. O que funciona: post com o conteúdo resumido no próprio grupo (3 a 5 linhas úteis) e o link no comentário, sem repetir o mesmo texto em vários grupos.
- Grupos de IA, ChatGPT, marketing digital e pequenos negócios rendem mais. 10 a 15 minutos por dia, com as 2 melhores pautas.
- Canal do WhatsApp do OlhaPauta: grátis, postagem manual, 2 minutos por dia.
- Ideia para facilitar: um botão no /admin que gera o texto pronto para grupo e para o Canal do WhatsApp de cada pauta (copiar e colar).

## 3. Já feito ou em andamento

- Títulos curtos, sem pauta repetida, mais fontes no radar, 12 pautas por dia (18/12).
- Alerta no navegador (Web Push) e Core Web Vitals no GA4: no ar desde 18/12.
- Voz humana e gancho forte no gerador (skill blader/humanizer adaptada) e reescrita das pautas antigas pelo Codex (18/12).

## 4. Depois

- Guias guiados pelas buscas reais do Search Console (search_queries).
- Verba pequena (R$ 5 a R$ 10 por dia) para seguidores do Instagram ou do Canal do WhatsApp, se o dono decidir pagar.
- Nunca comprar tráfego barato para o site: risco de banimento do AdSense por tráfego inválido.
