import { useCallback, useEffect, useState } from 'react';
import { EdjiAssistant, type ReplySpeech } from '../../../modules/edji-assistant';

export type PairedDevice = { address: string; name: string };

const OFF: ReplySpeech = { enabled: false, speaker: false, devices: [] };

/**
 * Spoken replies of the quick access (voice session): on or off, which paired
 * Bluetooth devices may hear them (none chosen = any), and whether the phone's
 * speaker may too. Saved on the native side at once, which reads the output
 * route when the reply arrives.
 */
export function useReplySpeech() {
  const [config, setConfig] = useState<ReplySpeech>(() => EdjiAssistant?.getReplySpeech() ?? OFF);
  const [paired, setPaired] = useState<PairedDevice[]>([]);

  useEffect(() => {
    EdjiAssistant?.listBluetoothDevices()
      .then(setPaired)
      .catch(() => setPaired([]));
  }, []);

  const save = useCallback((change: Partial<ReplySpeech>) => {
    setConfig((c) => {
      const next = { ...c, ...change };
      EdjiAssistant?.setReplySpeech(next.enabled, next.speaker, next.devices);
      return next;
    });
  }, []);

  const toggleDevice = useCallback(
    (address: string) => save({ devices: toggled(config.devices, address) }),
    [config.devices, save],
  );

  return { config, paired, save, toggleDevice };
}

/** [list] with [item] added, or removed when already there. */
export function toggled(list: string[], item: string): string[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

/** What the "Resposta falada" row shows. */
export function replyLabel(config: ReplySpeech, paired: PairedDevice[]): string {
  if (!config.enabled) return 'Desligada';
  const names = config.devices.map((a) => paired.find((d) => d.address === a)?.name ?? a);
  const where = names.length ? names.join(', ') : 'qualquer Bluetooth';
  return config.speaker ? `${where} e alto-falante` : where;
}

export type ReplySpeechState = ReturnType<typeof useReplySpeech>;
