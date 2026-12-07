# 0035: Abrir links e rotas a partir do agente

- **Status:** proposta; implementada, **Kotlin não compilado aqui e nada verificado em aparelho**
- **Data:** 2026-12-07
- **Relacionadas:** emenda à [0005](0005-rotinas.md) (a ação `open_url` das rotinas) e à [0003](0003-arquitetura-de-plugins.md)

## Contexto

O Leo pediu no chat rápido "procura uma maltodextrina na Growth e abre pra mim" e esperava o Chrome aberto, e quer que "vamos pro trabalho" já abra a rota. Não havia como: `open_app` e `open_url` existiam só como **ações de rotina** (`ActionRunner.kt`), nunca como tool do agente, então o modelo não tinha nada para chamar e só respondia em texto.

## Decisão

- Plugin `open` ("Abrir", ligado por padrão, só tools): `open.url` (link `https:` sem credenciais), `open.search` (busca no navegador, com `site` opcional para ficar numa loja; abre só a página de resultados do Google com `site:`), `open.navigate` (Google Maps, `google.navigation:q=...&mode=`, com o link web de rota se o Maps não estiver instalado), `open.save_place`, `open.places` e `open.delete_place`.
- **Lugares com nome** ("casa", "trabalho", sinônimos como "trampo") ficam na tabela `open_places` do `edji.db`, no aparelho. Se "casa" ou "trabalho" não estiverem guardados, o `open.navigate` não chuta: devolve o pedido de perguntar o endereço e guardar. Os tools de lugar têm `keepOutOfMemory`, então o endereço não vira fato na memória.
- **Nativo:** `EdjiAssistant.openExternal(uri, pkg)` (`ExternalOpen.kt`) aceita só `https`, `http`, `geo` e `google.navigation`. Na **sessão de voz**, a intent sai por `startAssistantActivity` e a sessão se esconde (`EdjiSession.openThroughSession`), o único caminho do assistente isento do bloqueio de início em segundo plano; no **chat**, sai da activity do app; sem nenhum dos dois, só com a permissão "abrir apps" (`canStartActivitiesInBackground`). Resultados `opened`, `no_app` e `blocked`: o agente só diz que abriu quando abriu.
- Não é `readOnly` nem `web`: um turno em que o Edji fala sozinho nunca abre nada.

## Fora do escopo

Abrir apps pelo nome (já existe como ação de rotina), achar o produto na loja (a busca só abre os resultados), geocodificar o endereço no app (o Maps resolve), rota com paradas e abrir a rota pela barra de comando do Diário.
