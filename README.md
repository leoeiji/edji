# Edji

O Edji é um assistente pessoal para Android. Você segura o botão lateral do celular, fala, e a resposta aparece por cima da tela que estava aberta, sem desbloquear nem abrir o app. Seus dados ficam no aparelho. O que vai para a nuvem é só o texto que o modelo precisa ler, e só depois de você colocar sua própria chave.

> **Estado:** em desenvolvimento; versão atual `0.10.2`, com versões de teste (`X.Y.Z-rc.N`) para quem ligar "Versões de teste". O app roda num Galaxy S26 Ultra, mas boa parte dele ainda não foi verificada formalmente no aparelho. Cada decisão registra o que já foi validado e o que ainda não foi ([`docs/decisions/`](docs/decisions/)). O roteiro e as questões em aberto estão no [AGENTS.md](AGENTS.md).

## O que ele faz

- **Voz pelo botão lateral.** Segurar o botão abre a sessão de voz em cerca de 160 ms, também com a tela bloqueada. A fala vira texto no próprio aparelho, sem mandar áudio para fora, a menos que você escolha um modelo de transcrição na nuvem (Configurações → Voz → Ouvir; ADR 0027). A resposta aparece em partes dentro do corpo do Edji, um balão de fala com dois olhos, com um chip para cada ação que o agente executou. Tocar nele abre o microfone de novo para continuar a conversa.
- **Chat de texto.** É a tela inicial do app. Aceita fotos, PDFs e arquivos. Quando a resposta é uma tabela ou uma escolha, o Edji desenha uma tela no próprio chat, com botões que você toca para responder. Guarda o histórico de conversas na aba lateral. Uma barra embaixo leva direto à conversa e a quatro telas que você escolhe (toque longo nela para trocar). As conversas de voz também ficam guardadas, a menos que você desligue isso.
- **Compartilhar com o Edji.** Na folha de compartilhar de qualquer app aparece o Edji: um link, um texto, fotos ou um PDF abrem uma conversa nova com o que veio já na caixa. Nada é enviado sozinho: você diz o que quer ("faz a lista de compras dessa receita") e toca em enviar.
- **O que tem na tela.** Desligado por padrão. Ligada a "Tela" (grupo Agente), segure o botão em cima de qualquer app e pergunte sobre ela: "resume isso", "salva esse endereço". O texto da tela fica na memória só enquanto a sessão de voz está aberta e vai ao modelo só quando o pedido fala da tela. Campos de senha e apps protegidos ficam de fora (ADR 0025).
- **Rotinas.** Você pede por voz algo como "quando eu conectar no carro, abre o Spotify", e o agente cria a rotina. Os gatilhos possíveis são Bluetooth, Wi-Fi, lugar, horário, notificação e alguns minutos antes de um evento da agenda. Dá para pôr condições ("só em dia útil", "se eu estiver em casa") e sequências ("se eu saí do trabalho há menos de 15 min"). Notificações podem ser filtradas por remetente e lidas em voz alta, com a voz do celular e sem rede: "no carro, me fala as mensagens da Ana" (por padrão, só no fone ou no carro, nunca numa ligação; ADR 0021). Em Configurações → Voz → Fala você escolhe a voz: um motor do celular (Samsung, Google…) ou, se quiser, qualquer modelo de voz da OpenRouter, que manda o texto do aviso para a nuvem e cai na voz do celular se falhar (ADR 0024). As rotinas rodam em Kotlin, mesmo com o app fechado. A aba "Ao vivo" mostra o motor trabalhando: cada sinal do dia num relógio, o caminho que ele fez, o que o Porteiro decidiu e os próximos despertadores.
- **Feed.** Desligado por padrão. Um feed de posts que os agentes do Edji escrevem para você, de notícias curtas a artigos longos que explicam um assunto do zero: o resumo da manhã com clima, agenda e notícias, o fim do dia, e monitores que você pede ("todo dia às 10h me diz como está PETR4", "artigos novos de agentes no Medium"). Cada post tem título, resumo, números, gráficos, listas, diagramas desenhados no estilo de um livro técnico (processos, ciclos, estruturas, comparações, quadrantes, etapas, cascatas e arquiteturas de sistemas, com tela cheia e zoom), e as fontes citadas no parágrafo; com a Pesquisa ligada, o agente pesquisa a fundo antes de escrever. Enquanto um post é preparado, aparece a notificação discreta "Preparando um post". Dá para ouvir, salvar, marcar se foi útil e perguntar sobre ele no chat. A notificação abre o post (ADR 0030).
- **Pesquisa.** Desligada por padrão. Com a chave da Exa, peça no chat "pesquisa a fundo" ou "me explica" um assunto: o Edji busca em várias fontes, lê as páginas, anota os fatos de cada uma com o modelo leve e responde explicando, com as fontes numeradas (ADR 0031).
- **O Edji falando sozinho.** Desligado por padrão. Ligado em Configurações, o Edji roda as rotinas do sistema, que vêm com o app e só ligam e desligam: o Resumo da manhã às 8h e o Fim do dia às 21h, que vão para o Feed (sem o Feed, para a conversa "Edji"), e os lembretes que você pedir ("me lembra amanhã às 9h de ver a entrega"), na conversa "Edji", no topo da aba lateral, com uma notificação. No máximo 5 vezes por dia e nunca entre 22h e 8h, a não ser num horário que você escolheu (ADR 0019).
- **Agenda.** O agente lê, procura e marca eventos na agenda do celular, no próprio aparelho, com a sua permissão. Mudanças entram direto e podem ser desfeitas por 24 h; mudar ou cancelar um evento seu com convidados pede a sua aprovação antes, porque eles recebem e-mail.
- **Finanças.** Um livro-caixa local. Os gastos podem ser registrados por rotina, a partir da notificação do banco. O app mostra o mês: uma barra por dia (tocar abre o dia), para onde foi o dinheiro e em que dias, as contas fixas, quando você gasta (dia da semana e horário) e as maiores compras.
- **Memória.** O Edji guarda fatos sobre você e acontecimentos com data. O agente busca nessas memórias por palavra e por sentido. Com "Aprender com as conversas" ligado, ele anota sozinho o que você contou. Tudo pode ser visto, editado e apagado na tela "Memória".
- **Nutrição.** Você conta o que comeu ("almocei arroz, feijão e frango") e o Edji anota por refeição, com os valores da tabela TACO, que vem dentro do app; no chat, um cartão mostra o que foi anotado e como está o dia. O que a tabela não tem entra como estimativa, marcada. Mande o PDF da sua nutricionista no chat e o Edji monta um rascunho com as metas e as refeições; o plano só vale depois que você confere e toca em "Salvar plano". Para cadastrar um alimento seu, mande as fotos da embalagem e da tabela nutricional: o Edji mostra um cartão com os valores e a porção ("1 scoop = 30 g"), e só guarda quando você toca em Guardar; depois, "tomei 2 scoops" já vira 60 g. Também repete refeições, avisa à noite se você esqueceu de anotar uma refeição (por uma rotina) e gera o relatório da semana para a nutri, em PDF ou planilha, que você compartilha pelo Android. As telas Hoje, Semana, Plano e Alimentos ficam no grupo "Saúde" da aba lateral. O que você come e o seu plano nunca viram memória.
- **Tom de voz.** Na tela "Tom", seis níveis de 0% a 100%, como o robô de *Interstellar*: humor, ironia (que pode zoar você), franqueza, formalidade, detalhe e iniciativa, com uma prévia e as predefinições Sério, Padrão e Descontraído. Também muda por voz: "Edji, humor 90%". Em dinheiro, erros, aprovações e saúde, ele fica neutro seja qual for o tom.
- **Contexto.** Desligado por padrão. Ligado, o Edji registra no aparelho o que o celular percebe: Bluetooth, Wi-Fi, lugares salvos, de quais apps chegaram notificações (nunca o texto) e, se você liberar o "Acesso ao uso", quais apps você abre. A cada pedido no chat e na voz, o agente recebe uma linha com o momento ("no Wi-Fi Casa; Bluetooth conectado a Carro desde 18:40; bateria 54%") e pode consultar o histórico ("a que horas cheguei em casa?"). A tela "Contexto" mostra o momento e os sinais de hoje e de ontem, e apaga tudo. É a base para o Edji sugerir rotinas a partir dos seus hábitos (ADR 0018).
- **Datas e horas.** O agente sabe o dia e a hora em toda resposta e faz contas de datas no próprio app: "sexta que vem", quanto falta, dias úteis e feriados nacionais.
- **Skills.** São instruções que o agente carrega quando precisa. Algumas vêm com o app; outras você ou o próprio agente escrevem.
- **Conexões MCP.** Você liga servidores MCP remotos, como o do GitHub, e o agente ganha as ferramentas deles. Na tela "MCP", cada ferramenta fica desligada, pede sua aprovação a cada uso ou roda sozinha. Quando uma pede aprovação, o chat mostra **Permitir** e **Recusar**, e a resposta continua depois do toque.
- **Uso.** Cada resposta mostra os tokens que gastou. A tela "Uso" mostra o mês.
- **Atualização pelo app.** O app baixa a versão nova do GitHub Releases e confere o hash e a assinatura antes de instalar.

## Instalar

1. Baixe o `edji-<versão>.apk` da [última release](https://github.com/leoeiji/edji/releases). As versões `-rc.N` são de teste.
2. Instale o APK. O Android vai pedir permissão para instalar de fonte desconhecida.
3. Em **Configurações › Provedores**, conecte um ou mais:
   - **ChatGPT**, com a sua assinatura Plus ou Pro (login da OpenAI, sem custo extra);
   - **[OpenRouter](https://openrouter.ai/)**, com uma chave de API (cobra por uso; a memória usa para buscar por sentido);
   - **servidor local** compatível com a API da OpenAI (Ollama, LM Studio), pelo endereço.

   Depois, em **Modelos**, escolha o da **conversa** e o **leve** (títulos e memória), de qualquer provedor conectado. Sem modelo leve, essas funções ficam desligadas.
4. Em **Permissões**, defina o Edji como **assistente digital padrão**.
5. Configure o botão lateral. Num Samsung com One UI 7 ou mais recente, vá em Configurações → Recursos avançados → Botão lateral → Pressionar e manter → **Assistente digital**. O menu de desligar passa para o painel rápido.

Para receber as versões de teste pelo próprio app, ligue **Versões de teste** nas Configurações.

## Privacidade

- **Sem provedor, nada sai do aparelho.** Conectar um provedor é a autorização para usar a rede. O ChatGPT só fala com a OpenAI depois que você toca em "Entrar com ChatGPT"; os tokens ficam no armazenamento seguro do aparelho.
- **Vai para o provedor do modelo escolhido** (e, para os embeddings da memória, para o OpenRouter):
  - o texto da conversa e os anexos que você mandar;
  - o texto das memórias e das buscas, para gerar os embeddings;
  - cada turno de conversa guardada, para o modelo leve, se a memória estiver aprendendo;
  - com o Contexto ligado, a linha do momento (lugar, Wi-Fi, Bluetooth, bateria e último app) em cada pedido do chat e da voz, se "Mandar contexto ao agente" estiver ligado, e os sinais que o agente consultar;
  - com a "Tela" ligada, o nome do app e a página em cada pedido de voz, e o texto da tela quando o pedido fala dela;
  - com "O Edji pode falar sozinho" ligado, sem você presente: o pedido do bom dia ou do lembrete, o que as ferramentas de leitura responderem (agenda, gastos do mês, memórias, sinais), o seu perfil da memória e a linha do momento.
- **O áudio só sai do aparelho se você escolher transcrever na nuvem** (Configurações → Voz → Ouvir → OpenRouter, com aviso antes). Aí o áudio de cada pedido de voz vai ao OpenRouter e ao provedor do modelo; se a nuvem falhar, o celular transcreve o mesmo áudio. Por padrão, a transcrição é feita no aparelho.
- **Servidores MCP que você ligar** recebem o que o agente manda nas chamadas às ferramentas que você liberou, junto com o seu token. A lista de ferramentas que o agente vê só muda quando você toca em "Atualizar"; numa conversa, o app relê a lista do servidor uma vez por sessão, antes da primeira chamada, porque o servidor exige. O token fica no armazenamento seguro do aparelho. As rotinas nunca usam MCP.
- **Feed ligado:** para clima, notícias, feeds e cotações, vai só a consulta (a cidade, o assunto, o código do ativo) ao Open-Meteo, ao Google Notícias, ao Medium ou ao feed indicado e ao Yahoo Finance, e as imagens dos posts são baixadas das fontes. Os posts ficam no celular.
- **Pesquisa ligada, com a chave da Exa:** vão à Exa a pesquisa, as consultas que o modelo leve planejou e os links a ler; o texto das páginas vai ao modelo leve para as notas. Nada seu além da pergunta. A chave fica no armazenamento seguro do aparelho.
- **Rotinas que perguntam ao agente** usam o texto de uma notificação sem você estar presente. Por isso têm uma autorização própria, desligada por padrão.
- **Ficam no celular:** conversas, memórias, finanças, refeições e planos alimentares, rotinas, a agenda, sinais do Contexto (por até 60 dias), o rastro da aba "Ao vivo" (24 horas, sem texto de notificação, só dos sinais que alguma rotina usou ou que o Contexto já guarda), métricas de uso e os tokens dos servidores MCP.
- **Tabela de alimentos:** os valores vêm da Tabela Brasileira de Composição de Alimentos (TACO), 4ª edição, NEPA/Unicamp, que permite a reprodução citando a fonte.
- **Procurar atualização** é uma consulta ao GitHub. Só acontece quando você toca em "Procurar" ou liga a verificação diária.

Os detalhes estão em [Princípios, no AGENTS.md](AGENTS.md#princípios) e nas decisões de cada função.

## Desenvolvimento

Requisitos: Node LTS, JDK 17 (o do Android Studio serve), Android SDK e um Android real ou emulador. O Edji usa *development builds* do Expo, não o Expo Go.

```sh
cd app
npm install
npx expo run:android   # gera android/ com prebuild, compila e instala
npm start              # Metro, para recarregar o JS
```

As pastas `app/android/` e `app/ios/` são geradas pelo `expo prebuild`. Não as edite à mão.

Antes de abrir um PR:

```sh
cd app
npm test               # Jest; SQL de verdade via node:sqlite
npm run typecheck
```

Se mexeu no Kotlin, rode também em `app/android`, com `JAVA_HOME` e `ANDROID_HOME` definidos:

```sh
./gradlew :edji-assistant:testDebugUnitTest
```

### Como está organizado

```
app/
  src/
    App.tsx             monta a casca (`features/shell`)
    theme/              tokens: cores, tipografia, espaços e raios
    ui/                 componentes do Edji
    features/           chat, configurações, permissões, skills, MCP
    agent/              agente (AI SDK), provedores (ChatGPT, OpenRouter, local), modelo leve, hooks
    core/               plugins, banco e migrações, datas, conversas, uso, atualização, MCP
    plugins/            feed, routines, finance, usage, memory, tone, context, screen, research, time, calendar, nutrition
  scripts/              ícones e a tabela TACO (taco.py)
  modules/edji-assistant/
    android/            Kotlin: sessão de voz, STT, caixa de entrada, motor de rotinas
docs/decisions/         ADRs
```

A sessão de voz é nativa e abre o microfone sem esperar o JS. Enquanto você fala, ela acorda um runtime JS em segundo plano (Headless JS), que roda o agente e devolve a resposta em partes. As funções do agente vêm de plugins TypeScript compilados com o app. Cada plugin declara tools, skills, hooks, uma tela e as próprias tabelas no `edji.db`.

### Decisões

| ADR | Assunto |
| --- | --- |
| [0001](docs/decisions/0001-ativacao-pelo-botao-lateral-android.md) | Ativação pelo botão lateral no Android, validada no S26 |
| [0002](docs/decisions/0002-stack-react-native-expo.md) | Stack: React Native + Expo |
| [0003](docs/decisions/0003-arquitetura-de-plugins.md) | Arquitetura de plugins |
| [0004](docs/decisions/0004-agente-com-ai-sdk-e-openrouter.md) | Agente com AI SDK e OpenRouter |
| [0005](docs/decisions/0005-rotinas.md) | Rotinas e aba Permissões |
| [0006](docs/decisions/0006-chat-com-historico.md) | Chat como início, histórico e modelo leve |
| [0007](docs/decisions/0007-atualizacao-pelo-github-releases.md) | Atualização pelo GitHub Releases |
| [0008](docs/decisions/0008-metricas-de-uso.md) | Métricas de uso |
| [0009](docs/decisions/0009-anexos-no-chat.md) | Anexos no chat |
| [0010](docs/decisions/0010-skills-do-agente.md) | Skills do agente |
| [0011](docs/decisions/0011-hooks-do-agente.md) | Hooks do agente |
| [0012](docs/decisions/0012-memoria.md) | Memória |
| [0013](docs/decisions/0013-conexoes-mcp.md) | Conexões MCP e aprovação de tools |
| [0014](docs/decisions/0014-identidade-balao-e-camadas-do-frontend.md) | Identidade Balão, tokens e camadas do frontend |
| [0015](docs/decisions/0015-nutricao-e-tempo.md) | Nutrição, grupo Saúde, linha "Agora" e plugin de tempo |
| [0016](docs/decisions/0016-telas-a2ui-no-chat.md) | Telas no chat com A2UI e "Meus alimentos" |
| [0017](docs/decisions/0017-tom-de-voz.md) | Tom de voz ajustável |
| [0018](docs/decisions/0018-sinais-e-contexto.md) | Sinais do aparelho, contexto e sugestões |
| [0019](docs/decisions/0019-motor-de-eventos.md) | Motor de eventos, Momentos e o Edji falando sozinho |
| [0021](docs/decisions/0021-remetente-e-fala-nas-rotinas.md) | Filtro por remetente e aviso por voz nas rotinas |
| [0022](docs/decisions/0022-chatgpt-pela-assinatura.md) | Vários provedores e ChatGPT pela assinatura |
| [0023](docs/decisions/0023-barra-de-atalhos.md) | Barra de atalhos inferior |
| [0025](docs/decisions/0025-compartilhar-e-ler-a-tela.md) | Compartilhar com o Edji e o que tem na tela |
| [0024](docs/decisions/0024-motor-de-voz.md) | Motor de voz dos avisos: aparelho ou nuvem |
| [0030](docs/decisions/0030-feed-e-rotinas-do-sistema.md) | Feed de posts dos agentes e rotinas do sistema |
| [0031](docs/decisions/0031-pesquisa-na-web.md) | Pesquisa na web: plugin `research` e o dossiê com fontes |
| [0032](docs/decisions/0032-diagramas-em-svg-e-posts-longos.md) | Diagramas em SVG, posts longos e publicar de primeira |

### Lançar uma versão

A versão vem só do `app/package.json`.

- **Versão de teste:** `npm version X.Y.Z-rc.N` em `app/`, commit, e a tag `vX.Y.Z-rc.N`, que pode ficar na branch do PR. Ela sai como prerelease.
- **Versão final:** `npm version X.Y.Z` e a tag `vX.Y.Z` na `main`, depois do merge. Não precisa criar a tag: quando o bump chega na `main`, o workflow `tag-release.yaml` cria a tag e inicia o release (se a tag já existir, ele não faz nada). Para uma versão já na `main` sem tag, rode "Tag release" em Actions.

A tag dispara o workflow de release. Ele roda os testes, compila e assina o APK e publica no GitHub Releases.

## Plataformas

| Plataforma | Situação |
| --- | --- |
| Android | Alvo atual. Ativação validada no Galaxy S26 Ultra (One UI 9). Pixel e Xiaomi ainda não foram testados. |
| iOS | Depois. O botão lateral é da Siri; o caminho mais próximo é o Action Button com App Intents. |

## Contribuindo

Veja o [CONTRIBUTING.md](CONTRIBUTING.md) e as convenções no [AGENTS.md](AGENTS.md).

## Licença

[Apache 2.0](LICENSE).
