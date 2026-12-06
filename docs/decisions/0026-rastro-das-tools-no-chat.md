# 0026: Rastro das tools no chat

- **Status:** aceita; implementada, nada verificado em aparelho
- **Data:** 2026-12-06
- **Relacionadas:** emenda a [0006](0006-chat-com-historico.md) (tools em cartões), [0010](0010-skills-do-agente.md) (linha "Leu a skill") e [0020](0020-agenda-completa.md) (Desfazer no cartão); Figma, página **01 · Chat**, seção **1b. Rastro das tools** (1.7.1 a 1.7.5, regras no 1.7.0)

## Contexto

Cada chamada de tool era uma linha (ou cartão) entre a pergunta e a resposta. Uma resposta com quatro tools empurrava o texto quatro linhas para baixo, e a conversa virava um registro técnico.

## Referências

- ChatGPT: raciocínio e tools agrupados num "Worked for Ns" fechado; reclamam quando as tools escapam do grupo ([fórum da OpenAI](https://community.openai.com/t/tool-calls-are-being-dumped-outside-the-worked-for-section/1399987)).
- Claude Code e Qwen Code: um lote de tools vira um rótulo curto ([desenho do Qwen Code](https://qwenlm.github.io/qwen-code-docs/en/design/tool-use-summary/tool-use-summary-design/)).
- Perplexity (passos ao vivo que fecham) e Cursor (linha do tempo que abre), no padrão [Progress Steps](https://aiuxplayground.com/pattern/status-steps).
- [Smashing Magazine, mai/2026](https://smashingmagazine.com/2026/05/practical-interface-patterns-ai-transparency/): Living Breadcrumb e Partial Success Breakdown.

## Alternativas

- **Rótulo escrito pelo modelo leve** (como o Claude Code): custa uma chamada por resposta e chega depois. Descartado: o resumo sai dos nomes dos plugins, sem modelo.
- **Esconder as tools de vez:** some a pista do que o Edji fez e das falhas. Descartado.

## Decisão

- **Trabalhando:** nenhuma linha nova. O Balão "Pensando..." diz o passo que roda (`Tool.doing`, ex.: "Somando os gastos..."; sem ele, "Plugin · Ação...") e deixa um ponto por passo feito.
- **Rastro:** as chamadas seguidas de uma resposta viram uma linha (`ChatRow` `trail`): pegadas (até três `Mark`), os plugins ("Agenda e Gastos"; skills lidas só dão nome quando são tudo) e "4 passos · 3,8 s" (`core/trail.ts`). Texto no meio começa outro rastro.
- **Aberto:** um passo por chamada num trilho, com o tempo; tocar no passo mostra o nome técnico, a entrada e a resposta. Ler skill continua sem abrir (ADR 0010).
- **Falha:** a última pegada fica vermelha e a linha diz "1 de 4 falhou", mesmo fechada.
- **Recibo:** chamada concluída com `undo` (ADR 0020) também ganha um recibo abaixo da resposta (`receipt`), com o que mudou e Desfazer; desfeito, "Desfeito".
- **Fora do rastro:** a aprovação (ADR 0013) segue como o Balão perguntando; telas A2UI (ADR 0016) ficam no lugar e cortam o rastro; o `ui.show` não vira passo.
- A voz não muda.

## Consequências

- `ToolCall` só desenha a aprovação; `Trail`, `Receipt` e `ui/Dot` são novos; `SkillRead` saiu.
- Tool novo pode declarar `doing`; sem ele, o Balão usa o rótulo.
