# 0032: Diagramas em SVG, posts longos e publicar de primeira

- **Status:** aceita; implementada, nada verificado em aparelho nem em emulador
- **Data:** 2026-12-07
- **Relacionadas:** emenda a [0031](0031-pesquisa-na-web.md) (bloco `diagram`), [0030](0030-feed-e-rotinas-do-sistema.md) (limites do post e `feed.publish`) e [0014](0014-identidade-balao-e-camadas-do-frontend.md) ("o app não tem SVG", fontes embutidas)

## Contexto

Três problemas do Feed na v0.7.1:

1. **Diagramas.** O bloco `diagram` da ADR 0031 era desenhado com `View`: caixas em linhas e uma seta ↓ entre elas, sem setas de verdade, sem rótulos nas setas e sem sistemas com zonas. A pessoa escolheu o estilo do [diagram-design](https://github.com/cathrynlavery/diagram-design) (papel, tinta, um acento em no máximo dois elementos, linhas finas, setas ortogonais com cotovelo arredondado, rótulos em mono sobre uma máscara, zonas tracejadas, legenda embaixo) e aprovou os exemplos no Figma (05 · Plugins, seções 5j e 5k).
2. **Publicar falhava.** No chat, depois de uma pesquisa, o agente chamou `feed.publish` cinco vezes e quatro falharam em 0 s. O `parseBlock` devolvia só "O bloco N (table) está fora do formato.": o modelo não sabia o que estava errado. Os limites não estavam no schema (o `value` de uma linha de tabela ia até 16 caracteres; o `numbers` aceitava 4 itens enquanto o schema dizia 8). O modelo acabou trocando a tabela e os números por uma lista.
3. **Posts curtos demais.** "Explica a solução da hipótese de Riemann" virou uma linha do tempo, sem explicar o problema nem a solução. O post tinha até 12 blocos e as instruções diziam "artigo curto".

## Alternativas

- **Diagrama:** Mermaid ou outra biblioteca numa WebView (pesada, sem as fontes e as cores do tema, e o modelo erraria a sintaxe); o modelo mandar coordenadas (sai torto e com linhas atravessando caixas); SVG pronto do modelo (inseguro e caro em tokens). Escolhido: **o modelo manda só a estrutura e o app posiciona tudo em código**, testado.
- **Zoom:** pinça com `react-native-gesture-handler` e `reanimated` (duas dependências nativas novas para um caso). Escolhido: botões + e − e rolagem nos dois eixos, que também funcionam com o TalkBack.
- **Publicar:** cortar o que passa do limite sem avisar (mudaria números e frases sem ninguém saber). Escolhido: **todos os problemas de todos os blocos numa resposta só**, com o tamanho de cada campo, e limites mais folgados onde a tela aguenta.

## Decisão

### Diagramas

- `react-native-svg` (15.16.0, a versão do SDK 58) desenha. O app passa a ter SVG, só para os diagramas; ícones e gráficos seguem com `View`.
- Fontes novas embutidas pelo `expo-font` (OFL, licenças em `assets/fonts/`): Geist Mono 400 e 500 (detalhes, rótulos de seta, tags, valores) e Instrument Serif itálico (a nota editorial). Estilos em `theme/typography.ts` (`diagramType`, `diagramTextProps`); cores por papel em `theme/diagram.ts` (`diagramColors`: papel = `bg`, tinta = `text`, foco = `data[1]` com borda `accent`, rede = `category.tools`, falha = `danger`), então o tema escuro funciona sozinho.
- Layouts: `flow`, `cycle`, `tree`, `compare` e os novos `quadrant` (dois eixos, `x` e `y` de 0 a 1, `axes`), `steps` (trilho numerado), `waterfall` (`value`, o primeiro é a partida, e `total`) e `architecture` (`tag` de tipo, `zones` de até 3, setas de volta).
- Caixa: `label` até 28, `detail` até 40, `kind` (`step`, `start`, `store`, `external`, `optional`, `hero`) e `focus` (no máximo 2). Seta: `label` até 14 e `style` (`async` tracejada, `net` pela rede, `bad` falha). `note`: uma frase em itálico embaixo. Até 9 caixas e 12 setas, 3 lado a lado. Motivos em português para cada erro.
- `diagramLayout.ts` (puro) gera uma `Scene` com 372 de largura: linhas por caminho mais longo, ordem pelo baricentro, portas espalhadas, uma faixa por seta em cada corredor, canais entre as caixas ou na lateral para pular linhas, setas de volta pela direita, rótulos no lugar mais barato (nunca sobre caixa ou outro rótulo), cada zona com as próprias linhas (uma zona nunca contém caixa de outra), legenda automática para os estilos usados. `DiagramSvg` só pinta. Posts salvos antes desta ADR passam pelo mesmo caminho: `tone` bom ou destaque vira foco, e textos longos quebram.
- `DiagramBlock`: título, o SVG na largura do post, legenda e, para diagramas grandes (mais de 420 de altura ou 6 caixas), "Ampliar", que abre o `ZoomView` de `ui/` (tela cheia, 1× a 3×).
- Teste de geometria (`diagramLayout.test.ts`): segmentos ortogonais, caixas sem sobreposição, seta nunca atravessa caixa, setas diferentes nunca correm uma sobre a outra, rótulos sem colidir com caixas, rótulos e outras setas, zonas sem caixas alheias; nos exemplos e em 400 diagramas aleatórios a cada execução.

### Publicar de primeira

- `readBlock` devolve cada problema de cada campo ("linha 1: value tem 30 caracteres, e o máximo é 24"), e o `parsePostDraft` junta todos os blocos numa resposta ("Nada publicado. Corrija e chame de novo: bloco 1 (table): …").
- Limites (`BLOCK_LIMITS`) mais folgados e escritos no schema do `feed.publish`: linha de tabela com `label` 60, `value` 24 e `detail` 80; `numbers` com até 8 itens, que viram faixas de até 4; `timeline` com `when` 24 e `text` 200.

### Posts curtos e longos

- Até 40 blocos e 2.000 caracteres por `text`.
- Skill `feed.write_post`: curto (3 a 8 blocos) para notícia simples; longo (15 a 40, como um post de blog, 5 a 10 min) para assunto difícil, escrito do zero: o problema com um exemplo, por que importa, a ideia da solução (intuição, depois o mecanismo, com diagram), o que mudou e o que falta; a linha do tempo é apoio. A `research.explain` aponta para ela; as execuções de rotina, que não veem skills, recebem o mesmo nas `FEED_INSTRUCTIONS`.
- O post aberto mostra "N MIN DE LEITURA" a partir de 2 minutos.

## Consequências

- Dependência nativa nova (`react-native-svg`): exige um build novo, não vai por atualização de JS.
- O layout é aproximado pela largura média dos caracteres; um texto com muitas letras largas pode passar um pouco da caixa. A conferir em aparelho.
- Posts longos custam mais tokens de saída e de pesquisa (`deep`).
- Diagramas e tela cheia não foram vistos em aparelho nem em emulador; a geometria só foi conferida no teste e em capturas geradas no navegador.
