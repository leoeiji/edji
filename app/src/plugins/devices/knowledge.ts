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
  '184e': { name: 'Audio Stream Control (LE Audio)', kind: 'audio' },
  '1850': { name: 'Published Audio Capabilities (LE Audio)', kind: 'audio' },
  'fd6f': { name: 'Exposure Notification', kind: 'other', note: 'serviço de uma entidade registrada, anunciado por celulares' },
};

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

export type LookupHit = { query: string; kind: 'sdp' | 'gatt_service' | 'gatt_characteristic' | 'company' | 'profile'; name: string; category?: string; note?: string; readableByEdji?: boolean };

/** Offline lookup for `devices.lookup`: a UUID (16 or 128 bit), a company id, or a profile name. */
export function lookup(query: string): LookupHit[] {
  const q = query.trim().toLowerCase();
  const hits: LookupHit[] = [];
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
