# 0018: Sinais do aparelho, contexto e sugestões

- **Status:** aceita; fase 1 implementada, nada verificado em aparelho; fases 2 a 4 propostas
- **Data:** 2026-12-02
- **Relacionadas:** emenda a [0005](0005-rotinas.md) (o motor também registra sinais) e [0011](0011-hooks-do-agente.md) (`turn.start` ganha `addContext`); [0003](0003-arquitetura-de-plugins.md), [0004](0004-agente-com-ai-sdk-e-openrouter.md), [0012](0012-memoria.md), [0015](0015-nutricao-e-tempo.md) (a linha "Agora"), [0016](0016-telas-a2ui-no-chat.md), [0017](0017-tom-de-voz.md)

## Contexto

A pessoa quer um Edji que entenda as próprias rotinas sozinho, seja mais pró-ativo e saiba mais do momento em que ela está. Hoje:

- o `RoutineEngine` recebe Bluetooth, Wi-Fi, lugar, horário e notificação, mas só quando uma rotina escuta, e descarta o que não casa com nenhuma; o Wi-Fi e os lugares só são vigiados se houver rotina deles;
- o agente sabe a hora (linha "Agora", ADR 0015) e o que a memória guardou, mas não sabe se a pessoa está no carro, em casa ou com o fone;
- o agente só fala quando chamado.

Os nomes: "evento" já é o pub/sub da interface (`core/events.ts`), os eventos dos hooks (ADR 0011) e os acontecimentos da memória (ADR 0012). Aqui o que o aparelho percebe se chama **sinal**.

## Alternativas

- **Guardar os sinais no `edji.db`:** os sinais chegam com o JS morto e o nativo não abre o `edji.db` (ADR 0002). Descartado: banco só do nativo, como o das rotinas.
- **Uma tabela nova no `edji-routines.db`:** a retenção e o apagar tudo são de outra natureza, e desligar as rotinas não deve parar os sinais. Descartado: `edji-signals.db` próprio.
- **Detectar padrões com o modelo:** mandaria o histórico de lugares e apps ao OpenRouter sem ninguém presente, e cada resposta viria diferente. Descartado: regras fixas no aparelho, no estilo das "contas que se repetem" do `finance/insights.ts`.
- **Criar rotinas sozinho a partir de um padrão:** a rotina nasce ativada e sem confirmação (ADR 0005); um padrão mal lido abriria apps ou mudaria o som por conta própria. Descartado: o padrão vira sugestão, e só o toque da pessoa cria a rotina.
- **Contexto nas instruções:** muda a cada turno e quebraria o cache do provedor. Descartado: vai na mensagem mais nova da pessoa, junto da linha "Agora".
- **Uso de apps sem permissão própria:** não existe; o Android só entrega o histórico de apps com "Acesso ao uso" (`PACKAGE_USAGE_STATS`), que a pessoa liga numa tela das configurações. É o opt-in.

## Decisão

Quatro camadas, cada uma útil e testável sozinha. A pró-atividade vem em duas fases: primeiro sugestões locais, depois o agente em segundo plano, com opt-in próprio.

### Fase 1: registro de sinais e linha "Contexto" (implementada)

- **Plugin `context` ("Contexto")**, **desligado por padrão**, com tela no grupo "Agente". Ligar o plugin é o opt-in do registro: `onEnabledChange` liga ou desliga a gravação no nativo (`setSignalsRecording`). Desligado, nada é gravado e o Wi-Fi e os lugares voltam a ser vigiados só para as rotinas; os sinais guardados ficam até a pessoa apagar.
- **`edji-signals.db`**, só do nativo (`SignalStore`). Uma tabela `signals`: `at`, `kind`, `subject` (endereço, SSID, id do lugar ou pacote) e `label` (nome para mostrar). **Nunca o texto de uma notificação**: dela fica só o app. Apaga o que passa de 60 dias e mantém no máximo 20 mil linhas.
- **Sinais da fase 1**, todos ditos pelo `RoutineEngine` antes de procurar rotinas:

  | `kind` | De onde | `subject` / `label` |
  | --- | --- | --- |
  | `bluetooth.connected`, `bluetooth.disconnected` | `ACL_*` (receiver do manifesto) | endereço / nome |
  | `wifi.connected`, `wifi.disconnected` | callback de rede | SSID / SSID |
  | `place.enter`, `place.exit` | alerta de proximidade | id do lugar / nome |
  | `notification.posted` | `NotificationListenerService` (mesmos filtros das rotinas) | pacote / nome do app |
  | `app.opened` | `UsageStatsManager` (`ACTIVITY_RESUMED`), só com "Acesso ao uso" | pacote / nome do app |

  Notificações do mesmo app com menos de 10 minutos entre si contam como um sinal só, para um app de conversa não empurrar o resto para fora do limite de linhas.

  Com a gravação ligada, o motor vigia o Wi-Fi e **todos** os lugares salvos, mesmo sem rotina. Os apps abertos não chegam por broadcast: o nativo importa os eventos de uso desde a última importação a cada sinal e a cada leitura, no máximo 24 h para trás, pulando o próprio Edji, a tela inicial e repetições seguidas do mesmo app.
- **Fora da fase 1**: carregador, fone com fio e tela ligada. Esses broadcasts não chegam a receivers do manifesto desde o Android 8, só com o app vivo; precisam de outra estratégia (serviço em primeiro plano ou leitura sob demanda). A bateria entra como leitura do momento, sem registro.
- **Permissão nova** `usage_access` ("Acesso ao uso") no grupo novo "Contexto" da aba Permissões, `special`, abrindo `ACTION_USAGE_ACCESS_SETTINGS`.
- **Linha "Contexto"**, montada no JS (`plugins/context/context.ts`, puro) a partir de `currentContext()` do nativo: Wi-Fi atual (lido na hora), aparelhos Bluetooth conectados e desde quando (reconstruídos do registro), último lugar em que entrou sem ter saído, bateria (nível e carregando) e o último app aberto. Ex.: "Contexto do aparelho: no Wi-Fi Casa; Bluetooth conectado a Carro (desde 18:40); bateria 54%, carregando; último app aberto: Spotify às 18:41. Use só se ajudar a responder; não comente sem motivo." Sem nada a dizer, não vai nada. Bluetooth, lugar e último app só contam se começaram nas últimas 24 h.
- **Emenda à ADR 0011:** `TurnStartResult` ganha `addContext`. O despachante devolve as instruções e as linhas de contexto; no chat e na voz elas vão no começo da mensagem mais nova da pessoa, depois da linha "Agora", só para o modelo e nunca guardadas; nas outras origens, no fim das instruções. O plugin `context` só acrescenta no chat e na voz, com o interruptor "Mandar contexto ao agente" ligado (ligado quando o plugin liga).
- **Tool `context.recent`** (`hours`, de 1 a 168; `kind` opcional): os sinais recentes em texto, no fuso local, sem rede. Não é ação de rotina.
- **Tela "Contexto"**: o interruptor de mandar ao agente, o estado de "Acesso ao uso" com o atalho para a permissão, o momento atual, os sinais de hoje e de ontem em lista e "Apagar sinais", que confirma no lugar.

### Fase 2: padrões no aparelho (proposta)

- Detector puro em Kotlin (testável na JVM), rodado uma vez por dia por alarme inexato, sobre o `edji-signals.db`. Regras fixas, sem modelo, por exemplo:
  - **sequência:** sinal A seguido de `app.opened` B em até N minutos, em pelo menos K dias distintos das últimas 4 semanas, e em pelo menos 60% das vezes que A aconteceu ("ao conectar em Carro, abre o Spotify");
  - **horário:** o mesmo sinal na mesma faixa de 30 minutos, em pelo menos K dias úteis ou de fim de semana ("chega em Casa por volta das 19h");
  - **lugar e modo:** chegar a um lugar seguido de mudança de modo de som, quando houver sinal para isso.
- A saída é uma lista de **candidatos** com a regra, a contagem e um rascunho de rotina (gatilho e ação do catálogo da ADR 0005), numa tabela `signal_patterns` com o estado (`new`, `suggested`, `accepted`, `dismissed`). Um descartado não volta por 90 dias.

### Fase 3: sugestões (proposta)

- Um candidato vira uma notificação discreta ("Você costuma abrir o Spotify ao conectar no Carro. Criar rotina?") e um cartão A2UI no chat com "Criar rotina" e "Agora não". No máximo uma sugestão por dia, nunca à noite (22h–8h), e nunca sobre dinheiro, saúde, comida ou corpo (tom neutro, ADR 0017).
- "Criar rotina" abre um turno normal do agente com o rascunho, que passa por `routines__test` e `routines__create`: a pessoa vê a frase da rotina antes. Nada é criado sem o toque.

### Fase 4: agente em segundo plano (proposta)

- Momentos em que o agente pode falar sozinho: um resumo da manhã, ou chegar a um lugar com algo guardado na memória para ele. O agente roda sem ninguém presente, com o contexto e só os tools de leitura.
- **Opt-in próprio**, desligado por padrão, como o das rotinas ("O Edji pode falar sozinho"): manda contexto e memória ao OpenRouter sem a pessoa presente e gasta tokens, que aparecem no Uso com a origem nova `proactive`. Limite diário de mensagens e silêncio à noite. A forma de entrega (notificação que abre o chat) e os momentos ficam para uma ADR própria.

## Consequências

- **Privacidade.** Os sinais (lugares, redes, aparelhos, apps e de quais apps chegaram notificações) são um histórico sensível. Ficam só no aparelho, só com o plugin ligado, por até 60 dias, e a pessoa apaga tudo pela tela. Vão ao OpenRouter, sob o opt-in da chave, só a linha "Contexto" (com o interruptor) e a resposta do `context.recent` quando o modelo chama. As fases 2 e 3 não mandam nada à rede.
- **Bateria.** Vigiar o Wi-Fi e todos os lugares salvos custa o mesmo que uma rotina de Wi-Fi ou de lugar. Importar o uso de apps é uma consulta local por sinal.
- **Hipóteses a verificar no S26**, as mesmas da ADR 0005: entrega do `ACL_*`, do callback de rede e do alerta de proximidade com o app morto, e a suspensão da Samsung. O registro de sinais é o jeito barato de medir isso: basta comparar o registro com o que aconteceu no dia.
- **Retenção do Android:** o histórico detalhado de uso de apps dura poucos dias no sistema; se o Edji ficar dias sem receber nenhum sinal nem ser aberto, os apps desse intervalo se perdem.
- **Evento perdido vira fato velho.** Se um `ACL_DISCONNECTED` ou uma saída de lugar não chegar, o registro acha que a pessoa continua no carro ou em casa. Por isso o momento ignora Bluetooth e lugar com mais de 24 h; dentro desse prazo, o erro chega ao modelo como observação ("use só se ajudar").
- O alerta de proximidade avisa "entrou" quando é registrado com a pessoa já dentro; ligar o plugin em casa grava uma entrada em Casa. Aceito: é verdade.
