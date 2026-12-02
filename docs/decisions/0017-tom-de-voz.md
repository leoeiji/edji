# 0017: Tom de voz ajustável

- **Status:** aceita; nada verificado em aparelho
- **Data:** 2026-12-02
- **Relacionadas:** emenda a [0004](0004-agente-com-ai-sdk-e-openrouter.md) (instruções do chat e da voz) e [0014](0014-identidade-balao-e-camadas-do-frontend.md) (tom da marca: saúde entra nos limites); [0011](0011-hooks-do-agente.md), [0012](0012-memoria.md), [0015](0015-nutricao-e-tempo.md) (`keepOutOfMemory`); issue [#29](https://github.com/leoeiji/edji/issues/29) (o Balão reagir ao tom, fora deste corte)

## Contexto

A pessoa quer um Edji mais solto e quer escolher o quanto, como o TARS de *Interstellar* ("humor 75%"). Quer vários controles, mas sem encher o contexto. Tem duas restrições:

- a ironia pode zoar a pessoa, mas sem soar tiozão nem como uma IA tentando se enturmar;
- o tom vale para tudo, sem ajuste por conversa.

Hoje o tom está fixo em `INSTRUCTIONS` e `CHAT_INSTRUCTIONS` ("curto e direto"). A marca já proíbe piada em dinheiro e em aprovação.

## Alternativas

- **Mandar os números ao modelo ("humor: 70") e deixar que ele interprete:** gasta pouco, mas o mesmo número vira comportamentos diferentes entre modelos e entre respostas, e não dá para testar. Descartado: cada faixa vira uma frase fixa.
- **Uma skill de tom carregada sob demanda:** o tom vale para toda resposta, então a skill seria carregada em todo turno. Descartado.
- **Linhas no núcleo:** desligar o tom deixaria de ser possível, e os limites custariam contexto mesmo com o tom no padrão. Descartado: o tom é um plugin, e os limites vão junto com o bloco.
- **Instruções relidas a cada turno:** uma mudança no meio da conversa quebraria o cache do provedor dali em diante. Descartado: o tom fica fixo durante a conversa, como o perfil da memória.
- **Slider nativo (`@react-native-community/slider`):** exigiria uma dependência nativa nova, que ainda não dá para verificar em aparelho. Descartado: o controle é um componente novo em `ui/` (`Level`), feito com `View`.

## Decisão

- **Plugin `tone` ("Tom")**, ligado por padrão, com a tela no grupo "Agente" da aba lateral, depois de Memória.
- **Seis controles**, de 0% a 100% em passos de 10, e só globais:

  | Controle | Id | 0% | 100% |
  | --- | --- | --- | --- |
  | Humor | `humor` | nenhuma piada | piada sempre que couber |
  | Ironia | `irony` | literal | seco, zoa você |
  | Franqueza | `candor` | diplomático | sem rodeio |
  | Formalidade | `formality` | coloquial | formal |
  | Detalhe | `detail` | telegráfico | explica o porquê |
  | Iniciativa | `initiative` | só responde | sugere o próximo passo |

- **Cinco faixas por controle:**

  | Faixa | Valores |
  | --- | --- |
  | 0 | 0–10 |
  | 1 | 20–30 |
  | 2 (padrão) | 40–60 |
  | 3 | 70–80 |
  | 4 | 90–100 |

  Cada faixa é uma frase fixa em `plugins/tone/tone.ts`. A faixa padrão não manda nada, então o tom no padrão custa zero palavra. Com tudo nos extremos, o bloco fica abaixo de 150 palavras (há um teste para isso).
- **Bloco nas instruções:** um cabeçalho com os controles mexidos ("Tom escolhido pela pessoa (Humor 90%, Ironia 80%):"), as frases, a regra contra a graça forçada (só quando Humor ou Ironia passam do padrão) e os limites.
  - **Quem recebe:** o bloco vem pelo `turn.start` (ADR 0011), só no chat e na voz. Rotinas, títulos e a extração da memória nunca recebem o bloco.
  - **Na voz:** as faixas 3 e 4 do Detalhe são puladas, porque a voz continua com uma a três frases.
- **Limites, que nenhum controle passa por cima:** em dinheiro, aprovações, erros, saúde, comida e corpo, o Edji fala neutro e sem piada, e a informação vem sempre antes da graça. Saúde, comida e corpo entram na regra da marca, ao lado de dinheiro e aprovação.
- **Tom fixo por conversa:**
  - **Histórico:** a tabela `tone_changes` só recebe linhas novas, e o tom atual é a linha mais nova.
  - **Conversa guardada:** lê o tom de quando começou (`toneAt` no `createdAt`), então as instruções não mudam no meio da conversa e o cache continua valendo. A tela avisa: "Vale a partir da próxima conversa".
  - **Voz não guardada:** lê o tom atual.
- **Por voz ou chat:**
  - `tone.set`: ajusta um `control` com `value` ou `delta` ("menos sarcasmo" é `delta: -20`), ou aplica um `preset`. O app limita a 0–100 e arredonda para 10. A resposta traz o tom novo inteiro, com a regra contra a graça forçada e os limites, dito como substituto do tom das instruções ("Humor de 50% para 90%. Isso vale daqui em diante, no lugar do tom das instruções: ..."). Assim a mudança vale já no turno seguinte, pelo histórico.
  - `tone.get`: lê os seis valores.
  - Os dois têm `keepOutOfMemory` e nenhum é ação de rotina.
- **Predefinições:**

  | | Humor | Ironia | Franqueza | Formalidade | Detalhe | Iniciativa |
  | --- | --- | --- | --- | --- | --- | --- |
  | Sério | 0 | 0 | 50 | 70 | 50 | 50 |
  | Padrão | todos em 50 | | | | | |
  | Descontraído | 80 | 80 | 80 | 20 | 50 | 50 |

- **Tela fixa:**
  - **Prévia no topo:** o mesmo pedido, na faixa do último controle tocado. A resposta de exemplo vem do código, sem chamar o modelo, e a altura é fixa.
  - **Embaixo:** as predefinições (`Segmented`, nenhuma marcada quando os valores não batem com uma delas) e um `Level` por controle (−, dez passos tocáveis, +, ajustável pelo TalkBack).

### O que vai ao modelo

| Controle | Faixa 0 | Faixa 1 | Faixa 3 | Faixa 4 |
| --- | --- | --- | --- | --- |
| Humor | Sem piadas. | Quase sem humor: no máximo um comentário leve, raro. | Use humor com frequência, quando o assunto deixar. | Faça piada sempre que couber, sem atrapalhar a resposta. |
| Ironia | Fale de forma literal, sem ironia. | Ironia rara e leve, só sobre a situação, nunca sobre a pessoa. | Use ironia seca; pode provocar a pessoa de leve sobre algo que ela fez ou disse. | Seja seco e irônico; pode zoar a pessoa pelos hábitos e decisões que ela contou. |
| Franqueza | Seja diplomático: sugira em vez de discordar. | Discorde com cuidado e só quando importa. | Diga com clareza quando algo parece má ideia. | Sem rodeio: se a ideia é ruim, diga que é ruim e por quê, em uma frase. |
| Formalidade | Fale bem informal, como um amigo; gíria só a que a pessoa já usa. | Fale de forma informal e solta. | Fale de forma mais cuidada, sem gíria. | Fale de forma formal, sem gíria nem "pra" e "tá". |
| Detalhe | Seja telegráfico: o mínimo de palavras, sem explicação. | Seja breve; explique só se pedirem. | Explique o porquê em uma frase quando ajudar. | Explique o porquê e o contexto; respostas mais completas são bem-vindas. |
| Iniciativa | Responda só o que foi pedido, sem sugerir nada. | Sugira algo só se for muito útil. | Quando fizer sentido, sugira um próximo passo. | Antecipe: sugira o próximo passo e ofereça ajuda relacionada. |

As duas frases fixas:

- **Contra a graça forçada:** "Graça só de algo concreto da conversa ou da memória, seca, numa frase; nada de trocadilho, "kkk", gíria forçada, falar de si como IA, elogio exagerado ou explicar a piada. Zoe hábitos e decisões, nunca a pessoa em si."
- **Limites:** "Em dinheiro, aprovações, erros, saúde, comida e corpo, fale neutro e sem piada. A informação vem sempre antes da graça."

## Consequências

- **Rede e privacidade:** nada de novo. O bloco vai ao OpenRouter junto com as instruções, sob o opt-in da chave, e o tom fica no `edji.db`.
- **Contexto:** o tom custa zero no padrão e menos de 150 palavras no pior caso. Os dois tools somam o schema deles a todo turno de chat e de voz.
- **Mudança no meio da conversa:** chega ao modelo só pela resposta do `tone.set` no histórico. Pela tela, só vale na próxima conversa.
- **A validar:** se modelos menores seguem as frases das faixas 3 e 4 sem forçar a graça. As frases ficam em um lugar só, para ajustar a partir do uso.
- **Fora deste corte:** o Balão reagir ao tom (#29) e o tom nas rotinas.
