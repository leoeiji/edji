# 0039: Elicitação de formulário nos servidores MCP

- **Status:** proposta; implementada, testes JS passam; **nada verificado em aparelho nem contra o Gmail real**
- **Data:** 2026-12-08
- **Relacionadas:** emenda à [0013](0013-conexoes-mcp.md) (aprovação por ferramenta) e à [0038](0038-oauth-nos-servidores-mcp.md) (Gmail)

## Contexto

O MCP oficial do Gmail (`/mcp/v1`) usa "aprovações humanas por MCP form elicitation": sem um cliente que declare a capacidade, `search_threads` volta com `omittedContent` (`DATA_PROTECTION_POLICY`) e `get_thread` falha com "This action requires user confirmation, which this client does not support". O `/mcp/v1self` não resolveu no teste do Leo. A causa por trás do `DATA_PROTECTION_POLICY` é inferida de relatos de terceiros, não de uma doc do Google.

## Decisão

- O cliente declara `capabilities.elicitation.form` e registra `onElicitationRequest` (`core/mcp/deps.ts`). O `@ai-sdk/mcp` cobre tanto `elicitation/create` no meio da chamada quanto o `input_required` da chamada.
- `core/mcp/elicitation.ts` guarda uma fila e o tópico `MCP_ELICIT`; a `Shell` mostra a folha "<servidor> pede confirmação" (`useMcpElicitation`) com Permitir e Recusar. Fechar a folha cancela; 2 minutos sem resposta recusam; sem tela escutando (nenhum ouvinte do tópico) recusa na hora.
- **Formulário do Google** (doc "Handle user approvals with form elicitation"): `requestedSchema` traz `approval_choice`, uma lista (`enum` + `enumNames`) como permitir uma vez, "sempre" para a ferramenta, o recurso, o destinatário ou o dono, e negar. A folha mostra **cada opção como botão** e responde `accept` com o valor escolhido; o Edji nunca escolhe pela pessoa (um `accept` sem valor válido vira recusa). As opções "sempre" ficam guardadas **pelo servidor**; o cliente não guarda aprovação (a doc pede para não cachear). Formulários sem lista: "Permitir" responde com os padrões (`true` para sim/não).
- Recusar nunca é repetido pelo Edji. A aprovação do servidor soma-se à do Edji (`ask`), não a substitui: para não pedir duas vezes, ponha as ferramentas do Gmail em `allow` na tela MCP e deixe o Google perguntar.

## Fora do escopo

Formulários com texto livre ou vários campos editáveis, elicitação por URL, e mostrar a pergunta na sessão de voz.
