import { canAct, statusLine } from '@/core/appUpdate';
import type { AppUpdate } from '@/hooks/useAppUpdate';
import { Button, ListItem, Section, Stack, SwitchItem, Text } from '@/ui';

/** Installed version, the manual check, the automatic check opt-in and the update itself (ADR 0007). */
export function UpdateSettings({ update }: { update: AppUpdate }) {
  const { installed, check, phase, autoCheck, message } = update;
  const free = canAct(phase);
  const available = check?.status === 'available';

  if (!installed) {
    return (
      <Section title="Atualizações">
        <Text variant="caption" color="muted">
          Atualizar pelo app só funciona no Android.
        </Text>
      </Section>
    );
  }
  return (
    <Section title="Atualizações">
      <ListItem
        title={`Edji ${installed.versionName}`}
        detail={statusLine(update.check, update.phase, update.progress)}
        trailing={
          available ? (
            <Button size="sm" label="Atualizar" onPress={update.install} loading={!free} />
          ) : (
            <Button size="sm" role="secondary" onCard label="Procurar" onPress={update.checkNow} loading={!free} />
          )
        }
      />
      {available && check.release.notes.length > 0 && (
        <Stack gap="xs">
          {check.release.notes.map((n, i) => (
            <Text key={i} variant="caption">
              • {n}
            </Text>
          ))}
        </Stack>
      )}
      {message && (
        <Text variant="caption" color="danger" accessibilityLiveRegion="polite">
          {message}
        </Text>
      )}
      <SwitchItem
        title="Procurar sozinho"
        detail="Uma vez por dia, ao abrir o Edji."
        value={autoCheck ?? false}
        disabled={autoCheck === null}
        onChange={update.setAuto}
        label="Procurar atualizações sozinho"
      />
      <SwitchItem
        title="Versões de teste"
        detail="Recebe também as candidatas (rc) antes da versão final."
        value={update.testVersions ?? false}
        disabled={update.testVersions === null || !free}
        onChange={update.setTestVersions}
        label="Receber versões de teste"
      />
      <Text variant="caption" color="muted">
        Procurar consulta o GitHub, que vê o seu IP. Nada do Edji é enviado. O Android pede para confirmar a instalação.
      </Text>
    </Section>
  );
}
