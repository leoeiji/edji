# 0027: Menos tokens por passo e o uso no anel de contexto

- **Status:** aceita; implementada, nada verificado em aparelho
- **Data:** 2026-12-06
- **Relacionadas:** emenda a [0008](0008-metricas-de-uso.md) (onde o chat mostra os tokens), [0009](0009-anexos-no-chat.md) (anexos de turnos antigos), [0010](0010-skills-do-agente.md) (tools que esperam a skill) e [0012](0012-memoria.md) (extração); Figma, página **01 · Chat**, seção **1c. Uso de tokens** (1.8.1 a 1.8.4)

## Contexto

Medição de uma conversa típica: cada passo mandava cerca de 14 mil tokens só de definições de tools (60 tools; as de rotinas sozinhas, 7.796), contra 138 de instruções e 369 do catálogo de skills. Nada pedia cache ao provedor, então o histórico era cobrado inteiro a cada passo. Anexo só valia no turno em que foi mandado (o modelo não via nada dele depois). Resultados longos de tools antigos voltavam inteiros em todo turno. E o chat mostrava tokens sob cada resposta e no topo, sem dizer o que enchia o contexto.

## Decisão

- **Cache.** OpenRouter: `session_id` = `edji-c<id local da conversa>` (prende a conversa no mesmo provedor de cima) e, só para modelos `anthropic/`, `cache_control` automático. ChatGPT: o mesmo valor em `prompt_cache_key`. Servidor local: nada (alguns recusam campos que não conhecem). A linha "Agora" vai na última mensagem do usuário e fica guardada (`chat_messages.model_stamp`): o turno retomado manda os mesmos bytes, e o prompt de sistema não muda dentro da conversa.
- **Anexos antigos** (emenda à 0009): imagem e PDF vão inteiros por mais 2 turnos; depois viram uma linha com o nome e a nota curta que o modelo leve escreveu ao chegar o anexo (`chat_parts.att_note`, até 160 caracteres). O modelo pode pedir o arquivo de volta com `attachments.read` (id `a<turno>.<n>`); o arquivo volta só para aquela resposta.
- **Tools sob demanda.** `Tool.afterSkills` lista as skills que liberam o tool. Criar, alterar e testar rotina só aparecem (`activeTools` do `prepareStep`) depois de `skills.load` de `routines.create_routine` ou `routines.fix_failure`, nesse turno ou num anterior da conversa. Onde não há skills (execução de rotina), todos ficam.
- **Resultados antigos.** Resultado de tool com mais de 600 caracteres, de resposta com mais de 2 turnos, vai cortado em 400 com o tamanho original e "chame a tool de novo". O corte depende só da idade em turnos, então fica igual dali em diante e não quebra o cache. `skills.load` fica inteiro.
- **Memória** (emenda à 0012): mensagem só de conversa fiada ("valeu", "ok, beleza") não chama o modelo leve, a não ser que responda a uma pergunta do Edji.
- **Composição de cada passo.** O `prepareStep` mede, em caracteres, o sistema, os tools oferecidos (e quantos de quantos), o histórico e as partes de arquivo; `usage_steps` ganha essas colunas (migração 2, só tamanhos). A tela reparte o total de entrada do provedor por esses tamanhos e diz que é estimativa.
- **Na tela** (emenda à 0008): sai a linha sob a resposta e o total no topo. No cabeçalho do chat, um anel de 20 px com o contexto do último passo sobre a janela do modelo (`context_length` da lista pública do OpenRouter), no matiz de aviso a partir de 80%; sem janela conhecida (ChatGPT, local), só o tamanho ("18,2 mil"). Tocar abre "Esta conversa": contexto agora com a composição, consumo, cache, por provedor (custo parcial quando algum passo não tem preço), segundo plano (título, memória e notas de anexo, fora do total), tempo e cada resposta, que abre a folha antiga dela. Cada categoria tem um matiz próprio (`theme.category`, emenda de dez/2026 à 0014).

## Alternativas

- **Busca de tools (tool search)** em vez de liberar por skill: mais genérico, mas custa um passo a mais em toda tarefa nova e depende do modelo achar o tool. Fica para quando houver mais plugins grandes.
- **Resumir resultados antigos com o modelo leve:** uma chamada por resultado, e o texto muda a cada resumo, quebrando o cache. O corte fixo é de graça e estável.
- **Mandar anexos antigos sempre:** imagem custa ~1 mil tokens por turno para sempre. A nota curta mais `attachments.read` cobre o "e aquela foto?".

## Consequências

- **Privacidade:** o modelo leve passa a receber a imagem ou o PDF anexado, uma vez, para escrever a nota (sob o mesmo opt-in do provedor). `session_id` e `prompt_cache_key` levam só o número local da conversa. Com Anthropic pelo OpenRouter, o provedor guarda o prefixo em cache por alguns minutos, como já fazem OpenAI, DeepSeek e Gemini sozinhos.
- Uma tarefa de rotina gasta um passo a mais quando o modelo não carregou a skill (ele vê no catálogo que precisa).
- O corte de resultados muda o prefixo uma vez por turno (o resultado que acabou de envelhecer): o cache perde dali para frente só naquele turno.
- **A verificar em aparelho:** se `cached_tokens` aparece nas métricas com OpenRouter e ChatGPT; o anel desenhado com views no S26; o tempo da nota do anexo no modelo leve.
