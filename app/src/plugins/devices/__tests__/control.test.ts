import { readFileSync } from 'fs';
import { join } from 'path';
import { HEADSET, SENSOR, TV, setupDevices } from '@/testing/devices';
import { interpret } from '../interpret';
import { PROPRIETARY, WRITE_DENYLIST, fullUuid, lookup, shortUuid } from '../knowledge';
import { parseHex } from '../control';
import type { GattResult } from '../types';

jest.mock('../../../../modules/edji-assistant', () => ({ EdjiAssistant: null }));
jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn() }));

const CHAR = 'abcd1234-0000-1000-8000-00805f9b34fb';
const SVC = '0000fff0-0000-1000-8000-00805f9b34fb';

/** A sensor explored over GATT, so the write targets are observed. */
async function explored() {
  const t = await setupDevices();
  const { body } = await t.call('devices.discover');
  const ref = body.devices.find((d: any) => d.name === 'Sensor Y').deviceRef;
  await t.call('devices.probe_gatt', { deviceRef: ref });
  return { ...t, ref };
}

describe('vendor UUIDs and labeled reads', () => {
  it('names the Apple UUIDs seen on a Mac, with low confidence where nothing is documented', () => {
    const caps = interpret({ scan: { at: 1, device: { ...SENSOR, serviceUuids: ['d0611e78-bbb4-4591-a5f8-487910ae4366', '9fa480e0-4967-4542-9390-d343dc5d04ae', '1844'] } } });
    const cont = caps.find((c) => c.id.includes('d0611e78'))!;
    expect(cont.label).toContain('Apple Continuity');
    expect(cont.confidence).toBe('low');
    expect(cont.evidence[0].detail).toContain('engenharia reversa');
    expect(caps.find((c) => c.id.includes('9fa480e0'))!.label).toContain('Apple');
    expect(caps.find((c) => c.id === 'gatt.1844')!.label).toContain('Volume Control');
  });

  it('labels each battery by its descriptor and says when the device does not', () => {
    const gatt: GattResult = {
      status: 'ok',
      services: [],
      reads: [
        { service: '180f', uuid: '2a19', instance: 0, status: 'ok', percent: 100, label: 'Left' },
        { service: '180f', uuid: '2a19', instance: 1, status: 'ok', percent: 0, label: 'Case' },
      ],
    };
    const labeled = interpret({ gatt: { at: 1, result: gatt } }).map((c) => c.label);
    expect(labeled.some((l) => l.includes('Left'))).toBe(true);
    expect(labeled.some((l) => l.includes('Case'))).toBe(true);
    const bare = interpret({ gatt: { at: 1, result: { ...gatt, reads: gatt.reads.map(({ label, ...r }) => r) } } });
    expect(bare.map((c) => c.id)).toEqual(['gatt.180f.2a19', 'gatt.180f.2a19.1']);
    expect(bare[0].label).toContain('#1');
    expect(bare[0].evidence[0].detail).toContain('não rotula');
  });

  it('looks vendor UUIDs up offline', () => {
    expect(lookup('6E400001-B5A3-F393-E0A9-E50E24DCCA9E')[0]).toMatchObject({ kind: 'vendor_uuid', vendor: 'Nordic Semiconductor', documented: true });
    expect(lookup('8667556c-9a37-4c91-84ed-54ee27d90049')[0].documented).toBe(false);
    expect(Object.keys(PROPRIETARY).every((k) => k === k.toLowerCase())).toBe(true);
  });
});

describe('control primitives', () => {
  it('asks every time by default and never from a routine or a proactive turn', async () => {
    const { call, needs, ref, calls } = await explored();
    const p = { deviceRef: ref, service: SVC, characteristic: CHAR, hex: '01' };
    expect(await needs('devices.gatt_write', p)).toBe(true);
    for (const source of ['routine', 'proactive', 'memory']) {
      const { r } = await call('devices.gatt_write', p, source);
      expect(r.ok).toBe(false);
    }
    expect(calls.some((c) => c.startsWith('write'))).toBe(false);
  });

  it('writes only to a characteristic exploration showed as writable, and logs it', async () => {
    const { call, ref, calls, now } = await explored();
    const good = await call('devices.gatt_write', { deviceRef: ref, service: SVC, characteristic: CHAR, hex: '01 ff' });
    expect(good.r.ok).toBe(true);
    expect(good.body).toMatchObject({ action: 'gatt_write', bytes: 2, status: 'ok' });
    expect(good.r.reply).not.toMatch(/AA:BB/);
    expect(calls.find((c) => c.startsWith('write'))).toContain(`:${fullUuid('fff0')}:${CHAR}:01ff:true`);
    // Not writable (a read-only characteristic) and never observed at all.
    now.t += 5000;
    expect((await call('devices.gatt_write', { deviceRef: ref, service: '180a', characteristic: '2a29', hex: '01' })).r.ok).toBe(false);
    expect((await call('devices.gatt_write', { deviceRef: ref, service: SVC, characteristic: '11112222-0000-1000-8000-00805f9b34fb', hex: '01' })).r.ok).toBe(false);
    const log = (await call('devices.control_log', { deviceRef: ref })).body.log;
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ kind: 'gatt', payload: '01ff', status: 'ok' });
  });

  it('never writes to a firmware update service, even if the person approves', async () => {
    const { call, ref, calls } = await explored();
    const r = await call('devices.gatt_write', { deviceRef: ref, service: '0000fe59-0000-1000-8000-00805f9b34fb', characteristic: '8ec90002-f315-4f60-9fb8-838830daea50', hex: '01' });
    expect(r.r.ok).toBe(false);
    expect(r.r.reply).toContain('firmware');
    expect(calls.some((c) => c.startsWith('write'))).toBe(false);
    expect((await call('devices.grant', { deviceRef: ref, kind: 'gatt', target: 'fe59/8ec90002-f315-4f60-9fb8-838830daea50', mode: 'allow' })).r.ok).toBe(false);
  });

  it('validates payloads and spaces commands', async () => {
    expect(parseHex('0A ff:01')).toBe('0aff01');
    expect(parseHex('abc')).toBeNull();
    expect(parseHex('zz')).toBeNull();
    expect(parseHex('00'.repeat(129))).toBeNull();
    const { call, ref } = await explored();
    const p = { deviceRef: ref, service: SVC, characteristic: CHAR, hex: '01' };
    expect((await call('devices.gatt_write', p)).r.ok).toBe(true);
    expect((await call('devices.gatt_write', p)).r.reply).toContain('um segundo');
    expect((await call('devices.gatt_write', { ...p, hex: 'xyz' })).r.ok).toBe(false);
  });

  it('a granted target runs without asking, only that target, and a revoke brings the question back', async () => {
    const { call, needs, ref } = await explored();
    const p = { deviceRef: ref, service: SVC, characteristic: CHAR, hex: '01' };
    expect((await call('devices.grant', { deviceRef: ref, kind: 'gatt', target: `fff0/${CHAR}`.replace(/^fff0/, 'fff0'), mode: 'allow' })).r.ok).toBe(true);
    expect(await needs('devices.gatt_write', p)).toBe(false);
    expect(await needs('devices.gatt_write', { ...p, characteristic: '2a29' })).toBe(true);
    expect(await needs('devices.gatt_subscribe', { deviceRef: ref, service: SVC, characteristic: CHAR })).toBe(false);
    await call('devices.revoke', { deviceRef: ref });
    expect(await needs('devices.gatt_write', p)).toBe(true);
  });

  it('subscribes only to what notifies and returns bounded events', async () => {
    const { call, ref, calls } = await explored();
    const ok = await call('devices.gatt_subscribe', { deviceRef: ref, service: SVC, characteristic: CHAR, seconds: 999 });
    expect(ok.body.seconds).toBe(30);
    expect(ok.body.events).toEqual([{ afterMs: 120, hex: '0a01' }]);
    expect(calls.find((c) => c.startsWith('subscribe'))).toMatch(/:30$/);
    expect((await call('devices.gatt_subscribe', { deviceRef: ref, service: '180a', characteristic: '2a29' })).r.ok).toBe(false);
  });

  it('RFCOMM needs a bonded device whose SDP listed the UUID', async () => {
    const t = await setupDevices();
    const { body } = await t.call('devices.list_connected');
    const ref = body.devices[0].deviceRef;
    expect((await t.call('devices.rfcomm_send', { deviceRef: ref, hex: 'aa' })).r.ok).toBe(false);
    await t.call('devices.probe_sdp', { deviceRef: ref });
    t.now.t += 5000;
    const sent = await t.call('devices.rfcomm_send', { deviceRef: ref, hex: 'aa55', readSeconds: 3 });
    expect(sent.body).toMatchObject({ status: 'ok', sent: 2, receivedHex: 'aa55' });
    t.now.t += 5000;
    expect((await t.call('devices.rfcomm_send', { deviceRef: ref, uuid: '110b', hex: 'aa' })).r.ok).toBe(true);
    t.now.t += 5000;
    expect((await t.call('devices.rfcomm_read', { deviceRef: ref, uuid: 'abcd1234-0000-1000-8000-00805f9b34fb' })).r.ok).toBe(false);
  });

  it('forgetting a device drops its grants and log', async () => {
    const { call, ref, db } = await explored();
    await call('devices.grant', { deviceRef: ref, kind: 'gatt', target: `fff0/${CHAR}`, mode: 'allow' });
    await call('devices.gatt_write', { deviceRef: ref, service: SVC, characteristic: CHAR, hex: '01' });
    await call('devices.forget', { deviceRef: ref });
    expect(await db.getAllAsync('SELECT 1 FROM devices_grant')).toHaveLength(0);
    expect(await db.getAllAsync('SELECT 1 FROM devices_control_log')).toHaveLength(0);
  });
});

describe('kept in step with the Kotlin side', () => {
  const kt = readFileSync(join(__dirname, '../../../../modules/edji-assistant/android/src/main/java/dev/edji/assistant/DeviceExplorer.kt'), 'utf8');
  const lan = readFileSync(join(__dirname, '../../../../modules/edji-assistant/android/src/main/java/dev/edji/assistant/LanExplorer.kt'), 'utf8');

  it('shares the firmware-update denylist', () => {
    const block = kt.slice(kt.indexOf('WRITE_DENYLIST = setOf('), kt.indexOf(')\n\n    private val MAX_WRITE_BYTES'));
    const kot = [...block.matchAll(/"([0-9a-f-]+)"/g)].map((m) => m[1]).sort();
    expect(kot).toEqual(WRITE_DENYLIST.map(fullUuid).sort());
    expect(WRITE_DENYLIST.map(shortUuid).length).toBe(4);
  });

  it('browses the mDNS types the interpreter names', () => {
    const block = lan.slice(lan.indexOf('MDNS_TYPES = listOf('), lan.indexOf('/** TXT keys'));
    const kot = [...block.matchAll(/"(_[a-z0-9-]+\._tcp)"/g)].map((m) => m[1]).sort();
    const { MDNS_SERVICES } = jest.requireActual('../knowledge');
    expect(kot).toEqual(Object.keys(MDNS_SERVICES).filter((k) => k.endsWith('._tcp')).sort());
  });
});

describe('local network', () => {
  it('finds LAN devices only when asked, keeps them in memory and hides the IP', async () => {
    const t = await setupDevices();
    const { body, r } = await t.call('devices.discover', { transports: ['mdns', 'ssdp'] });
    expect(t.calls[0]).toBe('discover:mdns+ssdp');
    expect(r.reply).not.toMatch(/192\.168/);
    expect(body.devices[0]).toMatchObject({ name: 'TV da Sala', link: 'lan', known: false });
    expect(await t.db.getAllAsync('SELECT 1 FROM devices_device')).toHaveLength(0);
  });

  it('probes the announced ports read-only, then explains what it saw', async () => {
    const t = await setupDevices();
    const ref = (await t.call('devices.discover', { transports: ['mdns'] })).body.devices[0].deviceRef;
    const probe = await t.call('devices.probe_http', { deviceRef: ref });
    expect(probe.body.probes.map((p: any) => p.port).sort((a: number, b: number) => a - b)).toEqual([8009, 8080, 49152]);
    expect(t.calls.filter((c) => c.startsWith('http')).every((c) => c.startsWith('http:GET:192.168.0.20:'))).toBe(true);
    const report = (await t.call('devices.report', { deviceRef: ref })).body;
    const ids = Object.values(report.capabilities).flat().map((c: any) => c.id);
    expect(ids).toEqual(expect.arrayContaining(['lan.mdns._googlecast._tcp', 'lan.upnp.media_renderer', 'lan.http.8080', 'identity.maker', 'identity.model']));
    expect(report.potentialUseCases.map((u: any) => u.text).join(' ')).toContain('mídia');
    expect((await t.call('devices.probe_http', { deviceRef: ref })).body.cached).toBe(true);
  });

  it('http_call goes only to an announced port of a LAN device and asks first', async () => {
    const t = await setupDevices();
    const ref = (await t.call('devices.discover', { transports: ['ssdp'] })).body.devices[0].deviceRef;
    await t.call('devices.probe_http', { deviceRef: ref });
    t.now.t += 5000;
    const p = { deviceRef: ref, method: 'POST', port: 8080, path: '/api/volume?x=1', body: '{"v":10}', headers: { 'Content-Type': 'application/json' } };
    expect(await t.needs('devices.http_call', p)).toBe(true);
    const ok = await t.call('devices.http_call', p);
    expect(ok.r.ok).toBe(true);
    expect(t.calls).toContain('http:POST:192.168.0.20:8080/api/volume?x=1');
    t.now.t += 5000;
    expect((await t.call('devices.http_call', { ...p, headers: { Host: 'x' } })).r.ok).toBe(false);
    expect((await t.call('devices.http_call', { ...p, headers: { 'X-A': 'a\r\nB: c' } })).r.ok).toBe(false);
    expect((await t.call('devices.http_call', { ...p, port: 70000 })).r.ok).toBe(false);
    expect((await t.call('devices.http_call', { ...p, path: 'no-slash' })).r.ok).toBe(false);
    expect((await t.call('devices.http_call', { ...p, body: 'x'.repeat(9000) })).r.ok).toBe(false);
  });

  it('probe_http exposes the SSDP location and control URLs, and http_call accepts the control URL port', async () => {
    const t = await setupDevices();
    const ref = (await t.call('devices.discover', { transports: ['ssdp'] })).body.devices[0].deviceRef;
    const { body } = await t.call('devices.probe_http', { deviceRef: ref });
    expect(body.upnp.location).toBe('http://192.168.0.20:49152/d.xml');
    expect(body.upnp.services[0]).toMatchObject({ controlURL: '/upnp/control/RenderingControl1', port: 9197 });
    t.now.t += 5000;
    const r = await t.call('devices.http_call', { deviceRef: ref, method: 'POST', port: 9197, path: '/upnp/control/RenderingControl1', body: '<x/>', headers: { 'Content-Type': 'text/xml' } });
    expect(r.r.ok).toBe(true);
  });

  it('ws_call goes to an announced port, asks first and returns the messages', async () => {
    const t = await setupDevices();
    const ref = (await t.call('devices.discover', { transports: ['ssdp'] })).body.devices[0].deviceRef;
    await t.call('devices.probe_http', { deviceRef: ref });
    t.now.t += 5000;
    const p = { deviceRef: ref, port: 8080, secure: true, path: '/api/v2/channels?name=ZWRqaQ==', send: ['{"a":1}'], readSeconds: 10 };
    expect(await t.needs('devices.ws_call', p)).toBe(true);
    const ok = await t.call('devices.ws_call', p);
    expect(ok.r.ok).toBe(true);
    expect(ok.body.messages[0]).toContain('token');
    expect(t.calls).toContain('ws:wss:192.168.0.20:8080/api/v2/channels?name=ZWRqaQ==:{"a":1}');
    t.now.t += 5000;
    expect((await t.call('devices.ws_call', { ...p, port: 70000 })).r.ok).toBe(false);
    expect((await t.call('devices.ws_call', { ...p, path: 'x' })).r.ok).toBe(false);
    expect((await t.call('devices.ws_call', { ...p, send: ['x'.repeat(3000)] })).r.ok).toBe(false);
  });

  it('any port is reachable, and an unannounced one always asks, even when granted', async () => {
    const t = await setupDevices();
    const ref = (await t.call('devices.discover', { transports: ['ssdp'] })).body.devices[0].deviceRef;
    await t.call('devices.probe_http', { deviceRef: ref });
    const free = { deviceRef: ref, method: 'GET', port: 8002, secure: true, path: '/api/v2/' };
    expect(await t.needs('devices.http_call', free)).toBe(true);
    await t.call('devices.grant', { deviceRef: ref, kind: 'http', target: 'GET :8002/api/v2/', mode: 'allow' });
    expect(await t.needs('devices.http_call', free)).toBe(true);
    const announced = { ...free, port: 8080, path: '/x' };
    await t.call('devices.grant', { deviceRef: ref, kind: 'http', target: 'GET :8080/x', mode: 'allow' });
    expect(await t.needs('devices.http_call', announced)).toBe(false);
    t.now.t += 5000;
    expect((await t.call('devices.http_call', free)).r.ok).toBe(true);
    expect(t.calls).toContain('http:GET:192.168.0.20:8002/api/v2/');
  });

  it('secrets are filled in by the app, never shown, and can be saved from a response', async () => {
    const t = await setupDevices({ http: async () => ({ status: 'ok', httpStatus: 200, headers: {}, bytes: 20, rawBody: '{"data":{"token":"s3cr3t-token"}}', bodyPreview: 'x' }) });
    const ref = (await t.call('devices.discover', { transports: ['ssdp'] })).body.devices[0].deviceRef;
    await t.call('devices.probe_http', { deviceRef: ref });
    t.now.t += 5000;
    const base = { deviceRef: ref, method: 'POST', port: 8080, path: '/login' };
    const saved = await t.call('devices.http_call', { ...base, saveAs: { name: 'token', path: '$.data.token' }, extract: '$.data.token' });
    expect(saved.body.savedSecret).toBe('token');
    expect(JSON.stringify(saved.body)).not.toContain('s3cr3t-token');
    expect(saved.body.extracted).toEqual(['{{secret:token}}']);
    expect((await t.call('devices.secret_list', { deviceRef: ref })).body.secrets).toEqual(['token']);
    expect(await t.vault.get((await t.tool('devices.secret_list').run({ deviceRef: ref }, t.ctx)) && ref, 'token')).toBe('s3cr3t-token');
    t.now.t += 5000;
    const r = await t.call('devices.http_call', { ...base, headers: { Authorization: 'Bearer {{secret:token}}' } });
    expect(r.r.ok).toBe(true);
    t.now.t += 5000;
    expect((await t.call('devices.http_call', { ...base, body: '{{secret:nope}}' })).r.ok).toBe(false);
  });

  it('port_probe, udp_send (Wake-on-LAN) and udp_listen ask first and respect limits', async () => {
    const t = await setupDevices();
    const ref = (await t.call('devices.discover', { transports: ['ssdp'] })).body.devices[0].deviceRef;
    await t.call('devices.probe_http', { deviceRef: ref });
    t.now.t += 5000;
    expect(await t.needs('devices.port_probe', { deviceRef: ref, ports: [8001] })).toBe(true);
    const pp = await t.call('devices.port_probe', { deviceRef: ref, ports: [8001, 8002] });
    expect(pp.body.open).toEqual([{ port: 8001, banner: 'HTTP/1.1 200' }]);
    t.now.t += 5000;
    expect((await t.call('devices.port_probe', { deviceRef: ref, ports: Array.from({ length: 21 }, (_, i) => i + 1) })).r.ok).toBe(false);
    const wol = await t.call('devices.udp_send', { deviceRef: ref, wolMac: 'AA:BB:CC:DD:EE:FF' });
    expect(wol.r.ok).toBe(true);
    expect(t.calls).toContain(`udp:255.255.255.255:9:${'ff'.repeat(6)}${'aabbccddeeff'.repeat(16)}:-`);
    t.now.t += 5000;
    expect((await t.call('devices.udp_send', { deviceRef: ref, host: '8.8.8.8', port: 9, hex: 'aa' })).r.ok).toBe(false);
    t.now.t += 5000;
    expect((await t.call('devices.udp_send', { deviceRef: ref, host: '239.255.255.250', port: 1900, hex: 'aa' })).r.ok).toBe(true);
    t.now.t += 5000;
    const l = await t.call('devices.udp_listen', { deviceRef: ref, port: 1900, group: '239.255.255.250' });
    expect(l.body.datagrams[0].from).toBe('192.168.0.20');
  });

  it('ws_session opens, sends and closes, and send is bound to the opened target', async () => {
    const seen: string[] = [];
    const t = await setupDevices({ ws: async (r) => (seen.push(`${r.action}:${r.sessionId ?? ''}`), { status: 'ok', messages: ['ok'], sent: r.send.length, bytes: 2, sessionId: r.action === 'open' ? 'abc12345' : r.sessionId }) });
    const ref = (await t.call('devices.discover', { transports: ['ssdp'] })).body.devices[0].deviceRef;
    await t.call('devices.probe_http', { deviceRef: ref });
    t.now.t += 5000;
    const open = await t.call('devices.ws_session', { deviceRef: ref, action: 'open', port: 8080, path: '/api' });
    expect(open.body.sessionId).toBe('abc12345');
    expect(await t.needs('devices.ws_session', { deviceRef: ref, action: 'send', sessionId: 'abc12345' })).toBe(true);
    expect(await t.needs('devices.ws_session', { deviceRef: ref, action: 'close', sessionId: 'abc12345' })).toBe(false);
    expect((await t.call('devices.ws_session', { deviceRef: ref, action: 'send', sessionId: 'abc12345', send: ['{"a":1}'] })).r.ok).toBe(true);
    expect((await t.call('devices.ws_session', { deviceRef: ref, action: 'send', sessionId: 'nope', send: ['x'] })).r.ok).toBe(false);
    expect((await t.call('devices.ws_session', { deviceRef: ref, action: 'close', sessionId: 'abc12345' })).r.ok).toBe(true);
    expect((await t.call('devices.ws_session', { deviceRef: ref, action: 'send', sessionId: 'abc12345', send: ['x'] })).r.ok).toBe(false);
    expect(seen).toEqual(['open:', 'send:abc12345', 'close:abc12345']);
  });

  it('address returns the LAN IP only through devices.address', async () => {
    const t = await setupDevices();
    const ref = (await t.call('devices.discover', { transports: ['ssdp'] })).body.devices[0].deviceRef;
    const { body } = await t.call('devices.address', { deviceRef: ref });
    expect(body).toMatchObject({ kind: 'ip', address: '192.168.0.20' });
    expect(JSON.stringify((await t.call('devices.inspect', { deviceRef: ref })).body)).not.toContain('192.168.0.20');
  });

  it('refuses a LAN device whose host is not private', async () => {
    const t = await setupDevices({ discover: async () => ({ status: 'ok', devices: [{ ...TV, lan: { ...TV.lan!, host: '8.8.8.8' } }] }) });
    const ref = (await t.call('devices.discover', { transports: ['mdns'] })).body.devices[0].deviceRef;
    expect((await t.call('devices.probe_http', { deviceRef: ref })).r.ok).toBe(false);
  });

  it('a Bluetooth device is not a LAN device', async () => {
    const t = await setupDevices();
    const { body } = await t.call('devices.list_connected');
    expect((await t.call('devices.probe_http', { deviceRef: body.devices[0].deviceRef })).r.ok).toBe(false);
    void HEADSET;
  });
});
