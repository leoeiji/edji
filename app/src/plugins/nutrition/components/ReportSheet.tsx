import { useEffect, useState } from 'react';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Button, Icon, KeyValue, ListItem, Segmented, Sheet, Stack, SwitchItem, Text, TextField } from '@/ui';
import { loadReportName, shareReport, writeReport, type ReportPeriod, type ReportResult } from '../reportFile';

type Props = { db: SQLiteDatabase; onClose(): void };

const PERIODS: { key: ReportPeriod; label: string }[] = [
  { key: 'week', label: 'Esta semana' },
  { key: 'plan', label: 'Desde o plano atual' },
  { key: 'month', label: 'Últimos 30 dias' },
];
const FORMATS = [
  { key: 'pdf', label: 'PDF' },
  { key: 'csv', label: 'Planilha (CSV)' },
] as const;

/**
 * Relatório para a nutri: name (optional, remembered), period, format and
 * whether to include each meal, then the file, made on the device. Sharing
 * opens Android's sheet; nothing leaves before the person picks where.
 */
export function ReportSheet({ db, onClose }: Props) {
  const [name, setName] = useState('');
  const [period, setPeriod] = useState<ReportPeriod>('week');
  const [format, setFormat] = useState<'pdf' | 'csv'>('pdf');
  const [meals, setMeals] = useState(true);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<ReportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadReportName(db).then((n) => setName(n ?? ''));
  }, [db]);

  const generate = async () => {
    setBusy(true);
    setError(null);
    try {
      setDone(await writeReport(db, { period, format, name, includeMeals: meals }, Date.now()));
    } catch {
      setError('Não deu para gerar o arquivo. Tente de novo.');
    }
    setBusy(false);
  };

  if (done) {
    return (
      <Sheet title="Relatório pronto" onClose={onClose} footer={<Button full label="Compartilhar" onPress={() => shareReport(done)} />}>
        <Stack gap="md">
          <KeyValue label="Arquivo" value={done.fileName} mono />
          <KeyValue label="Período" value={`${done.days} ${done.days === 1 ? 'dia' : 'dias'}`} />
          <Text variant="caption" color="muted">
            Compartilhar abre a lista do Android: você escolhe para onde vai.
          </Text>
        </Stack>
      </Sheet>
    );
  }

  return (
    <Sheet title="Relatório para a nutri" onClose={onClose} footer={<Button full label="Gerar relatório" loading={busy} onPress={generate} />}>
      <Stack gap="md">
        <TextField label="Nome no relatório (opcional)" value={name} onChangeText={setName} placeholder="Seu nome" />
        <Text variant="label" color="muted">
          Período
        </Text>
        {PERIODS.map((p) => (
          <ListItem key={p.key} title={p.label} onPress={() => setPeriod(p.key)} trailing={p.key === period ? <Icon name="check" /> : undefined} />
        ))}
        <Text variant="label" color="muted">
          Formato
        </Text>
        <Segmented kind="choice" options={FORMATS} value={format} onChange={setFormat} />
        <SwitchItem title="Incluir o que comi em cada refeição" detail="Sem isso, vão só os totais por dia." value={meals} onChange={setMeals} />
        <Text variant="caption" color="muted">
          O arquivo é feito no aparelho. Você escolhe com quem compartilhar.
        </Text>
        {error && <Text color="danger">{error}</Text>}
      </Stack>
    </Sheet>
  );
}
