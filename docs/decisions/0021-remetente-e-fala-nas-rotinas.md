# 0021: Filtro por remetente e aviso por voz nas rotinas

- **Status:** aceita; implementada, nada verificado em aparelho
- **Data:** 2026-12-06
- **Relacionadas:** emenda a [0005](0005-rotinas.md) (gatilho de notificação e catálogo de ações); [0019](0019-motor-de-eventos.md) (etapa `when`, rastro sem texto de notificação); issue #25

## Contexto

Numa rotina dava para filtrar notificações só pelo texto (etapa `match`) e avisar só com uma notificação silenciosa na tela. O pedido da issue #25: "quando eu conectar no Bluetooth do carro, filtra as notificações e me fala em voz alta as que importam, tipo as da minha namorada". Faltavam duas peças: saber **quem** mandou a notificação e **falar** em voz alta.

## Alternativas

- **Modo "no carro" com estado próprio** (liga ao conectar, desliga ao desconectar, filtra tudo enquanto ligado): um motor paralelo ao de eventos. Descartado: a etapa `when` com a condição `bluetooth` (ADR 0019) já diz "só enquanto conectado no carro".
- **Filtrar remetente com a etapa `match`:** as etapas são E; "da Ana ou do Bruno" pediria OU. Descartado: lista `senders` no gatilho, que também evita rodar as etapas para quem não interessa.
- **Gatilho de vários apps:** mantido um app por rotina ("nunca todos os apps", ADR 0005). WhatsApp e Telegram viram duas rotinas.
- **Falar pelo modelo ou por TTS na nuvem:** rede para algo que o Android faz no aparelho. Descartado: `TextToSpeech` do sistema.
- **Silenciar as outras notificações:** fora do escopo; uma rotina de Bluetooth com `sound_mode: dnd` já faz isso.

## Decisão

- **Remetente.** O `EdjiNotificationListener` lê quem mandou: o `sender` (ou `sender_person`) da mensagem mais nova do MessagingStyle; sem ele, o título, tirando o prefixo "Grupo: " que alguns apps põem em grupos. Em grupo, o nome do grupo vem do `EXTRA_CONVERSATION_TITLE`. Função pura `NotificationText.sender`, testada na JVM. Duas saídas novas do gatilho: `input.notification_sender` e `input.notification_conversation`.
- **`senders` no gatilho `notification`** (opcional, até 10): dispara só se o remetente for um deles, sem diferenciar maiúsculas nem acento e por palavra inteira ("Ana" acha "Ana Clara ❤️", não "Mariana"). Vazio ou ausente é todo mundo. `EngineRules.senderMatches` vale no despachante, nos exemplos ao salvar e no `routines.test` (que mostra "ignorado na etapa remetente").
- **Ação `speak`** (`text` com referências, até 300 caracteres; `route`): `Speaker` com o `TextToSpeech` do sistema em pt-BR, como orientação de navegação (`USAGE_ASSISTANCE_NAVIGATION_GUIDANCE`), para tocar no som do carro, com foco transitório que abaixa a música (`MAY_DUCK`). As falas entram em fila; o foco volta ao fim da última. Regras puras em `SpeakRules`, testadas na JVM:
  - nunca durante uma ligação;
  - `headset` (padrão): só com fone, fone Bluetooth, aparelho auditivo ou carro conectado; no alto-falante, não fala;
  - `any`: fala também no alto-falante, mas não no silencioso ou no vibrar.
  Ficar quieto não é falha: a execução termina com o motivo no detalhe ("Sem fone ou carro conectado: não falou"). Sem voz pt-BR instalada, falha com "Sem voz em português no aparelho".
- O exemplo da issue fica: gatilho `notification` do app com `senders: ["Ana"]`, etapa `when` com a condição `bluetooth` do carro e `speak` com `"{input.notification_sender} disse: {input.notification_message}"`. A skill `routines.create_routine` ensina esse caminho.

## Consequências

- **Privacidade:** o remetente segue a regra do texto da notificação: fica no aparelho, nunca vai ao Registro do Contexto nem aos rastros; vai ao OpenRouter só quando a pessoa pede para ver, testar ou consertar uma rotina (as amostras do `routines.sample_notifications` agora o incluem). Falar não usa rede nem opt-in, como o `notify`. O padrão `headset` evita ler uma conversa em voz alta no alto-falante.
- Nenhuma permissão nova: o TTS não pede, e o gatilho já pede acesso a notificações.
- **A validar em aparelho:** se a voz sai pelo som do carro (rota de navegação) e abaixa a música; se o TTS fala com o app fechado (o listener de notificações mantém o processo); quais apps preenchem o remetente no MessagingStyle e como o título vem em grupos.
