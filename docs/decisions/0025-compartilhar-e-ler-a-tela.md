# 0025: Compartilhar com o Edji e o que tem na tela

- **Status:** aceita; implementada, nada verificado em aparelho
- **Data:** 2026-12-06
- **Relacionadas:** emenda a [0009](0009-anexos-no-chat.md) (anexos vindos de outro app) e [0001](0001-ativacao-pelo-botao-lateral-android.md) (a sessão de voz lê a tela); [0003](0003-arquitetura-de-plugins.md), [0011](0011-hooks-do-agente.md) (`addContext`), [0012](0012-memoria.md) (`keepOutOfMemory`), [0018](0018-sinais-e-contexto.md)

## Contexto

Os assistentes que saíram em 2026 (Muse da Meta, os dots da OpenAI, o Grok Bot da xAI) rodam na nuvem e só sabem o que a pessoa conecta a eles. O Edji está dentro do Android e pode receber o que a pessoa está vendo. Faltavam os dois caminhos mais curtos: mandar algo de outro app para o Edji ("esse reel vira lista de compras", "resume esse PDF") e perguntar sobre a tela aberta sem copiar nada.

## Alternativas

- **Biblioteca de share intent** (`expo-share-intent` e parecidas): resolve o JS, mas traz um plugin de configuração e código nativo de terceiros para o que são 100 linhas no módulo que já temos. Descartado.
- **Captura da tela (`onHandleScreenshot`)** para ler imagem, vídeo e jogos: manda uma imagem inteira ao modelo e o caminho da voz ainda não leva anexos. Fica para depois; hoje vale só o texto.
- **Mandar o texto da tela em todo turno de voz:** simples, mas leva ao provedor tudo o que estava na tela, mesmo quando o pedido não tem nada a ver. Descartado: vai só o app e a página, e o texto quando o modelo chama `screen.read`.

## Decisão

### Compartilhar com o Edji

- O app aparece na folha de compartilhar do Android para `ACTION_SEND` e `ACTION_SEND_MULTIPLE` com os tipos que o chat lê: `text/plain`, `text/csv`, `text/markdown`, `application/json`, `application/pdf` e `image/*` (`android.intentFilters` do `app.config.ts`, sem plugin próprio).
- **Nativo (`SharedContent`):** lê o texto, o assunto e até 4 arquivos (`EXTRA_STREAM`, ou o `clipData`) e copia cada um para `cache/shared/` na hora, porque a permissão de leitura de um `content://` acaba com a atividade. Arquivo acima de 10 MB é listado sem cópia. Cópias com mais de 24 h são apagadas na próxima vez. Regras puras em `ShareRules` (nome, extensão pelo tipo, cópia com limite), testadas na JVM. Cada compartilhamento é entregue uma vez (`takeShared`); com o app aberto, o `OnNewIntent` avisa o JS pelo evento `onShare`.
- **JS:** `core/share.ts` (puro) junta assunto e texto sem repetir, corta em 20 mil caracteres e passa os arquivos pelas regras e limites da ADR 0009. A `Shell` abre uma conversa nova; o texto entra na caixa (abaixo do que já estava escrito) e os arquivos viram anexos, imagens reduzidas como uma foto escolhida. **Nada é mandado sozinho:** a pessoa escreve o que quer e toca em enviar.

### O que tem na tela

- **Plugin `screen` ("Tela", grupo Agente), desligado por padrão.** Ligar é o opt-in; o interruptor é espelhado no nativo (`ScreenContext.setReading`).
- **Sessão de voz:** com o plugin ligado, `onHandleAssist` lê, fora da thread principal, o `AssistStructure` (texto e descrição das views visíveis, nunca campos de senha), o app e o endereço da página (`AssistContent.webUri`). `ScreenRules` (puro, testado na JVM) tira senhas, linhas vazias e repetidas e corta em 6.000 caracteres. Fica **só na memória**, ligado à sessão, e some quando ela fecha. O Android só entrega a tela com o interruptor "Usar texto da tela" do assistente digital ligado e nunca de uma janela segura (banco, senhas).
- **Turno de voz:** o `turn.start` acrescenta a linha "Tela" com o app e a página (sem esquema nem query, para tokens de URL não irem em todo turno), e manda o modelo chamar `screen__read` só se o pedido falar da tela.
- **Tool `screen.read`** (`readOnly`, `keepOutOfMemory`): o app, o endereço inteiro e o texto, marcado como texto de terceiros que o modelo não deve seguir. Só responde à sessão de voz que chamou; no chat, numa rotina ou num turno pró-ativo, não lê nada.

## Consequências

- **Privacidade:** compartilhar não manda nada; o que for enviado segue as regras dos anexos (ADR 0009). Com a Tela ligada, cada pedido de voz leva o nome do app e a página ao provedor do modelo, e o texto da tela vai só quando o modelo chama `screen.read`. O texto da tela nunca é gravado em disco e o turno que o lê não vira memória.
- Telas sem texto (imagem, vídeo, jogos, apps que desenham tudo num canvas) não dão nada; a captura de tela fica para uma fase seguinte.
- **A validar em aparelho:** o Edji na folha de compartilhar de Instagram, Chrome, galeria e app de arquivos; a cópia de um PDF grande; um compartilhamento com o app fechado e com o app aberto; o `onHandleAssist` chegando no S26 com o botão lateral e o texto de apps como Chrome, Instagram e WhatsApp; a tela bloqueada não entregar nada.
