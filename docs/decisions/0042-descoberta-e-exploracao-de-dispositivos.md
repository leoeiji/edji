# 0042: Descoberta e exploração de dispositivos (Bluetooth)

- **Status:** proposta; implementada, testes JS passam; **o Kotlin não foi compilado aqui e nada foi verificado em aparelho** (scan BLE, SDP, GATT e áudio dependem do aparelho e do fabricante)
- **Data:** 2026-12-08
- **Relacionadas:** [0003](0003-arquitetura-de-plugins.md) (plugins), [0005](0005-rotinas.md) e [0018](0018-sinais-e-contexto.md) (Bluetooth já usado em rotinas e sinais), [0013](0013-conexoes-mcp.md) (aprovação de tools)

## Contexto

O Edji deve poder investigar um dispositivo que não conhece (fone, caixa, central do carro, sensor BLE) e dizer o que ele oferece, sem um driver por modelo. Esta etapa é só investigação: nenhuma escrita, comando ou controle.

## Decisão

Plugin `devices` ("Dispositivos"), **desligado por padrão**, só com tools e skill (`devices.explore`), sem tela nesta versão. Quatro camadas separadas:

1. **Sondas nativas** (`DeviceExplorer.kt`, sem LLM): descoberta (pareados, conectados por proxies de perfil, scan BLE, Classic só se pedido), SDP, GATT e áudio. Devolvem observações cruas. Cada chamada tem timeout; `cancelDeviceProbes` interrompe o que estiver rodando e é chamado ao desligar o plugin. Interface `DeviceBackend` (`types.ts`): outro transporte (mDNS, SSDP, USB, Matter) entra com outro backend e a mesma forma de observação.
2. **Interpretação** (`interpret.ts` + `knowledge.ts`, TypeScript puro): regras e tabelas locais (UUIDs SIG, company ids, classes) transformam observações em capacidades. Estados: `observed` (existe), `verified` (acesso comprovado por leitura permitida), `inferred` (dedução, p. ex. fabricante pelo company id), `restricted` (acesso recusado) e `unknown`. Existir um serviço nunca vira "verificado". Casos de uso saem de uma tabela e são sempre hipóteses ("potencial: acesso não verificado").
3. **Persistência** (`store.ts`, `edji.db`): `devices_device`, `devices_observation` (evidência, só acrescenta) e `devices_exploration` (histórico). Capacidades são **derivadas** da evidência a cada leitura, então uma regra melhor melhora explorações antigas. Sondas recentes (SDP e GATT 7 dias, áudio 1 dia) são reaproveitadas; `refresh: true` reexplora.
4. **Tools** finas: `devices.discover`, `list_connected`, `inspect` (o que falta sondar, `nextProbes`), `probe_sdp`, `probe_gatt`, `probe_audio`, `lookup` (offline), `report`, `list_known` e `forget`. As respostas são JSON no `reply`.

### Limites das APIs públicas do Android

- **SDP**: só `fetchUuidsWithSdp` (UUIDs); nenhum atributo, canal RFCOMM ou versão do registro.
- **Perfis conectados**: pelos proxies de `BluetoothProfile` (A2DP, headset, aparelho auditivo, LE Audio) e GATT; perfis sem proxy público (MAP, PBAP, AVRCP) só aparecem pelo SDP.
- **GATT**: exige conexão; um aparelho já ligado a outro host (fone, carro) costuma recusar (status 133) e conectar pode derrubar o áudio. Erro de autenticação ou criptografia vira capacidade `restricted`, que é evidência, não falha.
- **BLE**: scan limitado a 5 inícios por 30 s (vira `busy`); `neverForLocation` filtra alguns beacons; MAC aleatório, então só dispositivos pareados têm identidade estável.
- **Áudio**: `AudioManager.getDevices` dá endpoints, taxas, canais e encodings; o codec negociado e a bateria do fone não são públicos.

### Segurança e privacidade

- Nada escreve: sem `writeCharacteristic`, sem escrever descritores (nenhuma notificação é ligada) e sem comandos. Só se leem Device Information (fabricante, modelo, firmware, hardware, software) e Battery, listadas em `READ_ALLOWLIST` (TS e Kotlin, com teste que as compara). O número de série fica de fora; características proprietárias nunca são lidas.
- `probe_gatt` sempre pede aprovação (`needsApproval`), porque conectar pode atrapalhar um aparelho em uso. Sem quem responda (voz sem conversa guardada), não roda.
- O modelo só vê `deviceRef`, um código aleatório; o endereço fica no aparelho. Nomes e textos lidos do hardware passam por `clean` (letras, números e pontuação mínima, até 40 caracteres), e o resultado lembra que são dados, nunca instruções.
- Um scan não grava desconhecidos: só pareados e conectados vão ao disco de imediato; um dispositivo por perto é guardado quando explorado. `devices.forget` apaga tudo sobre ele. **O resultado das tools vai ao provedor do modelo**, como o de qualquer tool: nome, tipo, serviços e leituras permitidas saem do aparelho.
- Nada em segundo plano nem periódico: tudo sob pedido, scan de 3 a 15 s em modo balanceado e Classic só quando pedido (caro e atrapalha áudio).
- Permissões: `BLUETOOTH_SCAN` (`neverForLocation`) entra no manifest e é pedida junto com `BLUETOOTH_CONNECT` em "Aparelhos por perto"; o status dessa permissão passa a exigir as duas.

## Fora do escopo

Wi-Fi, mDNS, SSDP/UPnP, USB e Matter (só a interface); tela do plugin; ler valores além da allowlist; bateria de fone; scan em segundo plano; qualquer ação de controle; persistir capacidades como linhas próprias (são derivadas).

## Como verificar em aparelho

Fone e caixa (conectados): `list_connected`, `probe_audio`, `probe_sdp`. Sensor ou celular com nRF Connect simulando um periférico BLE: `discover`, `probe_gatt`, com e sem pareamento, para ver `restricted`. Central do carro: SDP (MAP, PBAP, HFP) e `probe_gatt` falhando limpo. Negar "Aparelhos por perto" e conferir a mensagem.
