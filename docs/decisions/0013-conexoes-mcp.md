# 0013: Conexões MCP no agente

- **Status:** aceita; no S26 com a `0.4.0-rc.6`, o agente abriu uma issue no GitHub pelo MCP; aprovação e voz ainda sem verificação em aparelho
- **Data:** 2026-11-30
- **Relacionadas:** emenda a [0004](0004-agente-com-ai-sdk-e-openrouter.md) e [0006](0006-chat-com-historico.md); [0003](0003-arquitetura-de-plugins.md), [0005](0005-rotinas.md), [0011](0011-hooks-do-agente.md)

## Contexto

O agente só tem os tools dos plugins de primeira parte, compilados com o app. A primeira necessidade de fora é o GitHub: o agente abrir issues no repositório do Edji para ele mesmo (bugs, ideias, pedidos). Em vez de um plugin `github`, o núcleo passa a falar MCP (Model Context Protocol), e o GitHub vira o primeiro servidor. O mesmo caminho serve para outros servidores depois.

O celular não roda processos locais, então só servidores remotos por HTTP. O GitHub mantém um servidor MCP remoto (`https://api.githubcopilot.com/mcp/`), com toolsets por URL (`/x/issues`) e autenticação por token.

## Alternativas

- **Plugin `github` com a API REST:** menos código agora, mas cada serviço novo pediria um plugin. Descartado.
- **Transporte stdio:** impossível no aparelho.
- **OAuth com PKCE:** melhor experiência, mas exige registrar um app OAuth por servidor e tratar o refresh. Fica para depois; o contrato de autenticação já prevê outros tipos.
- **Todos os tools do servidor no contexto:** o servidor do GitHub tem dezenas de tools, que iriam em todo turno, com custo e mais chance de erro. Descartado: a pessoa escolhe os tools.
- **Aprovação aguardada dentro do `execute`** (uma promise esperando um toque): se perde ao trocar de conversa, ao matar o app e no Headless JS. Descartada: a aprovação é uma pausa gravada no banco.
- **Listar os tools do servidor a cada turno:** uma ida à rede em todo turno, inclusive na voz, onde a latência pesa. Descartado: a lista fica guardada e só se atualiza quando a pessoa pede.

## Decisão

### Servidores e tools

- **Cliente:** `@ai-sdk/mcp` (entrada principal, sem a `mcp-stdio`), com Streamable HTTP e `fetch` do `expo/fetch`, porque o `fetch` do React Native não lê respostas em streaming (`text/event-stream`). Fica atrás de dependências injetáveis (`core/mcp/deps.ts`), como a memória faz, para os testes usarem um servidor falso. Versão travada (`2.0.104`) na que usa o mesmo `@ai-sdk/provider-utils` do `ai`, para não duplicar no bundle; ao subir o `ai`, suba os dois juntos. O bundle do Metro (`expo export`) passou com ele.
- **Banco** (`edji.db`, id de núcleo `_mcp`, como `_chat`, `_usage` e `_skills`):
  - `mcp_servers`: id (slug), nome, URL, ligado, tipo de autenticação (`bearer`), data e erro da última atualização da lista.
  - `mcp_tools`: servidor, nome, descrição, JSON Schema de entrada, anotações (`readOnlyHint`, `destructiveHint`), **acesso** (`off`, `ask`, `allow`).
  - O token fica no `expo-secure-store` (`mcp_token_<servidor>`), nunca no banco.
- **Acesso por tool, três estados:** `off` (o modelo não vê), `ask` (o modelo vê, mas cada chamada espera a aprovação da pessoa) e `allow` (roda direto). Todo tool descoberto entra `off`, inclusive um que aparece numa atualização. As anotações (`readOnlyHint`, `destructiveHint`) vêm do servidor e não são confiáveis: viram só um selo na tela ("Só leitura", "Escreve", "Pode apagar"), nunca uma permissão.
- **Atualizar a lista é um toque** ("Atualizar ferramentas" na tela). Isso conecta, chama `tools/list` e grava `mcp_tools`, mantendo o acesso dos que já existiam. Tools que sumiram do servidor saem da lista.
- **No turno:** os tools com acesso `ask` ou `allow` dos servidores ligados vêm do banco, sem rede. A sessão MCP abre na primeira chamada e lê o `tools/list` uma vez antes dela, sem mexer no banco: é ali que o `@ai-sdk/mcp` aprende quais argumentos vão também como header `Mcp-Param-<nome>` (`x-mcp-header` no schema), e o GitHub recusa a chamada sem eles (`-32020 header mismatch`). A sessão fica aberta para as próximas chamadas, fechando depois de 60 s sem uso; URL ou token novos abrem outra. Servidor fora do ar vira erro do tool ("Não consegui falar com o GitHub: <motivo>", com a primeira linha do erro cortada em 200 caracteres e tokens mascarados), e o turno segue; a sessão é descartada para a próxima chamada tentar de novo. A resposta do tool é cortada em 8.000 caracteres. O modelo vê a descrição com o prefixo "[GitHub, via MCP]".
- **Nomes:** o modelo vê `mcp_<servidor>__<tool>`, com caracteres fora de `[A-Za-z0-9_-]` trocados por `_` e cortado em 64; é também o nome guardado na chamada (`chat_parts.tool_name`) e o dos eventos de hook. O `AgentTool` ganhou `modelName`, e o agente monta um mapa por turno do nome do modelo para o do tool, sem passar pelo `pluginToolName`. Ids de plugin `mcp` e `mcp_*` são reservados. O cartão e o chip mostram "MCP github · issue_write".
- **Hooks (0011):** os tools MCP passam pelo `withHooks` como qualquer outro, com o nome do modelo no evento. Um plugin pode vetar ou auditar uma chamada MCP.

### Aprovação

- O tool com acesso `ask` vai ao AI SDK com `needsApproval: true`. O passo termina com um `tool-approval-request`, e o turno termina com o status novo `approval` (do agente e da mensagem).
- **Gravado:** a chamada pendente vira uma parte `tool` com estado `approval` em `chat_parts`, com `approval_id` e, depois do toque, `approval_decision` (migração 3 do `_chat`). Fechar o app não perde nada: a mensagem continua esperando.
- **No chat:** o cartão abre sozinho, mostra a entrada e os botões **Permitir** e **Recusar**. Cada toque grava a decisão; quando nenhuma chamada da mensagem espera mais, a resposta **continua na mesma mensagem** (`resumePersistedTurn`): o `toModelMessages` manda o par `tool-approval-request`/`tool-approval-response`, o AI SDK roda (ou recusa) a chamada e o modelo segue. Recusado vai ao modelo como "A pessoa recusou." Depois disso, a chamada fica `done` ou `failed` com a resposta, como qualquer outra.
- **Continuação interrompida:** se a continuação é cancelada ou falha antes de rodar a chamada, ela fica `failed` com "Interrompida antes de terminar.". Uma aprovação nunca volta ao modelo num turno depois, para não rodar uma escrita fora de hora.
- **Título:** um primeiro turno que pausa ganha o título do modelo leve só quando a resposta termina, depois da aprovação.
- **Seguiu sem responder:** uma mensagem nova na conversa vence as aprovações pendentes. As chamadas ficam `failed` com "Ficou sem aprovação; não rodou.", que é também o que o modelo lê.
- **Na voz:** o chip ganha o estado `approval` ("?", "precisa da sua aprovação") e a sessão responde "Preciso da sua aprovação. Toque em Abrir no Edji para responder." (o comando termina `done`; o Kotlin não ganhou outro estado). A pessoa aprova no chat. Com "guardar a voz" desligado, não há onde a chamada esperar: o tool responde "Isso precisa da sua aprovação. Peça pelo chat do Edji." e nada roda.
- Uma aprovação vale só para aquela chamada. Para não perguntar mais, a pessoa muda o tool para Permitir na tela MCP.

### Escopo

- **Chat e voz** usam MCP. **Rotinas** (`ask_agent` e `run_tool`), **título** e **extração de memória** nunca usam, pela mesma razão do `routineAction`: texto de notificação não pode abrir issue nem apagar nada.
- Nada de recursos (`resources`) nem prompts MCP nesta etapa: só tools.

### Tela "MCP" (grupo Agente)

- Lista os servidores: nome, URL, ligado e o estado da última atualização.
- Adicionar servidor: nome, URL (só `https`) e token. O GitHub vem como predefinição (`https://api.githubcopilot.com/mcp/x/issues`), com a dica de criar um token *fine-grained* só com **Issues: leitura e escrita** no repositório do Edji. Adicionar já lê a lista de tools, porque é um toque da pessoa.
- Trocar a URL de um servidor desliga todos os tools dele: o mesmo nome pode fazer outra coisa em outro servidor.
- O detalhe do servidor tem o interruptor, a lista de tools com a descrição, os selos e um seletor de três estados (Desligado, Perguntar, Permitir), "Atualizar ferramentas", editar (o token vazio mantém o atual) e remover. Remover apaga o servidor, os tools e o token.

## Privacidade

Cada servidor ligado é um destino de rede novo, e ligá-lo é o opt-in. Vão ao servidor só os argumentos dos tools que o modelo chama e a pessoa permitiu. A lista de tools que o modelo vê só se atualiza com um toque; a sessão relê a lista do servidor uma vez, antes da primeira chamada, sem gravá-la. Descrições e respostas dos tools (ex.: o corpo de uma issue) são texto de terceiros e vão ao modelo como qualquer resultado de tool, então podem tentar instruir o modelo. Por isso os tools começam desligados, as escritas pedem aprovação e as rotinas não veem MCP. O token fica só no aparelho, no `expo-secure-store`.

## Consequências

- O agente ganha tools de fora sem nova versão do app, só por configuração.
- `chat_parts` ganha um estado novo e o turno ganha um caminho de continuação (`useChat`, `chatTurn`, `ToolCard`).
- Mais uma dependência (`@ai-sdk/mcp`, com `pkce-challenge`), travada na versão que divide o `@ai-sdk/provider-utils` com o `ai`.
- Verificado só pelo Node contra o servidor real: sem a leitura da lista na sessão, toda chamada com `owner`/`repo` falhava (achado no S26 com a `rc.5`).
- Verificado no S26 (`rc.6`): conexão pelo `expo/fetch` com o servidor do GitHub e uma issue aberta pelo agente.
- A validar no aparelho: a aprovação no chat e a passagem da voz para o chat.
- Fica para depois: OAuth, `resources` e prompts MCP, "Sempre permitir" direto no cartão e o nome do servidor (em vez do id) no cartão.
