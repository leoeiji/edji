import { memoryVault } from '@/plugins/devices/vault';
import type { PluginContext } from '@/core/plugin';
import { applyMigrations } from '@/core/db';
import { DEVICES_MIGRATIONS } from '@/plugins/devices/store';
import { devicesTools } from '@/plugins/devices/tools';
import type { AudioResult, DeviceBackend, GattResult, RawDevice, SdpResult } from '@/plugins/devices/types';
import { openTestDb } from './nodeSqlite';

export const HEADSET: RawDevice = { address: 'AA:BB:CC:DD:EE:01', name: 'Fone X', link: 'classic', bonded: true, connected: true, profiles: ['a2dp', 'headset'], deviceClass: 0x240404 };
export const SENSOR: RawDevice = { address: 'AA:BB:CC:DD:EE:02', name: 'Sensor Y', link: 'le', bonded: false, connected: false, rssi: -60, manufacturerIds: [0x0059], serviceUuids: ['180d', 'fff0'] };
export const TV: RawDevice = {
  address: 'lan:192.168.0.20',
  name: 'TV da Sala',
  link: 'lan',
  bonded: false,
  connected: false,
  lan: {
    host: '192.168.0.20',
    services: [{ type: '_googlecast._tcp', port: 8009, txt: { md: 'Chromecast' } }, { type: '_http._tcp', port: 8080 }],
    ssdp: { st: ['urn:schemas-upnp-org:device:MediaRenderer:1'], location: 'http://192.168.0.20:49152/d.xml', description: { manufacturer: 'ACME', modelName: 'TV 5', serviceTypes: ['urn:schemas-upnp-org:service:AVTransport:1'], services: [{ type: 'urn:schemas-upnp-org:service:RenderingControl:1', controlURL: '/upnp/control/RenderingControl1', port: 9197 }] } },
  },
};

export const OK_GATT: GattResult = {
  status: 'ok',
  services: [
    { uuid: '180d', characteristics: [{ uuid: '2a37', properties: ['notify'], descriptors: ['2902'] }] },
    { uuid: '180f', characteristics: [{ uuid: '2a19', properties: ['read', 'notify'], descriptors: [] }] },
    { uuid: '180a', characteristics: [{ uuid: '2a29', properties: ['read'], descriptors: [] }] },
    { uuid: '0000fff0-0000-1000-8000-00805f9b34fb', characteristics: [{ uuid: 'abcd1234-0000-1000-8000-00805f9b34fb', properties: ['write', 'notify'], descriptors: [] }] },
    { uuid: '0000fe59-0000-1000-8000-00805f9b34fb', characteristics: [{ uuid: '8ec90002-f315-4f60-9fb8-838830daea50', properties: ['write'], descriptors: [] }] },
  ],
  reads: [
    { service: '180f', uuid: '2a19', status: 'ok', percent: 87 },
    { service: '180a', uuid: '2a29', status: 'encryption' },
  ],
};

export function fakeBackend(over: Partial<DeviceBackend> = {}) {
  const calls: string[] = [];
  const backend: DeviceBackend = {
    discover: async (o) => (calls.push(`discover:${o.transports.join('+')}`), { status: 'ok', devices: o.transports.includes('mdns') || o.transports.includes('ssdp') ? [TV] : [HEADSET, SENSOR] }),
    connected: async () => (calls.push('connected'), { status: 'ok', devices: [HEADSET] }),
    probeSdp: async (a): Promise<SdpResult> => (calls.push(`sdp:${a}`), { status: 'ok', uuids: ['110b', '111e', '1101', '0000abcd-0000-1000-8000-00805f9b34fb'] }),
    probeGatt: async (a): Promise<GattResult> => (calls.push(`gatt:${a}`), OK_GATT),
    probeAudio: async (a): Promise<AudioResult> => (
      calls.push(`audio:${a}`),
      { status: 'ok', endpoints: [{ type: 'bluetooth_a2dp', source: false, sink: true, sampleRates: [44100, 48000], channelCounts: [2], encodings: ['pcm_16'] }], profiles: ['a2dp'] }
    ),
    gattWrite: async (a, s, c, hex, wr) => (calls.push(`write:${a}:${s}:${c}:${hex}:${wr}`), { status: 'ok', bytes: hex.length / 2 }),
    gattSubscribe: async (a, s, c, sec) => (calls.push(`subscribe:${a}:${s}:${c}:${sec}`), { status: 'ok', events: [{ afterMs: 120, hex: '0a01' }] }),
    rfcomm: async (a, u, send) => (calls.push(`rfcomm:${a}:${u}:${send}`), { status: 'ok', sent: send ? send.length / 2 : 0, receivedHex: 'aa55', receivedBytes: 2 }),
    http: async (r) => (calls.push(`http:${r.method}:${r.host}:${r.port}${r.path}`), { status: 'ok', httpStatus: 200, headers: { server: 'Mini/1.0' }, title: 'Painel', bytes: 12 }),
    ws: async (r) => (calls.push(`ws:${r.secure ? 'wss' : 'ws'}:${r.host}:${r.port}${r.path}:${r.send.join('|')}`), { status: 'ok', messages: ['{"event":"ms.channel.connect","data":{"token":"123"}}'], sent: r.send.length, bytes: 60 }),
    tcpProbe: async (h, ports) => (calls.push(`tcp:${h}:${ports.join(',')}`), { status: 'ok', ports: ports.map((port) => ({ port, open: port === 8001, banner: port === 8001 ? 'HTTP/1.1 200' : '' })) }),
    udp: async (r) => (calls.push(`udp:${r.host ?? '-'}:${r.port ?? '-'}:${r.hex ?? '-'}:${r.listenPort ?? '-'}`), { status: 'ok', sent: r.hex ? r.hex.length / 2 : 0, datagrams: r.listenPort ? [{ from: '192.168.0.20', hex: 'aa55', text: 'hi' }] : [] }),
    cancel: async () => undefined,
    ...over,
  };
  return { backend, calls };
}

export async function setupDevices(over: Partial<DeviceBackend> = {}, now = { t: 1_000_000 }) {
  const db = await openTestDb();
  await db.execAsync('CREATE TABLE plugin_schema (id TEXT PRIMARY KEY, version INTEGER NOT NULL)');
  await applyMigrations(db as never, 'devices', DEVICES_MIGRATIONS);
  const { backend, calls } = fakeBackend(over);
  const ctx = { db, notifyChanged: jest.fn(), enabledTools: async () => [] } as unknown as PluginContext;
  const vault = memoryVault();
  const tools = devicesTools(backend, () => now.t, vault);
  const tool = (name: string) => tools.find((t) => t.name === name)!;
  const call = async (name: string, params: object = {}, source = 'chat') => {
    const r = await tool(name).run(params, ctx, { callId: 'c', origin: { source } } as never);
    let body: any = null;
    try {
      body = JSON.parse(r.reply);
    } catch {}
    return { r, body };
  };
  const needs = (name: string, params: object) => tool(name).needsApproval!(params, ctx);
  return { call, tool, needs, calls, ctx, db, now, vault };
}
