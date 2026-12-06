# 0014: Identidade Balão, tokens e camadas do frontend

- **Status:** aceita; verificada em emulador (Android 16, claro e escuro), **não verificada em aparelho**
- **Data:** 2026-12-01
- **Relacionadas:** emenda a [0004](0004-agente-com-ai-sdk-e-openrouter.md) e [0006](0006-chat-com-historico.md) (a roda de voz); [0002](0002-stack-react-native-expo.md), [0010](0010-skills-do-agente.md) (cores de origem), [0013](0013-conexoes-mcp.md)

## Contexto

Com nove telas e quatro plugins, o frontend cresceu sem um sistema: 34 cores no tema (14 usadas uma ou duas vezes), 19 tamanhos de texto, 17 raios e cerca de 16 desenhos de botão. Cada arquivo montava os próprios botões, campos, folhas e cartões; `Section` existia igual em dois plugins e a folha inferior em quatro lugares. A identidade também era genérica: barras num círculo e Roboto.

## Alternativas

- **Só reduzir cores e cantos sobre o mesmo desenho** (quatro versões): descartada pelo dono por não ter identidade.
- **Outras ideias de identidade** (abas que nascem da borda do botão lateral, equalizador, comanda com carimbo) e **mascotes ilustrados** (lobo-guará, bem-te-vi, bloco de notas): descartados. O que ficou foi um mascote de três formas.
- **Kanji ou hiragana no logo:** descartado.
- **Biblioteca de componentes pronta** (Paper, Tamagui): traz o próprio visual e mais uma dependência para o que são cerca de 25 componentes pequenos.
- **`react-native-svg` para os ícones:** dependência nativa para 14 ícones; com `View` deu para desenhar todos.
- **ESLint para as regras de camada:** o projeto ainda não tem; um teste de Jest cobre as mesmas regras sem ferramenta nova e já roda no CI obrigatório.

## Decisão

### Identidade

- **O Edji é um balão de fala com dois olhos**, sempre três formas. Um humor só move e estica as formas (`ui/edji/moods.ts`; cópia nativa em `BalloonShape.kt`). Ele olha para a direita, o lado do botão. Um Edji grande por tela.
- **O canto diz quem fala:** canto reto à esquerda é o Edji (fala, cartões, interruptores); à direita é a pessoa (mensagens, campos, botões). `speakerCorners()`.
- **Fala (`Speech`):** o que importa na tela vai dentro do corpo dele, com os olhos no canto: pensando, aprovação, erro, resumo do mês, memória.
- **Seis cores** (branco, névoa, pinho, mint, musgo e vermelho), mais as do tema escuro. Telas usam papéis (`accent`, `speech`...), nunca a cor. Vermelho só em erro e apagar. Gráficos usam um tom só: cheio, contornado ou em passos misturados no token. Emenda (dez/2026): gráficos que separam categorias, como a folha "Esta conversa" do uso de tokens (Figma 1c), usam um matiz por categoria, fora do vermelho.
- **Sete estilos de texto**, com a Bricolage Grotesque (OFL) embutida no build pelo plugin `expo-font`; nada é baixado em execução. Uma família por peso, porque o Android falsifica o negrito de família própria com `fontWeight`. Vale no lugar da fonte do sistema. Resposta curta do chat usa `speech`; acima de 140 caracteres, `body`.
- **Voz em tela cheia mint**, no lugar da folha com a roda: pedido no alto, Balão embaixo, e a resposta dentro do corpo dele. Os turnos anteriores recolhem em balões pequenos. Sem fundo para tocar, o fechamento é o botão "Fechar" ou voltar. Isso muda a regra anterior de mint só sobre superfície escura.
- **Apagar** é sempre vermelho contornado e confirma no lugar (`Confirm`); os `Alert` do sistema saíram.
- **Ícone:** o Balão. Gerado por `app/scripts/icons.swift`, com o fundo só pela cor (a imagem azulada do template saiu).
- **Barra de status e notificações:** `ic_edji_status.xml`, uma cor só com os olhos vazados. Antes ia o ícone do app, que o Android pinta inteiro de branco.
- **Splash:** a do sistema (`expo-splash-screen`) mostra o Balão pequeno sobre mint (noite, no escuro); o `SplashArt` começa do mesmo tamanho e lugar, cresce até encher a base da tela sob o nome e dá lugar ao app. O Android 12+ não aceita arte inteira na splash do sistema. São cerca de 1,2 s só na abertura comum: link (como o da sessão de voz) ou movimento reduzido vão direto.

### Camadas

| Camada | O que tem | Pode importar |
| --- | --- | --- |
| `theme/` | paleta, papéis de cor, tipografia, espaços, raios | só ela mesma |
| `ui/` | componentes sem dados do app, pelo índice `@/ui` | `theme/` |
| `features/<área>/` | tela, componentes e hooks de uma área; `shell/` abre as outras | `ui/`, `theme/`, `hooks/`, `core/`, `agent/` |
| `plugins/<id>/` | o mesmo, por plugin | igual, nunca outro plugin nem feature |
| `hooks/` | hooks usados por mais de uma área | `core/`, `agent/` |
| `core/`, `agent/` | lógica | nada de interface |

`src/__tests__/frontend.test.ts` reprova: cor, fonte ou raio solto fora de `theme/`/`ui/`; `Text`, `TextInput`, `Switch`, `Modal`, `Alert` e `ActivityIndicator` do React Native fora de `ui/`; import entre features ou entre plugins; `ui/` que conhece o app; lógica que importa interface; arquivo de componente com mais de 200 linhas. `theme/__tests__` confere contraste de 4,5:1 nos dois temas e mantém iguais as cópias nativas de cor, formas e fontes.

## Consequências

- Tela nova se monta com `@/ui`; o que faltar entra lá, com nome e papel, e vale para todas.
- Cores, formas do Balão e nomes de fonte têm cópia em Kotlin, presa por teste.
- O ícone deixa as cinco barras. O Brandbook 02 (`docs/references/edji-brandbook-02.html`) registra a identidade; o 01 fica como histórico.
- `core/when.ts` nasceu porque `finance` importava `routines`.
- O calendário de Finanças passou a montar semanas de sete colunas (`calendar.ts`): a quebra por porcentagem jogava dias para o dia da semana errado em algumas larguras.
- A verificar em aparelho: voz com STT real e tela bloqueada, barra de navegação na sessão, desempenho da animação, TalkBack e troca de tema com o app aberto (no emulador, só valeu ao reabrir o app; não foi comparado com a versão anterior).
