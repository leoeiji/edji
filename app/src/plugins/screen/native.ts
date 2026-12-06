import { EdjiAssistant } from '../../../modules/edji-assistant';
import type { ScreenSource } from './types';

/** The voice session's screen; nothing where the native module is missing (tests, iOS). */
export const NATIVE_SCREEN: ScreenSource = {
  snapshot: (voiceSessionId) => EdjiAssistant?.screenSnapshot?.(voiceSessionId) ?? null,
};
