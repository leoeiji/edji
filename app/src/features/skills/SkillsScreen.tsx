import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { getDb } from '@/core/db';
import { createUserSkill, deleteUserSkill, updateUserSkill } from '@/core/skills/store';
import type { Skill } from '@/core/skills/types';
import { useSkills } from '@/hooks/useSkills';
import { space } from '@/theme';
import { Actions, BackLink, Button, Chip, Row, Screen, Section, Text, TextField } from '@/ui';
import { SkillCard } from './components/SkillCard';
import { SkillDetail } from './components/SkillDetail';
import { SkillForm, type SkillDraft } from './components/SkillForm';

type Props = {
  /** The skill open in the detail, or null for the list. Kept by the shell so "Abrir skill" can link here. */
  selectedId: string | null;
  onSelect(id: string | null): void;
};

type Filter = 'all' | 'system' | 'plugin' | 'user';
type Mode = { kind: 'view' } | { kind: 'form'; editing: string | null; draft: SkillDraft };

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'Todas' },
  { key: 'system', label: 'Sistema' },
  { key: 'plugin', label: 'Plugins' },
  { key: 'user', label: 'Minhas' },
];

const SECTIONS: { kind: Exclude<Filter, 'all'>; title: string; note: string }[] = [
  { kind: 'system', title: 'Sistema', note: 'vêm com o Edji' },
  { kind: 'plugin', title: 'Plugins', note: 'só leitura' },
  { kind: 'user', title: 'Minhas', note: 'você e o agente editam' },
];

const EMPTY_DRAFT: SkillDraft = { name: '', when: '', instructions: '', enabled: true };

/** Every skill the agent can use, by origin; open one to read it, or create and edit the user's own (ADR 0010). */
export function SkillsScreen({ selectedId, onSelect }: Props) {
  const { skills } = useSkills();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<Mode>({ kind: 'view' });

  const selected = skills?.find((s) => s.id === selectedId) ?? null;
  const counts = useMemo(() => {
    const n: Record<Filter, number> = { all: 0, system: 0, plugin: 0, user: 0 };
    for (const s of skills ?? []) {
      n.all++;
      n[s.origin.kind]++;
    }
    return n;
  }, [skills]);

  const visible = (skills ?? []).filter((s) => {
    if (filter !== 'all' && s.origin.kind !== filter) return false;
    const q = query.trim().toLowerCase();
    return !q || `${s.name} ${s.when}`.toLowerCase().includes(q);
  });

  const save = async (draft: SkillDraft): Promise<string | null> => {
    const db = await getDb();
    const editing = mode.kind === 'form' ? mode.editing : null;
    const r = editing ? await updateUserSkill(db, editing, draft) : await createUserSkill(db, draft, 'user');
    if (!r.ok) return r.reason;
    if (!editing && !draft.enabled) await updateUserSkill(db, r.skill.id, { enabled: false });
    setMode({ kind: 'view' });
    onSelect(r.skill.id);
    return null;
  };

  if (!skills) return null;

  if (mode.kind === 'form') {
    return (
      <Screen>
        <SkillForm
          key={mode.editing ?? 'new'}
          title={mode.editing ? 'Editar skill' : 'Nova skill'}
          initial={mode.draft}
          onCancel={() => setMode({ kind: 'view' })}
          onSave={save}
        />
      </Screen>
    );
  }

  if (selectedId) {
    return (
      <Screen>
        <BackLink label="Todas as skills" onPress={() => onSelect(null)} />
        {selected ? (
          <OpenSkill key={selected.id} skill={selected} onGone={() => onSelect(null)} onEdit={setMode} />
        ) : (
          // Deleted, or an old link.
          <Text>Essa skill não existe mais.</Text>
        )}
      </Screen>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <TextField value={query} onChangeText={setQuery} placeholder="Buscar skill" accessibilityLabel="Buscar skill" />
        <Row wrap>
          {FILTERS.map((f) => (
            <Chip key={f.key} label={`${f.label} ${counts[f.key]}`} selected={f.key === filter} onPress={() => setFilter(f.key)} />
          ))}
        </Row>
        {visible.length === 0 && <Text color="muted">Nenhuma skill encontrada.</Text>}
        {SECTIONS.map((sec) => {
          const items = visible.filter((s) => s.origin.kind === sec.kind);
          if (items.length === 0) return null;
          return (
            <Section key={sec.kind} title={sec.title} note={sec.note} card={false}>
              {items.map((s) => (
                <SkillCard key={s.id} skill={s} onPress={() => onSelect(s.id)} />
              ))}
            </Section>
          );
        })}
      </Screen>
      <Actions style={{ paddingHorizontal: space.xl, paddingVertical: space.md }}>
        <Button label="Nova skill" onPress={() => setMode({ kind: 'form', editing: null, draft: EMPTY_DRAFT })} />
      </Actions>
    </View>
  );
}

type OpenProps = { skill: Skill; onGone(): void; onEdit(m: Mode): void };

/** The open skill, wired to the store. */
function OpenSkill({ skill, onGone, onEdit }: OpenProps) {
  const { name, when, instructions, enabled } = skill;
  return (
    <SkillDetail
      skill={skill}
      onToggle={async (on) => {
        await updateUserSkill(await getDb(), skill.id, { enabled: on });
      }}
      onEdit={() => onEdit({ kind: 'form', editing: skill.id, draft: { name, when, instructions, enabled } })}
      onDelete={async () => {
        await deleteUserSkill(await getDb(), skill.id);
        onGone();
      }}
      onCopy={() => onEdit({ kind: 'form', editing: null, draft: { name: `${name} (cópia)`, when, instructions, enabled: true } })}
    />
  );
}
