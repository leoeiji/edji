import { Button, Row } from '@/ui';
import type { Post } from '../types';

type Props = {
  post: Pick<Post, 'saved'>;
  onSave(): void;
  onAsk(): void;
};

/**
 * The bar pinned below an open post (Figma 05, seção 5l): save it and ask the
 * Edji about it, both with a name. The vote is at the end of the post (`Verdict`).
 */
export function PostBar({ post, onSave, onAsk }: Props) {
  return (
    <Row justify="space-between">
      <Button
        icon={post.saved ? 'bookmarked' : 'bookmark'}
        label={post.saved ? 'Salvo' : 'Salvar'}
        accessibilityLabel={post.saved ? 'Salvo. Tocar tira dos salvos' : 'Salvar'}
        role="secondary"
        size="sm"
        onPress={onSave}
      />
      <Button label="Perguntar" role="primary" size="sm" onPress={onAsk} />
    </Row>
  );
}
