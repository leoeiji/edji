import { Button, Card, Icon, Row, Text } from '@/ui';
import type { Post } from '../types';

type Props = { feedback: Post['feedback']; onChange(f: Post['feedback']): void };

/**
 * "Esse post foi útil?" at the end of an open post (Figma 05, seção 5l), once
 * it can be judged. The answer goes to the Feed's firings (`tasteText`).
 */
export function Verdict({ feedback, onChange }: Props) {
  if (feedback !== 0) {
    return (
      <Card>
        <Row gap="sm">
          <Icon name="check" size={18} />
          <Text variant="caption" grow>
            {feedback === 1 ? 'Anotado: o Edji vai trazer mais posts assim.' : 'Anotado: o Edji vai trazer menos posts assim.'}
          </Text>
          <Button label="Desfazer" role="text" size="sm" onPress={() => onChange(0)} />
        </Row>
      </Card>
    );
  }
  return (
    <Card gap="sm">
      <Text variant="label">Esse post foi útil?</Text>
      <Text variant="caption" color="muted">
        O Edji usa a resposta para escolher os próximos posts.
      </Text>
      <Row gap="sm" wrap>
        <Button label="Foi útil" role="secondary" size="sm" onCard onPress={() => onChange(1)} />
        <Button label="Não muito" role="secondary" size="sm" onCard onPress={() => onChange(-1)} />
      </Row>
    </Card>
  );
}
