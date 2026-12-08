import { EdjiAssistant } from '../../../modules/edji-assistant';
import type { DeviceBackend, DiscoverOptions, HttpResult, TcpProbeResult, UdpResult, WsResult, ProbeStatus, RawDevice } from './types';

type Found = { status: ProbeStatus; devices: RawDevice[] };

/** The native radio and network side; every call answers `unavailable` where the module is missing (tests, iOS). */
export const NATIVE_BACKEND: DeviceBackend = {
  /** Bluetooth and local-network transports run side by side and their results are merged (ADR 0043). */
  async discover(o: DiscoverOptions): Promise<Found> {
    const bt = o.transports.some((t) => t === 'ble' || t === 'classic') || o.include.some((i) => i === 'bonded' || i === 'connected');
    const lan = o.transports.some((t) => t === 'mdns' || t === 'ssdp');
    const [a, b] = await Promise.all([
      bt ? (EdjiAssistant?.discoverDevices?.(o) ?? Promise.resolve<Found>({ status: 'unavailable', devices: [] })) : Promise.resolve<Found>({ status: 'ok', devices: [] }),
      lan ? (EdjiAssistant?.discoverLan?.({ mdns: o.transports.includes('mdns'), ssdp: o.transports.includes('ssdp'), seconds: o.seconds }) ?? Promise.resolve<Found>({ status: 'unavailable', devices: [] })) : Promise.resolve<Found>({ status: 'ok', devices: [] }),
    ]);
    const devices = [...a.devices, ...b.devices];
    // One failing side only matters when it left nothing: the tool says what is missing.
    return { status: a.status !== 'ok' && !a.devices.length ? a.status : b.status !== 'ok' && !b.devices.length ? b.status : 'ok', devices };
  },
  async connected() {
    return (await EdjiAssistant?.connectedDevices?.()) ?? { status: 'unavailable', devices: [] };
  },
  async probeSdp(address, timeoutMs) {
    return (await EdjiAssistant?.probeSdp?.(address, timeoutMs)) ?? { status: 'unavailable', uuids: [] };
  },
  async probeGatt(address, timeoutMs) {
    return (await EdjiAssistant?.probeGatt?.(address, timeoutMs)) ?? { status: 'unavailable', services: [], reads: [] };
  },
  async probeAudio(address) {
    return (await EdjiAssistant?.probeAudio?.(address)) ?? { status: 'unavailable', endpoints: [], profiles: [] };
  },
  async gattWrite(address, service, characteristic, hex, withResponse, timeoutMs) {
    return (await EdjiAssistant?.gattWrite?.(address, service, characteristic, hex, withResponse, timeoutMs)) ?? { status: 'unavailable', bytes: 0 };
  },
  async gattSubscribe(address, service, characteristic, seconds, timeoutMs) {
    return (await EdjiAssistant?.gattSubscribe?.(address, service, characteristic, seconds, timeoutMs)) ?? { status: 'unavailable', events: [] };
  },
  async rfcomm(address, uuid, sendHex, readBytes, readSeconds, timeoutMs) {
    return (await EdjiAssistant?.rfcomm?.(address, uuid, sendHex, readBytes, readSeconds, timeoutMs)) ?? { status: 'unavailable', sent: 0, receivedHex: '', receivedBytes: 0 };
  },
  async http(request): Promise<HttpResult> {
    return (await EdjiAssistant?.httpRequest?.(request)) ?? { status: 'unavailable', headers: {}, bytes: 0 };
  },
  async ws(request): Promise<WsResult> {
    return (await EdjiAssistant?.wsRequest?.(request)) ?? { status: 'unavailable', messages: [], sent: 0, bytes: 0 };
  },
  async tcpProbe(host, ports): Promise<TcpProbeResult> {
    return (await EdjiAssistant?.tcpProbe?.({ host, ports, timeoutMs: 800 })) ?? { status: 'unavailable', ports: [] };
  },
  async udp(request): Promise<UdpResult> {
    return (await EdjiAssistant?.udpRequest?.(request)) ?? { status: 'unavailable', sent: 0, datagrams: [] };
  },
  async cancel() {
    await EdjiAssistant?.cancelDeviceProbes?.();
  },
};
