# 0044: Rotinas em grafo

- **Status:** implementada; testes JS (interpretador, validação, ferramentas, fluxo da tela) e JVM (validador nativo) escritos; **o Kotlin não foi compilado nem testado em aparelho antes do PR** (a CI compila e roda os testes JVM) e **nada disto foi verificado num aparelho**
- **Data:** 2026-12-10
- **Relacionadas:** [0005](0005-rotinas.md) (rotinas, emenda: ganham um modelo de grafo), [0019](0019-motor-de-eventos.md) (motor e Porteiro), [0013](0013-conexoes-mcp.md) (MCP continua fora das rotinas), [0029](0029-central-de-rotinas.md) (tela), [0031](0031-tarefas-do-js.md) (fila e serviço de tarefas)

## Contexto

Uma rotina era uma cadeia: gatilho, até 5 etapas e até 5 ações, em ordem. Faltava decidir entre caminhos, repetir para cada item, esperar, perguntar à pessoa, chamar a web e guardar algo entre execuções, ao estilo do n8n. A pessoa pediu para evoluir o plugin sem trocar o que já funciona: as 9 rotinas existentes continuam rodando do mesmo jeito, e quem monta o fluxo continua sendo o agente.

## Decisão

### 1. Modelo (schema 3)
- Um grafo plano: `{ start, nodes[] }`. Cada nó é `{ id, kind, ...campos do tipo, next?, branches?, onError? }`. O gatilho continua em `routine.trigger`.
- Os tipos de etapa e de ação são nós com o mesmo JSON de antes (`match`, `extract`, `number`, `when`, `after`, `open_app`, `open_url`, `notify`, `speak`, `sound_mode`, `ask_agent`, `run_tool`); `ask_agent` ganha `reply: "return"` (a resposta vira `<id>.output.text`) e `run_tool` expõe `<id>.output.text`.
- Nós novos, só do JS: `condition` (linhas campo/operador/valor, E ou OU, saídas `true`/`false`; operadores por tipo: texto, número, sim/não, data), `switch`, `foreach` (até 50 itens, saída `each`), `limit`, `split`, `json`, `format`, `set_var`, `get_var`, `wait` (segundos ou horário), `ask_user` (notificação com 2 a 4 botões e prazo), `http`, `classify` (modelo leve), `once` e `stop`.
- Referências `<id>.output.<nome>` só de nós que **sempre** rodam antes (dominadores); o validador recusa o resto. Sem ciclos, sem nó solto, o corpo de um laço não divide nós com o que vem depois. Limites: 30 nós, 200 execuções de nó por disparo, 50 itens por laço.

### 2. Leitura e armazenamento
- Uma cadeia pura continua guardada como v2 (`steps` + `actions`) e roda **nativa**, sem JS. `graphOf(routine)` a lê como grafo em cadeia (para a tela e as ferramentas); `asChain(graph)` faz o caminho contrário, então um grafo que é só uma cadeia volta a ser v2.
- Um grafo de verdade vai na coluna `graph_json` (banco nativo v5). `steps` e `actions` guardam os nós nativos em ordem de execução, só para permissões, geofences e descrições; o que roda é o grafo. A leitura migra tudo sem tocar nas linhas antigas.

### 3. Execução
- O motor nativo, ao disparar uma rotina com grafo, enfileira `kind='graph'` (serviço de tarefas longas, 0031). O JS (`core/graphRuns.ts`, dentro de `processPendingRoutineRuns`) interpreta o grafo (`plugins/routines/graph/run.ts`, puro e testado) e chama o nativo de volta para os nós nativos: `runGraphStep` (o RE2J ainda roda toda regex e as condições `when`/`after` leem o estado vivo) e `runNativeAction`.
- **Esperar e perguntar** suspendem a execução: o estado (nó atual, valores, pilha de laços) vai no payload da fila e `next_attempt_at` marca quando volta (`suspendRoutineRun`). `ask_user` mostra a pergunta numa notificação com um botão por opção; o toque chega ao `RoutineInternalReceiver`, que guarda a resposta (`RoutineStore.answer`) e acorda a fila. Sem resposta no prazo, a rotina termina em silêncio. A fila vive 3 dias para grafos.
- Falha de um nó: vai para `onError` se houver; senão a rotina falha e entra na fila de falhas como antes. Sem rede ou cota, o agente pede nova tentativa (a execução volta ao mesmo nó em 2 min).
- Variáveis (`set_var`/`get_var`), chaves do `once` e o caminho de cada execução (nó a nó, sem texto de notificação) ficam em tabelas do plugin no `edji.db` (`routines_vars`, `routines_seen`, `routines_graph_runs`; 30 execuções por rotina, 30 dias).

### 4. Segurança
- `http`, `classify` e `ask_agent` mandam texto para fora do aparelho, então dependem do mesmo opt-in de "Rotinas podem enviar texto ao agente" (`usesNetwork` os conta; sem o opt-in o nó falha ou, no `classify`, cai na saída `default`). `http` é só HTTPS, GET ou POST, nunca segue redirecionamento e recusa host local, de rede privada, link-local e IPv6 literal (nos dois validadores e de novo na execução).
- **MCP continua fora das rotinas (0013)**. Um grafo só chama tools `routineAction`, nunca `routines.*`; o agente de um nó `ask_agent` recebe só essas tools. Texto de notificação nunca vai ao rastro nem ao registro.
- Os dois validadores (TS e Kotlin) recusam o que o outro recusaria; o nativo é a fonte da verdade.

Nós de dados novos em `0.10.1` (só JS, validados nos dois lados): `count` (itens → número), `join` (itens → texto), `replace` (trocar trecho) e `math` (add, sub, mul, div). Ficam para depois: `filter`, `sort`, data/hora, aleatório e contador.

### 5. Agente e telas
- `routines.create`/`update`/`test` aceitam `graph`. `routines.test` valida no nativo e **percorre todos os caminhos** em teste a seco (condição indecidível, resposta de rede e do modelo viram caminhos separados; nada é executado). Skill nova `routines.build_graph`.
- Telas (Figma 5m, `0.10.1`): **toda rotina abre como grafo**: as de cadeia (as 9 que já existem) são lidas como grafo só para desenhar (`graphOf`) e continuam nativas; salvar um nó de uma cadeia que continua cadeia (`asChain`) devolve passos e ações, senão grava `graph`. **Lista** (a de sempre), **Rotina** (cabeçalho, Grafo/Execuções, ▶ testa a seco e acende o caminho), **Grafo** (nós coloridos por família, fios com seta, saídas da condição lado a lado), **Ajustes do nó** (folha), **Condição** (tela própria: linhas, E/OU, saídas) e **Execuções** (falha com Reprocessar e o caminho de cada execução). No chat, `routines.create`/`update` devolvem o cartão `routines.Proposal` com "Ver grafo" e "Testar" (`edji://routines/<id>` e `/test`). O nó tem `title` opcional (até 40 letras) que a tela mostra.

## Adiado ou inviável no Android (documentado, sem bloquear o resto)
Decisão minha ao implementar, a rever com a pessoa:
- **Gatilhos**: webhook de entrada (não há servidor; o app é local), SMS recebido e ligação recebida (permissões restritas na Play), app em primeiro plano (exige acessibilidade), nível de bateria (broadcast só em transições, dá para depois), NFC/QR e área de transferência.
- **Ações**: enviar SMS ou ligar (restrições da Play), ligar/desligar Wi-Fi, Bluetooth ou modo avião (o Android 10+ bloqueia apps), brilho, volume, vibrar, lanterna e tecla de mídia (viáveis, ainda não feitos), nó de código livre (superfície de ataque grande), e-mail (precisa de conector; o `http` e as tools de plugins cobrem), nó MCP (0013).
- **Estrutura**: paralelismo, juntar caminhos com espera de todos, subrotinas e "esperar até uma data".
- **Tela**: arrastar para ligar nós e criar um nó do zero (quem monta é o agente); a tela edita um campo de texto/número do nó e as linhas de uma condição.

## Riscos e limites
- **Kotlin não compilado antes do PR** e nada em aparelho: a validação nativa, a fila de grafos, a pergunta por notificação e os botões são o que mais precisa de teste real.
- Um grafo que espera mantém a execução na fila por até 3 dias; o alarme de saída da fila é o mesmo das demais (`scheduleQueueWakeup`), então o horário exato depende do Android.
- `reply: "feed"` num nó `ask_agent` entrega como "conversation" (o Feed só funciona nas rotinas em cadeia).
- O `http` não segue redirecionamento: uma API que redireciona devolve o status 3xx.
