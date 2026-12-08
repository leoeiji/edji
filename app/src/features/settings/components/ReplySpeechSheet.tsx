import { ListItem, Mark, Sheet, SwitchItem, Text } from '@/ui';
import type { ReplySpeechState } from '../useReplySpeech';

type Props = { reply: ReplySpeechState; onClose(): void };

/**
 * Whether the quick access reads its answer aloud, and where: only through
 * the Bluetooth devices ticked here (none ticked = any Bluetooth), and the
 * phone's speaker only if allowed. Uses the voice chosen in "Fala"; a cloud
 * voice falls back to the phone's, offline.
 */
export function ReplySpeechSheet({ reply, onClose }: Props) {
  const { config, paired, save, toggleDevice } = reply;
  return (
    <Sheet title="Resposta falada" onClose={onClose}>
      <Text variant="caption" color="muted">
        O acesso rápido lê a resposta em voz alta, com a voz de “Fala”. Sem fone, carro ou viva-voz permitido, ele só mostra o texto.
      </Text>
      <SwitchItem title="Ler a resposta" value={config.enabled} onChange={(enabled) => save({ enabled })} />
      {config.enabled && (
        <>
          <Text variant="label">Bluetooth</Text>
          <Text variant="caption" color="muted">
            Marque onde pode falar. Nenhum marcado vale para qualquer Bluetooth.
          </Text>
          {paired.length === 0 && (
            <Text variant="caption" color="muted">
              Nenhum aparelho pareado encontrado. Confira a permissão “Dispositivos por perto”.
            </Text>
          )}
          {paired.map((d) => (
            <ListItem
              key={d.address}
              title={d.name}
              leading={config.devices.includes(d.address) ? <Mark state="done" /> : undefined}
              onPress={() => toggleDevice(d.address)}
            />
          ))}
          <SwitchItem
            title="No alto-falante (viva-voz)"
            detail="Fala pelo celular quando nada está conectado. Não fala no silencioso."
            value={config.speaker}
            onChange={(speaker) => save({ speaker })}
          />
        </>
      )}
    </Sheet>
  );
}
