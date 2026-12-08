import type { SQLiteDatabase } from 'expo-sqlite';
import type { Observations } from './interpret';
import type { HttpProbe } from './types';
import type { ProbeKind, RawDevice } from './types';
import { clean } from './knowledge';

type Db = Pick<SQLiteDatabase, 'runAsync' | 'getFirstAsync' | 'getAllAsync'>;

/**
 * Schema of the `devices` plugin in `edji.db` (ADR 0042). Observations are
 * append-only evidence; capabilities are always derived from them
 * (`interpret.ts`), so a better rule improves old explorations too. The
 * address stays here: the model only ever gets [ref].
 */
export const DEVICES_MIGRATIONS = [
  {
    version: 1,
    sql: `
      CREATE TABLE devices_device (
        ref TEXT PRIMARY KEY,
        address TEXT NOT NULL UNIQUE,
        name TEXT,
        link TEXT NOT NULL,
        bonded INTEGER NOT NULL DEFAULT 0,
        first_seen INTEGER NOT NULL,
        last_seen INTEGER NOT NULL,
        last_explored_at INTEGER
      );
      CREATE TABLE devices_observation (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ref TEXT NOT NULL REFERENCES devices_device(ref) ON DELETE CASCADE,
        probe TEXT NOT NULL,
        at INTEGER NOT NULL,
        data TEXT NOT NULL
      );
      CREATE INDEX devices_observation_ref ON devices_observation(ref, probe, at);
      CREATE TABLE devices_exploration (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ref TEXT NOT NULL REFERENCES devices_device(ref) ON DELETE CASCADE,
        probe TEXT NOT NULL,
        status TEXT NOT NULL,
        at INTEGER NOT NULL
      );
    `,
  },
  {
    // ADR 0043: what the person allowed to run without asking each time, and a log of every control call.
    version: 2,
    sql: `
      CREATE TABLE devices_grant (
        ref TEXT NOT NULL,
        kind TEXT NOT NULL,
        target TEXT NOT NULL,
        mode TEXT NOT NULL,
        at INTEGER NOT NULL,
        PRIMARY KEY (ref, kind, target)
      );
      CREATE TABLE devices_control_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ref TEXT NOT NULL,
        kind TEXT NOT NULL,
        target TEXT NOT NULL,
        payload TEXT,
        status TEXT NOT NULL,
        source TEXT,
        at INTEGER NOT NULL
      );
      CREATE INDEX devices_control_log_ref ON devices_control_log(ref, at);
    `,
  },
];

export type StoredDevice = {
  ref: string;
  address: string;
  name: string | null;
  link: RawDevice['link'];
  bonded: boolean;
  firstSeen: number;
  lastSeen: number;
  lastExploredAt: number | null;
};

type Row = { ref: string; address: string; name: string | null; link: RawDevice['link']; bonded: number; first_seen: number; last_seen: number; last_explored_at: number | null };
const fromRow = (r: Row): StoredDevice => ({ ref: r.ref, address: r.address, name: r.name, link: r.link, bonded: !!r.bonded, firstSeen: r.first_seen, lastSeen: r.last_seen, lastExploredAt: r.last_explored_at });

/** The ref the model sees: opaque, random, with no relation to the address. */
export function newRef(): string {
  let s = '';
  for (let i = 0; i < 6; i++) s += 'abcdefghjkmnpqrstuvwxyz23456789'[Math.floor(Math.random() * 31)];
  return `dev_${s}`;
}

/** Devices seen in a scan stay in memory; a device is written to disk once the person's own (bonded/connected) or once explored. */
export class DeviceBook {
  private nearby = new Map<string, { raw: RawDevice; ref: string; at: number }>();
  constructor(
    private db: Db,
    private now: () => number = Date.now,
    private makeRef: () => string = newRef,
    private ttlMs = 15 * 60 * 1000,
  ) {}

  private prune() {
    const t = this.now();
    for (const [k, v] of this.nearby) if (t - v.at > this.ttlMs) this.nearby.delete(k);
  }

  async byAddress(address: string): Promise<StoredDevice | null> {
    const r = await this.db.getFirstAsync<Row>('SELECT * FROM devices_device WHERE address = ?', address);
    return r ? fromRow(r) : null;
  }

  async byRef(ref: string): Promise<StoredDevice | null> {
    const r = await this.db.getFirstAsync<Row>('SELECT * FROM devices_device WHERE ref = ?', ref);
    if (r) return fromRow(r);
    this.prune();
    for (const v of this.nearby.values())
      if (v.ref === ref) return { ref, address: v.raw.address, name: v.raw.name, link: v.raw.link, bonded: v.raw.bonded, firstSeen: v.at, lastSeen: v.at, lastExploredAt: null };
    return null;
  }

  /** The latest raw sighting of a nearby device still in memory. */
  sighting(ref: string): RawDevice | null {
    this.prune();
    for (const v of this.nearby.values()) if (v.ref === ref) return v.raw;
    return null;
  }

  /** Records a sighting and returns the ref; [persist] writes it to disk. */
  async see(input: RawDevice, persist: boolean): Promise<string> {
    const raw = { ...input, name: input.name ? clean(input.name) || null : null };
    const t = this.now();
    const stored = await this.byAddress(raw.address);
    if (stored) {
      await this.db.runAsync('UPDATE devices_device SET name = COALESCE(?, name), link = ?, bonded = ?, last_seen = ? WHERE ref = ?', raw.name, raw.link, raw.bonded ? 1 : 0, t, stored.ref);
      if (persist || raw.lan) await this.mergeScan(stored.ref, raw);
      return stored.ref;
    }
    this.prune();
    const mem = this.nearby.get(raw.address);
    const ref = mem?.ref ?? this.makeRef();
    this.nearby.set(raw.address, { raw, ref, at: t });
    if (persist) await this.persist(ref, raw);
    return ref;
  }

  /** Moves a device from memory to disk; the first scan is kept as evidence. */
  async persist(ref: string, raw?: RawDevice): Promise<StoredDevice> {
    const row = await this.db.getFirstAsync<Row>('SELECT * FROM devices_device WHERE ref = ?', ref);
    if (row) return fromRow(row);
    const src = raw ?? [...this.nearby.values()].find((v) => v.ref === ref)?.raw;
    if (!src) throw new Error('unknown ref');
    const t = this.now();
    await this.db.runAsync('INSERT INTO devices_device (ref, address, name, link, bonded, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?)', ref, src.address, src.name, src.link, src.bonded ? 1 : 0, t, t);
    await this.observe(ref, 'scan', src);
    return (await this.byRef(ref))!;
  }

  /** Keeps one merged picture of what scans and the system said; writes only when it changed (RSSI alone is not news). */
  private async mergeScan(ref: string, raw: RawDevice): Promise<void> {
    const prev = (await this.observations(ref)).scan?.device;
    const union = <T>(a?: T[], b?: T[]) => [...new Set([...(a ?? []), ...(b ?? [])])];
    const { rssi: _rssi, ...rest } = raw;
    const merged: RawDevice = {
      ...rest,
      name: raw.name ?? prev?.name ?? null,
      connected: raw.connected,
      manufacturerIds: union(prev?.manufacturerIds, raw.manufacturerIds),
      serviceUuids: union(prev?.serviceUuids, raw.serviceUuids),
      profiles: raw.connected ? union(prev?.profiles, raw.profiles) : (prev?.profiles ?? []).filter((p) => (raw.profiles ?? []).includes(p)),
      deviceClass: raw.deviceClass ?? prev?.deviceClass,
      ...(raw.lan ? { lan: raw.lan } : {}),
    };
    if (prev && JSON.stringify({ ...prev, rssi: undefined }) === JSON.stringify(merged)) return;
    await this.observe(ref, 'scan', merged);
  }

  async observe(ref: string, probe: ProbeKind | 'scan', data: unknown): Promise<void> {
    await this.db.runAsync('INSERT INTO devices_observation (ref, probe, at, data) VALUES (?, ?, ?, ?)', ref, probe, this.now(), JSON.stringify(data));
  }

  async explored(ref: string, probe: ProbeKind, status: string): Promise<void> {
    const t = this.now();
    await this.db.runAsync('INSERT INTO devices_exploration (ref, probe, status, at) VALUES (?, ?, ?, ?)', ref, probe, status, t);
    if (status === 'ok') await this.db.runAsync('UPDATE devices_device SET last_explored_at = ? WHERE ref = ?', t, ref);
  }

  async observations(ref: string): Promise<Observations> {
    const rows = await this.db.getAllAsync<{ probe: string; at: number; data: string }>(
      `SELECT probe, at, data FROM devices_observation WHERE id IN (SELECT MAX(id) FROM devices_observation WHERE ref = ? GROUP BY probe)`,
      ref,
    );
    const out: Observations = {};
    for (const r of rows) {
      const data = JSON.parse(r.data);
      if (r.probe === 'scan') out.scan = { at: r.at, device: data };
      else if (r.probe === 'sdp') out.sdp = { at: r.at, result: data };
      else if (r.probe === 'gatt') out.gatt = { at: r.at, result: data };
      else if (r.probe === 'audio') out.audio = { at: r.at, result: data };
      else if (r.probe === 'http') out.http = { at: r.at, result: data as HttpProbe };
    }
    return out;
  }

  async history(ref: string, limit = 20): Promise<Array<{ probe: string; status: string; at: number }>> {
    return this.db.getAllAsync('SELECT probe, status, at FROM devices_exploration WHERE ref = ? ORDER BY id DESC LIMIT ?', ref, limit);
  }

  async lastProbe(ref: string, probe: ProbeKind): Promise<{ at: number; status: string } | null> {
    return (await this.db.getFirstAsync('SELECT at, status FROM devices_exploration WHERE ref = ? AND probe = ? AND status = ? ORDER BY id DESC LIMIT 1', ref, probe, 'ok')) ?? null;
  }

  async known(): Promise<StoredDevice[]> {
    return (await this.db.getAllAsync<Row>('SELECT * FROM devices_device ORDER BY last_seen DESC')).map(fromRow);
  }

  // ---- control: grants and log (ADR 0043)

  async grantMode(ref: string, kind: string, target: string): Promise<'allow' | 'ask' | null> {
    const r = await this.db.getFirstAsync<{ mode: 'allow' | 'ask' }>('SELECT mode FROM devices_grant WHERE ref = ? AND kind = ? AND target = ?', ref, kind, target);
    return r?.mode ?? null;
  }

  async grant(ref: string, kind: string, target: string, mode: 'allow' | 'ask'): Promise<void> {
    await this.db.runAsync(
      `INSERT INTO devices_grant (ref, kind, target, mode, at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(ref, kind, target) DO UPDATE SET mode = excluded.mode, at = excluded.at`,
      ref, kind, target, mode, this.now(),
    );
  }

  async revoke(ref: string, kind?: string, target?: string): Promise<number> {
    const rows = await this.grants(ref);
    const hit = rows.filter((g) => (!kind || g.kind === kind) && (!target || g.target === target));
    for (const g of hit) await this.db.runAsync('DELETE FROM devices_grant WHERE ref = ? AND kind = ? AND target = ?', ref, g.kind, g.target);
    return hit.length;
  }

  async grants(ref: string): Promise<Array<{ kind: string; target: string; mode: string; at: number }>> {
    return this.db.getAllAsync('SELECT kind, target, mode, at FROM devices_grant WHERE ref = ? ORDER BY at DESC', ref);
  }

  async logControl(ref: string, kind: string, target: string, payload: string | null, status: string, source: string | null): Promise<void> {
    await this.db.runAsync('INSERT INTO devices_control_log (ref, kind, target, payload, status, source, at) VALUES (?, ?, ?, ?, ?, ?, ?)', ref, kind, target, payload, status, source, this.now());
  }

  async controlLog(ref: string | null, limit = 20): Promise<Array<{ ref: string; kind: string; target: string; payload: string | null; status: string; source: string | null; at: number }>> {
    return ref
      ? this.db.getAllAsync('SELECT ref, kind, target, payload, status, source, at FROM devices_control_log WHERE ref = ? ORDER BY id DESC LIMIT ?', ref, limit)
      : this.db.getAllAsync('SELECT ref, kind, target, payload, status, source, at FROM devices_control_log ORDER BY id DESC LIMIT ?', limit);
  }

  async lastControlAt(ref: string): Promise<number | null> {
    return (await this.db.getFirstAsync<{ at: number }>('SELECT at FROM devices_control_log WHERE ref = ? ORDER BY id DESC LIMIT 1', ref))?.at ?? null;
  }

  async forget(ref: string): Promise<boolean> {
    await this.db.runAsync('PRAGMA foreign_keys = ON');
    const had = await this.db.getFirstAsync('SELECT 1 AS x FROM devices_device WHERE ref = ?', ref);
    await this.db.runAsync('DELETE FROM devices_observation WHERE ref = ?', ref);
    await this.db.runAsync('DELETE FROM devices_exploration WHERE ref = ?', ref);
    await this.db.runAsync('DELETE FROM devices_grant WHERE ref = ?', ref);
    await this.db.runAsync('DELETE FROM devices_control_log WHERE ref = ?', ref);
    await this.db.runAsync('DELETE FROM devices_device WHERE ref = ?', ref);
    for (const [k, v] of this.nearby) if (v.ref === ref) this.nearby.delete(k);
    return !!had;
  }
}

const books = new WeakMap<object, DeviceBook>();

/** One book per database, so the in-memory sightings of a scan are still there when the next tool runs. */
export function bookFor(db: Db & object, now: () => number = Date.now): DeviceBook {
  let b = books.get(db);
  if (!b) books.set(db, (b = new DeviceBook(db, now)));
  return b;
}
