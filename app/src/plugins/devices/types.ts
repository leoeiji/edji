/**
 * Device discovery and exploration (ADR 0042). Layers: a [DeviceBackend]
 * (native, no model) returns raw observations; `interpret.ts` turns stored
 * observations into capabilities; `store.ts` keeps the evidence; `tools.ts`
 * is what the agent calls. Nothing here writes to a device.
 */

export type Transport = 'ble' | 'classic';

/** A device as the radio or the system reports it. [address] never reaches the model. */
export type RawDevice = {
  address: string;
  name: string | null;
  /** `dual` when the system says both; `unknown` when it does not say. */
  link: 'classic' | 'le' | 'dual' | 'unknown';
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
};

export type ProbeStatus = 'ok' | 'timeout' | 'denied' | 'busy' | 'failed' | 'unavailable';

/** `fetchUuidsWithSdp`: service UUIDs only, never the SDP records. */
export type SdpResult = { status: ProbeStatus; uuids: string[] };

export type GattCharacteristic = { uuid: string; properties: string[]; descriptors: string[] };
export type GattService = { uuid: string; characteristics: GattCharacteristic[] };
/** One allowlisted read: [status] `auth` and `encryption` mean the link needs a bond. */
export type GattRead = { service: string; uuid: string; status: 'ok' | 'auth' | 'encryption' | 'not_permitted' | 'failed'; text?: string; percent?: number };
export type GattResult = {
  status: ProbeStatus;
  /** The raw Android GATT status of the failure, when there is one. */
  gattStatus?: number;
  services: GattService[];
  reads: GattRead[];
};

export type AudioEndpoint = { type: string; source: boolean; sink: boolean; sampleRates: number[]; channelCounts: number[]; encodings: string[] };
export type AudioResult = { status: ProbeStatus; endpoints: AudioEndpoint[]; profiles: string[] };

export type DiscoverOptions = { transports: Transport[]; seconds: number; include: Array<'bonded' | 'connected' | 'nearby'> };

/** What the native side offers. Every call has its own timeout and `cancel()` stops what is running. */
export interface DeviceBackend {
  discover(options: DiscoverOptions): Promise<{ status: ProbeStatus; devices: RawDevice[] }>;
  connected(): Promise<{ status: ProbeStatus; devices: RawDevice[] }>;
  probeSdp(address: string, timeoutMs: number): Promise<SdpResult>;
  /** Connects, lists services and reads only the allowlisted Device Information and Battery characteristics. */
  probeGatt(address: string, timeoutMs: number): Promise<GattResult>;
  probeAudio(address: string): Promise<AudioResult>;
  cancel(): Promise<void>;
}

export const PROBES = ['sdp', 'gatt', 'audio'] as const;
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
