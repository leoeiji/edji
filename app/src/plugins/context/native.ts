import { EdjiAssistant } from '../../../modules/edji-assistant';
import type { SignalSource } from './types';

/** The signal log on the device; empty where the native module is missing (tests, iOS). */
export const NATIVE_SIGNALS: SignalSource = {
  async currentContext() {
    return (await EdjiAssistant?.currentContext?.()) ?? null;
  },
  async recentSignals(since, limit, kinds) {
    return (await EdjiAssistant?.recentSignals?.(since, limit, kinds)) ?? [];
  },
};
