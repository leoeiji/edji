# 0011: Hooks do agente

- **Status:** aceita; nada verificado em aparelho
- **Data:** 2026-11-29
- **Relacionadas:** emenda a [0003](0003-arquitetura-de-plugins.md) e [0004](0004-agente-com-ai-sdk-e-openrouter.md); [0005](0005-rotinas.md), [0006](0006-chat-com-historico.md), [0008](0008-metricas-de-uso.md)

## Contexto

Plugins só agiam quando o modelo chamava um tool deles. Faltava um jeito de reagir às ações do agente: acrescentar instruções a um turno, auditar ou barrar uma chamada de tool, registrar como um turno terminou. O agente tem quatro entradas: chat e voz guardada (`runPersistedTurn` → `runAgent`), voz sem guardar e rotina `ask_agent` (`runAgent` direto), título (`runLight`) e rotina `run_tool`, que chama o handler do tool sem passar pelo agente.

## Alternativas

- **Hooks dentro do loop do modelo (`toToolSet`):** o `run_tool` das rotinas passaria por fora dos hooks de tool.
- **Assinatura em tempo de execução (`subscribe`), como o `core/events.ts`:** a voz e as rotinas rodam em Headless JS sem telas montadas, então ninguém estaria inscrito. O `core/events.ts` continua só para avisar a interface que dados mudaram.
- **Só observar:** mais simples, mas não permite barrar uma ação nem mudar instruções.
- **Interceptores com tempo limite:** descartado por decisão. Um interceptor lento atrasa a resposta, e é responsabilidade do plugin.
- **Hooks só no chat e na voz:** descartado. Todo evento traz a origem, e o plugin decide o que fazer com ela.

## Decisão

- **Registro estático.** O contrato de `Plugin` ganha `hooks?: PluginHooks`, um handler por evento, que recebe o evento e o `PluginContext` do plugin. Só disparam os hooks de plugins ligados, na ordem de `PLUGINS`. O `validatePlugins` recusa nomes desconhecidos.
- **Eventos** (tipos em `agent/hooks.ts`):

  | Evento | Quando | O hook pode |
  | --- | --- | --- |
  | `turn.start` | antes de chamar o modelo (`runAgent` e `runLight`) | acrescentar instruções (`{ addInstructions }`); o próximo vê as já acrescentadas |
  | `turn.end` | o turno terminou (`done`, `failed`, `cancelled`) | observar |
  | `step.end` | fim de cada passo do modelo, com as métricas da 0008 | observar |
  | `tool.before` | antes do handler de um tool | vetar (`{ veto: 'resposta' }`, o primeiro veto vence) ou trocar a entrada (`{ input }`, o próximo vê a nova) |
  | `tool.after` | o handler terminou ou foi vetado | observar (`ok`, `reply`, `durationMs`, `vetoed`) |

- **Origem em todo evento.** `origin.source` é `chat`, `voice`, `routine` ou `title`, com `conversationId`, `messageId`, `voiceSessionId` e `routineRunId` quando existem. Os eventos de tool trazem o `callId` do modelo, ou `routine-<id>` no `run_tool`.
- **Decorador de tool.** `withHooks(tool, hooks)` (`core/hooks.ts`) devolve o mesmo tool com `tool.before` e `tool.after` em volta. É aplicado no `agentTools` e no `runRoutineTool`, então nenhuma chamada de tool escapa. O `run` dos tools ganha um terceiro argumento opcional, `call` (`callId` e origem), que o `runAgent` preenche. Sem `call` (o app chamando um tool por conta própria), os hooks não rodam.
- **Camadas.** `agent/` recebe um `HookDispatcher` injetado (`hooks` e `origin` no `runAgent` e no `runLight`) e não conhece o registro de plugins. O `runtime.ts` monta o despachante com `loadHooks()` uma vez por turno ou por lote de rotinas. Sem nenhum plugin com hooks, o resultado é `NO_HOOKS` e o banco nem é lido.
- **Cancelamento.** `turn.start` e as chamadas de tool levam o `signal` do turno. Se o turno é cancelado (sessão de voz fechada, chat parado) enquanto um interceptor roda, o agente para de esperar: o turno termina `cancelled` sem chamar o modelo, ou o tool responde "Interrompida antes de terminar." sem rodar.
- **Ordem e falhas.** Interceptores rodam em sequência, com `await` e sem tempo limite. Observadores entram numa fila e rodam na mesma ordem, sem atrasar a resposta; o Headless JS espera `flush()` depois de entregar a resposta (e o título) e depois do lote de rotinas. Um handler que lança é registrado no log por plugin e evento, nunca com a mensagem (pode citar a conversa), e é pulado.
- **Sem chave, sem evento.** `turn.start` e `turn.end` só disparam quando a chamada vai ao modelo. Um turno `setup` não emite nada.

## Consequências

- Um interceptor lento atrasa o primeiro texto da voz; não há tempo limite que o proteja. Na voz, fechar a sessão solta a espera. As rotinas não têm `signal`: um interceptor ou observador que nunca termina trava a fila de rotinas (e a de voz, no caso de um observador) até o runtime JS morrer.
- Quando `tool.before` troca a entrada, o cartão do chat, o `chat_parts` e o histórico reenviado ao modelo continuam com a entrada que o modelo pediu; `tool.after` traz a que de fato rodou.
- Nas rotinas, os hooks veem texto de notificação, que não é confiável, e podem vetar ou mudar a entrada de um `run_tool`. Um veto vira falha da execução e vai para a fila de falhas; reprocessar passa pelos hooks de novo.
- Um hook não chama o modelo: o `PluginContext` não dá acesso a ele, e `enabledTools()` devolve os tools sem decorador. Por isso não há recursão. Se um dia o contexto der acesso ao modelo, a recursão precisa de guarda.
- **Privacidade:** hooks recebem o texto da conversa e das notificações e rodam no aparelho. Um hook não faz chamada de rede fora dos opt-ins já documentados.
- Nenhum plugin usa hooks ainda; o primeiro caso de uso vai mostrar se falta evento.
