import { useEffect } from 'react';
import { EdjiAssistant, type SharedContent } from '../../../modules/edji-assistant';

/**
 * Calls [onShare] with what another app shared with the Edji (ADR 0025): the
 * share that opened the app, and each one that arrives while it is open. The
 * native side hands each share over once, so a re-render never repeats it.
 */
export function useShare(onShare: (shared: SharedContent) => void) {
  useEffect(() => {
    const assistant = EdjiAssistant;
    if (!assistant?.takeShared) return;
    let alive = true;
    const take = () => {
      assistant
        .takeShared()
        .then((shared) => {
          if (alive && shared && (shared.text || shared.subject || shared.items.length)) onShare(shared);
        })
        .catch(() => {});
    };
    take();
    const sub = assistant.addListener('onShare', take);
    return () => {
      alive = false;
      sub.remove();
    };
  }, [onShare]);
}
