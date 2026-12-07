# 0030: Feed e rotinas do sistema

- **Status:** aceita; implementada (plugin `feed`, `reply: 'feed'`, rotinas do sistema), nada verificado em aparelho
- **Data:** 2026-12-06
- **Relacionadas:** emenda a [0019](0019-motor-de-eventos.md) (o Bom dia vira rotina do sistema; turnos pró-ativos ganham fontes públicas), [0005](0005-rotinas.md) (nova resposta do `ask_agent`), [0003](0003-arquitetura-de-plugins.md) (`Tool.web`), [0029](0029-rotinas-prontas-pelo-chat.md) (o Feed também abre o chat com um pedido); emendada pela [0031](0031-pesquisa-na-web.md) (`Tool.web` com a chave de um serviço)

## Contexto

A pessoa queria algo como o resumo do dia da Samsung, mas genérico: às 8h um resumo com clima, agenda e notícias, e monitores sob demanda (ações, notícias de um assunto, artigos do Medium). A primeira ideia, uma página única que todos os agentes editam, virou um **feed**: cada agente escreve posts, como artigos curtos. A porta de entrada são as **rotinas**: uma rotina dispara um agente, e o agente publica. Rejeitados no caminho: stories por autor, indicar "de onde veio" o post, uma tela "Quem escreve" separada e banners coloridos. O desenho aceito está no Figma, página 05 · Plugins, seção 5i.

O Bom dia da ADR 0019 era um Momento solto na conversa Edji. A pessoa pediu **rotinas sistêmicas**: vêm com o app e só ligam e desligam.

## Alternativas

- **Uma página com chaves fixas que os agentes atualizam** (clima, agenda, ações): obriga a prever cada bloco e não serve para "artigos novos de agentes no Medium". Descartado.
- **Resposta do agente como texto na conversa Edji** (o que a 0019 fazia): não guarda nada com estrutura, não tem lista de não lidos e mistura resumo com conversa. Fica só como reserva quando o Feed está desligado.
- **Posts livres em markdown:** cada post sairia com uma cara; a lista precisa ser padronizada. Escolhido: um formato fixo para a lista e blocos tipados para o corpo.
- **Rotinas do sistema editáveis e apagáveis:** o agente poderia apagar uma por engano e ela nunca voltaria. Escolhido: só ligar e desligar.

## Decisão

### Plugin `feed`

- Tabela `feed_posts` no `edji.db` (migração 1): assunto, título, resumo, miniatura, destaque, até 3 números do topo (`facts`), blocos, fontes, `routine_run_id` **único** (uma execução publica no máximo um post, mesmo reprocessada), lido em, salvo e "útil" (1, -1 ou 0). Guarda os 300 mais novos e todo salvo.
- `post.ts` valida o que o modelo manda (`parsePostDraft`, nunca lança, motivo curto em português). Blocos: `text`, `heading`, `numbers`, `table`, `list`, `callout`, `quote`, `timeline`, `chart` (números como vêm; o app põe na escala) e `image`. Bloco errado é erro; miniatura ou fonte errada cai fora e o post sai. Só links `https:`. Destaque só com miniatura de imagem.
- Tools: `feed.publish` (escreve; liga o post à execução pela origem da chamada), `feed.recent` (`readOnly`: títulos e "útil", para não repetir) e as fontes públicas, com a flag nova `web`:
  - `feed.weather`: Open-Meteo (geocodificação e previsão), sem chave.
  - `feed.news`: busca do Google Notícias por RSS, em português.
  - `feed.rss`: qualquer RSS ou Atom com `https:`, ou uma tag do Medium (`medium.com/feed/tag/<tag>`).
  - `feed.quote`: API de gráfico do Yahoo Finance (B3 com `.SA`, dólar, euro, Ibovespa), com atraso.
  Os parsers são puros (`sources.ts`) e recebem o `fetch` injetado; fonte fora do ar responde "Não consegui ler essa fonte agora", nunca lança.
- **Desligado por padrão**: ligar o Feed é o opt-in das fontes públicas.

### `Tool.web`

Tool que lê uma página pública mandando só a consulta (uma cidade, uma busca, um código de ativo): sem conta, sem chave, sem dado da pessoa. Não pode ser `readOnly` (que continua "só no aparelho") nem `routineAction` (o `validatePlugins` confere). `proactiveTool` passa a aceitar `readOnly` **ou** `web`.

### `ask_agent` com `reply: 'feed'`

- Aceito no schema TS, no `RoutineJson.kt` e no tool `routines.create`; `describeAction` diz "pedir ao agente um post no Feed".
- Ferramentas (`routineToolFilter`): numa rotina do sistema, as de um turno pró-ativo mais `feed.publish`; numa rotina da pessoa, as ações de rotina, as fontes `web`, `feed.recent` e `feed.publish`, **nunca** memória, agenda, contexto ou tela: o pedido pode trazer texto de notificação, que não pode mandar uma memória para uma busca na internet.
- As instruções ganham `FEED_INSTRUCTIONS`: publicar exatamente um post, ver antes o `feed.recent`, título com a novidade, só o que as ferramentas trouxeram, com as fontes.
- Depois do turno, o runtime procura o post da execução (`postByRun`): a notificação mostra o título e abre `edji://feed/<id>`. Sem post (ou com o Feed desligado, quando o `feed.publish` nem é oferecido), a resposta vai para a conversa Edji, como `conversation`.

### Rotinas do sistema

- `SYSTEM_ROUTINES` em `plugins/routines/moments.ts`, com `createdBy: 'edji'`: **Resumo da manhã** (8h, todo dia: clima, agenda, três notícias pelos interesses da memória) e **Fim do dia** (21h: o dia, os gastos, o primeiro compromisso e o clima de amanhã), ambas com `reply: 'feed'`. Horário escolhido, então o silêncio das 22h às 8h não segura; o limite de 5 por dia segura.
- `ensureSystemRoutines` cria as que faltam (pelo nome) e apaga o antigo "Bom dia". Roda ao ligar "O Edji pode falar sozinho" e a cada início do app com o plugin Rotinas ligado e esse opt-in ligado, então uma versão nova traz as rotinas novas. Uma desligada continua desligada.
- `routines.update` e `routines.delete` recusam rotina do sistema ("dá só para ligar ou desligar"); `routines.set_enabled` funciona. O detalhe da rotina mostra "Rotina do sistema" e um interruptor "Ligada".

### Telas (Figma 5i)

- **Feed:** filtros Todos / Não lidos (com a contagem) / Salvos; o destaque do dia no topo (imagem larga de 200 com o primeiro número numa pílula); o resto agrupado por dia (Hoje, Ontem, "qui, 03/12"); cada linha com o assunto e a hora (ponto de não lido, vermelho quando o post traz má notícia), título, duas linhas e a miniatura de 76 (a imagem da fonte, um número grande ou barras com o número). Embaixo, o campo "Pedir um post, ou descreva…", que abre o chat com o pedido (`askEdji`).
- **Post:** dia, assunto e hora; título; resumo; a faixa de números; os blocos; as fontes; no fim, o cartão "Esse post foi útil?" (Foi útil / Não muito; respondido, vira uma linha com Desfazer); e a barra fixa com "Salvar" (marcador; "Salvo" quando está) e "Perguntar" (abre o chat com o texto do post). Abrir marca como lido.
- **Emenda (Figma 05, seção 5l):** a barra antiga (Ouvir · N min, livro, seta para cima, seta para baixo, Perguntar) não dizia o que fazia e quebrava "Perguntar" em duas linhas. O "Ouvir" saiu; salvar ganhou nome; o voto foi para o fim do post e ganhou uso: uma execução com `reply: 'feed'` recebe, depois das `FEED_INSTRUCTIONS`, os posts votados nos últimos 30 dias (`votesSince` e `tasteText`, até 8 por lado), com a ordem de trazer mais do assunto, ângulo e tamanho dos úteis e menos dos outros. Antes o voto só aparecia no `feed.recent`, que serve para não repetir.
- `ui/` ganhou `Picture` (imagem da internet com o canto do Edji e fundo quieto se falhar) e `Bars` (barras verticais de `View`).
- O link `edji://feed/<id>` vira o tipo `post`: a `Shell` deixa o id em `openTarget('feed', id)` (`core/events`) e vai ao Feed, que pega com `takeTarget`.

## Consequências

- Rede nova, só com o Feed ligado: `geocoding-api.open-meteo.com`, `api.open-meteo.com`, `news.google.com`, `query1.finance.yahoo.com`, `medium.com` e os feeds que a pessoa ou o agente indicar. Vai só a consulta e o IP do aparelho; as imagens dos posts são carregadas das fontes ao abrir o Feed.
- Os turnos do Feed vão ao provedor do modelo como os da ADR 0019 (pró-ativos) ou da 0005 (rotinas da pessoa, com o opt-in delas), mais o que as fontes devolveram. Posts ficam só no aparelho.
- A Yahoo e o Google Notícias não têm contrato público estável: se mudarem, o tool responde que não conseguiu ler e o post sai sem aquele dado. O formato foi escrito pela documentação e por exemplos, **sem conferir as respostas reais** (a rede do ambiente de desenvolvimento bloqueia esses domínios).
- Fora: overlay automático na tela de bloqueio (só a notificação, que já abre o post), autores e stories, e editar ou apagar post pela tela.
