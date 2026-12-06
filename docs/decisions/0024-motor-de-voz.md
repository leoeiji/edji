# 0024: Motor de voz dos avisos: aparelho ou nuvem pela OpenRouter

- **Status:** aceita; implementada, nada verificado em aparelho
- **Data:** 2026-12-06
- **Relacionadas:** emenda a [0021](0021-remetente-e-fala-nas-rotinas.md) (ação `speak`); [0022](0022-provedores-e-chatgpt-pela-assinatura.md) (provedores e a chave da OpenRouter); [0005](0005-rotinas.md) (fila de rotinas)

## Contexto

A ação `speak` (ADR 0021) usava o motor de voz padrão do sistema sem escolher voz. No S26 o padrão é o da Samsung, e a pessoa achou a voz "extremamente robótica". Ela pediu para escolher o motor: Samsung, Google e uma voz da OpenAI; depois, qualquer modelo de voz da OpenRouter.

## Alternativas

- **ML Kit GenAI Text-to-Speech** (voz generativa no aparelho, S26 suportado): natural e sem rede, mas em alpha (`1.0.0-alpha1`). Fica para quando sair do alpha, como mais um motor do aparelho.
- **Chave própria da API da OpenAI:** um provedor novo só para a voz. Descartado: a OpenRouter expõe `/api/v1/audio/speech` com vários modelos (OpenAI, ElevenLabs, Gemini…) e a chave já está conectada (ADR 0022). O login do ChatGPT pela assinatura não faz áudio.
- **Ler a chave da OpenRouter no nativo:** ela fica no `expo-secure-store` do JS; o nativo não lê esse armazenamento (ADR 0002). Descartado: a voz da nuvem passa pela fila do JS, como o `run_tool`.

## Decisão

- **Configurações → Voz:** os motores instalados (consulta por `TTS_SERVICE`, com `<queries>` no manifesto), "Padrão do celular" e "Na nuvem (OpenRouter)". Na nuvem, qualquer modelo de `GET /audio/speech/models` que responda em mp3 (pt-BR primeiro) e uma das vozes dele (ou um id digitado, quando o modelo aceita qualquer um), e o motor do aparelho para quando a nuvem falhar. "Ouvir exemplo" com uma frase inventada, sem as regras de rota. Guardado no nativo (`edji-speech`, `Speaker.config`), porque a voz fala com o app fechado.
- **No aparelho:** o `TextToSpeech` abre o motor escolhido pelo pacote e escolhe a melhor voz pt-BR instalada que não precisa de rede (maior `quality`, depois menor `latency`; `SpeakRules.pickVoice`, testada na JVM). Sem nenhuma, fica a do motor para pt-BR.
- **Na nuvem:** a ação confere a rota antes (aviso que não vai tocar nunca sai do aparelho), põe na fila do JS um item `speak` com o texto e um id, e arma um prazo de 8 s. O JS pede o mp3 à OpenRouter (`response_format: mp3`, a voz e, para quem aceita, `instructions` pedindo português do Brasil natural), com 5 s de limite, salva no cache e chama `playSpeech`. Quem pegar o id primeiro fala (`SpeakRules.Claims`): o áudio da nuvem ou, vencido o prazo, o motor do aparelho; o outro não faz nada. Falha de rede, chave ou resposta fala no aparelho na hora (`speakFallback`). Um aviso nunca é reprocessado depois: atrasado, ele perde o sentido.
- O áudio toca com os mesmos atributos e foco do aparelho (orientação de navegação, música abaixa) e o arquivo é apagado ao terminar. O registro da execução guarda só como terminou, nunca o texto.

## Consequências

- **Privacidade:** com a nuvem escolhida, o texto de cada aviso (por exemplo, a mensagem que chegou) vai à OpenRouter e ao provedor do modelo de voz, sem ninguém presente. Escolher "Na nuvem" é o opt-in, com o aviso na tela; o padrão continua no aparelho. Fica no `edji-routines.db` só enquanto está na fila.
- Custo por uso na OpenRouter, centavos por mês para avisos curtos.
- **A validar em aparelho:** a voz escolhida do Google contra a da Samsung; o Headless JS acordar e a nuvem responder dentro dos 8 s com a tela apagada; o mp3 tocar pelo som do carro.
