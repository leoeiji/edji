import { useEffect, useRef, useState } from 'react';
import { loadModelSettings, saveApiKey, saveLightModel, saveModel } from '@/agent/settings';
import { Mark, Row, Section, Text, TextField, ValueRow } from '@/ui';

type Field = 'key' | 'model' | 'light';

const FIELDS: Field[] = ['key', 'model', 'light'];

const SAVE: Record<Field, (value: string) => Promise<void>> = { key: saveApiKey, model: saveModel, light: saveLightModel };

function savedMessage(field: Field, value: string): string {
  if (field === 'key') return value.trim() ? 'Chave salva.' : 'Chave apagada.';
  if (field === 'model') return 'Modelo salvo.';
  return value.trim() ? 'Modelo leve salvo.' : 'Modelo leve apagado.';
}

/**
 * OpenRouter key, conversation model and light model. Filling in the key is
 * the opt-in to the network: without it, nothing leaves the phone. Each field
 * saves shortly after typing stops, when it loses focus, and when the screen
 * goes away.
 */
export function ModelSettings() {
  const [values, setValues] = useState<Record<Field, string>>({ key: '', model: '', light: '' });
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    loadModelSettings().then((s) => setValues({ key: s.apiKey ?? '', model: s.model ?? '', light: s.lightModel ?? '' }));
  }, []);

  // Unsaved edits per field; flushed on a timer, on blur and on unmount.
  const pending = useRef<Partial<Record<Field, string>>>({});
  const timers = useRef<Partial<Record<Field, ReturnType<typeof setTimeout>>>>({});

  const flush = async (field: Field) => {
    clearTimeout(timers.current[field]);
    const value = pending.current[field];
    if (value === undefined) return;
    delete pending.current[field];
    await SAVE[field](value);
    setSaved(savedMessage(field, value));
  };

  const edit = (field: Field, value: string) => {
    setValues((v) => ({ ...v, [field]: value }));
    setSaved(null);
    pending.current[field] = value;
    clearTimeout(timers.current[field]);
    timers.current[field] = setTimeout(() => flush(field), 600);
  };

  useEffect(
    () => () => {
      // Leaving the screen (e.g. through the side panel) must not lose a pasted key.
      for (const field of FIELDS) {
        clearTimeout(timers.current[field]);
        const value = pending.current[field];
        if (value !== undefined) SAVE[field](value);
      }
    },
    [],
  );

  const field = (f: Field) => ({
    value: values[f],
    onChangeText: (v: string) => edit(f, v),
    onEndEditing: () => flush(f),
    autoCapitalize: 'none' as const,
    autoCorrect: false,
    onCard: true,
  });

  return (
    <Section title="Modelo">
      <ValueRow label="Provedor" value="OpenRouter" />
      <TextField {...field('key')} label="Chave de API" secret placeholder="sk-or-..." />
      <TextField {...field('model')} label="Modelo" placeholder="autor/modelo" hint="Use o ID do modelo como aparece no OpenRouter." />
      <TextField
        {...field('light')}
        label="Modelo leve"
        placeholder="autor/modelo-pequeno"
        hint="Para tarefas rápidas fora da conversa. Hoje: dar título às conversas. Vazio, o título são as primeiras palavras do pedido."
      />
      {saved && (
        <Row accessibilityLiveRegion="polite">
          <Mark state="done" />
          <Text variant="label">{saved}</Text>
        </Row>
      )}
      <Text variant="caption" color="muted">
        O que você fala é transcrito no aparelho. Só o texto vai para o OpenRouter, e só depois que você coloca a chave. O modelo leve recebe
        só o primeiro pedido e a primeira resposta de cada conversa. A chave fica guardada neste celular.
      </Text>
    </Section>
  );
}
