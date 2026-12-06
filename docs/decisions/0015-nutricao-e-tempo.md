# 0015: Nutrição, o grupo Saúde e o tempo do agente

- **Status:** aceita; nada verificado em aparelho
- **Data:** 2026-12-01
- **Relacionadas:** emenda a [0003](0003-arquitetura-de-plugins.md) (grupo `health`, `keepOutOfMemory`), [0004](0004-agente-com-ai-sdk-e-openrouter.md) (linha "Agora"), [0011](0011-hooks-do-agente.md) e [0012](0012-memoria.md) (`turn.end` com os tools chamados); [0009](0009-anexos-no-chat.md), [0010](0010-skills-do-agente.md)

## Contexto

A pessoa quer contar ao Edji o que comeu e ver o dia por refeição, contra as metas do plano da nutricionista, que chega em PDF. As telas foram desenhadas antes no Figma (seção 5c). Lá ficaram decididas estas regras:

- comida e plano não viram memória;
- o plano só é salvo pelo botão da tela;
- os painéis são fixos;
- o plano pode ter qualquer número de refeições, e há uma linha "Fora do plano";
- fibra é meta mínima.

O agente também não sabia que dia nem que horas eram. Só a memória dizia o dia, congelado no início da conversa e ausente nas rotinas.

## Alternativas

- **O modelo calcula os macros:** é rápido de fazer, mas os números variam entre respostas e não dá para conferir. Descartado: o modelo escolhe o alimento e os gramas, e o app faz a conta.
- **TBCA (USP):** é maior que a TACO, mas usar a base dentro de outra ferramenta exige licença paga, segundo o Jornal da USP. Descartada.
- **TACO dentro do SQLite, com FTS5:** são 597 nomes. Uma busca em memória, com apelidos, resolve e não precisa copiar a tabela para o banco. Fica para quando houver outras fontes.
- **Fontes de rede (código de barras, web):** precisam de opt-in próprio, e os termos da Open Food Facts não foram verificados. Ficam para depois, atrás do mesmo contrato de busca.
- **Um tool que salva o plano:** descartado por decisão. Um PDF mal lido viraria meta sem ninguém conferir.
- **"Agora" como plugin:** desligar um plugin apagaria o relógio do agente. A linha vai no núcleo; as contas de datas vão num plugin.

## Decisão

### Agora e tempo

- **Linha "Agora" no núcleo.** Toda chamada de modelo (chat, voz, rotina e modelo leve) recebe dia da semana, data, hora e fuso, recalculados a cada turno. No chat e na voz, a linha vai no começo da mensagem mais nova da pessoa, só no que é mandado ao modelo (não é guardada): as instruções e as mensagens anteriores ficam idênticas de um turno para o outro, e o cache do provedor continua valendo para a conversa inteira. Nas rotinas e no modelo leve, que não têm histórico, ela fecha as instruções. As datas locais ficam em `core/dates.ts`, sem `Intl` e sem `Date.parse`; o `parseOccurredAt` das finanças foi movido para lá. O perfil da memória deixou de trazer "Hoje é".
- **Plugin `time`:** só tools, sem tela, tabelas nem rede.
  - `time.resolve`: dia da semana próximo ou passado, da semana atual ou da que vem; dia do mês; deslocamento em dias, semanas ou meses, com o fim de mês ajustado.
  - `time.between`: dias, semanas, dias úteis ou horas entre duas datas ou dois horários.
  - `time.add`: soma de minutos e horas a um horário.
  - `time.calendar`: dia da semana, semana ISO, dia do ano e fim do mês.
  - `time.holidays`: feriados nacionais e pontos facultativos federais, com a Páscoa calculada.

  Os parâmetros são estruturados: o modelo traduz a frase, e o app faz a conta. A conversão entre fusos fica de fora até confirmar que o Hermes tem `Intl` com fusos.

### Nutrição

- **Plugin `nutrition`**, ligado por padrão, primeiro item do grupo **"Saúde"** da aba lateral (`PluginView.group: 'health'`, depois do grupo Agente).
- **Tabela TACO** (4ª ed., NEPA/Unicamp), embutida em `data/taco.ts`:
  - **Origem:** gerada por `app/scripts/taco.py` a partir da planilha oficial, com 597 alimentos e valores por 100 g.
  - **Valores ausentes:** "NA", "*" e células vazias viram `null`, ou seja, desconhecido. "Tr" vira traço, que soma como zero mas fica marcado. Nenhum dos dois vira zero por engano.
  - **Licença:** "É permitida a reprodução total ou parcial do material, desde que seja citada a fonte". A fonte aparece na aba Plano e no README.
- **Busca no aparelho:**
  - **Ordem:** primeiro os alimentos da pessoa, depois os apelidos ("arroz branco" leva a "Arroz, tipo 1, cozido"; "macaxeira" e "aipim" levam a mandioca), depois os nomes da TACO por palavras, aceitando prefixo e plural.
  - **Preparo:** quando a pessoa não diz o preparo, a forma cozida ou grelhada vem antes da crua.
- **Conta no app:**
  - **Com ref:** o modelo manda um `ref` de `nutrition__find_foods` e os gramas, e o app multiplica.
  - **Sem ref:** alimento que a tabela não tem leva a estimativa do modelo para a porção inteira, guardada com `source: 'estimate'` e marcada nas telas.
  - **Registro congelado:** cada item guarda os números e a base por 100 g. Mudar a tabela não muda o passado, e corrigir a quantidade refaz a conta.
- **Porções:**
  - **Anotar antes de perguntar:** quantidade não dita é anotada com uma porção comum (`assumed`).
  - **Uma pergunta só:** depois, o agente faz uma única pergunta, sobre até três itens. Sem resposta, a estimativa fica. Isso está na skill `nutrition.log_meal`.
- **Plano:**
  - **Rascunho do PDF:** a skill `nutrition.read_plan` monta um rascunho com `nutrition.draft_plan`. Nenhum tool ativa o plano; só o botão "Salvar plano" da tela faz isso.
  - **Metas à mão:** só pela tela.
  - **Metas de cada dia:** um plano novo começa no dia em que é salvo, e o anterior termina na véspera. Cada dia usa o plano que valia nele.
  - **Apagar o plano:** encerra o plano a partir de hoje e mantém os registros.
  - **Kcal das refeições:** a kcal de cada refeição do plano é uma estimativa e aparece como "estimado".
- **Refeições:**
  - **Origem:** vêm do plano, em qualquer número. Sem plano, valem Café da manhã, Almoço, Lanche e Jantar.
  - **Fora do plano:** essa linha fica sempre no fim.
  - **Qual refeição:** nome exato primeiro. Uma palavra que serve para várias refeições ("lanche") escolhe a mais próxima do horário. Sem nome, vale a refeição a até duas horas. O resto vai para "Fora do plano".
- **Fibra** é meta mínima ("Fibra mín.").
- **Semana:**
  - **Dias fechados:** a média e o saldo contam só os dias que já terminaram e têm registro.
  - **Saldo:** é a meta menos o anotado. Negativo quer dizer que passou da meta.
- **Telas fixas:** Hoje, Semana e Plano têm os mesmos blocos no mesmo lugar em qualquer estado.
  - **Barras:** cada barra tem a meta num traço a 80%, então passar da meta aparece sem mudar o layout. A barra é o `GoalBar` de `ui/`.
  - **Repetir:** tocar numa refeição vazia abre "Repetir de outro dia".
- **Fora da memória:** todo tool do `nutrition` declara `keepOutOfMemory`. O `turn.end` passou a trazer os tools chamados (`tools`) e o sinal `keepOutOfMemory`, e a extração da memória pula esses turnos. O prompt da extração e o `memory.remember` também recusam comida e dieta, para os turnos em volta de um registro.

## Consequências

- **Rede:** a nutrição não abre destino novo. O texto da conversa e o PDF anexado já iam ao OpenRouter pelo opt-in da chave. A busca na TACO, as contas e o plano ficam no aparelho.
- **Conversa no histórico:** o que foi dito sobre comida continua guardado, se a pessoa guarda conversas. Só não vira memória.
- **Fora desta decisão:** código de barras, busca na web e tabela de medidas caseiras dependem de aprovar fontes e conferir termos de uso. Sem medidas caseiras, o modelo converte "1 concha" para gramas.

## Emenda: `0.4.0-rc.10`

- **Relatório para a nutri:**
  - **Onde:** a Semana abre uma folha com nome opcional (lembrado em `nutrition_settings`), período (esta semana, desde o plano atual, até 92 dias, ou os últimos 30 dias), formato (PDF ou CSV) e "Incluir o que comi em cada refeição".
  - **Arquivo:** o PDF é impresso de HTML no aparelho (`expo-print`), com as cores claras (`PRINT_THEME`) e a TACO citada no rodapé. O CSV tem uma linha por item, `;` e vírgula decimal, com BOM para o Excel.
  - **Compartilhar:** o arquivo fica no cache do app, e só sai dele pela folha de compartilhar do Android (`expo-sharing`), na hora em que a pessoa escolhe.
  - **Testes:** o HTML e o CSV são funções puras, testadas.
- **Lembrete de anotar:**
  - **Tool:** `nutrition.remind_if_missing` (`meal`) é a única ação de rotina do plugin. Ele lê o dia e devolve `notify` só quando a refeição está vazia.
  - **Notificação:** `ToolResult.notify` passou a ser mostrado como notificação quando uma rotina chama o tool com `run_tool`. Assim a "condição" mora no tool, sem mudar o motor de rotinas em Kotlin.
  - **Criação:** o agente cria a rotina (horário → `run_tool`), seguindo a skill `nutrition.log_meal`.
- **Foto do rótulo:** a skill `nutrition.read_label` lê a tabela nutricional do anexo, converte para 100 g e mostra os valores. Só guarda com `nutrition.add_food` depois que a pessoa confirma, e a conferência de plausibilidade do app continua valendo.
- **"Contar o que comi":** o botão principal do Hoje fica preso embaixo (`Screen` ganhou `footer`) e abre uma conversa nova. O plugin pede isso pelo tópico `OPEN_CHAT` de `core/events`, que só a `Shell` escuta, porque plugin não importa feature.
- **Corrigir item:** tocar num item do detalhe abre uma folha com a quantidade (recalculada pela base congelada, `correctQuantity`, a mesma do `nutrition.update_item`), a refeição e "Apagar".
- **A validar em aparelho:**
  - **Fuso:** a linha "Agora" com o fuso do aparelho.
  - **Leitura do PDF:** com o modelo escolhido.
  - **Desempenho:** a busca e as telas.
  - **Hermes:** os nomes de dia sem `Intl`.

## Emenda: tela "Diário" (Figma 06, seção 5i, direção A)

- **Por quê:** a tela tinha quatro abas (Hoje, Semana, Plano, Alimentos) e sete folhas ou subtelas. Também mostrava detalhes internos ("Fora do plano" fixo, saldo com a fórmula, "dias fechados", meta a 80% da barra) e repetia o mesmo bloco de cinco barras em três lugares. A direção aceita segue o Painel das Rotinas (ADR 0029): uma tela, menos informação por tela, cor só como acento.
- **Hoje (A1):** a faixa de 7 dias com um ponto nos dias com registro (as setas andam uma semana) substitui a aba Semana. As kcal ficam contra a meta com uma barra fina, e os macros aparecem numa linha. A lista densa de refeições mostra as do plano: a anotada traz os itens e as kcal; a vazia aparece só com o nome, e a primeira vazia depois da última anotada, no dia de hoje, é "Próxima, pelo plano". "Fora do plano" só aparece quando tem algo dentro (`diaryRows`). Embaixo ficam presas a linha do plano (`PlanRow`) e a barra de comando (`AskBar` em `ui/`), que manda o texto por `askEdji` ou, vazia, abre o chat.
- **Refeição (A2):** a folha de propriedades com os macros numa linha, os itens (tocar corrige) e os botões Mover (a refeição inteira) e Apagar (confirma no lugar).
- **Plano (A3):** chega-se pela linha fixa da tela Hoje. A folha tem as metas, as refeições com os horários, os recados e "Mais": Meus alimentos, Relatório para a nutri, Trocar plano (abre o chat para anexar o PDF) e as metas à mão. O rascunho do PDF também é conferido e salvo aqui. Sem plano, a linha vira "Mandar o plano da nutri" (A1b). A citação da TACO fica no rodapé do Plano.
- **Saem:** as abas Semana e Alimentos, o saldo da semana e o bloco de barras na tela do plugin. As barras (`Summary`, `MealList` e `MealCard`) continuam só nos cartões do chat (ADR 0016).
