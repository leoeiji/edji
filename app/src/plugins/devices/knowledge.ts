/**
 * Local tables (no network): Bluetooth SIG assigned numbers the engine can
 * name. Extending support for a protocol means adding rows here or a rule in
 * `interpret.ts`, never a per-model driver.
 */

export type Known = { name: string; kind: string; note?: string };

const SIG_BASE = '-0000-1000-8000-00805f9b34fb';

/** `0000180f-0000-1000-8000-00805f9b34fb` → `180f`; other UUIDs come back lowercase. */
export function shortUuid(uuid: string): string {
  const u = uuid.trim().toLowerCase();
  if (/^[0-9a-f]{4}$/.test(u)) return u;
  if (/^[0-9a-f]{8}$/.test(u) && u.startsWith('0000')) return u.slice(4);
  if (u.length === 36 && u.endsWith(SIG_BASE) && u.startsWith('0000')) return u.slice(4, 8);
  return u;
}

export const isStandardUuid = (uuid: string) => /^[0-9a-f]{4}$/.test(shortUuid(uuid));

/** Classic profile and SDP service class UUIDs. */
export const SDP_SERVICES: Record<string, Known> = {
  '1101': { name: 'Serial Port (SPP)', kind: 'serial' },
  '1105': { name: 'Object Push (OPP)', kind: 'file_transfer' },
  '1108': { name: 'Headset (HSP)', kind: 'call_audio' },
  '1112': { name: 'Headset Audio Gateway', kind: 'call_audio' },
  '110a': { name: 'A2DP Audio Source', kind: 'audio_source' },
  '110b': { name: 'A2DP Audio Sink', kind: 'audio_sink' },
  '110c': { name: 'AVRCP Target', kind: 'media_control' },
  '110e': { name: 'AVRCP Controller', kind: 'media_control' },
  '110f': { name: 'AVRCP Remote Control', kind: 'media_control' },
  '111e': { name: 'Handsfree (HFP)', kind: 'call_audio' },
  '111f': { name: 'Handsfree Audio Gateway', kind: 'call_audio' },
  '1115': { name: 'PAN User (PANU)', kind: 'network' },
  '1116': { name: 'PAN NAP', kind: 'network' },
  '1124': { name: 'Human Interface Device (HID)', kind: 'input' },
  '112f': { name: 'Phonebook Access (PBAP) Server', kind: 'contacts' },
  '1130': { name: 'Phonebook Access (PBAP)', kind: 'contacts' },
  '1132': { name: 'Message Access (MAP) Server', kind: 'messages' },
  '1133': { name: 'Message Notification Server (MNS)', kind: 'messages' },
  '1134': { name: 'Message Access Profile (MAP)', kind: 'messages' },
  '1200': { name: 'PnP Information', kind: 'identity' },
};

/** GATT services. */
export const GATT_SERVICES: Record<string, Known> = {
  '1800': { name: 'Generic Access', kind: 'base' },
  '1801': { name: 'Generic Attribute', kind: 'base' },
  '1802': { name: 'Immediate Alert', kind: 'alert' },
  '1803': { name: 'Link Loss', kind: 'alert' },
  '1804': { name: 'Tx Power', kind: 'base' },
  '1809': { name: 'Health Thermometer', kind: 'sensor' },
  '180a': { name: 'Device Information', kind: 'identity' },
  '180d': { name: 'Heart Rate', kind: 'sensor' },
  '180f': { name: 'Battery', kind: 'battery' },
  '1810': { name: 'Blood Pressure', kind: 'sensor' },
  '1812': { name: 'HID over GATT', kind: 'input' },
  '1816': { name: 'Cycling Speed and Cadence', kind: 'sensor' },
  '1818': { name: 'Cycling Power', kind: 'sensor' },
  '181a': { name: 'Environmental Sensing', kind: 'sensor' },
  '181d': { name: 'Weight Scale', kind: 'sensor' },
  '1843': { name: 'Audio Input Control (LE Audio)', kind: 'audio' },
  '1844': { name: 'Volume Control (LE Audio)', kind: 'audio', note: 'controle de volume do fone; é um serviço de controle, não foi lido nem escrito' },
  '1845': { name: 'Volume Offset Control (LE Audio)', kind: 'audio' },
  '1846': { name: 'Coordinated Set Identification (LE Audio)', kind: 'audio', note: 'identifica o aparelho como parte de um par (fone esquerdo/direito)' },
  '184e': { name: 'Audio Stream Control (LE Audio)', kind: 'audio' },
  '184f': { name: 'Broadcast Audio Scan (LE Audio)', kind: 'audio' },
  '1850': { name: 'Published Audio Capabilities (LE Audio)', kind: 'audio' },
  '1853': { name: 'Common Audio (LE Audio)', kind: 'audio' },
  'fd6f': { name: 'Exposure Notification', kind: 'other', note: 'serviço de uma entidade registrada, anunciado por celulares' },
  // UUIDs de 16 bits atribuídos a empresas (faixa 0xFD00–0xFEFF): dizem de quem é o serviço, não o que ele faz.
  'fe2c': { name: 'Google Fast Pair', kind: 'vendor' },
  'feaa': { name: 'Eddystone (Google)', kind: 'vendor' },
  'fe9f': { name: 'Google', kind: 'vendor' },
  'fe95': { name: 'Xiaomi', kind: 'vendor' },
  'febe': { name: 'Bose', kind: 'vendor' },
  'feed': { name: 'Tile', kind: 'vendor' },
  'fe07': { name: 'Sonos', kind: 'vendor' },
  'fd5a': { name: 'Samsung Electronics', kind: 'vendor' },
};

export type Proprietary = { name: string; vendor: string; kind: 'service' | 'characteristic'; documented: boolean; note?: string };

/**
 * Well-known 128-bit UUIDs of vendors (lowercase, full form). `documented:
 * false` means the name comes from community reverse engineering, not from a
 * public spec: the interpreter keeps confidence low for those.
 */
export const PROPRIETARY: Record<string, Proprietary> = {
  '7905f431-b5ce-4e99-a40f-4b1e122d00d0': { name: 'Apple Notification Center Service (ANCS)', vendor: 'Apple', kind: 'service', documented: true },
  '89d3502b-0f36-433a-8ef4-c502ad55f8dc': { name: 'Apple Media Service (AMS)', vendor: 'Apple', kind: 'service', documented: true },
  'd0611e78-bbb4-4591-a5f8-487910ae4366': { name: 'Apple Continuity', vendor: 'Apple', kind: 'service', documented: false, note: 'usado por Handoff/Continuity entre aparelhos Apple; não há documentação pública' },
  '8667556c-9a37-4c91-84ed-54ee27d90049': { name: 'Apple Continuity (característica)', vendor: 'Apple', kind: 'characteristic', documented: false },
  '9fa480e0-4967-4542-9390-d343dc5d04ae': { name: 'Apple: serviço interno', vendor: 'Apple', kind: 'service', documented: false, note: 'visto em Macs e iPhones; função não identificada, tratar como desconhecido' },
  'af0badb1-5b99-43cd-917a-a77bc549e3cc': { name: 'Apple: característica interna', vendor: 'Apple', kind: 'characteristic', documented: false, note: 'par do serviço 9fa480e0…; função não identificada' },
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e': { name: 'Nordic UART Service (NUS)', vendor: 'Nordic Semiconductor', kind: 'service', documented: true, note: 'porta serial sobre BLE; o significado dos bytes depende do produto' },
  '6e400002-b5a3-f393-e0a9-e50e24dcca9e': { name: 'NUS RX (o host escreve)', vendor: 'Nordic Semiconductor', kind: 'characteristic', documented: true },
  '6e400003-b5a3-f393-e0a9-e50e24dcca9e': { name: 'NUS TX (o aparelho notifica)', vendor: 'Nordic Semiconductor', kind: 'characteristic', documented: true },
  'fe2c1233-8366-4814-8eb0-01de32100bea': { name: 'Fast Pair: Model ID', vendor: 'Google', kind: 'characteristic', documented: true },
  'fe2c1234-8366-4814-8eb0-01de32100bea': { name: 'Fast Pair: Key-based Pairing', vendor: 'Google', kind: 'characteristic', documented: true },
  'fe2c1235-8366-4814-8eb0-01de32100bea': { name: 'Fast Pair: Passkey', vendor: 'Google', kind: 'characteristic', documented: true },
  'fe2c1236-8366-4814-8eb0-01de32100bea': { name: 'Fast Pair: Account Key', vendor: 'Google', kind: 'characteristic', documented: true },
};

export const proprietary = (uuid: string): Proprietary | undefined => PROPRIETARY[uuid.trim().toLowerCase()];

/** mDNS service types (`_x._tcp`) the engine names. */
export const MDNS_SERVICES: Record<string, Known> = {
  '_airplay._tcp': { name: 'AirPlay', kind: 'media_receiver' },
  '_raop._tcp': { name: 'AirPlay (áudio)', kind: 'media_receiver' },
  '_googlecast._tcp': { name: 'Google Cast', kind: 'media_receiver' },
  '_spotify-connect._tcp': { name: 'Spotify Connect', kind: 'media_receiver' },
  '_hap._tcp': { name: 'HomeKit (HAP)', kind: 'smart_home' },
  '_matter._tcp': { name: 'Matter', kind: 'smart_home' },
  '_matterc._udp': { name: 'Matter (comissionamento)', kind: 'smart_home' },
  '_ipp._tcp': { name: 'Impressora (IPP)', kind: 'printer' },
  '_printer._tcp': { name: 'Impressora (LPD)', kind: 'printer' },
  '_http._tcp': { name: 'Servidor web', kind: 'web' },
  '_https._tcp': { name: 'Servidor web (HTTPS)', kind: 'web' },
  '_smb._tcp': { name: 'Compartilhamento de arquivos (SMB)', kind: 'file_share' },
  '_ssh._tcp': { name: 'SSH', kind: 'remote_shell' },
  '_companion-link._tcp': { name: 'Apple Companion Link', kind: 'media_control' },
  '_adb._tcp': { name: 'Android Debug Bridge', kind: 'remote_shell' },
  '_androidtvremote2._tcp': { name: 'Android TV Remote', kind: 'media_control' },
};

/** UPnP device and service types (the part after `urn:schemas-upnp-org:`). */
export const UPNP_TYPES: Record<string, Known> = {
  'device:mediarenderer': { name: 'Media Renderer', kind: 'media_receiver' },
  'device:mediaserver': { name: 'Media Server', kind: 'media_source' },
  'device:internetgatewaydevice': { name: 'Roteador (IGD)', kind: 'network' },
  'device:basic': { name: 'Dispositivo básico', kind: 'other' },
  'service:avtransport': { name: 'AVTransport (tocar mídia)', kind: 'media_control' },
  'service:renderingcontrol': { name: 'RenderingControl (volume, mudo)', kind: 'media_control' },
  'service:connectionmanager': { name: 'ConnectionManager', kind: 'media_control' },
  'service:contentdirectory': { name: 'ContentDirectory (biblioteca)', kind: 'media_source' },
  'service:switchpower': { name: 'SwitchPower (liga/desliga)', kind: 'power' },
};

export function upnpKnown(urn: string): Known | undefined {
  const m = /^urn:schemas-upnp-org:((?:device|service):[a-z0-9_-]+)/i.exec(urn.trim());
  return m ? UPNP_TYPES[m[1].toLowerCase()] : undefined;
}

/** Hosts a LAN call may reach: loopback excluded; RFC 1918, link-local and CGNAT-free private IPv4 only. */
export function isPrivateHost(host: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number);
  if ([a, b, c, d].some((n) => n > 255)) return false;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}

/** UDP may go to a private host, the limited broadcast or local multicast (224.0.0.0/24, 239/8). Mirrors DeviceRules.isLocalUdpTarget. */
export function isLocalUdpTarget(host: string): boolean {
  if (host === '255.255.255.255') return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const [a, b, c] = m.slice(1).map(Number);
  if (m.slice(1).some((x) => Number(x) > 255)) return false;
  return isPrivateHost(host) || (a === 224 && b === 0 && c === 0) || a === 239;
}

/** Characteristics the engine knows how to describe. The ones in [READ_ALLOWLIST] are the only ones it ever reads. */
export const GATT_CHARACTERISTICS: Record<string, string> = {
  '2a00': 'Device Name',
  '2a01': 'Appearance',
  '2a19': 'Battery Level',
  '2a24': 'Model Number',
  '2a25': 'Serial Number',
  '2a26': 'Firmware Revision',
  '2a27': 'Hardware Revision',
  '2a28': 'Software Revision',
  '2a29': 'Manufacturer Name',
  '2a37': 'Heart Rate Measurement',
  '2a6e': 'Temperature',
  '2a6f': 'Humidity',
};

/**
 * The only characteristics the native side reads (ADR 0042): plain identity
 * and battery data, standard and harmless. The serial number is left out on
 * purpose (it identifies a unit). Nothing proprietary is ever read.
 */
export const READ_ALLOWLIST: ReadonlyArray<{ service: string; characteristic: string }> = [
  { service: '180a', characteristic: '2a29' },
  { service: '180a', characteristic: '2a24' },
  { service: '180a', characteristic: '2a26' },
  { service: '180a', characteristic: '2a27' },
  { service: '180a', characteristic: '2a28' },
  { service: '180f', characteristic: '2a19' },
];

/** Bluetooth SIG company identifiers (a short list of the common ones). */
export const COMPANIES: Record<number, string> = {
  0x0006: 'Microsoft',
  0x004c: 'Apple',
  0x0057: 'Harman International (JBL, AKG)',
  0x0059: 'Nordic Semiconductor',
  0x0075: 'Samsung Electronics',
  0x0087: 'Garmin',
  0x009e: 'Bose',
  0x00e0: 'Google',
  0x012d: 'Sony',
  0x038f: 'Xiaomi',
};

/** Major device classes of the Classic `BluetoothClass` (bits 8–12). */
export const MAJOR_CLASSES: Record<number, string> = {
  0x0100: 'computador',
  0x0200: 'telefone',
  0x0300: 'rede',
  0x0400: 'áudio e vídeo',
  0x0500: 'periférico (teclado, mouse)',
  0x0600: 'imagem (impressora, câmera)',
  0x0700: 'vestível',
  0x0900: 'saúde',
};

export const majorClassName = (deviceClass: number | undefined) => (deviceClass == null ? null : (MAJOR_CLASSES[deviceClass & 0x1f00] ?? null));

/** Names the system uses for connected profiles. */
export const PROFILE_LABELS: Record<string, string> = {
  a2dp: 'Áudio de mídia (A2DP)',
  headset: 'Áudio de chamada (HSP/HFP)',
  gatt: 'Conexão BLE (GATT)',
  hearing_aid: 'Aparelho auditivo',
  le_audio: 'LE Audio',
};

export type LookupHit = { query: string; kind: 'sdp' | 'gatt_service' | 'gatt_characteristic' | 'company' | 'profile' | 'vendor_uuid' | 'mdns' | 'upnp'; name: string; category?: string; note?: string; vendor?: string; documented?: boolean; readableByEdji?: boolean };

/** Offline lookup for `devices.lookup`: a UUID (16 or 128 bit), a company id, or a profile name. */
export function lookup(query: string): LookupHit[] {
  const q = query.trim().toLowerCase();
  const hits: LookupHit[] = [];
  const vendor = proprietary(q);
  if (vendor) hits.push({ query, kind: 'vendor_uuid', name: vendor.name, vendor: vendor.vendor, category: vendor.kind, documented: vendor.documented, note: vendor.note });
  if (MDNS_SERVICES[q]) hits.push({ query, kind: 'mdns', name: MDNS_SERVICES[q].name, category: MDNS_SERVICES[q].kind });
  const upnp = upnpKnown(q);
  if (upnp) hits.push({ query, kind: 'upnp', name: upnp.name, category: upnp.kind });
  const s = shortUuid(q);
  if (SDP_SERVICES[s]) hits.push({ query, kind: 'sdp', name: SDP_SERVICES[s].name, category: SDP_SERVICES[s].kind });
  if (GATT_SERVICES[s]) hits.push({ query, kind: 'gatt_service', name: GATT_SERVICES[s].name, category: GATT_SERVICES[s].kind, note: GATT_SERVICES[s].note });
  if (GATT_CHARACTERISTICS[s])
    hits.push({ query, kind: 'gatt_characteristic', name: GATT_CHARACTERISTICS[s], readableByEdji: READ_ALLOWLIST.some((r) => r.characteristic === s) });
  const num = /^0x[0-9a-f]+$/.test(q) ? parseInt(q, 16) : /^\d+$/.test(q) ? parseInt(q, 10) : NaN;
  if (!Number.isNaN(num) && COMPANIES[num]) hits.push({ query, kind: 'company', name: COMPANIES[num] });
  if (PROFILE_LABELS[q]) hits.push({ query, kind: 'profile', name: PROFILE_LABELS[q] });
  if (!hits.length) {
    for (const [id, k] of Object.entries(SDP_SERVICES)) if (k.name.toLowerCase().includes(q) && q.length >= 3) hits.push({ query, kind: 'sdp', name: `${k.name} (${id})`, category: k.kind });
    for (const [id, k] of Object.entries(GATT_SERVICES)) if (k.name.toLowerCase().includes(q) && q.length >= 3) hits.push({ query, kind: 'gatt_service', name: `${k.name} (${id})`, category: k.kind });
  }
  return hits.slice(0, 10);
}

/**
 * Names and text read from a device are data from a stranger's hardware, and
 * the model reads them: keep letters, digits and a little punctuation, short.
 */
export function clean(text: string, max = 40): string {
  return text.replace(/[^\p{L}\p{N} ._\-+/()']/gu, '').trim().slice(0, max);
}

/** `180f` → `0000180f-0000-1000-8000-00805f9b34fb`; a full UUID comes back lowercase. */
export function fullUuid(uuid: string): string {
  const u = uuid.trim().toLowerCase();
  if (/^[0-9a-f]{4}$/.test(u)) return `0000${u}${SIG_BASE}`;
  if (/^[0-9a-f]{8}$/.test(u)) return `${u}${SIG_BASE}`;
  return u;
}

export const UUID_PATTERN = /^([0-9a-f]{4}|[0-9a-f]{8}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/**
 * Services the engine never writes to, whatever the person approves:
 * firmware update (DFU/OTA) can brick a device. Not exhaustive: the tool
 * descriptions tell the agent to never try an update either.
 */
export const WRITE_DENYLIST: ReadonlyArray<string> = [
  'fe59', // Nordic Secure DFU
  '8ec90001-f315-4f60-9fb8-838830daea50', // Nordic Secure DFU
  '00001530-1212-efde-1523-785feabcd123', // Nordic legacy DFU
  '1d14d6ee-fd63-4fa1-bfa4-8f47b42119f0', // Silicon Labs OTA
];

export const isWriteDenied = (service: string) => WRITE_DENYLIST.includes(shortUuid(service)) || WRITE_DENYLIST.includes(service.trim().toLowerCase());
