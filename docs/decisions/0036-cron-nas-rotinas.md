# 0036: Rotinas em vários horários, com cron

- **Status:** proposta; implementada, testes JS passam e o `CronRules.kt` e seu teste foram compilados e rodados fora do Gradle; **o app Android não foi compilado aqui e nada foi verificado em aparelho**
- **Data:** 2026-12-08
- **Relacionadas:** emenda à [0005](0005-rotinas.md) (gatilho `time`) e à [0019](0019-motor-de-eventos.md) (tabela `timers`)

## Contexto

O gatilho `time` aceitava um horário (`at`) e dias da semana. "Me lembra de beber água às 8h, 12h e 18h" virava três rotinas, e "dia 1 de cada mês" não existia. O Leo quer que o agente agende a mesma rotina para N horários do dia, com crontab, e um tool que traduza o cron para português.

## Decisão

- O gatilho `time` ganha o campo opcional `cron`: 5 campos (`min hora dia-do-mês mês dia-da-semana`), hora local, com listas, intervalos, passos (`*/2`, `8-18/5`), nomes (`jan`, `mon-fri`) e apelidos (`@daily`...). Dia do mês e dia da semana juntos seguem o cron clássico (vale um ou outro). **Máximo de 24 disparos por dia** (minutos × horas), para um erro de digitação não virar um disparo por minuto; expressão que nunca dispara (31 de fevereiro) também é recusada.
- Com `cron`, `at` guarda só o primeiro horário do dia e `days` fica vazio, para quem não conhece o cron (telas e rotinas antigas) ainda mostrar algo. Sem `cron`, nada muda e o JSON salvo é o mesmo de antes: **não há migração**.
- Duas implementações, a mesma regra: `cron.ts` (validação, próximas execuções, descrição) para o agente e a tela, e `CronRules.kt` para o motor planejar o próximo alarme com o JS fechado. `RoutineJson.kt` valida de novo ao salvar. Em `EngineRules.routineTimers` um cron que não passa vira "nunca dispara", sem derrubar os outros timers; o scheduler (uma tabela `timers`, um alarme) não mudou.
- Tool `routines.cron` (`readOnly`): valida, descreve em português ("todo dia às 8h, 12h e 18h", "em dias úteis às 9h30", "a cada 2 horas") e lista as próximas execuções. A skill `create_routine` manda conferir com ele antes de criar e nunca criar uma rotina por horário. A mesma descrição aparece na lista, no detalhe e na frase da rotina (`describeTrigger`, `shortTrigger`).

## Fora do escopo

Fuso diferente do aparelho, segundos, `L`/`W`/`#` do Quartz, editar o cron pela tela (a tela só lê; a pessoa pede ao agente) e recuperar execuções perdidas com o aparelho desligado (o motor já planeja o próximo alarme na volta).
