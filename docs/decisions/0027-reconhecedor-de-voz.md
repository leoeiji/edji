# 0027: Reconhecedor de voz: aparelho, app escolhido ou nuvem pela OpenRouter

- **Status:** aceita; implementada, nada verificado em aparelho
- **Data:** 2026-12-06
- **Relacionadas:** emenda a [0001](0001-ativacao-pelo-botao-lateral-android.md) (STT on-device) e ao princípio "o áudio nunca sai do aparelho"; segue o desenho da [0024](0024-motor-de-voz.md) (motor de voz); [0022](0022-provedores-e-chatgpt-pela-assinatura.md) (a chave da OpenRouter)

## Contexto

Depois de escolher o motor da fala (ADR 0024), a pessoa pediu o mesmo para ouvir: escolher modelos de transcrição, "com fallback para o atual". Até aqui a sessão de voz usava o `SpeechRecognizer` on-device e, sem ele, o serviço de reconhecimento de outro app, sem escolha. Na mesma rodada, a seção "Voz" das Configurações ficou apertada perto dos modelos de texto e ganhou um desenho próprio (Figma, página 04, seção 9b).

## Alternativas

- **Streaming pela nuvem (WebSocket, texto parcial):** a OpenRouter só expõe transcrição de arquivo. Descartado: a nuvem recebe o áudio inteiro quando a pessoa para de falar.
- **Ler a chave da OpenRouter no nativo:** como na 0024, a chave fica no `expo-secure-store` do JS. Descartado: o áudio passa pela caixa de entrada, que o JS já lê para responder.
- **Gravar duas vezes (reconhecedor do aparelho e áudio cru ao mesmo tempo):** o Android não divide o microfone entre o `SpeechRecognizer` e um `AudioRecord`. Descartado: a reserva transcreve o mesmo arquivo pelo `EXTRA_AUDIO_SOURCE` (API 33+).

## Decisão

- **Configurações → Voz** vira um grupo com duas linhas, cada uma abrindo a sua folha: **Fala** (o conteúdo da 0024) e **Ouvir**. Ouvir tem "Automático" (o comportamento de antes, o padrão), cada serviço de reconhecimento instalado (Google, Samsung…, por `RecognitionService.SERVICE_INTERFACE`, sem o stub do próprio Edji) e "OpenRouter" na nuvem. Escolher a nuvem passa sempre por uma folha de aviso ("o áudio sai do celular; enquanto você fala aparece só 'Ouvindo…'") antes da lista de modelos (`GET /audio/transcriptions/models`, os que aceitam WAV ou não dizem). Guardado no nativo (`edji-stt`, `SttSettings`).
- **App escolhido:** o `VoiceCapture` abre aquele serviço; se ele falhar por indisponível, rede, servidor ou permissão (erros 2, 4, 5, 8, 11–15), cai no automático.
- **Nuvem:** o `CloudCapture` grava com `AudioRecord` (fonte `VOICE_RECOGNITION`, 16 kHz, mono, 16 bits) num `.pcm` do cache; o fim da fala é do `SilenceDetector` (Kotlin puro, testado na JVM: fala depois de 150 ms acima de −40 dBFS, fim após 1,2 s de silêncio, desiste em 6 s sem fala, corta em 30 s). O arquivo entra na caixa de entrada (`CommandInbox` versão 3, coluna `audio_path`) e a sessão mostra "Transcrevendo…" com prazo de 8 s. O JS (`core/transcription.ts`) põe o cabeçalho WAV, manda em base64 para `/audio/transcriptions` com `language: pt` e 6 s de limite, e entrega o texto por `setCommandTranscript`; daí segue igual a um comando falado.
- **Reserva:** erro, falta de rede, chave ou modelo, texto vazio ou prazo vencido levam a sessão a cancelar o comando e transcrever o mesmo arquivo no aparelho ("Transcrevendo no celular…"). Quem chega primeiro vale: um texto da nuvem depois da reserva é descartado (`setCommandTranscript` responde falso e o JS para). Abaixo do Android 13 não há reserva com o mesmo áudio, e a sessão mostra o erro.
- O arquivo é da sessão: ela o apaga ao terminar, com ou sem resposta. O registro guarda só o motivo da falha, nunca o texto nem o áudio.

## Consequências

- **Privacidade:** com a nuvem escolhida, o áudio de cada pedido de voz vai à OpenRouter e ao provedor do modelo. É a primeira vez que áudio sai do aparelho; o padrão continua no aparelho, e a escolha passa pelo aviso.
- Na nuvem não há texto parcial enquanto a pessoa fala; a resposta começa depois da transcrição (mais ~1 a 3 s).
- Custo por uso na OpenRouter, centavos por mês para comandos curtos.
- **A validar em aparelho:** o limiar do `SilenceDetector` no S26 (carro, rua); a latência da transcrição com o Headless JS acordando; o `EXTRA_AUDIO_SOURCE` no reconhecedor on-device da Samsung e do Google; escolher o serviço do Google pelo componente.
- **Fora do escopo:** as "Vozes para baixar" (Piper) que aparecem no Figma 9b não foram aprovadas nem implementadas.
