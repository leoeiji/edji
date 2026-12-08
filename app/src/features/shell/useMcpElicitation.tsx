import { useEffect, useState } from 'react';
import { MCP_ELICIT, answerElicitation, currentElicitation, type ElicitRequest } from '@/core/mcp/elicitation';
import { onChanged } from '@/core/events';
import { Button, Sheet, Stack, Text } from '@/ui';

/**
 * Shows the confirmation an MCP server asks for mid-call (ADR 0039) and
 * answers it. Returns the sheet to put in the screen, or null. While mounted
 * it is what makes the Edji say "I can ask": with no screen, requests decline.
 */
export function useMcpElicitation(): React.ReactNode {
  const [current, setCurrent] = useState<ElicitRequest | null>(null);
  useEffect(() => {
    const sync = () => setCurrent(currentElicitation());
    sync();
    return onChanged(MCP_ELICIT, sync);
  }, []);
  if (!current) return null;
  return (
    <Sheet
      onClose={() => answerElicitation(current.id, 'cancel')}
      title={`${current.server} pede confirmação`}
      footer={
        <Stack gap="sm">
          {current.choice ? (
            current.choice.options.map((o) => (
              <Button key={o.value} role="secondary" label={o.label} onPress={() => answerElicitation(current.id, 'accept', o.value)} full />
            ))
          ) : (
            <Button label="Permitir" onPress={() => answerElicitation(current.id, 'accept')} full />
          )}
          <Button role="secondary" label="Recusar" onPress={() => answerElicitation(current.id, 'decline')} full />
        </Stack>
      }
    >
      <Text>{current.message}</Text>
      {current.choice && (
        <Text variant="caption" color="muted">
          {current.choice.title}
        </Text>
      )}
      {!current.choice && current.fields.length > 0 && (
        <Text variant="caption" color="muted">
          O formulário do servidor tem: {current.fields.join(', ')}. O Edji responde com os valores padrão.
        </Text>
      )}
      <Text variant="caption" color="muted">
        A resposta vai só para esse servidor. As opções "sempre" ficam guardadas pelo servidor, não pelo Edji.
      </Text>
    </Sheet>
  );
}
