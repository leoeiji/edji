# 0016: Telas no chat com A2UI e "Meus alimentos"

- **Status:** aceita; nada verificado em aparelho
- **Data:** 2026-12-02
- **Relacionadas:** emenda a [0003](0003-arquitetura-de-plugins.md) (`ToolResult.surface`, id `ui` reservado), [0004](0004-agente-com-ai-sdk-e-openrouter.md) e [0006](0006-chat-com-historico.md) (partes `action` e `surface_json`), [0010](0010-skills-do-agente.md) (skill `system.show_screen`), [0014](0014-identidade-balao-e-camadas-do-frontend.md) (componentes do `@/ui`), [0015](0015-nutricao-e-tempo.md) (alimentos da pessoa)

## Contexto

Até a `0.4.0-rc.10`, o chat só mostrava texto, e as instruções proibiam markdown. Cadastrar um alimento pelo rótulo (Figma 5.18) precisa de uma tabela que a pessoa confira antes de salvar, com um botão para confirmar. É a primeira tela desenhada pelo agente dentro do chat, e outras virão (comparações, totais, escolhas).

## Alternativas

- **Markdown no texto:** o modelo escreve as tabelas. Não tem botões, depende do modelo formatar bem, e o resultado não segue a marca. Descartado.
- **Um componente por caso (cartão de rótulo, cartão de plano):** cada plugin teria uma tela nova no chat, e o modelo não conseguiria compor telas próprias. Descartado.
- **A2UI v1.0 (Google, [especificação](https://a2ui.org/specification/v1.0-a2ui/)):** o agente descreve a tela em JSON (componentes com id, um `root`, ações), e cada app desenha com os próprios componentes. É a versão atual no [roadmap](https://a2ui.org/roadmap/). Não há renderizador oficial para React Native, e o da comunidade está na v0.8, que já está obsoleta. **Escolhido**, com um renderizador nosso.

## Decisão

### Formato e catálogo

- As telas seguem o `createSurface` da A2UI v1.0: `surfaceId`, `catalogId` e uma lista plana de `components`, com exatamente um `root`.
- O Edji anuncia só o próprio catálogo, `urn:edji:a2ui:catalog:1`:
  - Do catálogo básico: `Text` (`title`, `body`, `caption`), `Row`, `Column`, `List`, `Card`, `Divider` e `Button` (`default`, `primary`, `borderless`; o filho é um `Text` com o rótulo).
  - Do Edji: `KeyValue` (rótulo e valor, com `emphasis` para totais).
- Ficam de fora:
  - `Image` com URL, porque uma imagem remota pode servir de rastreador.
  - `Video`, `AudioPlayer`, `Modal` e `Tabs`.
  - Campos de formulário.
  - Ligação de dados (`@path`), funções e tema.
- Todo prop é literal. Isso pode mudar quando houver um caso que precise.
- `core/a2ui/validate.ts` confere a tela inteira e recusa no primeiro problema, com o motivo em português para o modelo corrigir. Recusa:
  - componente fora do catálogo;
  - referência quebrada, ciclo, componente com dois pais ou solto do `root`;
  - mais de 60 componentes, mais de 8 níveis ou texto longo demais;
  - mais de 4 botões, ou mais de um `primary`;
  - `context` que não seja plano.

  Props desconhecidos são descartados. Nada é desenhado pela metade.

### De onde vem uma tela

- **Plugin:** um tool devolve `ToolResult.surface`, montada no código com `buildSurface`. Os números saem do app.
- **Modelo:** usa o tool do núcleo `ui.show`, só no chat de texto. A voz não desenha telas, e as rotinas não têm quem olhe. O id `ui` fica reservado. O como fazer está na skill `system.show_screen`; a descrição do tool guarda só o contrato.
- **O que o modelo lê:** a tela de um plugin nunca chega a ele, só o texto do `reply`. A do `ui.show` volta como a entrada da própria chamada, que ele mesmo escreveu, para lembrar o que mostrou. O schema do `ui.show` não tem `context` nos botões, porque alguns provedores recusam objeto sem propriedades declaradas; os botões dos plugins continuam com `context`. A tela viaja ao lado do resultado (como o `ok`), entra no `ToolPart.surface` e é guardada na coluna `surface_json` do `chat_parts` (migração 4), no envelope `{ version: "1.0", createSurface }`. Um envelope quebrado ou de outra versão não é desenhado.

### Componentes dos plugins

O que é de um plugin fica no plugin, inclusive o vocabulário visual. Por isso:

- O catálogo do núcleo tem só primitivas genéricas. Nenhum componente de um plugin entra nele, nem um que "parece genérico" (barras de meta, por exemplo).
- Um plugin declara os próprios componentes em `Plugin.components`, com o nome `<plugin>.<Nome>` (`nutrition.Summary`). Cada um tem:
  - `validate`, que confere os props e devolve uma cópia limpa ou o motivo;
  - `text`, as linhas para leitor de tela e voz;
  - `Component`, o desenho, que mora no plugin e usa o `@/ui`.
- O `validatePlugins` exige o prefixo do plugin e nomes únicos.
- Componente de plugin é sempre uma folha: não tem filhos. Os props são literais pequenos (até 4.000 caracteres em JSON); o desenho calcula o resto, como o comprimento das barras.
- Só os tools do próprio plugin usam: o `buildSurface` recebe as specs do plugin, e um plugin não importa outro. O `ui.show` não aceita nenhum, então o modelo não os vê e o schema não cresce.
- Na A2UI, os props ficam planos ao lado de `id` e `component`. Ao ler do banco, a tela é conferida só na estrutura, e o componente de plugin passa como está; o `Surface.tsx` confere de novo com a spec antes de desenhar. Sem spec (plugin removido) ou com props inválidos, aparece "Esta parte da tela não pode mais ser mostrada."
- Uma tela antiga é desenhada mesmo com o plugin desligado: ela só tem literais, nenhum dado do plugin.

Primeiros, da Nutrição: `nutrition.Summary` (kcal e barras de macros e fibra contra as metas, o mesmo `Summary` da aba Hoje), `nutrition.Meals` (as refeições do dia, a mesma lista da aba Hoje, sem toque) e `nutrition.Meal` (uma refeição com os itens). O `nutrition.log` mostra o que foi anotado e o dia; o `nutrition.day`, o dia e as refeições. No Figma: seção 0b (catálogo) e telas 5.19.1 e 5.19.2. Corrigir e apagar item não mostram cartão.

### Desenho e toques

- `features/chat/components/Surface.tsx` transforma cada componente num do `@/ui`, então cor, fonte e canto continuam os da marca.
- A tela do `ui.show` aparece sozinha. A de um plugin aparece embaixo do cartão do tool.
- Um `Button` com `event` vira o próximo turno da pessoa:
  - É guardado como parte `action` da mensagem dela (`surfaceId`, `name`, `label`, `context`).
  - O balão mostra exatamente o rótulo do botão.
  - O modelo recebe `[A pessoa tocou no botão "X" da tela Y (evento Z, contexto {...}).]`, como algo que ela fez numa tela, nunca como palavras dela e nunca com texto escondido diferente do que se viu.
- Só os botões da resposta mais nova, já terminada, respondem, e nunca enquanto um turno roda. Um cartão antigo não dispara de novo.

### Meus alimentos

- `nutrition_foods` ganha `serving_name`, `serving_grams` e `origin` (`label`, `recipe`, `estimate`). Os rótulos lidos e ainda não confirmados ficam em `nutrition_food_drafts`, só os 5 mais novos (migração 3).
- `nutrition.preview_food` converte os valores do rótulo para 100 g quando a porção tem gramas, confere a plausibilidade e guarda um rascunho. Devolve o cartão com Guardar e Corrigir. Nada é salvo.
- `nutrition.add_food` passa a aceitar só o `draft`: os números vêm do rascunho e o modelo não os redigita.
- `nutrition.edit_food` troca o nome ou a porção, e `nutrition.delete_food` apaga. O que já foi anotado continua com os números congelados.
- O `nutrition.log` aceita `units` para um alimento com porção: "2 scoops" vira 60 g.
- A aba **Alimentos** (Figma 5.18.4 a 5.18.6) é fixa:
  - A lista fica num cartão, e o estado vazio aparece no mesmo cartão.
  - O botão fixo "Cadastrar alimento" abre uma conversa nova.
  - A folha edita o nome e a porção e permite apagar. Os números não se editam à mão: para corrigi-los, a pessoa manda outra foto.

## Consequências

- Nenhuma chamada de rede nova, nem imagem remota. As telas ficam no aparelho junto com a conversa.
- Mudar a frase das instruções não foi preciso: a skill do sistema entra no catálogo, que já é anexado às instruções.
- O catálogo do núcleo é pequeno de propósito. Primitiva nova entra em `core/a2ui/types.ts`, no validador, no renderizador e nos testes, juntos. Componente de um plugin entra só no plugin.
- A sessão de voz (Kotlin) não desenha A2UI: fala o texto da resposta, e a tela fica em "Abrir no Edji".
- Nada foi verificado em aparelho: a aparência das telas, os botões e o fluxo do rótulo com duas fotos.
