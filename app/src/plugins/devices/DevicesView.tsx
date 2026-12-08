import { useCallback, useEffect, useState } from 'react';
import { onChanged } from '@/core/events';
import type { PluginContext } from '@/core/plugin';
import { BackLink, Button, Card, KeyValue, ListItem, Screen, Section, Text, Confirm } from '@/ui';
import { interpret, nextProbes, type Observations } from './interpret';
import { bookFor, type StoredDevice } from './store';
import { devicesTools } from './tools';
import type { Capability, CapabilityState } from './types';

type Detail = { device: StoredDevice; caps: Capability[]; history: Array<{ probe: string; status: string; at: number }>; log: Array<{ kind: string; target: string; status: string; at: number }>; obs: Observations };

const ORDER: CapabilityState[] = ['verified', 'observed', 'inferred', 'restricted', 'unknown'];
const STATE_TITLE: Record<CapabilityState, string> = {
  verified: 'Verificado (acesso comprovado)',
  observed: 'Observado (existe)',
  inferred: 'Inferido',
  restricted: 'Restrito',
  unknown: 'Desconhecido',
};

const when = (at: number | null) => (at ? new Date(at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'nunca');

/**
 * Dispositivos (ADR 0043): what the Edji knows about each device, the
 * history of explorations and the commands sent, and a way to explore again.
 * Opening a device shows the interpreted capabilities, grouped by how sure
 * each one is. "Reexplorar" is a tap by the person, so it runs the probes
 * directly (the GATT one says it can interrupt audio).
 */
export function DevicesView({ ctx }: { ctx: PluginContext }) {
  const [devices, setDevices] = useState<StoredDevice[] | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const book = bookFor(ctx.db);

  const open = useCallback(
    async (ref: string) => {
      const device = await book.byRef(ref);
      if (!device) return setDetail(null);
      const obs = await book.observations(ref);
      setDetail({
        device,
        obs,
        caps: interpret(obs),
        history: await book.history(ref, 15),
        log: (await book.controlLog(ref, 10)).map((r) => ({ kind: r.kind, target: r.target, status: r.status, at: r.at })),
      });
    },
    [book],
  );

  const reload = useCallback(async () => {
    setDevices(await book.known());
    if (detail) await open(detail.device.ref);
  }, [book, detail, open]);

  useEffect(() => {
    reload();
    return onChanged('devices', () => void reload());
  }, [reload]);

  const explore = async (names: string[]) => {
    if (!detail) return;
    setBusy(true);
    setMessage(null);
    try {
      const tools = devicesTools();
      for (const n of names) {
        const t = tools.find((x) => x.name === `devices.probe_${n}`);
        const r = await t?.run({ deviceRef: detail.device.ref, refresh: true }, ctx);
        if (r && !r.ok) setMessage(`A sonda ${n} não completou.`);
      }
    } finally {
      setBusy(false);
      await reload();
    }
  };

  if (detail) {
    const { device, caps, history, log, obs } = detail;
    const probes = nextProbes({}, device.link, device.bonded).map((p) => p.probe);
    return (
      <Screen>
        <BackLink label="Dispositivos" onPress={() => setDetail(null)} />
        <Section title={device.name ?? 'Sem nome'}>
          <KeyValue label="Tipo" value={device.link === 'lan' ? 'rede local' : device.link} />
          <KeyValue label={device.address.startsWith('lan:') ? 'IP' : 'MAC'} value={device.address.replace(/^lan:/, '')} />
          <KeyValue label="Pareado" value={device.bonded ? 'sim' : 'não'} />
          <KeyValue label="Última exploração" value={when(device.lastExploredAt)} />
        </Section>
        <Card>
          {device.link !== 'le' && device.link !== 'lan' ? <Button label="Reexplorar (SDP e áudio)" role="secondary" disabled={busy} onPress={() => explore(['sdp', 'audio'])} /> : null}
          {device.link === 'le' || device.link === 'dual' ? <Button label="Reexplorar BLE (GATT)" role="secondary" disabled={busy} onPress={() => explore(['gatt'])} /> : null}
          {device.link === 'lan' ? <Button label="Reexplorar (HTTP)" role="secondary" disabled={busy} onPress={() => explore(['http'])} /> : null}
          {device.link === 'le' || device.link === 'dual' ? <Text variant="caption" color="muted">O GATT conecta ao aparelho e pode interromper o áudio de um fone ou do carro.</Text> : null}
          {message ? <Text variant="caption" color="muted">{message}</Text> : null}
        </Card>
        {ORDER.map((state) => {
          const list = caps.filter((c) => c.state === state).slice(0, 30);
          return list.length ? (
            <Section key={state} title={STATE_TITLE[state]}>
              {list.map((c) => (
                <ListItem key={c.id} title={c.label} detail={c.evidence[0]?.detail} detailLines={3} />
              ))}
            </Section>
          ) : null;
        })}
        {!caps.length ? <Text color="muted">Nada observado ainda. {Object.keys(obs).length ? '' : 'Peça ao Edji para explorar este dispositivo.'} {probes.length ? `Sondas possíveis: ${probes.join(', ')}.` : ''}</Text> : null}
        <Section title="Histórico de explorações">
          {history.length ? history.map((h, i) => <KeyValue key={i} label={`${h.probe} · ${h.status}`} value={when(h.at)} />) : <Text color="muted">Nenhuma.</Text>}
        </Section>
        <Section title="Comandos enviados">
          {log.length ? log.map((l, i) => <KeyValue key={i} label={`${l.kind} ${l.target}`} value={`${l.status} · ${when(l.at)}`} />) : <Text color="muted">Nenhum.</Text>}
        </Section>
        <Confirm label="Esquecer este dispositivo" question="Apagar tudo o que o Edji guardou sobre ele (evidências, histórico, liberações)? O pareamento do Android não muda." onConfirm={async () => { await book.forget(device.ref); setDetail(null); await reload(); }} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Section title="Dispositivos conhecidos">
        {devices?.length ? (
          devices.map((d) => <ListItem key={d.ref} title={d.name ?? 'Sem nome'} detail={`${d.link === 'lan' ? 'rede local' : d.link}${d.bonded ? ' · pareado' : ''} · explorado ${when(d.lastExploredAt)}`} onPress={() => void open(d.ref)} />)
        ) : (
          <Text color="muted">Nenhum ainda. Peça ao Edji para procurar ou explorar um dispositivo.</Text>
        )}
      </Section>
      <Text variant="caption" color="muted">
        Tudo fica só no aparelho. Nada é procurado em segundo plano, e o Edji nunca escreve num dispositivo sem a sua aprovação.
      </Text>
    </Screen>
  );
}
