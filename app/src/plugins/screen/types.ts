import type { ScreenSnapshot } from '../../../modules/edji-assistant';

export type { ScreenSnapshot };

/** Where the screen comes from: the voice session on the device; a fake in tests. */
export type ScreenSource = {
  snapshot(voiceSessionId: string): ScreenSnapshot | null;
};
