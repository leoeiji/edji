# 0019: Motor de eventos, Momentos e o Edji falando sozinho

- **Status:** aceita; implementada, nada verificado em aparelho
- **Data:** 2026-12-04
- **Relacionadas:** emenda a [0005](0005-rotinas.md) (o motor de rotinas vira o motor de eventos; banco na versão 3), [0018](0018-sinais-e-contexto.md) (fase 4 com escopo próprio; etapas que leem o estado e os sinais), [0011](0011-hooks-do-agente.md) (origem `proactive`), [0006](0006-chat-com-historico.md) (conversa fixa "Edji"), [0003](0003-arquitetura-de-plugins.md) (`Tool.readOnly`, plugin `calendar`); [0004](0004-agente-com-ai-sdk-e-openrouter.md), [0012](0012-memoria.md), [0013](0013-conexoes-mcp.md), [0014](0014-identidade-balao-e-camadas-do-frontend.md), [0017](0017-tom-de-voz.md)

## Contexto

A pessoa quer um Edji "sempre ligado", que fale sem ser chamado (o bom dia, um lembrete, algo antes de uma reunião), **local sempre que possível**: sem servidor, com só a chamada ao modelo saindo do aparelho. O motor de rotinas (ADR 0005) foi feito para um consumidor só:

- cada fonte (Bluetooth, Wi-Fi, lugar, notificação) estava costurada à mão no `RoutineEngine`, com o registro do Contexto chamado em cada uma;
- o que o Android vigiava saía só das rotinas, com uma exceção à mão para o Contexto;
- o tempo era um alarme por rotina, sempre recorrente: não havia "uma vez, amanhã às 9h" nem "15 min antes da reunião";
- a resposta de um `ask_agent` só virava notificação;
- opt-in, cooldown e dedupe ficavam espalhados, e não havia lugar para "silêncio à noite" ou "no máximo N por dia".

O desenho foi feito antes do código, com casos de uso (bom dia, reunião, chegar em casa, lembrete pedido, carro, banco, padrões e e-mail) e um protótipo interativo da aba "Ao vivo".

## Alternativas

- **Servidor companheiro sempre ligado:** e-mail em tempo real e nada de Doze, mas um destino novo para os dados. Descartado: a pessoa escolheu local.
- **Momento como conceito à parte, com tela própria:** mais um conceito para entender. Descartado: um Momento é uma rotina com dono "Edji" (`createdBy: 'edji'`), na mesma lista e no mesmo motor.
- **Falar na conversa única com compactação:** muda a ADR 0006 inteira. Adiado: uma conversa fixa "Edji" no topo da aba lateral basta para começar.
- **Árvore booleana livre nas condições:** o agente escreve por voz e a pessoa confere lendo uma frase. Descartado: um gatilho, até 5 condições numa etapa `when` e uma sequência por etapa `after`.
- **Sequência com um histórico próprio do motor:** um segundo registro de sinais para explicar. Descartado: `after` só funciona com o Contexto ligado; sem ele, a rotina para em silêncio.
- **Juntar a `routine_queue` e o `command_inbox` agora:** mexe no caminho da voz, o único verificado no S26. Adiado.
- **Banco novo para o motor:** descartado; o `edji-routines.db` vira o banco do motor (versão 3, só acrescenta tabelas).

## Decisão

### Peças

- **Sinal** (`EngineSignal`): `kind`, `subject`, `label` e `at`, mais a entrada que uma rotina recebe (`input.*`). A entrada pode ter texto de notificação e vive só durante o despacho; o `label` nunca tem esse texto (é o aparelho, a rede, o lugar, o app ou a rotina).
- **Fontes:** os receivers, o `NotificationListenerService`, os callbacks de rede e proximidade, a **agenda** (`CalendarSource`, `CalendarContract`, só leitura, com a permissão "Agenda") e o despertador. Cada uma vira um `EngineSignal` e chama `RoutineEngine.dispatch`.
- **Despachante** (`RoutineEngine.dispatch`): grava no Registro do Contexto quando ele está ligado, atualiza o Estado, entrega o sinal a quem escuta (rotinas, Momentos, lembretes) e guarda um rastro.
- **Assinaturas:** o `sync` arma no Android só o que algum consumidor escuta: os gatilhos, os lugares das condições `at_place` e das etapas `after`, e todos os lugares e o Wi-Fi com o Contexto gravando.
- **Despertador:** tabela `timers` (`timer_key` único, `at`, `kind`, `subject`, `label`, `payload_json`) e **um alarme só**, para o próximo. Tipos: `routine` (próxima vez de uma rotina de horário), `calendar` (minutos antes de um evento, com título, hora e local no payload), `wake` (o agente pediu para voltar) e `refresh` (ler a agenda de novo, à 00h05). Ao vencer, vira o sinal `time.due`, `calendar.upcoming` ou `agent.wake`. Os alarmes antigos, um por rotina, são cancelados uma vez pelo `sync`, e um `ACTION_TIME` que ainda chegar só ressincroniza, para nada rodar duas vezes.
- **Estado** (`engine_state`): o que vale agora, reconstruído dos sinais (`place:<id>`, `bluetooth:<endereço>`, `wifi`), mais o Wi-Fi e o carregador lidos na hora. Vínculo ou lugar com mais de 24 h não conta, como na linha Contexto (ADR 0018).
- **Porteiro** (`EngineRules.gate`): um lugar só para o que manda texto ao agente. A rotina da pessoa precisa do opt-in de sempre (ADR 0005). O Edji falando sozinho precisa de "O Edji pode falar sozinho" (desligado por padrão), de no máximo **5 falas por dia** e do **silêncio das 22h às 8h**, a não ser num horário que alguém escolheu (gatilho de horário ou de agenda, lembrete). Cada "não" fica no rastro com o motivo.
- **Tarefa:** a `routine_queue` de sempre, agora com `proactive`, a conversa de destino e o rastro no payload. A fila única com a voz fica para depois.
- **Entrega:** `ask_agent` ganha `reply: 'conversation'`: o JS grava a resposta na conversa fixa "Edji" (`origin: 'edji'`, título manual, primeiro grupo da aba lateral) ou, num lembrete, na conversa em que foi pedido, e a notificação abre essa conversa (`edji://chat/<id>`).

### Etapas novas (schema 2, sem mudar a versão)

- `when`: `all` com até 5 condições (`weekday`, `weekend`, `after`/`before` `HH:mm`, `at_place`, `bluetooth`, `wifi`, `charging`; `not: true` inverte). Se alguma não vale, a rotina para em silêncio (`skip`).
- `after`: um sinal (`place.exit`, `bluetooth.connected`...) num `subject` nos últimos `withinMin` minutos (1 a 240). Lê o Registro do Contexto; sem ele, para em silêncio com o motivo no rastro, nunca vai para a fila de falhas.
- A pipeline recebe um `PipelineEnv` injetado. Exemplos e `routines.test` rodam com o ambiente seco (`PipelineEnv.DRY`): `when` e `after` contam como passados e voltam em `unchecked`, para salvar uma rotina não depender do dia nem de onde o celular está.
- Gatilho novo `calendar` (`minutesBefore`, 1 a 120), com `input.event_title`, `input.event_start` e `input.event_location`. Eventos de dia inteiro não disparam.

### Momentos e o turno pró-ativo

- **Momento** = rotina com `createdBy: 'edji'`. O primeiro é o **Bom dia**: 7h, dias úteis, `ask_agent` com `reply: 'conversation'`. Ele só é criado quando a pessoa liga "O Edji pode falar sozinho" (Configurações → Rotinas), nunca antes.
- **Lembretes:** o tool `routines.wake_at` (chat e voz) guarda um despertador `wake` com o pedido e a conversa. Na hora, o agente escreve o lembrete a partir do pedido (`promptFor`). Até 20 marcados.
- **Turno pró-ativo:** origem `proactive` nos hooks e no Uso ("Edji falando sozinho"), `PROACTIVE_INSTRUCTIONS` e **só tools com `readOnly: true`**: `calendar.events`, `finance.summary`, `finance.recent`, `memory.search`, `memory.events`, `context.recent` e os de `time`. Nunca tools de rotinas (o agente não consegue se reagendar), de skills ou do MCP. O `turn.start` dá o perfil da memória e a linha Contexto; a extração de memória não lê esses turnos, e o tom não se aplica.
- O plugin **Agenda** (`calendar`) traz o `calendar.events` (só leitura, até 7 dias) para o bom dia e para o chat.

### Rastro e "Ao vivo"

- `engine_traces`: um rastro por sinal, com o caminho de cada consumidor (`fontes`/`despertador` → `despachante` → `rotinas`/`momentos` → `acoes` ou `porteiro` → `tarefa` → `agente` → `rede` → `entrega`), o resultado e o motivo. Sem texto de notificação; guardado **24 h**, e só quando alguém ouviu o sinal (rotina, Momento, lembrete) ou o Registro do Contexto o guardou de qualquer jeito: com o Contexto desligado, um sinal que ninguém escuta não deixa rastro.
- Aba **Ao vivo** em Rotinas, só leitura: relógio do dia (sinais em anéis por tipo, despertadores no aro de fora, silêncio pontilhado, vazado quando não deu em nada), o caminho do sinal mais novo aceso parada a parada, Estado agora, Porteiro (falas do dia e as últimas decisões), próximos despertadores e os sinais de hoje (tocar repete o caminho). Layout fixo, com "—" quando vazio. Desenhada com `View` (`Dial` e `FlowMap` em `ui/`). O nativo só emite `onTrace` enquanto alguma tela escuta.

## Consequências

- **Privacidade.** Tudo antes da Tarefa roda no nativo, sem rede. Com "O Edji pode falar sozinho" ligado, vão ao OpenRouter, sem a pessoa presente, o pedido do momento ou do lembrete, o que os tools de leitura responderem (agenda, gastos do mês, memórias, sinais recentes), o perfil da memória e a linha Contexto. A agenda é lida no aparelho e só sai assim. O rastro fica só no aparelho, por 24 h, sem texto de notificação, e só dos sinais que alguém ouviu (ou que o Contexto já guarda).
- **Custo.** No máximo 5 falas por dia, contadas no Porteiro; o gasto aparece no Uso com a origem própria.
- **Comportamento de hoje preservado.** Rotinas da pessoa passam pelo mesmo caminho, com o mesmo opt-in, o mesmo cooldown e a mesma fila; os testes JVM de antes passam sem mudança.
- **Hipóteses a verificar no S26:** alarme exato acordando o motor com o app morto e a tela apagada; o Headless JS terminando um turno com rede em Doze; a suspensão de apps da Samsung; a leitura da agenda em segundo plano; e as mesmas entregas de sinal da ADR 0005.
- **Agenda sem observador.** Não há `ContentObserver`: um evento marcado durante o dia só ganha despertador no próximo `sync` (app aberto, rotina alterada, qualquer despertador vencendo ou a releitura das 00h05). Uma reunião marcada às 10h para as 15h pode passar sem aviso.
- **Um alarme só.** Cada despertador é despachado à parte e o próximo é sempre armado no fim, para uma falha não parar todos.
- **Fica para depois:** fila única com a voz; detector de padrões e sugestões (fases 2 e 3 da ADR 0018); conversa única com compactação; o momento "Ao chegar" com busca local antes do modelo; e-mail além da notificação.
