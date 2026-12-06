import type { PluginContext } from '@/core/plugin';
import { addDays, dayKey } from '@/core/dates';
import { Card, Confirm, KeyValue, ListItem, Screen, Section, SwitchItem, Text } from '@/ui';
import { signalPhrase, whenText } from './context';
import type { DeviceSignal } from './types';
import { useContextData } from './useContextData';

const NONE = '—';

/**
 * What the phone notices (ADR 0018). Fixed layout: "Agora" always has the
 * same five rows (a dash when unknown), then the settings, then today and
 * yesterday in order, and the delete at the end.
 */
export function ContextView({ ctx }: { ctx: PluginContext }) {
  const c = useContextData(ctx);
  const { data } = c;
  if (!data) return null;
  const { now, context } = data;
  const since = (at: number) => `desde ${whenText(at, now)}`;
  const today = dayKey(now);
  const yesterday = addDays(today, -1);
  const byDay = (key: string) => data.signals.filter((s) => dayKey(s.at) === key);

  return (
    <Screen>
      <Section title="Agora">
        <KeyValue label="Lugar" value={context?.place?.label ?? NONE} note={context?.place ? since(context.place.since) : undefined} />
        <KeyValue label="Wi-Fi" value={context?.wifi ?? NONE} />
        <KeyValue
          label="Bluetooth"
          value={context?.bluetooth.length ? context.bluetooth.map((b) => b.label).join(', ') : NONE}
          note={context?.bluetooth[0] ? since(context.bluetooth[0].since) : undefined}
        />
        <KeyValue
          label="Bateria"
          value={context?.battery ? `${Math.round(context.battery.level)}%` : NONE}
          note={context?.battery?.charging ? 'carregando' : undefined}
        />
        <KeyValue
          label="Último app"
          value={context?.lastApp?.label ?? NONE}
          note={context?.lastApp ? whenText(context.lastApp.since, now) : undefined}
        />
      </Section>

      <Card>
        <SwitchItem
          title="Mandar contexto ao agente"
          detail="Vai junto de cada pedido no chat e na voz, para o modelo do OpenRouter."
          value={data.sharing}
          onChange={c.setSharing}
        />
        <ListItem
          title="Apps abertos"
          detail={data.appUsage ? 'Liberado. Fica só no aparelho.' : 'Toque para liberar o Acesso ao uso.'}
          onPress={data.appUsage ? undefined : c.grantAppUsage}
        />
      </Card>

      <SignalDay title="Hoje" signals={byDay(today)} now={now} />
      <SignalDay title="Ontem" signals={byDay(yesterday)} now={now} />

      <Text variant="caption" color="muted">
        Os sinais ficam só no aparelho por até 60 dias. O texto das notificações nunca é guardado, só de qual app veio.
      </Text>
      <Confirm
        label="Apagar sinais"
        question="Apagar todos os sinais? O Edji continua registrando os próximos enquanto o Contexto estiver ligado."
        onConfirm={c.clear}
      />
    </Screen>
  );
}

function SignalDay({ title, signals, now }: { title: string; signals: DeviceSignal[]; now: number }) {
  return (
    <Section title={title}>
      {signals.length === 0 ? (
        <Text color="muted">Nenhum sinal.</Text>
      ) : (
        signals.map((s) => (
          <ListItem
            key={s.id}
            title={signalPhrase(s)}
            trailing={
              <Text variant="caption" color="muted" tabular>
                {whenText(s.at, now)}
              </Text>
            }
          />
        ))
      )}
    </Section>
  );
}
