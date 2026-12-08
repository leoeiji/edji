import { COMPANIES, MDNS_SERVICES, clean, proprietary, upnpKnown, GATT_CHARACTERISTICS, GATT_SERVICES, PROFILE_LABELS, SDP_SERVICES, isStandardUuid, majorClassName, shortUuid } from './knowledge';
import type { AudioResult, Capability, CapabilityState, Evidence, GattResult, HttpProbe, RawDevice, SdpResult, UseCase } from './types';

/** What the store keeps per probe, newest observation of each kind. */
export type Observations = {
  scan?: { at: number; device: RawDevice };
  sdp?: { at: number; result: SdpResult };
  gatt?: { at: number; result: GattResult };
  audio?: { at: number; result: AudioResult };
  http?: { at: number; result: HttpProbe };
};

const RANK: Record<CapabilityState, number> = { unknown: 0, inferred: 1, observed: 2, restricted: 3, verified: 4 };

class Builder {
  private map = new Map<string, Capability>();
  add(id: string, label: string, state: CapabilityState, confidence: Capability['confidence'], evidence: Evidence) {
    const cur = this.map.get(id);
    if (!cur) {
      this.map.set(id, { id, label, state, confidence, evidence: [evidence] });
      return;
    }
    cur.evidence.push(evidence);
    if (RANK[state] > RANK[cur.state]) {
      cur.state = state;
      cur.confidence = confidence;
    }
  }
  /** Adds evidence to a capability without changing how sure it is. */
  note(id: string, evidence: Evidence) {
    this.map.get(id)?.evidence.push(evidence);
  }
  all(): Capability[] {
    return [...this.map.values()].sort((a, b) => a.id.localeCompare(b.id));
  }
}

const hex4 = (n: number) => `0x${n.toString(16).padStart(4, '0')}`;

/**
 * Turns stored evidence into capabilities. Pure and rerunnable: improving a
 * rule improves the report for old explorations too. Existence of a service
 * is `observed`; only a successful allowed read makes anything `verified`.
 */
export function interpret(obs: Observations): Capability[] {
  const b = new Builder();

  if (obs.scan) {
    const { at, device: d } = obs.scan;
    for (const id of d.manufacturerIds ?? []) {
      const name = COMPANIES[id];
      b.add(
        'identity.maker',
        name ? `Fabricante provável: ${name}` : `Fabricante com id ${hex4(id)} (fora da tabela local)`,
        name ? 'inferred' : 'unknown',
        'low',
        { probe: 'scan', detail: `manufacturer data com company id ${hex4(id)}; o id identifica quem registrou o código, não necessariamente o produto`, at },
      );
    }
    const cls = majorClassName(d.deviceClass);
    if (cls) b.add('identity.class', `Classe do aparelho: ${cls}`, 'observed', 'medium', { probe: 'scan', detail: `BluetoothClass 0x${(d.deviceClass ?? 0).toString(16)}`, at });
    for (const raw of d.serviceUuids ?? []) addGattService(b, raw, 'scan', 'anunciado no pacote BLE (não confirma que o serviço responde)', at, false);
    for (const p of d.profiles ?? []) {
      b.add(`profile.${p}`, PROFILE_LABELS[p] ?? `Perfil ${p}`, 'observed', 'high', { probe: 'system', detail: `o Android reporta o perfil "${p}" conectado`, at });
    }
  }

  if (obs.sdp) {
    const { at, result } = obs.sdp;
    if (result.status !== 'ok') {
      b.add('access.sdp', 'Consulta SDP', 'restricted', 'medium', { probe: 'sdp', detail: `falhou: ${result.status}`, at });
    }
    for (const raw of result.uuids) {
      const s = shortUuid(raw);
      const known = SDP_SERVICES[s];
      b.add(
        known ? `sdp.${s}` : `sdp.unknown.${s}`,
        known ? `Classic: ${known.name}` : `Classic: serviço desconhecido ${s}`,
        known ? 'observed' : 'unknown',
        known ? 'high' : 'low',
        { probe: 'sdp', detail: `UUID ${s} listado pelo SDP (só o UUID; o Android não expõe os atributos do registro)`, at },
      );
    }
  }

  if (obs.gatt) {
    const { at, result } = obs.gatt;
    if (result.status !== 'ok') {
      const hint = result.status === 'busy' ? 'o aparelho provavelmente já tem outra conexão' : result.status === 'denied' ? 'permissão do Android negada' : 'a conexão GATT não completou';
      b.add('access.gatt', 'Acesso GATT', 'restricted', 'medium', { probe: 'gatt', detail: `${result.status}${result.gattStatus != null ? ` (status ${result.gattStatus})` : ''}: ${hint}`, at });
    }
    for (const svc of result.services) {
      const id = addGattService(b, svc.uuid, 'gatt', 'serviço listado após conexão GATT', at, true);
      for (const c of svc.characteristics) {
        const cs = shortUuid(c.uuid);
        const name = GATT_CHARACTERISTICS[cs] ?? proprietary(c.uuid)?.name;
        const props = c.properties.join('/') || 'sem propriedades';
        b.note(id, { probe: 'gatt', detail: `característica ${cs}${name ? ` (${name})` : isStandardUuid(cs) ? '' : ' (proprietária)'}: ${props}${c.descriptors.length ? `; descritores ${c.descriptors.map(shortUuid).join(',')}` : ''}`, at });
      }
    }
    for (const r of result.reads) {
      const s = shortUuid(r.service);
      const cs = shortUuid(r.uuid);
      const several = result.reads.filter((x) => x.service === r.service && x.uuid === r.uuid).length > 1;
      const tag = r.label ? ` — ${clean(r.label)}` : several ? ` #${(r.instance ?? 0) + 1}` : '';
      const label = `${GATT_CHARACTERISTICS[cs] ?? cs} (${GATT_SERVICES[s]?.name ?? s})${tag}`;
      const id = `gatt.${s}.${cs}${r.instance ? `.${r.instance}` : ''}`;
      const pres = r.presentation ? `; formato 0x${r.presentation.format.toString(16)}, unidade 0x${r.presentation.unit.toString(16)}, descrição ${r.presentation.description}` : '';
      const unlabeled = several && !r.label ? '; o aparelho não rotula esta leitura: não dá para saber a que parte (estojo, esquerdo, direito) ela se refere' : '';
      if (r.status === 'ok') {
        const value = r.percent != null ? `${r.percent}%` : clean(r.text ?? '');
        b.add(id, `Leitura: ${label}`, 'verified', 'high', { probe: 'gatt', detail: `leitura permitida respondeu: ${value}${pres}${unlabeled}`, at });
      } else {
        const why = r.status === 'auth' ? 'exige autenticação (pareamento)' : r.status === 'encryption' ? 'exige link criptografado' : r.status === 'not_permitted' ? 'leitura não permitida' : 'a leitura falhou';
        b.add(id, `Leitura: ${label}`, r.status === 'failed' ? 'unknown' : 'restricted', 'medium', { probe: 'gatt', detail: why, at });
      }
    }
  }

  if (obs.audio) {
    const { at, result } = obs.audio;
    for (const e of result.endpoints) {
      const detail = `${e.type}; ${e.sampleRates.length ? `${e.sampleRates.join('/')} Hz` : 'taxas não informadas'}; ${e.channelCounts.length ? `${e.channelCounts.join('/')} canais` : 'canais não informados'}${e.encodings.length ? `; ${e.encodings.join(',')}` : ''}`;
      if (e.sink) b.add('audio.output', 'Saída de áudio no Android', 'observed', 'high', { probe: 'audio', detail, at });
      if (e.source) b.add('audio.input', 'Entrada de áudio (microfone) no Android', 'observed', 'high', { probe: 'audio', detail, at });
    }
    for (const p of result.profiles) b.add(`profile.${p}`, PROFILE_LABELS[p] ?? `Perfil ${p}`, 'observed', 'high', { probe: 'audio', detail: `perfil "${p}" conectado`, at });
  }

  if (obs.scan?.device.lan) interpretLan(b, obs.scan.device.lan, obs.scan.at);

  if (obs.http) {
    const { at, result } = obs.http;
    for (const p of result.probes) {
      const r = p.result;
      if (r.status === 'ok')
        b.add(`lan.http.${p.port}`, `HTTP na porta ${p.port}`, 'observed', 'high', { probe: 'http', detail: `GET ${p.path} → ${r.httpStatus}${r.title ? `, título "${clean(r.title, 60)}"` : ''}${r.headers.server ? `, servidor ${clean(r.headers.server, 60)}` : ''}`, at });
      else b.add(`lan.http.${p.port}`, `HTTP na porta ${p.port}`, 'restricted', 'medium', { probe: 'http', detail: `falhou: ${r.status}`, at });
    }
  }

  return b.all();
}

function interpretLan(b: Builder, lan: NonNullable<RawDevice['lan']>, at: number) {
  for (const s of lan.services) {
    const known = MDNS_SERVICES[s.type];
    b.add(known ? `lan.mdns.${s.type}` : `lan.mdns.unknown.${s.type}`, known ? `Rede: ${known.name}` : `Rede: serviço mDNS desconhecido ${s.type}`, known ? 'observed' : 'unknown', known ? 'high' : 'low', {
      probe: 'scan',
      detail: `${s.type} anunciado na porta ${s.port} (anúncio, sem confirmar que responde)`,
      at,
    });
    const model = s.txt?.md ?? s.txt?.model ?? s.txt?.am;
    if (model) b.add('identity.model', `Modelo anunciado: ${clean(model)}`, 'observed', 'medium', { probe: 'scan', detail: `texto do anúncio mDNS (${s.type}); o próprio aparelho declara o modelo`, at });
  }
  const d = lan.ssdp?.description;
  if (d?.manufacturer) b.add('identity.maker', `Fabricante declarado: ${clean(d.manufacturer)}`, 'observed', 'medium', { probe: 'scan', detail: 'descrição UPnP do próprio aparelho', at });
  if (d?.modelName) b.add('identity.model', `Modelo declarado: ${clean(d.modelName)}${d.modelNumber ? ` ${clean(d.modelNumber, 20)}` : ''}`, 'observed', 'medium', { probe: 'scan', detail: 'descrição UPnP do próprio aparelho', at });
  const urns = [...(lan.ssdp?.st ?? []), ...(d?.deviceType ? [d.deviceType] : []), ...(d?.serviceTypes ?? [])];
  for (const urn of new Set(urns)) {
    const known = upnpKnown(urn);
    if (!known) continue;
    b.add(`lan.upnp.${known.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`, `UPnP: ${known.name}`, 'observed', 'high', { probe: 'scan', detail: `${urn} anunciado via SSDP/descrição UPnP`, at });
  }
}

function addGattService(b: Builder, raw: string, probe: 'scan' | 'gatt', detail: string, at: number, confirmed: boolean): string {
  const s = shortUuid(raw);
  const vendor = proprietary(raw);
  if (vendor) {
    const id = `gatt.vendor.${s}`;
    b.add(id, `BLE (${vendor.vendor}): ${vendor.name}`, 'observed', vendor.documented ? 'medium' : 'low', {
      probe,
      detail: `UUID ${s}: ${detail}${vendor.documented ? '' : '; o nome vem de engenharia reversa da comunidade, sem especificação pública'}${vendor.note ? `; ${vendor.note}` : ''}`,
      at,
    });
    return id;
  }
  const known = GATT_SERVICES[s];
  // 16-bit UUIDs from 0xFD00 up are member or vendor assigned, not SIG profiles: treat as proprietary.
  const std = isStandardUuid(s) && parseInt(s, 16) < 0xfd00;
  const id = known ? `gatt.${s}` : std ? `gatt.std.${s}` : `gatt.custom.${s}`;
  const label = known ? `BLE: ${known.name}` : std ? `BLE: serviço padrão fora da tabela local (${s})` : `BLE: serviço proprietário ${s}`;
  b.add(id, label, known ? 'observed' : 'unknown', known ? (confirmed ? 'high' : 'medium') : 'low', { probe, detail: `UUID ${s}: ${detail}`, at });
  return id;
}

/** What each capability could be used for. These are hypotheses: no tool does any of this in v1. */
const USES: Array<{ match: (id: string) => boolean; text: string }> = [
  { match: (id) => id === 'gatt.180f' || id === 'gatt.180f.2a19', text: 'Ler o nível de bateria e avisar quando estiver baixo' },
  { match: (id) => id === 'gatt.180a', text: 'Identificar fabricante, modelo e firmware do aparelho' },
  { match: (id) => id === 'gatt.180d', text: 'Acompanhar frequência cardíaca (sensor)' },
  { match: (id) => id === 'gatt.1809' || id === 'gatt.181a', text: 'Registrar temperatura ou ambiente de um sensor' },
  { match: (id) => id === 'gatt.1816' || id === 'gatt.1818', text: 'Registrar velocidade, cadência ou potência de bicicleta' },
  { match: (id) => id === 'gatt.181d' || id === 'gatt.1810', text: 'Registrar medições de saúde (peso, pressão)' },
  { match: (id) => id === 'gatt.1812' || id === 'sdp.1124', text: 'Entrada (teclado, controle): saber quando está presente' },
  { match: (id) => id === 'profile.a2dp' || id === 'sdp.110b' || id === 'audio.output', text: 'Rotinas por conexão de áudio (ao conectar no carro ou no fone, tocar ou falar)' },
  { match: (id) => id === 'profile.headset' || id === 'sdp.111e' || id === 'sdp.1108', text: 'Reconhecer o uso como viva-voz/headset para falar a resposta do Edji' },
  { match: (id) => id === 'audio.input', text: 'Usar o microfone do aparelho como entrada de voz' },
  { match: (id) => id === 'sdp.1132' || id === 'sdp.1134' || id === 'sdp.1133', text: 'Notificações de mensagens no carro/relógio (MAP): confirmar o acesso antes de qualquer uso' },
  { match: (id) => id === 'sdp.112f' || id === 'sdp.1130', text: 'Agenda de contatos para chamadas (PBAP): dado sensível, só com consentimento' },
  { match: (id) => id === 'sdp.1101', text: 'Canal serial (SPP) para dispositivos de dados; protocolo desconhecido' },
  { match: (id) => id === 'lan.mdns._googlecast._tcp' || id === 'lan.mdns._airplay._tcp' || id.startsWith('lan.upnp.media_renderer') || id === 'lan.upnp.avtransport_tocar_midia', text: 'Mandar mídia para esta tela/caixa na rede local (cast, AirPlay, UPnP)' },
  { match: (id) => id === 'lan.upnp.renderingcontrol_volume_mudo', text: 'Ler/ajustar volume pela rede local (UPnP RenderingControl)' },
  { match: (id) => id === 'lan.mdns._hap._tcp' || id === 'lan.mdns._matter._tcp', text: 'Aparelho de casa inteligente (HomeKit/Matter): precisa de pareamento próprio antes de qualquer uso' },
  { match: (id) => id === 'lan.mdns._ipp._tcp' || id === 'lan.mdns._printer._tcp', text: 'Impressora na rede: ver estado e imprimir' },
  { match: (id) => id.startsWith('lan.http.'), text: 'Interface HTTP: pode haver uma API ou página de configuração; explore com devices.probe_http antes de qualquer chamada' },
  { match: (id) => id.startsWith('gatt.vendor.'), text: 'Serviço de fabricante conhecido: o nome diz de quem é, não o que o aparelho aceita; sem documentação, não dá para usar' },
  { match: (id) => id.startsWith('gatt.custom.'), text: 'Serviço proprietário: pode haver função específica do fabricante; sem documentação local, não dá para interpretar' },
];

export function useCases(caps: Capability[]): UseCase[] {
  const out: UseCase[] = [];
  for (const u of USES) {
    const hit = caps.filter((c) => u.match(c.id));
    if (!hit.length) continue;
    const best = hit.reduce((a, c) => (RANK[c.state] > RANK[a.state] ? c : a));
    const note =
      best.state === 'verified'
        ? 'acesso verificado'
        : best.state === 'restricted'
          ? 'existe, mas o acesso foi restrito (pode exigir pareamento)'
          : best.state === 'unknown'
            ? 'não interpretado'
            : 'potencial: o serviço existe, o acesso não foi verificado';
    out.push({ text: u.text, basedOn: hit.map((c) => c.id), note });
  }
  return out;
}

/** The probes still worth running, from what was already observed. */
export function nextProbes(obs: Observations, link: RawDevice['link'], bonded: boolean): Array<{ probe: 'sdp' | 'gatt' | 'audio' | 'http'; why: string }> {
  const out: Array<{ probe: 'sdp' | 'gatt' | 'audio' | 'http'; why: string }> = [];
  if (link === 'lan') {
    if (!obs.http) out.push({ probe: 'http', why: 'um GET por porta anunciada, só leitura (status, servidor, título)' });
    return out;
  }
  if (!obs.sdp && link !== 'le') out.push({ probe: 'sdp', why: 'lista os UUIDs de serviço Classic (leve, sem conectar)' });
  if (!obs.audio && (bonded || obs.scan?.device.connected)) out.push({ probe: 'audio', why: 'mostra os endpoints de áudio que o Android enxerga (leve)' });
  if (!obs.gatt && link !== 'classic') out.push({ probe: 'gatt', why: 'conecta e lista serviços e características BLE (pede aprovação; pode falhar se o aparelho já estiver conectado a outro host)' });
  return out;
}
