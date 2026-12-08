# 0041: Resposta falada no acesso rápido

- **Status:** proposta; implementada, testes escritos; **nada verificado em aparelho** (rota de áudio, Bluetooth, viva-voz)
- **Data:** 2026-12-08
- **Relacionadas:** [0021](0021-remetente-e-fala-nas-rotinas.md) e [0024](0024-motor-de-voz.md) (voz), [0027](0027-reconhecedor-de-voz.md) (sessão de voz)

## Decisão

- Ao terminar a resposta (`onReplyDone` "done"), a sessão chama `Speaker.speakReply`: usa o motor de "Fala" no aparelho no aparelho. Com a voz da nuvem escolhida, o JS busca o áudio no OpenRouter (só depois de a rota permitir, para não gastar à toa) e o nativo toca; se falhar ou passar de 8 s, lê o motor reserva.
- Configuração nativa em `edji-speech`: ligado, viva-voz permitido e endereços Bluetooth escolhidos (vazio = qualquer). Tela: Configurações → Voz → Resposta falada.
- `SpeakRules.replyReason` decide, em Kotlin puro e testado na JVM: nunca em ligação; com Bluetooth ativo, só se for um dos escolhidos; fone com fio fala; sem nada conectado, só com viva-voz permitido e fora do silencioso.
- A rota vem de `AudioManager.getDevices(OUTPUTS)` no instante da resposta. O texto vai sem markdown, links e código (`SpeakRules.spoken`), cortado em 1.200 caracteres.
- Tocar para falar de novo, enviar outro turno ou fechar a sessão corta a fala.

## Fora do escopo

Fala em streaming por frase (começar a falar antes de a resposta acabar), e escolher o Bluetooth por rota de mídia em vez de saída ativa.
