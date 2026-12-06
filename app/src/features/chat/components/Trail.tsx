import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { ToolPart } from '@/agent/agent';
import { formatDuration } from '@/core/chatView';
import { skillDisplayName } from '@/core/skills/types';
import { trailSummary } from '@/core/trail';
import { useSkills } from '@/hooks/useSkills';
import { space, useTheme } from '@/theme';
import { Card, Dot, Icon, Mark, Row, Stack, Text, Touchable, type MarkState } from '@/ui';
import { StepDetails, toolNames } from './ToolCall';

/** Most marks in the line; more steps don't make a longer trail. */
const MAX_MARKS = 3;

/**
 * A run of tool calls as one line above the reply: the Edji's footprints,
 * who it asked and how it went ("Agenda e Gastos · 4 passos · 3,8 s"). A tap
 * opens one step per call; a tap on a step shows its name, input and reply.
 * A failure is never folded away: the last mark turns red and the line says it.
 */
export function Trail({ steps }: { steps: ToolPart[] }) {
  const [open, setOpen] = useState(false);
  const { title, detail, failed } = trailSummary(steps, (name) => toolNames({ name }).plugin);
  const line = (
    <Touchable
      onPress={() => setOpen((v) => !v)}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityLabel={`${title}, ${detail}`}
    >
      <Row gap="sm">
        <Footprints count={Math.min(steps.length, MAX_MARKS)} failed={failed > 0} />
        <Text variant="label" numberOfLines={1} style={styles.shrink}>
          {title}
        </Text>
        <Text variant="caption" color={failed > 0 ? 'danger' : 'muted'} numberOfLines={1} grow>
          {`· ${detail}`}
        </Text>
        <Icon name={open ? 'down' : 'right'} size={20} color="muted" />
      </Row>
    </Touchable>
  );
  if (!open) return line;
  return (
    <Card gap="md">
      {line}
      <View>
        {steps.map((s, i) => (
          <Step key={s.id} tool={s} last={i === steps.length - 1} />
        ))}
      </View>
    </Card>
  );
}

/** Overlapping marks, one per step up to three; the last is red when something failed. */
function Footprints({ count, failed }: { count: number; failed: boolean }) {
  return (
    <Row gap="xs" style={styles.footprints}>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={i > 0 && styles.overlap}>
          <Mark state={failed && i === count - 1 ? 'failed' : 'done'} />
        </View>
      ))}
    </Row>
  );
}

const DOT: Record<ToolPart['state'], MarkState> = { done: 'done', running: 'running', failed: 'failed', approval: 'asking' };

/** One call on the opened trail: a dot on a rail, "Plugin · Ação" and its time. */
function Step({ tool, last }: { tool: ToolPart; last: boolean }) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const { skills } = useSkills();
  const skill = tool.name === 'skills.load';
  const { plugin, action } = toolNames(tool);
  const failed = tool.state === 'failed';
  const name = skill ? 'Leu a skill' : plugin;
  const what = skill ? skillDisplayName(typeof tool.input.id === 'string' ? tool.input.id : '', skills ?? []) : action;
  const dot = DOT[tool.state];
  const color = dot === 'failed' ? t.danger : t.accent;
  return (
    <Row gap="md" align="stretch">
      <View style={styles.rail}>
        <Dot color={color} hollow={dot === 'running'} />
        {!last && <View style={[styles.line, { backgroundColor: t.muted }]} />}
      </View>
      <Stack gap="sm" grow style={styles.step}>
        {/* Reading a skill never shows the skill's text (ADR 0010): that step doesn't open. */}
        <Touchable
          disabled={skill}
          onPress={() => setOpen((v) => !v)}
          accessibilityState={{ expanded: open }}
          accessibilityLabel={`${name} ${what}${failed ? ', falhou' : ''}`}
        >
          <Row gap="xs">
            <Text variant="label" color={failed ? 'danger' : 'text'} numberOfLines={1} style={styles.shrink}>
              {name}
            </Text>
            <Text variant="caption" color="muted" numberOfLines={1} grow>
              {what ? `· ${what}` : ''}
            </Text>
            {tool.durationMs !== undefined && (
              <Text variant="caption" color="muted" tabular>
                {formatDuration(tool.durationMs)}
              </Text>
            )}
          </Row>
        </Touchable>
        {open && <StepDetails tool={tool} />}
      </Stack>
    </Row>
  );
}

const styles = StyleSheet.create({
  shrink: { flexShrink: 1 },
  footprints: { flexShrink: 0 },
  overlap: { marginLeft: -10 },
  rail: { width: 12, alignItems: 'center', paddingTop: 6, gap: space.xs },
  line: { width: 2, flex: 1, opacity: 0.35 },
  step: { paddingBottom: space.md },
});
