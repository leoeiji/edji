import { Button, IconButton, Row } from '@/ui';
import { listenMinutes, speechChunks } from '../format';
import type { Post } from '../types';

type Props = {
  text: string;
  post: Pick<Post, 'saved' | 'feedback'>;
  onListen(chunks: string[]): void;
  onSave(): void;
  onFeedback(f: -1 | 1): void;
  onAsk(): void;
};

/** The bar pinned below an open post: listen, save, useful or not, and ask the Edji about it. */
export function PostBar({ text, post, onListen, onSave, onFeedback, onAsk }: Props) {
  return (
    <Row gap="sm">
      <Button label={`Ouvir · ${listenMinutes(text)} min`} role="secondary" size="sm" onPress={() => onListen(speechChunks(text))} />
      <IconButton icon="book" label={post.saved ? 'Tirar dos salvos' : 'Salvar'} role={post.saved ? 'primary' : 'secondary'} onPress={onSave} size={40} />
      <IconButton icon="up" label="Útil" role={post.feedback === 1 ? 'primary' : 'secondary'} onPress={() => onFeedback(1)} size={40} />
      <IconButton icon="down" label="Não útil" role={post.feedback === -1 ? 'primary' : 'secondary'} onPress={() => onFeedback(-1)} size={40} />
      <Row grow justify="flex-end">
        <Button label="Perguntar" role="primary" size="sm" onPress={onAsk} />
      </Row>
    </Row>
  );
}
