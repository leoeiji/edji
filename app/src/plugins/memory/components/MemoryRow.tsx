import { ListItem } from '@/ui';
import { memoryDay, sourceLabel } from '../format';
import type { Memory } from '../types';

/** One memory in the list: the text, its day, and whether the person asked for it. */
export function MemoryRow({ memory, onPress }: { memory: Memory; onPress(): void }) {
  const extra = [memory.people.join(', '), memory.place ?? ''].filter(Boolean).join(' · ');
  const detail = [extra, `${memoryDay(memory)} · ${sourceLabel(memory)}`].filter(Boolean).join('\n');
  return <ListItem title={memory.text} detail={detail} onPress={onPress} />;
}
