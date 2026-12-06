# 0022: Vários provedores de modelo e o ChatGPT pela assinatura

- **Status:** aceita; implementada, **nada verificado em aparelho**
- **Data:** 2026-12-06
- **Relacionadas:** emenda a [0004](0004-agente-com-ai-sdk-e-openrouter.md) (o agente deixa de ser só OpenRouter), [0006](0006-chat-com-historico.md) (modelo leve), [0012](0012-memoria.md) (embeddings continuam no OpenRouter), [0009](0009-anexos-no-chat.md) (aviso de imagem)

## Contexto

O gasto com o OpenRouter pesa, e a pessoa já paga o ChatGPT Plus. Desde setembro de 2026, a OpenAI deixa apps de terceiros usarem a cota do plano pelo "Sign in with ChatGPT": OAuth com PKCE, registro dinâmico do cliente (`dynamic_agent_client`), escopo `chatgpt.tokens.use.direct` e a Responses API pública com o token OAuth. Projetos open source e pessoais podem usar sem aprovação; apps comerciais estão em lista de espera.

A pessoa quer conectar vários provedores ao mesmo tempo e escolher modelos de qualquer um. Desenho aprovado no canvas "Edji: Provedores de modelo" (Provedores, Conectar provedor, Modelos).

## O que a OpenAI documenta (e o que pesa no Edji)

- Retorno do login só em loopback HTTP: `http://127.0.0.1:<porta>/auth/callback` (a porta pode variar; `localhost` não vale). Nada sobre esquema próprio ou App Link para o uso do plano.
- Token de acesso de 1 h, refresh de 30 dias que gira a cada uso; refresh com `resource`, sem `scope`.
- Na Responses API: `store: false` e `stream: true` obrigatórios; sem `temperature`, `top_p`, `max_output_tokens`, `previous_response_id` e outros; tools de função dentro de um `namespace`; sem áudio, upload de arquivo e transcrição. Embeddings não aparecem.
- Modelos por `GET /v1/models` com o mesmo token, só os de `visibility: "list"`.

## Alternativas

- **Chave de API da OpenAI:** descartada pela pessoa. O OpenRouter já cobre o "por uso".
- **Anthropic e Google diretos:** descartados pelo mesmo motivo.
- **Endpoint privado do Codex (`chatgpt.com/backend-api/codex`), como fazem ferramentas por engenharia reversa:** sem garantia, pode quebrar a qualquer hora e esbarra nos termos. Descartado: só o caminho oficial.
- **Um provedor por vez:** mais simples, mas a pessoa quer o modelo da conversa no plano e outro (barato ou local) para as tarefas leves. Descartado.

## Decisão

- **Provedores:** `chatgpt` (assinatura), `openrouter` (chave) e `local` (servidor compatível com a API da OpenAI: Ollama, LM Studio). Vários conectados ao mesmo tempo (`Connections`, `agent/providers.ts`).
- **Nome do modelo:** `<provedor>:<id>` (`chatgpt:gpt-6.1`, `openrouter:anthropic/claude-sonnet-5.5`, `local:llama3.2`). Sem prefixo conhecido é um id do OpenRouter, como era salvo antes. Os ids salvos antes (`openrouter_model`, `openrouter_light_model`) são lidos como `openrouter:<id>` até a pessoa escolher outro; os novos vão em `agent_model` e `agent_light_model`.
- **Antes de qualquer rede:** `readiness` confere se há provedor (`noProvider`), modelo (`noModel`) e se o provedor do modelo está conectado (`providerOff`). Sem isso, nenhum pedido sai, como antes sem chave.
- **`CreateModel(connections, model)`** substitui `createModel(apiKey, model)` no agente, no modelo leve, no turno do chat, nas rotinas e na memória. O real (`agent/models.ts`) escolhe: ChatGPT pela Responses API, local pela Chat Completions do `@ai-sdk/openai`, OpenRouter como antes.
- **Login do ChatGPT:** o app escuta em `127.0.0.1` (1455, ou outra porta livre) num socket do módulo nativo (`ChatGptLoopback.kt`), abre o login no navegador do sistema, recebe o retorno, responde "Pode voltar ao Edji" e tenta trazer o app para frente. PKCE, `state`, `nonce` e o `ext_agent_host_id` são gerados no nativo. O resto é JS com I/O injetada (`agent/chatgpt.ts`): conferência do retorno (estado primeiro), troca do código, conferência do ID token (emissor, audiência, validade, nonce; sem a assinatura, porque o token vem direto do endpoint por TLS, como a OIDC Core 3.1.3.7 permite), refresh em fila única, e `invalid_grant` desconecta. "Conectado" é ter o escopo do plano.
- **Pedidos no plano:** um `fetch` põe o token novo em cada pedido e ajusta o corpo (`store`, `stream`, campos recusados, tools num `namespace` `edji`, e o mesmo `namespace` nas chamadas anteriores do histórico).
- **Memória:** embeddings continuam no OpenRouter (o plano não tem embeddings); sem a chave do OpenRouter, a busca é só por palavras. O modelo leve, que extrai as memórias, pode ser de qualquer provedor.
- **Anexos:** o aviso "este modelo não lê imagem" só vale para modelos do OpenRouter, que dizem isso na lista; os do plano e os locais não são conferidos.
- **Telas (Configurações):** "Provedores" (os conectados, "Conectar provedor" com ChatGPT, OpenRouter e servidor local; cada um abre uma folha para trocar, testar e desconectar) e "Modelos" (Conversa, Leve e Memória; a escolha é uma lista única dos modelos de todos os provedores conectados, com busca, filtro por provedor e preço por milhão de tokens do OpenRouter). O "Testar" do ChatGPT roda um turno fixo com um tool de relógio.
- **Credenciais:** tudo no `expo-secure-store` (`openrouter_api_key`, `chatgpt_auth`, `local_base_url`, `local_api_key`), nunca no `edji.db`.

## A verificar no aparelho

1. O Chrome do S26 abre `http://127.0.0.1:<porta>` vindo do `auth.openai.com` (o Local Network Access pode pedir permissão ou bloquear).
2. O socket continua vivo com o Edji em segundo plano durante o login.
3. O retorno traz o app para frente (restrição de abrir activity em segundo plano no Android 10+; se falhar, a pessoa volta à mão).
4. O escopo do plano vem liberado na conta Plus.
5. Um turno com tools chama o tool dentro do `namespace` e termina em streaming, e o histórico com chamadas anteriores é aceito.
6. Servidor local na mesma rede: o Android pode exigir tráfego em texto claro para `http://` (`usesCleartextTraffic`).

Se 1 ou 2 falharem, as saídas são pedir à OpenAI um cliente com App Link (o guia Android hoje só cobre identidade) ou um passo intermediário no computador. Nenhuma está decidida.

## Consequências

- Destinos de rede novos, cada um só depois que a pessoa conecta: `auth.openai.com` (login e tokens) e `api.openai.com` (modelos e conversa no plano); o endereço do servidor local.
- Dependência nova `@ai-sdk/openai`, travada na versão que usa o mesmo `@ai-sdk/provider-utils` do `ai`.
- O custo das respostas no plano não aparece em US$ nas métricas (ADR 0008): o passo fica com `cost` nulo.
- Mensagens de erro falam de "provedor" em vez de "OpenRouter", exceto a de créditos.
