/**
 * Device discovery and exploration (ADR 0042). Layers: a [DeviceBackend]
 * (native, no model) returns raw observations; `interpret.ts` turns stored
 * observations into capabilities; `store.ts` keeps the evidence; `tools.ts`
 * is what the agent calls. Nothing here writes to a device.
 */

/** `ble` and `classic` are Bluetooth; `mdns` and `ssdp` look at the local network (ADR 0043). */
export type Transport = 'ble' | 'classic' | 'mdns' | 'ssdp';

/** A device as the radio or the system reports it. [address] never reaches the model. */
export type RawDevice = {
  address: string;
  name: string | null;
  /** `dual` when the system says both; `unknown` when it does not say. */
  link: 'classic' | 'le' | 'dual' | 'unknown' | 'lan';
  bonded: boolean;
  connected: boolean;
  rssi?: number;
  /** Bluetooth class of device (Classic), when known. */
  deviceClass?: number;
  /** Company identifiers of the advertised manufacturer data. */
  manufacturerIds?: number[];
  /** Advertised service UUIDs (16-bit ones in short form, e.g. `180f`). */
  serviceUuids?: string[];
  /** Profiles the system reports as connected right now (`a2dp`, `headset`, `gatt`, `hearing_aid`, `le_audio`). */
  profiles?: string[];
  /** Only for `link: 'lan'`: what the network said. `address` is then `lan:<host>`. */
  lan?: LanInfo;
};

/** One mDNS service a LAN device announces. [txt] values are cleaned text from the device. */
export type LanService = { type: string; port: number; txt?: Record<string, string> };
export type LanDescription = { friendlyName?: string; manufacturer?: string; modelName?: string; modelNumber?: string; deviceType?: string; serviceTypes?: string[]; services?: { type: string; controlURL: string; port?: number }[] };
export type LanInfo = {
  /** The IP on the local network. Reaches the model only through `devices.address`, when the person asks. */
  host: string;
  services: LanService[];
  ssdp?: { st?: string[]; server?: string; location?: string; description?: LanDescription };
};

export type ProbeStatus = 'ok' | 'timeout' | 'denied' | 'busy' | 'failed' | 'unavailable';

/** `fetchUuidsWithSdp`: service UUIDs only, never the SDP records. */
export type SdpResult = { status: ProbeStatus; uuids: string[] };

export type GattCharacteristic = { uuid: string; properties: string[]; descriptors: string[] };
export type GattService = { uuid: string; characteristics: GattCharacteristic[] };
/** One allowlisted read: [status] `auth` and `encryption` mean the link needs a bond. */
export type GattRead = {
  service: string;
  uuid: string;
  /** Position among characteristics with the same UUID in the same service (a headset has several battery levels). */
  instance?: number;
  /** The characteristic's User Description (0x2901), when it has one. */
  label?: string;
  /** Its Presentation Format (0x2904), as numbers. */
  presentation?: { format: number; unit: number; namespace: number; description: number };
  status: 'ok' | 'auth' | 'encryption' | 'not_permitted' | 'failed'; text?: string; percent?: number };
export type GattResult = {
  status: ProbeStatus;
  /** The raw Android GATT status of the failure, when there is one. */
  gattStatus?: number;
  services: GattService[];
  reads: GattRead[];
};

export type AudioEndpoint = { type: string; source: boolean; sink: boolean; sampleRates: number[]; channelCounts: number[]; encodings: string[] };
export type AudioResult = { status: ProbeStatus; endpoints: AudioEndpoint[]; profiles: string[] };

/** Result of a write, subscription, RFCOMM exchange or HTTP call (ADR 0043): always bounded and logged. */
export type WriteResult = { status: ProbeStatus | 'rejected'; gattStatus?: number; bytes: number };
export type NotifyResult = { status: ProbeStatus | 'rejected'; gattStatus?: number; events: Array<{ afterMs: number; hex: string }> };
export type RfcommResult = { status: ProbeStatus | 'rejected'; sent: number; receivedHex: string; receivedBytes: number };
export type HttpRequest = { host: string; port: number; method: string; path: string; headers?: Record<string, string>; body?: string; timeoutMs: number; secure?: boolean; raw?: boolean };
export type HttpResult = { status: ProbeStatus | 'rejected'; httpStatus?: number; headers: Record<string, string>; title?: string; bodyPreview?: string; rawBody?: string; bytes: number };

export type WsRequest = {
  /** `once` (default): connect, send, read, close. `open` keeps the session; `send` and `close` use [sessionId]. */
  action?: 'once' | 'open' | 'send' | 'close';
  host: string; port: number; secure: boolean; path: string; headers?: Record<string, string>; sessionId?: string;
  send: string[]; readMessages: number; readMillis: number; timeoutMs: number;
};
export type WsResult = { status: ProbeStatus | 'rejected'; messages: string[]; sent: number; bytes: number; closeCode?: number; closed?: boolean; sessionId?: string };
export type TcpProbeResult = { status: ProbeStatus | 'rejected'; ports: Array<{ port: number; open: boolean; banner: string }> };
/** UDP: send [hex] to host:port (private host, broadcast or local multicast), and/or listen on [listenPort] for [listenMillis]. */
export type UdpRequest = { host?: string; port?: number; hex?: string; listenPort?: number; listenMillis?: number; group?: string };
export type UdpResult = { status: ProbeStatus | 'rejected'; sent: number; datagrams: Array<{ from: string; hex: string; text: string }> };

export type DiscoverOptions = { transports: Transport[]; seconds: number; include: Array<'bonded' | 'connected' | 'nearby'> };

/** What the native side offers. Every call has its own timeout and `cancel()` stops what is running. */
export interface DeviceBackend {
  discover(options: DiscoverOptions): Promise<{ status: ProbeStatus; devices: RawDevice[] }>;
  connected(): Promise<{ status: ProbeStatus; devices: RawDevice[] }>;
  probeSdp(address: string, timeoutMs: number): Promise<SdpResult>;
  /** Connects, lists services and reads only the allowlisted Device Information and Battery characteristics. */
  probeGatt(address: string, timeoutMs: number): Promise<GattResult>;
  probeAudio(address: string): Promise<AudioResult>;
  /** Control primitives (ADR 0043): the tool layer has checked approval, grant and observed properties before calling. */
  gattWrite(address: string, service: string, characteristic: string, hex: string, withResponse: boolean, timeoutMs: number): Promise<WriteResult>;
  gattSubscribe(address: string, service: string, characteristic: string, seconds: number, timeoutMs: number): Promise<NotifyResult>;
  rfcomm(address: string, uuid: string, sendHex: string | null, readBytes: number, readSeconds: number, timeoutMs: number): Promise<RfcommResult>;
  /** Plain HTTP/1.1 to a private address only; the native side refuses anything else. */
  http(request: HttpRequest): Promise<HttpResult>;
  /** WebSocket (ws or wss) to a private address only: handshake, send the texts, read messages for a while, close. */
  ws(request: WsRequest): Promise<WsResult>;
  /** TCP connect and a short banner for each port (up to 20) of a private host. */
  tcpProbe(host: string, ports: number[]): Promise<TcpProbeResult>;
  udp(request: UdpRequest): Promise<UdpResult>;
  cancel(): Promise<void>;
}

/** What `devices.probe_http` stores: one read-only GET per announced port. */
export type HttpProbe = { probes: Array<{ port: number; path: string; result: HttpResult }> };

export const PROBES = ['sdp', 'gatt', 'audio', 'http'] as const;
export type ProbeKind = (typeof PROBES)[number];

/**
 * How sure a capability is, in order of strength:
 * - `observed`: the system or the device told us (a listed service, a connected profile);
 * - `verified`: access was tried and worked (an allowed read answered);
 * - `inferred`: follows from something observed, but nothing proves it;
 * - `restricted`: access was tried and refused (needs a bond, encryption or a permission);
 * - `unknown`: seen, and no local table explains it.
 */
export type CapabilityState = 'observed' | 'verified' | 'inferred' | 'restricted' | 'unknown';

export type Evidence = { probe: ProbeKind | 'scan' | 'system'; detail: string; at: number };

export type Capability = {
  id: string;
  label: string;
  state: CapabilityState;
  confidence: 'low' | 'medium' | 'high';
  evidence: Evidence[];
};

export type UseCase = { text: string; basedOn: string[]; note: string };
