# 0012: Memória do agente

- **Status:** aceita; nada verificado em aparelho
- **Data:** 2026-11-29
- **Relacionadas:** emenda a [0004](0004-agente-com-ai-sdk-e-openrouter.md) e [0011](0011-hooks-do-agente.md) (origem `memory`); [0003](0003-arquitetura-de-plugins.md), [0006](0006-chat-com-historico.md), [0008](0008-metricas-de-uso.md), [0010](0010-skills-do-agente.md)

## Contexto

Cada conversa começava do zero: o agente não sabia onde a pessoa mora, do que ela gosta nem o que aconteceu na semana. A proposta foi uma memória semântica com uma parte estruturada e outra vetorial, guardada no aparelho.

## Alternativas

- **Dados divididos entre um banco estruturado e um vetorial:** duas fontes da verdade, sem transação comum nem apagar em cascata. Descartado: tudo é linha no SQL, e o vetor é só um índice sobre elas.
- **sqlite-vec (`vec0`):** o `expo-sqlite` já traz a extensão (`withSQLiteVecExtension`), mas ela não foi testada no aparelho e não carrega no `node:sqlite` dos testes. Na escala de uma pessoa (milhares de linhas), o `vec0` faz força bruta do mesmo jeito. Fica para depois, como acelerador, se a busca ficar lenta.
- **Fatos com substituição (`superseded_by`):** exigiria que o agente soubesse que o fato antigo existe. Se ele não visse, sobrariam dois fatos ativos se contradizendo, sem ninguém notar. Descartado: só se acrescenta, e a leitura resolve.
- **Busca automática antes de cada turno (RAG):** o embedding da pergunta seria uma ida e volta à rede antes do primeiro token em todo turno de voz. Descartado por ora: a busca é um tool.
- **Modelo de embedding local:** combina com "local o máximo possível", mas custa centenas de MB e um runtime nativo novo. Descartado por ora, por decisão: embeddings pela OpenRouter.

## Decisão

- **Plugin `memory`**, ligado por padrão, com tela no grupo "Agente". Tabelas no `edji.db`:
  - `memory_items`: fatos (`fact`, algo duradouro sobre a pessoa) e acontecimentos (`event`, com o dia `occurred_on`, pessoas e lugar), com a origem (`user`, quando a pessoa pediu, ou `auto`) e os ids da conversa e da mensagem, sem chave estrangeira: apagar a conversa mantém a memória.
  - `memory_fts`: FTS5 mantido por gatilhos, com `unicode61 remove_diacritics 2` ("sao paulo" acha "São Paulo"). O FTS5 já vem ligado no `expo-sqlite`.
  - `memory_embeddings`: o vetor como BLOB de `Float32`, com o modelo e a dimensão. Mudar de modelo é só reindexar: o que não tem vetor do modelo atual ganha um na próxima busca, até 64 por vez.
  - `memory_settings`: o interruptor "Aprender com as conversas".
- **Só acrescentar.** Nada é substituído. Na leitura, se dois fatos se contradizem, vale o mais novo. Apagar é sempre a pessoa quem pede (`memory.forget`, a tela).
- **Perfil no `turn.start`**, só para `chat` e `voice`. Lê o SQLite local, sem rede. Leva a data de hoje e os fatos mais novos (até 60 ou 3 mil caracteres), escritos do mais antigo ao mais novo, para que o mais novo fique por último. Se sobram fatos, uma linha aponta para `memory__search`. O perfil é **congelado por conversa**: entram só os fatos anotados antes do início dela, para as instruções não mudarem a cada turno e o cache do provedor funcionar. O que foi aprendido durante a conversa já está no histórico dela. Rotinas e o modelo leve não recebem o perfil.
- **Tools**, nenhum deles ação de rotina:
  - `memory.remember` (`kind`, `text`, `date`, `people`, `place`): quando a pessoa pede.
  - `memory.forget` (`id`).
  - `memory.search`: busca híbrida, FTS5 e cosseno sobre os vetores, juntos por RRF (k = 60). Só aqui o embedding da consulta vai à rede, e só quando o modelo decide buscar.
  - `memory.events` (`from`, `to`, `person`): consulta por data, sem rede.
- **Skill `memory.use`:** quando buscar, quando anotar e quando esquecer, e o que nunca anotar.
- **Extração automática no `turn.end`**, depois da resposta e sem atrasá-la. O modelo leve recebe o texto da pessoa, a resposta e a mensagem do assistente antes dela (só para entender a que a pessoa respondeu), a data e as memórias já conhecidas (60 fatos e 20 acontecimentos), e devolve JSON com no máximo 3 itens, cada um com o trecho exato da fala da pessoa que o sustenta (`quote`). O código descarta o item cujo trecho não está no texto da pessoa, que traz um número que ela não disse (a conta do assistente) ou que começa com "você"/"seu". Na primeira rc, só com as instruções, o modelo anotou o andamento da tarefa, deduções, contas do assistente e respostas curtas fora de contexto ("sem problemas em inglês"). Nunca recebe anexos nem resultados de tool. Requisitos: origem `chat` ou `voice`, conversa guardada, resposta `done`, interruptor ligado, chave e modelo leve. **Sessão de voz não guardada não vira memória.** Texto já conhecido (sem diferenciar maiúsculas e acentos) é descartado.
- **Origem `memory`** em `HookSource` e `UsageSource`: a chamada do modelo leve conta no Uso como "Memória · modelo leve". Ela roda sem hooks, para não disparar a si mesma.
- **Embeddings pela OpenRouter:** `openai/text-embedding-3-small`, pedindo 512 dimensões (fica guardada a dimensão que vier). Sem chave, a busca é só por texto.
- **Tela:** a busca da tela é só FTS, no aparelho. O detalhe mostra as memórias "parecidas" a partir dos vetores já guardados, sem rede, para a pessoa apagar a antiga se quiser. Também dá para editar o texto (o vetor antigo é apagado) e "Esquecer tudo".

## Consequências

- **Privacidade, sob o opt-in da chave.** Com a chave preenchida, vão à OpenRouter:
  - o texto de cada memória e de cada busca, para o embedding;
  - o texto de cada turno guardado e a mensagem do assistente antes dele, para o modelo leve, se o interruptor estiver ligado.

  As memórias ficam só no aparelho. Hooks de outros plugins não veem a extração.
- **Custo:** uma chamada do modelo leve por turno guardado, mais embeddings baratos. Os embeddings ainda não entram nas métricas da 0008, que contam passos de modelo de linguagem.
- **Duplicatas e contradições** vão aparecer na tela. A pessoa resolve, com a ajuda das "parecidas". Se incomodarem, o próximo passo é uma consolidação periódica pelo modelo leve.
- **A validar no aparelho:** FTS5 e BLOB no `expo-sqlite`; o tempo de uma busca com alguns milhares de vetores em JS; se o `dimensions` chega ao modelo pela OpenRouter; o custo da extração.
- **Em aberto:** sqlite-vec como acelerador, modelo de embedding local, fixar um fato antigo no perfil e uma consolidação periódica.
