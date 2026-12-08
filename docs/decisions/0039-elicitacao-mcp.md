# 0039: Elicitação de formulário nos servidores MCP

- **Status:** proposta; implementada, testes JS passam; **nada verificado em aparelho nem contra o Gmail real**
- **Data:** 2026-12-08
- **Relacionadas:** emenda à [0013](0013-conexoes-mcp.md) (aprovação por ferramenta) e à [0038](0038-oauth-nos-servidores-mcp.md) (Gmail)

## Contexto

O MCP oficial do Gmail (`/mcp/v1`) usa "aprovações humanas por MCP form elicitation": sem um cliente que declare a capacidade, `search_threads` volta com `omittedContent` (`DATA_PROTECTION_POLICY`) e `get_thread` falha com "This action requires user confirmation, which this client does not support". O `/mcp/v1self` não resolveu no teste do Leo. A causa por trás do `DATA_PROTECTION_POLICY` é inferida de relatos de terceiros, não de uma doc do Google.

## Decisão

- O cliente declara `capabilities.elicitation.form` e registra `onElicitationRequest` (`core/mcp/deps.ts`). O `@ai-sdk/mcp` cobre tanto `elicitation/create` no meio da chamada quanto o `input_required` da chamada.
- `core/mcp/elicitation.ts` guarda uma fila e o tópico `MCP_ELICIT`; a `Shell` mostra a folha "<servidor> pede confirmação" (`useMcpElicitation`) com Permitir e Recusar. Fechar a folha cancela; 2 minutos sem resposta recusam; sem tela escutando (nenhum ouvinte do tópico) recusa na hora.
- "Permitir" responde `accept` com os valores padrão do formulário (`true` para sim/não, a primeira opção de uma lista, o `default` quando há); campos de texto ficam vazios e os títulos aparecem na folha. Formulários que precisam de texto livre ficam fora.
- Recusar nunca é repetido pelo Edji. A aprovação do servidor soma-se à do Edji (`ask`), não a substitui.

## Fora do escopo

Formulários com texto livre ou vários campos editáveis, elicitação por URL, e mostrar a pergunta na sessão de voz.
