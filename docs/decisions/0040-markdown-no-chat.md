# 0040: Markdown nas respostas do chat

- **Status:** proposta; implementada, testes JS e typecheck passam; **nada verificado em aparelho** (a renderização só passa pelo typecheck, como o resto da `ui/`)
- **Data:** 2026-12-08
- **Relacionadas:** emenda à [0006](0006-chat-com-historico.md) (chat) e à [0014](0014-identidade-balao-e-camadas-do-frontend.md) (camadas e estilos de texto)

## Contexto

A resposta do agente ia direto para um `<Text>`: o link `[17 conversas](https://mail.google.com/...)` aparecia com a URL inteira (conversa do Gmail do Leo), e `**negrito**` e listas chegavam com os símbolos. As instruções do chat mandavam não usar markdown, mas os modelos usam mesmo assim.

## Decisão

- **Sem dependência nova.** `react-native-markdown-display` está parada e traz o `markdown-it`; `marked` parseia o texto todo a cada token e ainda precisa de renderer. O parser próprio é pequeno, puro e testado, e usa só `Text` e os estilos do tema.
- `ui/markdown/` (fica em `ui/` porque as camadas não deixam `ui/` importar `core/`): `inline.ts` (links, negrito, itálico, tachado, código inline, URL solta), `parse.ts` (parágrafos, títulos, listas com aninhamento, citações, blocos de código, tabelas, linha) e os componentes `Markdown`, `Blocks`, `Spans` e `Table`. O `ReplyMessage` usa o `Markdown`.
- **Links**: só `http`, `https`, `mailto` e `tel` (`safeUrl`); qualquer outro esquema (`javascript:`, `intent:`, `file:`) vira só o rótulo. Abrem com `Linking.openURL`.
- **Streaming**: o que ainda não fechou aparece como texto (`**negri`, `` `cod ``, tabela sem a linha de separação); um link que está chegando (`[rótulo](https://...` sem `)`) mostra só o rótulo, para a URL não piscar. Cada bloco guarda o texto de origem (`Chunk.raw`) e o `ChunkView` só redesenha o bloco cujo texto mudou.
- **Visual**: negrito em `label`, itálico por `fontStyle` (a Bricolage embutida não tem itálico; o Android sintetiza), link na cor `accent` sublinhado, código e tabelas em `surface` com `radius.control`, título `#` em `title` e os demais em `label`. Resposta de um parágrafo sem marcação mantém o tipo `speech`; qualquer marcação vai para `body`.
- **Tabela**: largura de cada coluna pelo maior texto (o React Native não tem layout automático), com rolagem horizontal. Bloco de código também rola.
- As `CHAT_INSTRUCTIONS` passam a dizer o que o chat mostra (links, negrito, listas, código, tabela) e a evitar títulos, imagens e HTML.

## Fora do escopo

Imagens, HTML, lista de tarefas (`[ ]`), notas de rodapé, realce de sintaxe, copiar bloco de código, o balão da pessoa (continua texto), o Feed (tem blocos próprios, ADR 0030/0032), a voz (fala o texto) e as rotinas.
