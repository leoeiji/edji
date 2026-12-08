# 0043: Controle genérico de dispositivos e rede local

- **Status:** proposta; implementada, testes JS e JVM escritos; **nada disto foi verificado em aparelho** (a ADR 0042 foi testada num Galaxy com Buds3 Pro e um MacBook; os itens novos não)
- **Data:** 2026-12-08
- **Relacionadas:** [0042](0042-descoberta-e-exploracao-de-dispositivos.md) (emenda: a exploração deixa de ser só leitura quando a pessoa aprova), [0013](0013-conexoes-mcp.md) (cartão de aprovação), [0010](0010-skills-do-agente.md) (skills da pessoa), [0005](0005-rotinas.md) e [0018](0018-sinais-e-contexto.md) (gatilho Bluetooth)

## Contexto

Com a 0042 o agente descobre o que um dispositivo oferece, mas não pode usá-lo. A pessoa não quer código por modelo ("feature ANC"): o agente deve descobrir o protocolo, testar com aprovação e guardar o que aprendeu. O ANC dos Buds é só o teste de aceitação. Também faltavam polimento (UUIDs de fabricante, rótulo das baterias, tela) e dispositivos da rede local.

## Decisão

### 1. Polimento
- **UUIDs conhecidos** em `knowledge.ts`: serviços de LE Audio (Volume Control 0x1844, CSIS, PACS…), UUIDs de 16 bits de empresas (Google Fast Pair, Bose, Samsung, Xiaomi, Sonos, Tile) e 128 bits de fabricantes (Apple ANCS/AMS, Nordic UART, Fast Pair). Cada um diz se é **documentado**; os de engenharia reversa (Apple Continuity `d0611e78…`/`8667556c…`, os internos `9fa480e0…`/`af0badb1…`) entram com confiança baixa e o aviso. O nome diz de quem é, não o que o aparelho aceita.
- **Rótulo das baterias**: depois de ler uma característica da allowlist, o nativo lê também seus descritores 0x2901 (User Description) e 0x2904 (Presentation Format), só leitura. Características repetidas no mesmo serviço ganham `instance`. Sem rótulo, o relatório diz que não dá para saber a que parte (estojo, fone) cada leitura se refere, em vez de adivinhar.
- **Tela "Dispositivos"** (grupo Agente): lista, capacidades por estado, histórico de explorações e de comandos, "Reexplorar" e "Esquecer".

### 2. Contexto automático
Já existe: o gatilho `bluetooth` (conectou/desconectou) das rotinas (ADR 0005) e o `SignalLog` (0018). Não criei gatilho novo. O que faltava era ligar a exploração a isso: `devices.report` agora indica o caminho (`routines.find_target` acha o aparelho pelo nome) e a skill `devices.explore` o cita. Controle **não** é ação de rotina (`routineAction` ausente, e as tools recusam origem que não seja chat ou voz): uma rotina só pode ter ações que já existem.

### 3. Controle genérico (fase 2)
Primitivas sem conhecimento de modelo: `devices.gatt_write`, `gatt_subscribe`, `rfcomm_send`, `rfcomm_read` e `http_call` (POST/PUT/DELETE/PATCH), `ws_call` (WebSocket ws/wss, porta anunciada, até 8 textos e 2 KB, leitura de até 15 s; wss aceita certificado autoassinado só em IPv4 privado), mais `grant`, `revoke` e `control_log`.
- **Aprovação**: toda chamada pede aprovação (`needsApproval`) a menos que aquele alvo exato (`gatt`: serviço/característica; `rfcomm`: UUID; `http`: método, porta e caminho) tenha sido liberado nesse dispositivo com `devices.grant` (que sempre pede aprovação). Um `grant` de GATT vale para escrever e para ouvir. `revoke` desfaz.
- **Só o que foi observado**: GATT só em característica que o `probe_gatt` mostrou com a propriedade certa; RFCOMM só em dispositivo pareado cujo SDP listou o UUID; HTTP só em porta anunciada por mDNS/SSDP.
- **Limites**: até 128 bytes por comando, 30 s de escuta (50 eventos), 256 bytes lidos por RFCOMM, corpo HTTP até 2 KB, cabeçalhos só Content-Type, Accept e SOAPAction, 1 comando por segundo por dispositivo, timeout em tudo, cancelamento pelo turno.
- **Nunca**: serviços de atualização de firmware (DFU/OTA, lista nos dois lados e testada), rotina, turno proativo ou memória.
- **Log**: cada tentativa vai para `devices_control_log` (dispositivo, tipo, alvo, bytes, status, origem). O texto da resposta do aparelho é tratado como dado de terceiros.
- **Aprender**: a skill `devices.control` ensina o ciclo explorar, observar o app oficial com `gatt_subscribe`, testar uma hipótese por vez, confirmar o efeito por outro meio e, se a pessoa aceitar, salvar como skill dela (`skills.create`, "Dispositivo: <nome>", pelo nome do aparelho porque o `deviceRef` muda). Nenhum modelo vem embutido.

### 4. Rede local
- Mesmo contrato (`DeviceBackend`, mesmas tabelas), com `link: 'lan'` e `address` interno `lan:<ip>`: `devices.discover` aceita `transports: ["mdns","ssdp"]` (fora do padrão; só quando a pessoa fala de TV, caixa, impressora ou casa).
- **mDNS** por `NsdManager` em 15 tipos de serviço fixos, resolvendo um de cada vez; só chaves TXT que descrevem o produto (`md`, `model`, `am`…), nunca ids ou MACs. **SSDP** por M-SEARCH multicast com `MulticastLock`; a descrição UPnP só é buscada no host que respondeu. Tabelas locais nomeiam AirPlay, Cast, HomeKit, Matter, IPP, MediaRenderer, AVTransport etc.
- **`devices.probe_http`**: um GET por porta anunciada (até 4), sem redirecionamento, devolve status, servidor e título.
- **HTTP** por `Socket` com HTTP/1.1 escrito à mão (`LanExplorer.request`), para não afrouxar a política de tráfego sem criptografia do Android. Só IPv4 privado (RFC 1918 e link-local); qualquer outro host é recusado nos dois lados (`isPrivateHost`).
- O IP e o MAC não vão ao modelo por conta própria; só `deviceRef`, nome e o que o aparelho anuncia. Exceção (emenda): quando a pessoa pergunta o IP ou o MAC do aparelho dela, `devices.address` devolve; a tela Dispositivos também mostra. É a rede dela, e recusar só atrapalha. Dispositivos da rede não são gravados no scan; só quando explorados.

## Riscos e limites
- **Bateria e rede**: sob pedido; mDNS/SSDP duram 3–15 s.
- **Android recente**: versões novas podem exigir permissão própria para a rede local (como `NEARBY_WIFI_DEVICES` ou uma de "rede local"). Não adicionei nenhuma que eu não pudesse conferir; se a descoberta voltar vazia em Wi-Fi, é o primeiro suspeito.
- **Efeito de uma escrita** não é verificável pelo motor: `ok` só diz que o aparelho aceitou. A skill manda confirmar por leitura, notificação ou pela pessoa.
- **Privacidade**: nome, serviços, respostas e bytes lidos vão ao provedor do modelo como o de qualquer tool. Várias escritas são irreversíveis (um modo que muda); por isso cada uma pede aprovação.
- **Play**: chamadas a dispositivos da rede e RFCOMM/GATT genéricos são o tipo de recurso que políticas de apps costumam olhar; o app é distribuído por APK (ADR 0007).
- **mDNS por instância**: o `address` é o IP; DHCP pode fazer o mesmo aparelho virar outro registro.

## Fora do escopo
Matter (comissionamento), USB, gatilho de rotina novo, controle por rotina, perfis de aparelho embutidos, HTTPS e IPv6 na rede local, autenticação (o agente não recebe nem guarda credenciais de aparelho).

## Como verificar em aparelho
1. Buds: `probe_gatt` de novo para ver os rótulos das duas baterias; depois, com o app oficial, mude o ANC e use `gatt_subscribe`/`rfcomm_read` para ver bytes; teste uma hipótese com `gatt_write` ou `rfcomm_send` e salve a skill.
2. Mac: conferir os nomes dos UUIDs da Apple e o aviso de baixa confiança.
3. TV ou Chromecast na mesma rede: `discover` com mdns e ssdp, `probe_http`, e uma chamada `http_call` qualquer com aprovação.
4. Negar a aprovação, usar de uma rotina e escrever num serviço de DFU: tudo deve recusar.


## Emenda (0.9.4): ferramental de rede

O aparelho da pessoa é dela; o que protegia era identidade de terceiros, não a rede dela. Por isso:

- **Portas:** `http_call` e `ws_call` aceitam qualquer porta do IPv4 privado do dispositivo. Porta que ele **não anunciou** (mDNS, SSDP, controlURL) sempre pede aprovação, mesmo com `grant`. O agente diz à pessoa IP:porta e o que vai enviar antes de chamar.
- **`port_probe`:** TCP connect e banner em até 20 portas escolhidas, com aprovação. Sem varredura de faixas.
- **HTTP completo:** qualquer método, cabeçalhos próprios (Host, Content-Length, Connection, Transfer-Encoding ficam do app), corpo até 8 KB, HTTPS com certificado autoassinado aceito (só IP privado).
- **`ws_session`:** WebSocket mantido entre chamadas (open, send, close; até 3; fecha sozinho após 60 s ocioso). O alvo é o do `open`.
- **`udp_send` e `udp_listen`:** IP privado, broadcast e multicast local (224.0.0.x, 239.x); Wake-on-LAN por `wolMac`; até 512 bytes e 10 s; sempre com aprovação.
- **Cofre:** `devices.secret_set|list|delete`, valores no armazenamento seguro do Android por dispositivo. O modelo escreve `{{secret:nome}}`; o app preenche antes de enviar e põe o placeholder de volta nas respostas. `saveAs` guarda um valor da resposta sem mostrá-lo.
- **Parse local:** `extract` (JSONPath `$.a.b[0]`, `$..k`; XPath `/a/b`, `//b[@id='x']/@attr`, `text()`) roda no app e devolve só o trecho.
- **Skill `devices.learn`:** pesquisar, mapear, testar, registrar tentativas, guardar segredos, salvar skill.

Continuam valendo: aprovação, só IP privado, nada em rotina ou turno proativo, log de tudo, nunca firmware. Captura de tráfego de rede sem root não é possível; o GATT subscribe cobre BLE. **Nada disto foi verificado em aparelho.**
