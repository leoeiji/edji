# 0038: OAuth nos servidores MCP remotos

- **Status:** proposta; implementada, testes JS passam (fluxo com `fetch` e listener falsos); **nada verificado em aparelho nem contra um servidor real**
- **Data:** 2026-12-08
- **Relacionadas:** emenda à [0013](0013-conexoes-mcp.md) (o token deixa de ser só colado) e à [0022](0022-provedores-e-chatgpt-pela-assinatura.md) (reaproveita o listener em loopback); design no Figma, página 04, seção 10 (direções B + C)

## Contexto

Servidores MCP remotos como Linear e Notion não aceitam token colado: usam OAuth. A ADR 0013 só tinha token PAT. A spec de autorização do MCP pede descoberta pelos metadados do recurso protegido, registro dinâmico de cliente e PKCE.

## Decisão

- **Fluxo** (`core/mcp/oauth.ts`, puro, I/O injetada): `POST initialize` sem token; um 401 traz `WWW-Authenticate: Bearer resource_metadata=…, scope=…` (RFC 9728). Sem o cabeçalho, tenta `/.well-known/oauth-protected-resource[/caminho]`; sem metadados, o próprio servidor é o servidor de autorização (spec antiga). Os metadados do servidor de autorização vêm de RFC 8414 e, se faltarem, do OpenID (`authServerCandidates`). **Recusa** servidor sem `S256` em `code_challenge_methods_supported`, endpoint que não é `https` ou sem `registration_endpoint` (então vale o token colado).
- **Registro e login:** cliente público (`token_endpoint_auth_method: none`) por registro dinâmico (RFC 7591), PKCE S256, `resource` (RFC 8707) e os escopos do desafio (ou `scopes_supported`). O retorno chega no mesmo listener `127.0.0.1` do login do ChatGPT (`chatgptListen`/`chatgptAwaitCallback`; um de cada vez). Como a porta muda, um registro vale só para o mesmo `redirect_uri`; porta nova, registro novo. O `state` é conferido antes de trocar o código.
- **Tokens:** um registro por servidor no `expo-secure-store` (`mcp_oauth_<id>`), nunca no `edji.db`. `loadToken` devolve o token de acesso, renovado perto de vencer, com uma renovação por vez por servidor (o refresh token roda). `invalid_grant` guarda o cliente e zera os tokens: o servidor passa a "Precisa entrar" sem perder as escolhas por ferramenta. `mcp_servers.auth` (coluna que já existia) passa a ser `oauth`.
- **Pedir o login (Figma 10 · C):** uma chamada que dá 401 num servidor OAuth, ou sem token, devolve um cartão A2UI com o botão "Entrar no X" (`LoginSurface`) e uma resposta que manda o modelo parar em vez de tentar de novo. O botão não vira turno: pede ao shell a folha de login (evento `MCP_LOGIN`; as features não se importam). Se o login der certo, o chat manda o turno "Entrei, pode continuar" (`MCP_LOGGED_IN`) e o agente segue; **a mesma resposta não continua**, é um turno novo.
- **Consentimento (Figma 10 · B):** a folha `LoginSheet` abre antes do navegador, na tela MCP (ao adicionar um servidor sem token, ou em "Entrar com login"/"Entrar de novo") e no chat. Ela mostra o domínio, o que o Edji vai poder (os escopos pedidos, rotulados Ler/Escrever por palavra do nome, nunca por palpite do que fazem) e o que continua com a pessoa. Servidor sem escopos diz isso. A tela do servidor ganha o recibo (permissões, quando entrou, onde o acesso fica) e "Desconectar", que tira o login e mantém o servidor e o acesso de cada ferramenta.
- Ferramentas continuam entrando `off`; o login não liga nada.

## Fora do escopo

Cliente OAuth pré-registrado ou ID de metadados de cliente (CIMD), login sem navegador (device flow), `client_secret_basic`, ver o e-mail da conta (o servidor não precisa dar), revogar o token no servidor ao desconectar (RFC 7009), a direção A (linha do tempo com detalhes técnicos) e continuar a mesma resposta depois do login.
