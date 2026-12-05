/** What the native signal log records (ADR 0018). Never the text of a notification: only which app posted it. */
export type SignalKind =
  | 'bluetooth.connected'
  | 'bluetooth.disconnected'
  | 'wifi.connected'
  | 'wifi.disconnected'
  | 'place.enter'
  | 'place.exit'
  | 'notification.posted'
  | 'app.opened';

export const SIGNAL_KINDS: SignalKind[] = [
  'bluetooth.connected',
  'bluetooth.disconnected',
  'wifi.connected',
  'wifi.disconnected',
  'place.enter',
  'place.exit',
  'notification.posted',
  'app.opened',
];

/** One logged signal. [subject] identifies it (address, SSID, place id, package); [label] names it for people. */
export type DeviceSignal = { id: number; at: number; kind: SignalKind; subject: string; label: string };

/** Something that began at [since] and, as far as the log knows, still holds. */
export type Ongoing = { subject: string; label: string; since: number };

/** Now, as the native side sees it: Wi-Fi and battery read live, the rest rebuilt from the log. */
export type DeviceContext = {
  wifi: string | null;
  bluetooth: Ongoing[];
  place: Ongoing | null;
  lastApp: Ongoing | null;
  battery: { level: number; charging: boolean } | null;
};

/** The native calls the plugin uses, injectable in tests. */
export type SignalSource = {
  currentContext(): Promise<DeviceContext | null>;
  recentSignals(since: number, limit: number, kinds: SignalKind[]): Promise<DeviceSignal[]>;
};
