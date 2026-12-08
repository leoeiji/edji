import { EdjiAssistant } from '../../../modules/edji-assistant';
import type { DeviceBackend } from './types';

/** The native radio side; every call answers `unavailable` where the module is missing (tests, iOS). */
export const NATIVE_BACKEND: DeviceBackend = {
  async discover(o) {
    return (await EdjiAssistant?.discoverDevices?.(o)) ?? { status: 'unavailable', devices: [] };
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
  async cancel() {
    await EdjiAssistant?.cancelDeviceProbes?.();
  },
};
