# 0022: ChatGPT pela assinatura (Sign in with ChatGPT), spike antes da troca de provedores

- **Status:** proposta; spike implementado, **nada verificado em aparelho**
- **Data:** 2026-12-06
- **Relacionadas:** emenda futura a [0004](0004-agente-com-ai-sdk-e-openrouter.md) (hoje só OpenRouter); [0012](0012-memoria.md) (embeddings)

## Contexto

O gasto com o OpenRouter pesa, e a pessoa já paga ChatGPT Plus. Desde setembro de 2026 a OpenAI deixa apps de terceiros usarem a cota do plano pelo "Sign in with ChatGPT": OAuth com PKCE, registro dinâmico do cliente (`dynamic_agent_client`), escopo `chatgpt.tokens.use.direct` e a Responses API pública com o token OAuth. Vale para projetos open source e pessoais sem aprovação; apps comerciais estão em lista de espera.

O plano novo é uma tela de provedores com vários conectados ao mesmo tempo (ChatGPT pela assinatura, OpenRouter, servidor local) e a escolha de modelos de qualquer um. Chave de API da OpenAI fica de fora: o OpenRouter já cobre o "por uso". Antes de refatorar o agente, um spike confirma que o login funciona num Android.

## O que a OpenAI documenta (e o que pesa no Edji)

- Redirect só em loopback HTTP: `http://127.0.0.1:<porta>/auth/callback` (a porta pode variar; `localhost` não vale). Nada sobre esquema próprio ou App Link para uso do plano.
- Token de acesso de 1 h, refresh de 30 dias que gira a cada uso; refresh com `resource`, sem `scope`.
- Na Responses API: `store: false` e `stream: true` obrigatórios; sem `temperature`, `top_p`, `max_output_tokens`, `previous_response_id` e outros; tools de função dentro de um `namespace`; sem áudio, upload de arquivo e transcrição. Embeddings não aparecem.
- Modelos por `GET /v1/models` com o mesmo token, só os de `visibility: "list"`.

## Decisão (spike)

- O app escuta em `127.0.0.1` (1455, ou outra porta livre) num socket do módulo nativo (`ChatGptLoopback.kt`), abre o login no navegador do sistema, recebe o retorno, responde "Pode voltar ao Edji" e tenta trazer o app para frente. PKCE, `state`, `nonce` e o `ext_agent_host_id` são gerados no nativo (`SecureRandom`, SHA-256).
- O resto é JS puro com I/O injetada (`agent/chatgpt.ts`): URL de autorização, conferência do retorno (estado primeiro, depois erro, depois o `client_id` emitido), troca do código, conferência do ID token (emissor, audiência, validade, nonce; sem a assinatura, porque o token vem direto do endpoint por TLS, como a OIDC Core 3.1.3.7 permite), refresh em fila única e `invalid_grant` desconecta.
- O modelo vem do `@ai-sdk/openai` (Responses) com um `fetch` que põe o token novo em cada pedido e ajusta o corpo (`store`, `stream`, campos recusados, tools num `namespace` `edji`).
- Credencial num registro só (`chatgpt_auth`) no `expo-secure-store`, nunca no `edji.db`.
- Tela de teste "ChatGPT (teste)" nas Configurações: entrar, ver modelos, escolher um e rodar um turno fixo com um tool de relógio. O agente continua no OpenRouter.

## A verificar no aparelho

1. O Chrome do S26 abre `http://127.0.0.1:<porta>` vindo do `auth.openai.com` (Local Network Access pode pedir permissão ou bloquear).
2. O socket continua vivo com o Edji em segundo plano durante o login.
3. O retorno traz o app para frente (restrição de abrir activity em segundo plano no Android 10+; se falhar, a pessoa volta à mão).
4. O escopo do plano vem liberado na conta Plus.
5. O turno de teste chama o tool com o `namespace` e termina em streaming.

Se 1 ou 2 falharem, as alternativas são: pedir à OpenAI um cliente com App Link (fluxo do guia Android, que hoje só cobre identidade), ou um passo intermediário no computador. Nenhuma está decidida.

## Consequências

- Destinos de rede novos, só depois de tocar em "Entrar com ChatGPT": `auth.openai.com` (login e tokens) e `api.openai.com` (modelos e o turno de teste). O turno de teste manda uma pergunta fixa e a hora do aparelho.
- Dependência nova `@ai-sdk/openai`, travada na versão que usa o mesmo `@ai-sdk/provider-utils` do `ai`.
- Memória continua precisando de embeddings fora do plano (OpenRouter).
- Depois do spike: registro de provedores (`provider:modelId`), migração das chaves `openrouter_*`, tela de provedores e de modelos (desenho no canvas e no Figma) e emenda à ADR 0004.
