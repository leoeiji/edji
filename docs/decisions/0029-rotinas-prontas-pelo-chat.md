# 0029: Rotinas prontas pelo chat e a direção "Painel" da tela de Rotinas

- **Status:** aceita; primeira parte implementada (aba Prontas e o envio pelo chat), nada verificado em aparelho
- **Data:** 2026-12-06
- **Relacionadas:** emenda a [0005](0005-rotinas.md) (tela Rotinas; quem cria continua sendo só o agente), [0019](0019-motor-de-eventos.md) (a aba "Ao vivo" fica por enquanto), [0025](0025-compartilhar-e-ler-a-tela.md) (outra tela que abre o chat), [0014](0014-identidade-balao-e-camadas-do-frontend.md) (ícones novos no `Icon`)

## Contexto

A pessoa achou a parte de Rotinas difícil de entender: gatilho, cinco tipos de etapa, sete ações, referências `{input.x}`, exemplos, falhas, Momentos, lembretes, dois opt-ins e cinco abas, três delas só com o catálogo interno (Ações, Etapas, Gatilhos). O motor está certo; o que confunde é a tela mostrar as peças dele.

Foram desenhadas no Figma (página 05 · Plugins) três propostas: uma colorida, com uma cor para cada parte, que ficou infantil; a direção A, "Frases", em que cada rotina é uma frase (Things, Lembretes); e a direção B, "Painel" (Linear, Raycast), com uma lista densa agrupada por estado, o detalhe como folha de propriedades (Quando, Se, Faça, Precisa, Criada) e um log de atividade. A pessoa escolheu a **B** e pediu uma página de rotinas prontas. Só a B ficou no Figma, na seção 5h.

## Alternativas

- **Criar a rotina pela tela, num formulário:** duplica o caminho de criação, que hoje é só o agente (ADR 0005), e o formulário teria de saber pedir o lugar, o aparelho, o app e uma notificação de exemplo, coisas que a skill `create_routine` já faz. Descartado.
- **Rotina pronta salva direto, com espaços a preencher:** mesmo problema; e toda rotina de notificação precisa de etapas escritas a partir de um aviso real, que só o agente escreve. Descartado.
- **Rotina pronta como pedido no chat:** escolhido. "Adicionar" abre uma conversa nova e manda um texto pronto como se a pessoa tivesse digitado. O agente monta com a skill de sempre e pergunta só o que falta.

## Decisão

### Rotinas prontas

- Catálogo em código, `plugins/routines/ready.ts` (`READY_ROUTINES`): título, categoria (Bancos, Dinheiro, Deslocamento, Dia a dia, Saúde), grupo (o banco), ícone, resumo, fluxo em uma linha, as partes Quando / Se / Faça com o que o Edji vai perguntar, uma nota e o pedido (`request`).
- `shape` é o gatilho e as ações com alvos de mentira, só para listar as permissões (`requiredPermissions`) e dizer se usa o modelo (`usesNetwork`); nunca é salvo. O teste confere que só usa gatilhos e ações que o motor tem.
- **Bancos:** Nubank, Itaú, Bradesco, Banco do Brasil, Caixa, Santander, BTG Pactual, Inter, C6 Bank, Mercado Pago e PicPay, cada um com Compras no cartão, Pix recebido e Pix enviado, registrando em `finance.add` com a conta do banco. Bradesco, Banco do Brasil e Caixa também avisam por SMS: o pedido diz "pelo app ou por SMS", e a rotina pode escutar a notificação do app de mensagens. Nenhum formato de aviso vem embutido (AGENTS.md): o agente lê um aviso real no aparelho (`routines.sample_notifications`) e escreve as etapas.
- "Adicionar" (na lista e na prévia) chama `askEdji(readyMessage(r))`: "Quero adicionar a rotina pronta “<título>”: <pedido> Me pergunta o que faltar." Não há estado "Adicionada": a tela não sabe se a conversa terminou numa rotina.
- A skill `create_routine` ganhou uma linha: um pedido de rotina pronta já diz gatilho e ações; o agente acha sozinho o que der e pergunta uma coisa por vez.

### Abrir o chat com um pedido

- `core/events.ts`: `askEdji(text)` guarda o texto e emite `ASK_EDJI`; `takeAsk()` o entrega uma vez. Tópicos não carregam dados, e plugin não importa feature.
- A `Shell` escuta pelo `useInbox` (o mesmo hook do `OPEN_CHAT` e do compartilhar): abre uma conversa nova e passa `outgoing` ao `ChatScreen`, que manda o texto uma vez (como o `incoming` da ADR 0025, mas enviando). Se uma resposta ainda está chegando, o texto vai para a caixa de mensagem em vez de ser enviado.

### Tela Rotinas

- Abas: Rotinas, Prontas e Ao vivo. As abas de catálogo (Ações, Etapas, Gatilhos) saíram; o catálogo (`catalog.ts`) continua nos testes e nas permissões.
- A lista ganhou "Ver rotinas prontas". A prévia (`ReadyDetail`) mostra Quando / Se / Faça, o que o Edji vai perguntar, as permissões e o botão "Adicionar com o Edji".
- Ícones novos no `Icon` (`car`, `home`, `card`, `calendar`, `sun`, `bell`, `phone`, `wave`, `note`, `income`), com o mesmo vocabulário de linhas e caixas do grid 24, e `IconTile` em `ui/`.

### Depois

A lista no estilo B (Figma 5h · B1) e o detalhe (B2) entraram num segundo PR, com a lógica pura em `plugins/routines/panel.ts`: grupos Precisa de atenção (ligada, mas falta permissão ou tem falha aberta), Ligadas e Desligadas; filtros Todas, Atenção e Do Edji; ícone pelo que a rotina faz ou pelo gatilho; a linha curta "gatilho → ação"; a hora da última execução com um ponto de status. O detalhe tem a falha aberta no topo com "Consertar", a folha Quando / Se / Faça / Precisa / Criada e a atividade. Pela mesma regra das prontas, nenhum botão muda a rotina: "Consertar", "Testar", "Pausar"/"Ativar" e "Apagar" (que confirma no lugar) mandam o pedido ao chat por `askEdji`, e o campo "Nova rotina, ou descreva…" no fim da lista manda "Quero criar uma rotina: …". A barra de comando completa do B3 e a ida do "Ao vivo" para um lugar mais técnico ficam para depois.

## Consequências

- Criar continua tendo um caminho só: o agente. A tela de prontas é um atalho para um pedido, sem lógica própria de rotina.
- O pedido vai ao modelo como qualquer mensagem do chat, sob o opt-in do provedor. As rotinas de horário com "o Edji escreve" (Bom dia, Fim do expediente) usam `ask_agent` e dependem do opt-in das rotinas; a prévia avisa.
- O catálogo de bancos é texto: um banco novo é uma linha em `BANKS`. Se um banco deixar de avisar pelo app, a nota muda; a rotina já criada segue a fila de falhas de sempre.
- A verificar em aparelho: o envio automático ao abrir o chat, e as notificações reais de cada banco (alguns avisam só compras suspeitas por padrão e pedem para ligar os avisos de todas as compras no app).
