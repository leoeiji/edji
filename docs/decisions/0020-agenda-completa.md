# 0020: Agenda completa: vigia, busca e escrita com desfazer, só por tools

- **Status:** proposta; desenho aceito, não implementada
- **Data:** 2026-12-05
- **Relacionadas:** emenda a [0019](0019-motor-de-eventos.md) (a agenda deixa de ser só leitura e ganha um vigia), [0003](0003-arquitetura-de-plugins.md) (`ToolResult.undo`, `Tool.needsApproval`), [0013](0013-conexoes-mcp.md) (o mesmo cartão de aprovação); [0004](0004-agente-com-ai-sdk-e-openrouter.md), [0005](0005-rotinas.md), [0006](0006-chat-com-historico.md), [0014](0014-identidade-balao-e-camadas-do-frontend.md)

## Contexto

Na ADR 0019, a agenda entrou só lendo: o `calendar.events` (até 7 dias), o gatilho `calendar` (minutos antes de um evento) e a releitura às 00h05. Faltava:

- **perceber mudanças:** sem observador, uma reunião marcada às 10h para as 15h pode passar sem aviso;
- **escrever:** "marca dentista sexta às 14h", "passa a reunião pras 16h", "cancela o dentista";
- **onde gravar:** o Edji não sabia em qual agenda escrever;
- **procurar:** "quando é minha próxima consulta?" além de 7 dias, e "quando tenho uma hora livre?";

O desenho foi feito na conversa antes do código: casos de uso, os dois jeitos de escrever e as regras de confirmação.

## Alternativas

- **Abrir o app de agenda por intent (`ACTION_INSERT`):** sem permissão nova, mas não funciona com a tela bloqueada nem na voz, só cria (não move nem cancela) e tira a pessoa do Edji. Descartado: o Edji grava pelo provider do Android (`WRITE_CALENDAR`), e a conta (Google ou outra) sincroniza sozinha.
- **Google Calendar pelo MCP ou pela API:** um destino de rede novo para algo que o aparelho já tem. Descartado.
- **Rascunho e confirmação antes de gravar** (como `nutrition.preview_food`): seguro, mas pesado na voz. Descartado: grava direto e oferece **Desfazer**, com uma exceção (abaixo).
- **Mexer só nos eventos que o Edji criou:** mais seguro, mas "cancela o dentista" marcado à mão não funcionaria. Descartado: vale para qualquer evento das agendas que o Edji lê.
- **Tela Agenda (Hoje, Semana, Agendas) e cartões A2UI do dia e do evento:** desenhados e descartados. O widget e o app de agenda já mostram o dia e a semana melhor; a escolha de agendas já existe no app de agenda (mostrar/ocultar). O Edji fica só com tools, sem tela nem configuração.
- **Desfazer pelo modelo** (o botão vira um turno da pessoa, como os botões A2UI): gasta tokens e depende do modelo entender. Descartado: o botão chama o tool direto.
- **`ContentObserver` com o app vivo:** não acorda com o app morto. Descartado: `JobScheduler` com `TriggerContentUri`.

## Decisão

### Leitura (fase 1, sem permissão nova)

- **Vigia:** um job do `JobScheduler` com `TriggerContentUri` em `CalendarContract.Events.CONTENT_URI` (com descendentes), rearmado a cada disparo e no boot. Ao disparar, roda o `sync` do motor (despertadores `calendar` de novo) e gera o sinal `calendar.changed` (sem título no `label`). A releitura das 00h05 fica como rede de segurança.
- **Quais agendas, sem configuração no Edji:** o Edji lê as agendas visíveis (`VISIBLE = 1`, como hoje); quem esconde uma agenda no app de agenda a tira do Edji também. Grava na agenda que a pessoa disser ("na agenda Trabalho") ou, sem dizer, na principal da conta (`IS_PRIMARY`; senão, a primeira visível que aceita escrita). Mover e cancelar usam a agenda do próprio evento.
- **Tools novos, `readOnly`:**
  - `calendar.search`: eventos cujo título ou local contém o texto, de hoje até 90 dias (ou para trás, com `past: true`), até 20.
  - `calendar.calendars`: as agendas visíveis, com nome, conta, se aceita escrita e qual é a padrão, para o modelo achar "Trabalho".
  - `calendar.free`: horários livres entre dois instantes, com duração mínima e, opcional, só entre `HH:mm` e `HH:mm`. A conta é feita no aparelho; só os livres vão ao modelo.
- Eventos ganham `calendarId`, `rrule` (se repete) `organizer` (se a pessoa organiza), o nome da agenda na ponte, e `attendees` só como quantidade.

### Escrita (fase 2, permissão "Agenda" com escrita)

- A permissão "Agenda" passa a pedir `READ_CALENDAR` e `WRITE_CALENDAR` juntas; quem já deu só leitura vê "Falta permitir editar a Agenda" ao pedir uma escrita.
- **Tools:** `calendar.add` (título, início, fim ou duração, dia inteiro, local, agenda opcional pelo nome), `calendar.move` (evento, novo início e/ou fim) e `calendar.cancel` (evento). Num evento que se repete, `scope: 'this' | 'all'`, padrão `this` (exceção pela `Instances`, como o app de agenda faz). O evento vem pelo id que `events`/`search` devolveram; o modelo nunca adivinha id.
- **Gravam direto.** Antes de cada mudança, o Edji copia o evento inteiro (título, horário, fuso, dia inteiro, local, descrição, lembretes, agenda, repetição) para `calendar_undo` no `edji.db` (`id`, `conversation_id`, `op`, `event_id`, `before_json`, `after_event_id`, `created_at`). Guardado **24 h**, depois apagado.
- **Desfazer:** `calendar.undo` (a última mudança da conversa ou uma pelo id). Mover volta os campos; cancelar recria o evento da cópia (com outro id, igual ao original); criar apaga. Desfazer duas vezes não faz nada.
- **Contrato novo:** `ToolResult.undo?: { tool: string; input: object; label: string }`. O chat mostra **Desfazer** no cartão do tool e, ao tocar, roda esse tool pelo registro (com `withHooks`), sem o modelo, e grava o resultado como uma parte de tool na mesma conversa. Na voz, o chip do tool ganha o toque "Desfazer" (o nativo devolve o pedido ao JS pela caixa de entrada) e "desfaz" falado chega ao modelo, que chama `calendar.undo`.
- **Exceção: evento com convidados que a pessoa organiza.** Mover ou cancelar manda e-mail a todos na sincronização, e o desfazer não desmanda. Esses pedem confirmação antes, pelo mesmo cartão da ADR 0013 (Permitir/Recusar, status `approval`). Contrato novo: `Tool.needsApproval?(params, ctx): Promise<boolean>`, perguntado antes de rodar. Na voz, a sessão manda para o chat, como o MCP com `ask`; sem guardar a voz, não roda. Criar evento nunca pede (o Edji não convida ninguém nesta fase).
- **Limites:** nenhum tool de escrita é `readOnly` nem `routineAction`: um turno pró-ativo ou um texto de notificação nunca mexe na agenda. O `calendar.undo` também não.

### Sem tela

- O plugin continua sem tela, sem tabelas próprias além do `calendar_undo` e sem componentes A2UI: tudo passa pelos tools e pelo cartão de tool do chat.
- Desenho no Figma, seção **5e. Agenda** (chat 5.21.x, voz 5.22.x). No chat, o cartão do tool ganha os botões Desfazer e Corrigir e, depois do toque, a etiqueta "Desfeito"; na voz, o chip do tool ganha "· Desfazer".

### Convites (fase 3)

- Ver participantes (nomes e quantidade; **nunca os e-mails** ao modelo) e responder (`calendar.respond`: aceitar, recusar, talvez), com o mesmo cartão de aprovação, porque a resposta vai ao organizador.

### Pró-ativo (fase 4)

- A agenda no Bom dia (já lida pelo `calendar.events`), Momento de conflito ("duas reuniões às 15h"), aviso de saída com lugar e trânsito. Tudo sob "O Edji pode falar sozinho".

## Consequências

- **Privacidade.** A agenda continua lida e escrita no aparelho; a sincronização é a da conta da pessoa, como no app de agenda. Ao OpenRouter, sob o opt-in da chave: título, horário, local e a quantidade de convidados dos eventos que os tools devolvem, e o que a pessoa pede. E-mails de participantes e descrição do evento nunca saem. O `calendar.free` manda só os horários livres. A cópia do desfazer fica só no aparelho, por 24 h.
- **Risco aceito.** Mover ou cancelar um evento sem convidados é direto, mesmo que a pessoa não tenha criado; o desfazer cobre 24 h. Um evento recriado pelo desfazer ganha outro id (links externos para ele quebram).
- **Contrato de plugin cresce:** `ToolResult.undo` e `Tool.needsApproval` servem a outros plugins (ex.: `finance.delete`), mas só a agenda usa nesta ADR.
- **Hipóteses a verificar no S26:** o `TriggerContentUri` disparando com o app morto e sob a suspensão da Samsung; a escrita aparecendo no Google Agenda; a exceção de um evento repetido (`scope: 'this'`) respeitada pelo Google; o toque no chip da voz chegando ao JS.
- **Testes:** contas de horário livre, busca, cópia e desfazer (cada operação), a agenda de destino (pedida, principal, só leitura recusada), a regra de aprovação (organizador com convidados) e a ausência dos tools de escrita nos turnos `proactive` e `routine`.
