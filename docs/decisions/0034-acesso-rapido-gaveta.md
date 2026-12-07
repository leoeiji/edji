# 0034: Acesso rápido como gaveta, com texto

- **Status:** aceita; implementada, nada verificado em aparelho nem compilado aqui (sem Android SDK)
- **Data:** 2026-12-07
- **Relacionadas:** emenda a [0001](0001-ativacao-pelo-botao-lateral-android.md) (a sessão de voz) e [0025](0025-compartilhar-e-ler-a-tela.md) (o que tem na tela); [0014](0014-identidade-balao-e-camadas-do-frontend.md); Figma 02 · Voz, seção 3, direção A

## Contexto

A sessão do botão lateral era tela cheia mint, só voz, e escondia o app. Com a leitura da tela (ADR 0025) a pessoa quer **ver o que o Edji está pegando** e, às vezes, **escrever** em vez de falar (reunião, lugar silencioso). Três direções foram desenhadas no Figma: **A Gaveta** (bottom sheet), B Cápsula (barra flutuante) e C Lente (destaque dos blocos lidos sobre o app). A pessoa escolheu a A.

## Decisão

- **Janela transparente, gaveta embaixo.** A janela da sessão continua cobrindo a tela (`MATCH_PARENT`), mas sem fundo: o app aparece escurecido por cima e a gaveta branca (cantos de 36 dp, alça) fica ancorada embaixo. Tocar no escuro fecha. `adjustResize` e janela focável (sem `FLAG_NOT_FOCUSABLE`/`ALT_FOCUSABLE_IM`) para o teclado subir com a gaveta.
- **Altura.** A área da conversa tem teto de 30% da tela; a alça ou a seta do cabeçalho expandem para 62%. Não arrasta (ficaria para depois).
- **Cabeçalho.** Os olhos do Edji (`BalloonView`, 44 dp, seguem a voz e o humor), "Abrir no Edji", expandir e fechar. O Balão grande saiu.
- **Chip "Lendo a tela".** Só com a captura da ADR 0025 (plugin Tela ligado): app e domínio (sem caminho nem query), quantidade de caracteres e "Ver", que abre uma prévia local de até 600 caracteres do texto capturado. A prévia nunca vai a lugar nenhum; é só para a pessoa conferir. Regras puras em `SheetRules` (testadas na JVM).
- **Escrever.** Campo "Ou escreva aqui" com o botão redondo ao lado: microfone (ativo, com anel, enquanto ouve), e seta de enviar quando há texto. Focar o campo para o microfone. O texto enviado vira o turno seguinte pelo mesmo `send()` da voz (mesma caixa de entrada, mesmo agente, mesma sessão e, portanto, a mesma leitura de tela). Um turno por vez: com o Edji pensando ou respondendo, enviar é ignorado.
- **Conversa.** A pergunta é um balão pinho à direita; a resposta é texto pinho puro na gaveta (`SpeechCard.asSheet`); os chips de tools e o "Desfazer" continuam entre os dois.

## Fora desta decisão

- Arrastar a gaveta, forma de onda ao ouvir, sugestões ("Resumir a página") e ações sob a resposta (Copiar, Salvar no Feed), que aparecem no Figma e não foram feitas.
- As direções B e C. A C (destacar os blocos lidos pelas posições do `AssistStructure`, com a opção de tirar um bloco) é a melhor resposta ao "ver o que ele pega" e pode vir depois; depende de apps com views nativas (WebView e canvas dão posições aproximadas ou nenhuma).

## A validar em aparelho

- O teclado abrir dentro da janela de assistente no S26 (One UI 9) e a gaveta subir com ele.
- O fundo transparente e o escurecimento (alguns launchers/ROMs forçam fundo na janela da sessão).
- Tela bloqueada: o campo de texto e o teclado.
- O microfone parar ao focar o campo, nos dois reconhecedores.
