# 0036: Comandos de barra no chat

- **Status:** aceita; implementada, nada verificado em aparelho
- **Data:** 2026-12-08
- **Relacionadas:** emenda a [0006](0006-chat-com-historico.md) (o composer) e, nas fases 2 e 3, a [0003](0003-arquitetura-de-plugins.md) e [0010](0010-skills-do-agente.md); Figma 01 · Chat, seção 1d, direção A

## Contexto

A pessoa quer comandos como os do Claude Code: digitar `/` no chat e escolher. Três direções de autocomplete foram desenhadas (A lista acima do composer, B chips sobre o teclado, C botão `/` e folha). A pessoa escolheu a **A**.

## Decisão

- **Dois tipos, sempre separados na lista.** *Ações do app* rodam no aparelho, na hora, sem chamar o modelo e sem deixar mensagem na conversa (`/novo`). *Pedidos ao Edji* viram uma mensagem da pessoa que o agente executa (`/post`); a bolha mostra o que foi digitado e o modelo recebe o texto expandido. A lista tem um grupo para cada tipo, e cada linha leva uma tag ("Ação", ou a origem: plugin, "Seu").
- **Ações do app** (`core/commands.ts`, puro e testado): `/novo`, `/modelo`, `/uso`, `/tema [claro|escuro|sistema]`, `/apagar` (pede confirmação) e `/ajuda` (abre a lista). Os efeitos rodam no `Shell` (`useChatCommands`), que já tem a conversa, a folha de uso, o seletor de modelo e o tema.
- **Pedidos ao Edji** vêm de dois lugares. Os **plugins** declaram `Plugin.commands` (`name`, `description`, `arg`, `prompt`; validados no `validatePlugins`, ligados só com o plugin ligado): hoje `/post` (Feed), `/rotina` (Rotinas), `/pesquisar` (Pesquisa), `/gasto` (Finanças), `/comi` (Nutrição) e `/lembrar` (Memória). Os **da pessoa** ficam em `user_commands` (`edji.db`, schema `_commands`, até 50): nome (`[a-z][a-z0-9_]{0,23}`, nunca repetido de ação ou de plugin ligado), descrição e texto com `$ARGUMENTS`. Sem `$ARGUMENTS`, o que se digita vai no fim do texto; sem nada digitado, o texto manda o agente perguntar o que falta.
- **Como o pedido entra na conversa.** A mensagem é uma parte `action` com `surfaceId: 'command'`: o chat mostra o que foi digitado (`/resumo semana`) e o modelo lê o texto expandido (`actionText`). Nada novo no banco.
- **Autocomplete (direção A).** Com o texto só `/` ou `/nome` (sem espaço, sem anexos, sem resposta em andamento), a lista aparece acima do composer com dois grupos e uma tag por linha ("Ação", o nome do plugin ou "Seu"). Tocar numa linha roda a ação ou envia o pedido; se o comando leva argumento, escreve `/nome ` e espera. Enviar roda o comando exato digitado ou, se só um nome está sendo digitado, a primeira sugestão (`/mo` roda `/modelo`). Um `/` sozinho não roda nada, e qualquer outro texto, inclusive `/nome-que-não-existe`, segue como mensagem normal. O botão `/` ao lado do `+` abre a mesma lista.
- **Tela "Comandos"** (grupo Agente da aba lateral): ações e pedidos de plugins só para ler, e os da pessoa para criar, editar e apagar.
- **O agente cria comandos.** Tools do núcleo `commands.list`, `commands.create`, `commands.update` e `commands.delete` (não são de plugin nem `routineAction`) e a skill `system.write_command`. O agente só escreve pedidos da pessoa: não cria ações do app nem comandos de plugin, e nenhuma tool executa um comando; só a pessoa, digitando.
- **Segurança.** Só o texto que a pessoa digita no composer dispara comando. Anexo, notificação, resposta de tool e o próprio modelo nunca disparam.

## Fora desta decisão

- A gaveta do acesso rápido (ADR 0034) é Kotlin e a lista de comandos vive no JS; levar os pedidos para lá fica para depois.
- As direções B (chips) e C (folha de busca; só o botão `/` entrou).

## A validar em aparelho

- A lista acima do composer com o teclado aberto, em tela pequena.
- `/tema` trocando o tema sem recarregar a conversa.
- `/modelo` abrindo o seletor sobre o chat.
- O agente criando um comando (`commands.create`) e ele aparecendo na lista sem reabrir o chat.
