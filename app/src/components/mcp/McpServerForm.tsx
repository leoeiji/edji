import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { settingsStyles as styles } from '@/components/settings/styles';
import { useTheme } from '@/theme';

export type ServerDraft = { name: string; url: string; token: string };

type Props = {
  initial: ServerDraft;
  /** Shown under the token field: where to get one (the GitHub preset says which permissions). */
  tokenHint?: string;
  /** Editing keeps the saved token when the field is left empty. */
  editing: boolean;
  /** Returns a short reason it could not save, or null. */
  onSave(draft: ServerDraft): Promise<string | null>;
  onCancel(): void;
};

/** Name, https URL and token of an MCP server (ADR 0013). The token goes to the secure store, never to `edji.db`. */
export function McpServerForm({ initial, tokenHint, editing, onSave, onCancel }: Props) {
  const t = useTheme();
  const [draft, setDraft] = useState(initial);
  const [showToken, setShowToken] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const input = [styles.input, { color: t.text, backgroundColor: t.bg, borderColor: t.line }];
  const set = (field: keyof ServerDraft) => (value: string) => setDraft((d) => ({ ...d, [field]: value }));

  const save = async () => {
    setSaving(true);
    setError(await onSave(draft));
    setSaving(false);
  };

  return (
    <View style={[styles.card, { backgroundColor: t.surface, gap: 16 }]}>
      <View style={styles.field}>
        <Text style={[styles.fieldLabel, { color: t.text }]} nativeID="mcpName">
          Nome
        </Text>
        <TextInput
          accessibilityLabelledBy="mcpName"
          value={draft.name}
          onChangeText={set('name')}
          placeholder="GitHub"
          placeholderTextColor={t.muted}
          style={[...input, styles.inputSolo]}
        />
      </View>
      <View style={styles.field}>
        <Text style={[styles.fieldLabel, { color: t.text }]} nativeID="mcpUrl">
          Endereço
        </Text>
        <TextInput
          accessibilityLabelledBy="mcpUrl"
          value={draft.url}
          onChangeText={set('url')}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          placeholder="https://..."
          placeholderTextColor={t.muted}
          style={[...input, styles.inputSolo]}
        />
        <Text style={[styles.hint, { color: t.muted }]}>Só servidores remotos, por https.</Text>
      </View>
      <View style={styles.field}>
        <Text style={[styles.fieldLabel, { color: t.text }]} nativeID="mcpToken">
          Token
        </Text>
        <View style={[...input, styles.inputRow]}>
          <TextInput
            accessibilityLabelledBy="mcpToken"
            value={draft.token}
            onChangeText={set('token')}
            secureTextEntry={!showToken}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder={editing ? 'Deixe vazio para manter o atual' : 'Opcional'}
            placeholderTextColor={t.muted}
            style={[styles.inputText, { color: t.text }]}
          />
          <Pressable onPress={() => setShowToken((v) => !v)} hitSlop={8} style={styles.inputAction}>
            <Text style={{ color: t.accent, fontWeight: '700' }}>{showToken ? 'Ocultar' : 'Mostrar'}</Text>
          </Pressable>
        </View>
        {tokenHint && <Text style={[styles.hint, { color: t.muted }]}>{tokenHint}</Text>}
        <Text style={[styles.hint, { color: t.muted }]}>Fica só no aparelho e vai apenas para esse servidor.</Text>
      </View>
      {error && <Text style={[styles.hint, { color: t.danger }]}>{error}</Text>}
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
        <Pressable onPress={onCancel} accessibilityRole="button" style={[styles.button, { borderColor: t.line }]}>
          <Text style={{ color: t.text, fontWeight: '700' }}>Cancelar</Text>
        </Pressable>
        <Pressable
          onPress={save}
          disabled={saving}
          accessibilityRole="button"
          style={[styles.button, { borderColor: t.heroBg, backgroundColor: t.heroBg, opacity: saving ? 0.6 : 1 }]}
        >
          <Text style={{ color: t.heroHi, fontWeight: '700' }}>{editing ? 'Salvar' : 'Adicionar'}</Text>
        </Pressable>
      </View>
    </View>
  );
}
