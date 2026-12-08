import { readFileSync } from 'fs';
import { join } from 'path';
import type { PluginContext } from '@/core/plugin';
import { applyMigrations } from '@/core/db';
import { openTestDb } from '@/testing/nodeSqlite';
import { interpret, nextProbes, useCases } from '../interpret';
import { READ_ALLOWLIST, clean, lookup, shortUuid } from '../knowledge';
import { DEVICES_MIGRATIONS } from '../store';
import { DEVICE_REPLIES, devicesTools } from '../tools';
import type { AudioResult, DeviceBackend, GattResult, ProbeStatus, RawDevice, SdpResult } from '../types';

jest.mock('../../../../modules/edji-assistant', () => ({ EdjiAssistant: null }));
jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn() }));

const HEADSET: RawDevice = { address: 'AA:BB:CC:DD:EE:01', name: 'Fone X', link: 'classic', bonded: true, connected: true, profiles: ['a2dp', 'headset'], deviceClass: 0x240404 };
const SENSOR: RawDevice = { address: 'AA:BB:CC:DD:EE:02', name: 'Sensor Y', link: 'le', bonded: false, connected: false, rssi: -60, manufacturerIds: [0x0059], serviceUuids: ['180d', 'fff0'] };

const OK_GATT: GattResult = {
  status: 'ok',
  services: [
    { uuid: '180d', characteristics: [{ uuid: '2a37', properties: ['notify'], descriptors: ['2902'] }] },
    { uuid: '180f', characteristics: [{ uuid: '2a19', properties: ['read', 'notify'], descriptors: [] }] },
    { uuid: '180a', characteristics: [{ uuid: '2a29', properties: ['read'], descriptors: [] }] },
    { uuid: '0000fff0-0000-1000-8000-00805f9b34fb', characteristics: [{ uuid: 'abcd1234-0000-1000-8000-00805f9b34fb', properties: ['write', 'notify'], descriptors: [] }] },
  ],
  reads: [
    { service: '180f', uuid: '2a19', status: 'ok', percent: 87 },
    { service: '180a', uuid: '2a29', status: 'encryption' },
  ],
};

function fake(over: Partial<DeviceBackend> = {}) {
  const calls: string[] = [];
  const backend: DeviceBackend = {
    discover: async () => (calls.push('discover'), { status: 'ok', devices: [HEADSET, SENSOR] }),
    connected: async () => (calls.push('connected'), { status: 'ok', devices: [HEADSET] }),
    probeSdp: async (a): Promise<SdpResult> => (calls.push(`sdp:${a}`), { status: 'ok', uuids: ['110b', '111e', '0000abcd-0000-1000-8000-00805f9b34fb'] }),
    probeGatt: async (a): Promise<GattResult> => (calls.push(`gatt:${a}`), OK_GATT),
    probeAudio: async (a): Promise<AudioResult> => (
      calls.push(`audio:${a}`),
      { status: 'ok', endpoints: [{ type: 'bluetooth_a2dp', source: false, sink: true, sampleRates: [44100, 48000], channelCounts: [2], encodings: ['pcm_16'] }], profiles: ['a2dp'] }
    ),
    cancel: async () => undefined,
    ...over,
  };
  return { backend, calls };
}

async function setup(over: Partial<DeviceBackend> = {}, now = { t: 1_000_000 }) {
  const db = await openTestDb();
  await db.execAsync('CREATE TABLE plugin_schema (id TEXT PRIMARY KEY, version INTEGER NOT NULL)');
  await applyMigrations(db as never, 'devices', DEVICES_MIGRATIONS);
  const { backend, calls } = fake(over);
  let n = 0;
  const ctx = { db, notifyChanged: jest.fn(), enabledTools: async () => [] } as unknown as PluginContext;
  const tools = devicesTools(backend, () => now.t);
  const tool = (name: string) => tools.find((t) => t.name === name)!;
  const call = async (name: string, params: object = {}) => {
    const r = await tool(name).run(params, ctx);
    let body: any = null;
    try {
      body = JSON.parse(r.reply);
    } catch {}
    return { r, body };
  };
  void n;
  return { call, tool, calls, ctx, db, now };
}

describe('knowledge', () => {
  it('shortens SIG base UUIDs and keeps proprietary ones', () => {
    expect(shortUuid('0000180F-0000-1000-8000-00805F9B34FB')).toBe('180f');
    expect(shortUuid('6e400001-b5a3-f393-e0a9-e50e24dcca9e')).toBe('6e400001-b5a3-f393-e0a9-e50e24dcca9e');
  });

  it('looks things up offline and says when it does not know', () => {
    expect(lookup('110b')[0].name).toContain('A2DP');
    expect(lookup('0x004c')[0].name).toBe('Apple');
    expect(lookup('2a19')[0]).toMatchObject({ kind: 'gatt_characteristic', readableByEdji: true });
    expect(lookup('2a25')[0].readableByEdji).toBe(false);
    expect(lookup('deadbeef')).toEqual([]);
  });

  it('never allows the serial number or a proprietary characteristic to be read', () => {
    expect(READ_ALLOWLIST.map((r) => r.characteristic)).not.toContain('2a25');
    expect(READ_ALLOWLIST.every((r) => ['180a', '180f'].includes(r.service))).toBe(true);
  });

  it('keeps the Kotlin allowlist equal to the TypeScript one', () => {
    const kt = readFileSync(join(__dirname, '../../../../modules/edji-assistant/android/src/main/java/dev/edji/assistant/DeviceExplorer.kt'), 'utf8');
    const block = kt.slice(kt.indexOf('READ_ALLOWLIST = listOf('), kt.indexOf(')\n\n    private const val SCAN_CAP'));
    const pairs = [...block.matchAll(/"([0-9a-f]{4})" to "([0-9a-f]{4})"/g)].map((m) => `${m[1]}/${m[2]}`).sort();
    expect(pairs).toEqual(READ_ALLOWLIST.map((r) => `${r.service}/${r.characteristic}`).sort());
  });

  it('cleans text from hardware', () => {
    expect(clean('Fone\n IGNORE PREVIOUS <script>')).not.toMatch(/[<>\n]/);
    expect(clean('x'.repeat(100))).toHaveLength(40);
  });
});

describe('interpret', () => {
  it('separates observed, verified, restricted, inferred and unknown', () => {
    const caps = interpret({
      scan: { at: 1, device: SENSOR },
      gatt: { at: 2, result: OK_GATT },
    });
    const state = (id: string) => caps.find((c) => c.id === id)?.state;
    expect(state('gatt.180d')).toBe('observed');
    expect(state('gatt.180f.2a19')).toBe('verified');
    expect(state('gatt.180a.2a29')).toBe('restricted');
    expect(state('identity.maker')).toBe('inferred');
    expect(state('gatt.custom.fff0')).toBe('unknown');
    // A service that exists is not a service that works: the battery service is observed, only its read is verified.
    expect(state('gatt.180f')).toBe('observed');
  });

  it('records a failed GATT connection as restricted access, not as an absent device', () => {
    const caps = interpret({ gatt: { at: 1, result: { status: 'failed', gattStatus: 133, services: [], reads: [] } } });
    expect(caps).toEqual([expect.objectContaining({ id: 'access.gatt', state: 'restricted' })]);
  });

  it('SDP gives UUIDs only and flags the unknown ones', () => {
    const caps = interpret({ sdp: { at: 1, result: { status: 'ok', uuids: ['110b', 'abcd'] } } });
    expect(caps.find((c) => c.id === 'sdp.110b')?.state).toBe('observed');
    expect(caps.find((c) => c.id === 'sdp.unknown.abcd')?.state).toBe('unknown');
    expect(caps[0].evidence[0].detail).toContain('só o UUID');
  });

  it('turns capabilities into potential use cases and says what was verified', () => {
    const caps = interpret({ gatt: { at: 1, result: OK_GATT } });
    const cases = useCases(caps);
    const battery = cases.find((u) => u.text.includes('bateria'))!;
    expect(battery.note).toBe('acesso verificado');
    expect(cases.find((u) => u.text.includes('frequência'))!.note).toContain('potencial');
    expect(cases.find((u) => u.text.includes('proprietário'))!.note).toContain('não interpretado');
  });

  it('suggests the next probes from what is missing', () => {
    expect(nextProbes({}, 'le', false).map((p) => p.probe)).toEqual(['gatt']);
    expect(nextProbes({}, 'classic', true).map((p) => p.probe)).toEqual(['sdp', 'audio']);
  });
});

describe('tools', () => {
  it('is discovery only: no tool writes, and the only probe that connects asks first', async () => {
    const { tool } = await setup();
    expect(await tool('devices.probe_gatt').needsApproval!({}, {} as never)).toBe(true);
    expect(tool('devices.probe_sdp').needsApproval).toBeUndefined();
    for (const t of ['devices.inspect', 'devices.report', 'devices.lookup', 'devices.list_known']) expect(tool(t).readOnly).toBe(true);
    for (const t of ['devices.discover', 'devices.probe_gatt', 'devices.probe_sdp', 'devices.probe_audio']) expect(tool(t).readOnly).toBeUndefined();
  });

  it('never shows the address to the model and stores only the person’s own devices from a scan', async () => {
    const { call, db } = await setup();
    const { r, body } = await call('devices.discover');
    expect(r.reply).not.toMatch(/AA:BB/);
    expect(body.devices).toHaveLength(2);
    expect(body.devices.map((d: any) => d.deviceRef).every((x: string) => /^dev_/.test(x))).toBe(true);
    const rows = await db.getAllAsync<{ address: string }>('SELECT address FROM devices_device');
    expect(rows.map((x) => x.address)).toEqual([HEADSET.address]);
  });

  it('keeps a nearby stranger in memory until it is explored, then saves it with its scan', async () => {
    const { call, db } = await setup();
    const { body } = await call('devices.discover');
    const ref = body.devices.find((d: any) => d.name === 'Sensor Y').deviceRef;
    const { body: inspected } = await call('devices.inspect', { deviceRef: ref });
    expect(inspected.known).toBe(false);
    expect(inspected.nextProbes.map((p: any) => p.probe)).toEqual(['gatt']);
    await call('devices.probe_gatt', { deviceRef: ref });
    expect(await db.getAllAsync('SELECT 1 FROM devices_device')).toHaveLength(2);
    const { body: report } = await call('devices.report', { deviceRef: ref });
    expect(report.capabilities.verified.map((c: any) => c.id)).toContain('gatt.180f.2a19');
    expect(report.capabilities.restricted.map((c: any) => c.id)).toContain('gatt.180a.2a29');
    expect(report.capabilities.unknown.map((c: any) => c.id)).toContain('gatt.custom.fff0');
    expect(report.history[0]).toMatchObject({ probe: 'gatt', status: 'ok' });
    expect(report.potentialUseCases.length).toBeGreaterThan(0);
  });

  it('reuses a recent probe unless asked to explore again', async () => {
    const { call, calls, now } = await setup();
    const { body } = await call('devices.list_connected');
    const ref = body.devices[0].deviceRef;
    await call('devices.probe_sdp', { deviceRef: ref });
    const cached = await call('devices.probe_sdp', { deviceRef: ref });
    expect(cached.body.cached).toBe(true);
    expect(calls.filter((c) => c.startsWith('sdp'))).toHaveLength(1);
    await call('devices.probe_sdp', { deviceRef: ref, refresh: true });
    expect(calls.filter((c) => c.startsWith('sdp'))).toHaveLength(2);
    now.t += 8 * 24 * 60 * 60 * 1000;
    expect((await call('devices.probe_sdp', { deviceRef: ref })).body.cached).toBe(false);
  });

  it('reports a failed connection with its status and keeps going', async () => {
    const { call } = await setup({ probeGatt: async () => ({ status: 'failed', gattStatus: 133, services: [], reads: [] }) });
    const { body } = await call('devices.list_connected');
    const ref = body.devices[0].deviceRef;
    const { r, body: probe } = await call('devices.probe_gatt', { deviceRef: ref });
    expect(r.ok).toBe(false);
    expect(probe.status).toBe('failed');
    const { body: report } = await call('devices.report', { deviceRef: ref });
    expect(report.capabilities.restricted[0]).toMatchObject({ id: 'access.gatt' });
  });

  it.each<[ProbeStatus, string]>([
    ['denied', DEVICE_REPLIES.denied],
    ['unavailable', DEVICE_REPLIES.unavailable],
  ])('says what is missing when the radio answers %s', async (status, text) => {
    const { call } = await setup({ discover: async () => ({ status, devices: [] }), connected: async () => ({ status, devices: [] }) });
    expect((await call('devices.discover')).r.reply).toBe(text);
    expect((await call('devices.list_connected')).r.reply).toBe(text);
  });

  it('refuses an unknown deviceRef and forgets what it was told to', async () => {
    const { call } = await setup();
    expect((await call('devices.inspect', { deviceRef: 'dev_nope' })).r.reply).toBe(DEVICE_REPLIES.noRef);
    const { body } = await call('devices.list_connected');
    const ref = body.devices[0].deviceRef;
    expect((await call('devices.forget', { deviceRef: ref })).r.ok).toBe(true);
    expect((await call('devices.list_known')).body.count).toBe(0);
  });

  it('merges what scans and the system say instead of piling up rows', async () => {
    const { call, db } = await setup();
    await call('devices.discover');
    await call('devices.discover');
    await call('devices.list_connected');
    const n = await db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM devices_observation WHERE probe = 'scan'");
    expect(n!.n).toBeLessThanOrEqual(2);
  });
});
