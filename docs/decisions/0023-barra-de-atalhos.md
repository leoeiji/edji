# 0023: Barra de atalhos inferior

- **Status:** aceita; implementada, nada verificado em aparelho
- **Data:** 2026-12-06
- **Relacionadas:** emenda a [0014](0014-identidade-balao-e-camadas-do-frontend.md) (oitavo estilo de texto, ícones novos) e a [0006](0006-chat-com-historico.md) (navegação além da aba lateral); Figma, página **Rebranding · Balão**, seção 8 (8.1.x e 8.2.x, regras nos painéis 8.1.0 e 8.2.0)

## Contexto

Toda tela fora do chat só era alcançada pela aba lateral (☰): dois toques e uma lista que cresce com cada plugin e grupo. As telas mais usadas (Nutrição, Finanças, Rotinas, Memória) ficavam tão longe quanto Registro.

## Alternativas

- **Trocar a aba lateral por abas embaixo:** o mapa completo (conversas, grupos, telas fixas) não cabe em cinco itens. Descartado: a barra é atalho, não mapa; o ☰ continua igual.
- **Barra fixa, sem escolha:** cada pessoa usa plugins diferentes, e plugins desligados deixariam buraco. Descartado: quatro atalhos escolhidos.
- **Biblioteca de navegação (React Navigation) e de gestos:** dependências novas para o que a `Shell` já faz com estado. Descartado: a barra é um componente de `ui/` e o arrastar usa o `PanResponder` do React Native.

## Decisão

- **Itens.** Conversa sempre primeiro (volta à última conversa aberta; já no chat, rola até a mensagem mais nova), mais até 4 atalhos. Padrão: Nutrição, Finanças, Rotinas, Memória. Um atalho é uma tela (de plugin ligado, Skills ou MCP) ou um grupo com mais de uma tela (hoje só Agente; Saúde com só a Nutrição seria a mesma coisa que ela). Configurações, Permissões e Registro ficam só no ☰.
- **Plugin desligado** sai da barra sem buraco; a escolha guardada o mantém, e ele volta quando religado.
- **Grupos.** O item do grupo abre a última tela usada dele e fica aceso em qualquer tela do grupo; um atalho direto para uma sub-tela vence o grupo. Numa tela de grupo com mais de uma tela, o título ganha ▾ e abre a folha do grupo com as telas irmãs.
- **Tocar no item aceso** volta à raiz da tela (a `Shell` remonta a tela); já na raiz, num grupo, abre a folha do grupo. Como as telas não avisam a `Shell` quando abrem um detalhe, "na raiz" é "nada foi tocado desde que a tela abriu".
- **Editar.** Toque longo na barra e "Editar atalhos" no ☰ (acima de Configurações) abrem a folha "Atalhos": marcar, desmarcar e arrastar pela alça; cada mudança é guardada na hora. No ☰, o que está na barra leva a etiqueta "na barra".
- **Quando aparece.** Em todas as telas do app. Some com o teclado aberto (o compositor fica colado no teclado). A voz em tela cheia é a sessão nativa, fora da `Shell`, então a barra nunca aparece nela.
- **Visual.** `ui/TabBar`: 64 px acima do inset da navegação, filete de 2 px em `surface` por cima, item aceso com pílula 56×32 em `accent` e o canto da pessoa, ícone em `onAccent`; os outros em `muted`. A pílula é uma só para a barra, sempre em `accent`: ao trocar de item ela desliza até o novo com mola e estica no caminho, e o ícone só acende (em `onAccent`) quando ela chega, com um pulinho, para nunca ficar mint sobre o fundo; trocar de aba no meio do caminho parte de onde ela está; na primeira vez, ou voltando de nenhum item aceso, ela aparece no lugar; com "reduzir movimento" ela só pula. Acender uma pílula transparente por item perdia os cantos no Android (ficava um retângulo). Sequência e regras no Figma, 8.3.0 e 8.3.1. Rótulo no estilo novo `tab` (12 px semibold), o oitavo da escala; o aceso muda só a cor, porque uma família por peso pediria um nono estilo. Ícones novos no grid 24 de `View`: `chat`, `apple`, `wallet`, `clock`, `memory`, `bars`, `mic`, `context`, `plug`, `grid` e `drag`. `ui/DragList` (lista que reordena) e `ui/Checkbox`.
- **Acessibilidade.** `tablist`/`tab` com `selected`; o toque longo tem a dica "Toque longo para editar os atalhos"; a alça de arrastar é `adjustable`, com "Subir" e "Descer".
- **Dados.** `app_settings` no `edji.db`: `shortcuts` (lista JSON de chaves, `group:<id>` para grupos) e `shortcuts.last.<grupo>`. Lógica pura em `navigation/shortcuts.ts`, testada.

## Consequências

- Nada sai do aparelho; nenhuma permissão nova.
- O Figma mostra Finanças como grupo (Gastos e Investimentos, seção 5b); enquanto Investimentos não existir, Finanças é uma tela só, sem ▾.
- Cada tela perde 64 px de altura fora do teclado.
- **A validar em aparelho:** o arrastar dentro da folha (o `ScrollView` da `Sheet` não pode roubar o gesto), a barra sumindo com o teclado no S26 e o toque longo com o TalkBack.
