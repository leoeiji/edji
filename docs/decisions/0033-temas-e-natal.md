# 0033: Temas do app e o tema de Natal

- **Status:** aceita; implementada, nada verificado em aparelho nem em emulador
- **Data:** 2026-12-07
- **Relacionadas:** emenda à [0014](0014-identidade-balao-e-camadas-do-frontend.md) (papéis de cor) e à issue #23 (modo claro/escuro)

## Contexto

O Leo pediu um tema leve de Natal, um dropdown de temas nas Configurações e que o ícone do app mudasse junto. Uma primeira proposta (verde e dourado com gorro no ícone) foi recusada como feia. Foram desenhadas três direções a partir de referências (Google e M&S com luzinhas, Target e Facebook trocando uma peça só, a tendência "pink and green" e a "retro collage"); o Leo escolheu **Embrulho**: o Balão vira presente, com fita dourada entre os olhos e um laço.

## Decisão

- **Tema e modo são independentes.** O `ThemeName` (`edji` ou `christmas`) fica em `app_settings` (`app.theme.name`); o modo claro/escuro segue em `app.theme`. Cada tema tem claro e escuro em `theme/colors.ts` (`themes`), com a paleta em `palette.ts` (`christmas`). `useTheme()` lê o nome por `useSyncExternalStore` (`theme/variant.ts`), então trocar o tema redesenha o app sem reiniciar. Os papéis são os mesmos de sempre; o teste de contraste de 4,5:1 vale para os quatro.
- **Natal claro:** fundo papel `#FFF8EC`, cartões kraft `#F6E8D0`, texto pinho, botões e fala do Edji em vermelho-fita `#C8102E`, destaques em dourado claro. **Natal escuro:** o pinho profundo de sempre, botões dourados e a fala em vermelho-fita mais claro. A tela de abertura do app fica em papel no claro.
- **Dropdown "Tema"** (`ui/Dropdown`, abre embaixo do campo) acima do "Modo" nas Configurações → Aparência, com três bolinhas de cor por tema.
- **Ícone:** `app.config.ts` (`withLauncherIcons`) tira o `LAUNCHER` da `MainActivity` e cria dois `activity-alias`, `.MainActivityDefault` (ligado) e `.MainActivityChristmas` (desligado, ícone adaptativo vermelho com Balão, fita e laço, mais camada monocromática e legado). `LauncherIcon.kt` troca qual está ligado com `DONT_KILL_APP` (`EdjiAssistant.setLauncherIcon`); a troca é idempotente e reaplicada na abertura do app. O interruptor "Trocar o ícone junto" (ligado por padrão, só aparece no Natal, `app.theme.icon`) permite ficar só com as cores. As imagens vêm de `scripts/christmas_icon.py` (Pillow) para `assets/christmas/`.
- **Limites:** o ícone do iOS não muda (o app é Android); a tela de abertura nativa (antes do JS) continua mint, só a do app segue o tema; o Android ou o launcher podem redesenhar a tela inicial ao trocar o ícone.

## Fora do escopo

Troca automática por data, outros temas sazonais (a lista de temas é um mapa em `themes`, é só acrescentar), sons e animações.
