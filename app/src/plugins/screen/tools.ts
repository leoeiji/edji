import type { Tool } from '@/core/plugin';
import { NATIVE_SCREEN } from './native';
import { readText } from './screen';
import type { ScreenSource } from './types';

/** `screen.read`: the text of the screen under the voice session, read on the device (ADR 0025). */
export function screenTools(source: ScreenSource = NATIVE_SCREEN): Tool<any>[] {
  const read: Tool<Record<string, never>> = {
    name: 'screen.read',
    label: 'Ler a tela',
    description:
      'Lê o texto da tela que estava aberta quando a pessoa segurou o botão (app, endereço da página e o texto visível). ' +
      'Só existe na voz. Use quando o pedido falar do que está na tela: "resume isso", "salva esse endereço", "quanto custa isso em reais".',
    parameters: { type: 'object', properties: {} },
    readOnly: true,
    // Screens show other people's messages and data: the turn never becomes a memory.
    keepOutOfMemory: true,
    async run(_params, _ctx, call) {
      const id = call?.origin.source === 'voice' ? call.origin.voiceSessionId : null;
      if (!id) return { ok: false, reply: 'A tela só pode ser lida numa sessão de voz, segurando o botão em cima do que você quer.' };
      const snap = source.snapshot(id);
      return { ok: snap !== null, reply: readText(snap) };
    },
  };
  return [read];
}
