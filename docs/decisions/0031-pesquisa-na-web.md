# 0031: Pesquisa na web (deep search)

- **Status:** aceita; fase 1 implementada (plugin `research` no chat), nada verificado em aparelho nem com a Exa de verdade
- **Data:** 2026-12-07
- **Relacionadas:** emenda a [0030](0030-feed-e-rotinas-do-sistema.md) (`Tool.web` com chave de serviço), [0008](0008-metricas-de-uso.md) (origem `research`), [0006](0006-chat-com-historico.md) (modelo leve), [0003](0003-arquitetura-de-plugins.md)

## Contexto

Os posts do Feed (ADR 0030) ficaram bons de ver e fracos de conteúdo: o texto lista fontes em vez de explicar. As causas estão no código da v0.7.0:

- `feed.news` lê o RSS do Google Notícias, que só traz a manchete (o `parseFeed` descarta a descrição que repete o título) e um link de redirecionamento. O modelo nunca recebe o texto da matéria.
- Nenhum tool lê uma página.
- A execução de rotina tem `MAX_STEPS = 10` e roda no `EdjiCommandTaskService` (Headless JS), que o Android para em 60 s.

A pessoa quer um sistema de pesquisa que leia várias fontes, sintetize, explique bem temas complicados e desenhe diagramas quando fizer sentido. A proposta com a comparação de fornecedores e custos foi discutida antes desta ADR, e a pessoa escolheu "plugin `research` + pipeline próprio".

## Alternativas

- **Tudo dentro do `feed`:** o chat não ganharia pesquisa, e trocar de fornecedor mexeria no Feed. Descartado: pesquisa é uma capacidade que chat, rotinas e Feed usam.
- **Loop no agente com tools soltos** (buscar, ler, buscar de novo): cada página entraria no contexto do modelo de conversa, que é o mais caro, e gastaria passos que a rotina não tem. Descartado.
- **Pesquisa hospedada assíncrona** (Exa Agent, Parallel Task): resolve o tempo, mas custa de US$ 0,025 a 0,10 por execução, demora de 1 a 5 min, dá pouco controle de idioma e formato e ainda precisa ser reescrita. Descartado por ora.
- **Server tools do OpenRouter** (`openrouter:web_search` e `web_fetch`): só funcionam com modelo do OpenRouter, nunca com o provedor ChatGPT (ADR 0022), e o loop fica no agente. Descartado.
- **Fornecedor:** Exa (busca e conteúdo na mesma API, filtro de data e categoria `news`, US$ 10 grátis que renovam todo mês), Parallel (mais barato por post, sem crédito mensal claro), Tavily (1.000 créditos por mês, ~80 posts) e Brave (sem leitura de página). Escolhida a Exa, atrás de uma interface.

## Decisão

### Plugin `research` ("Pesquisa")

Grupo Agente, **desligado por padrão**. Ligar o plugin e colocar a chave da Exa na tela dele são o opt-in. A chave fica só no `expo-secure-store` (`research.exa_key`, `keys.ts`) e a tela nunca a mostra de volta: só "chave guardada" e "Remover chave".

- `types.ts`: `SearchProvider` (`search` e `read`, nunca lançam), `Hit`, `Page` e o `Dossier`.
- `exa.ts`: `POST /search` com `type: 'auto'`, `category: 'news'` opcional, `startPublishedDate` e os trechos (`contents.highlights`, guiados pela pergunta, 1.200 caracteres) na mesma chamada; `POST /contents` com `text.maxCharacters`. Só links `https:`. Erros HTTP viram frases curtas (chave recusada, sem crédito, limite), nunca a chave.
- `pipeline.ts`: `deepSearch`, em código, dentro de um só tool:
  1. **Plano** (modelo leve): de 2 a 6 consultas, cada uma um ângulo, no idioma das melhores fontes, e até 5 perguntas que a explicação precisa responder.
  2. **Busca**: todas as consultas ao mesmo tempo.
  3. **Escolha**: rodízio entre as consultas, sem repetir URL (canônica, sem `utm_*`) e no máximo 2 páginas por site.
  4. **Leitura**: as escolhidas pelo `/contents`, até 6.000 caracteres cada.
  5. **Notas** (modelo leve, 4 de cada vez): até 8 afirmações curtas por página, com números e datas; "NADA" tira a página.
  6. **Lacunas** (só `deep`): o modelo leve compara notas e perguntas e pede até 2 consultas; uma rodada a mais, com 4 páginas.
  7. **Dossiê**: fontes numeradas `[S1]`... com título, site, data, link, imagem e as notas, no máximo 16.000 caracteres (corta as últimas fontes).
- Profundidades: `quick` (2 consultas, 3 páginas), `standard` (4 e 8, o padrão) e `deep` (6 e 12, mais a segunda rodada).
- **Sem modelo leve**, sem plano nem notas: a pergunta vira a consulta e os trechos da Exa viram as notas. Leitura que falha, modelo lento ou prazo no fim fazem o mesmo para as páginas que faltam. O que foi cortado vai em `shortcuts` e aparece no dossiê ("Atalhos: ..."), para o agente não fingir que leu.
- **Prazo por origem** (`budgetMs`): chat 150 s, voz 30 s e o resto (rotina, Edji falando sozinho) 40 s, por causa dos 60 s do Headless JS. Com menos de 60 s, `deep` roda como `standard`.
- O texto das páginas é dado de terceiros: as instruções do modelo leve e o dossiê dizem isso, e o modelo leve só devolve linhas curtas, então uma página não consegue mandar texto longo ao agente.

### Tools

Todos `web: true`, nenhum `readOnly` nem `routineAction`:

- `research.deep` (`question`, `depth`, `days`, `news`): o dossiê.
- `research.search` (`query`, `max` até 8, `days`, `news`): uma busca com site, data, link, imagem e o primeiro trecho.
- `research.read` (`url` https): o texto da página, até 8.000 caracteres.

Sem chave, os três respondem que falta a chave e dizem onde pôr, sem rede.

**Emenda à 0030:** `Tool.web` dizia "sem conta, sem chave". Passa a valer também com a chave de um serviço que a pessoa configurou, desde que vá só a consulta (e o link a ler), nunca dado dela (memória, agenda, conversa). Com isso, rotinas da pessoa e turnos pró-ativos já podem chamar os tools de pesquisa, dentro do prazo de 40 s.

### Skill `research.explain`

Quando usar cada tool e a profundidade, e como escrever a partir do dossiê: começar pela resposta, explicar o quê, por quê, como e o que vem depois, definir termos, citar `[S#]` no fim da frase e terminar com a lista "Fontes", dizer quando as fontes discordam ou quando algo faltou, números como nas notas. Na voz, três ou quatro frases sem números de fonte.

### Uso (emenda à 0008)

Origem nova `research` em `HookSource` e `UsageSource`: cada chamada do modelo leve da pesquisa vai para `usage_steps` com a conversa e sem a mensagem (como a memória), então não entra na linha de tokens da resposta. É origem de fundo (`BACKGROUND_SOURCES`) e aparece como "Pesquisa · modelo leve" no Uso e na folha "Esta conversa".

### Sem `ctx.model` no núcleo

A proposta previa `ctx.model` no `PluginContext`. Não foi preciso: como a memória (ADR 0012), o plugin lê as configurações e chama `runLight` pelas suas `deps` (`deps.ts`, injetáveis nos testes), e grava o uso no `ctx.db`. A síntese é do agente que chamou o tool, então o plugin nunca chama o modelo de conversa.

## Fases seguintes (propostas, não implementadas)

2. **Post melhor:** bloco `diagram` tipado no `feed` (`flow`, `cycle`, `tree`, `compare`, desenhado com `View`, sem WebView nem SVG), `cite` nos blocos de texto, `feed.publish` recusando texto sem fonte do dossiê, e `FEED_INSTRUCTIONS` e os pedidos das rotinas do sistema reescritos para explicar em vez de listar.
3. **Rotinas longas:** execuções com `reply: 'feed'` num foreground service `dataSync` (6 h por 24 h no Android 15+), com orçamento de 5 min e 16 passos por execução, e o Resumo da manhã com `quick` por tema mais um `standard` com "Entenda". Precisa conferir no S26 se o despertador exato libera o foreground service com o app fechado.

## Consequências

- Custo estimado (sem medição): um `standard` faz 4 buscas e lê 8 páginas, cerca de US$ 0,044 na Exa, mais ~21 mil tokens de entrada no modelo leve; um dia com 3 `standard` e 4 `quick` dá ~US$ 6,40 por mês na Exa, dentro dos US$ 10 grátis. O painel Uso mostra o real.
- Privacidade: com o plugin ligado e a chave, vão à Exa a pesquisa, as consultas do plano e os links a ler; ao modelo leve, o texto das páginas (já público) e a pergunta. Nada da pessoa além da pergunta.
- Não verificado: respostas reais da Exa (os testes usam respostas montadas a partir da documentação), tempos de uma pesquisa no celular e a qualidade das notas com o modelo leve escolhido.
