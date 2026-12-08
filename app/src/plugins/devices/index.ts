import type { Plugin } from '@/core/plugin';
import { NATIVE_BACKEND } from './native';
import { DEVICES_SKILLS } from './skills';
import { DEVICES_MIGRATIONS } from './store';
import { devicesTools } from './tools';

/**
 * Dispositivos (ADR 0042): the agent discovers and explores Bluetooth devices
 * (bonded, connected, nearby BLE; SDP UUIDs, GATT structure, audio endpoints)
 * and gets a report of what was observed, verified, inferred or refused.
 * Discovery only: no writes, no commands. Everything runs on demand, on the
 * device; nothing scans in the background. Off by default.
 */
export const devicesPlugin: Plugin = {
  id: 'devices',
  name: 'Dispositivos',
  version: '1',
  enabledByDefault: false,
  tools: devicesTools(),
  skills: DEVICES_SKILLS,
  migrations: DEVICES_MIGRATIONS,
  onEnabledChange: (enabled) => {
    if (!enabled) void NATIVE_BACKEND.cancel();
  },
};
