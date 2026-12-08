import { ScrollView, useWindowDimensions, View } from "react-native";
import { radius, space, speakerCorners, useTheme } from "@/theme";
import { originLabel, type Command } from "@/core/commands";
import { Tag, Text, Touchable } from "@/ui";

type Props = { commands: Command[]; onPick(command: Command): void };

const HEADERS = {
  action: "AÇÕES DO APP · rodam na hora, sem modelo",
  prompt: "PEDIDOS AO EDJI · o agente executa",
} as const;

/**
 * Suggestions above the composer while a slash command is typed (ADR 0037).
 * The first row is what Send runs. Two groups, never mixed: the app's actions,
 * which run at once and never reach the model, and requests the agent carries out.
 * Capped at 40% of the screen and scrollable, so the composer stays visible.
 */
export function CommandList({ commands, onPick }: Props) {
  const t = useTheme();
  const { height } = useWindowDimensions();
  const kinds = (["action", "prompt"] as const).filter((k) =>
    commands.some((c) => c.kind === k),
  );
  return (
    <View
      accessibilityLabel="Comandos"
      style={[
        {
          backgroundColor: t.surface,
          maxHeight: Math.round(height * 0.4),
          overflow: "hidden",
        },
        speakerCorners("edji", radius.card),
      ]}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        nestedScrollEnabled
        contentContainerStyle={{ padding: space.sm }}
      >
        {kinds.map((kind) => (
          <View key={kind}>
            <Text
              variant="caption"
              color="muted"
              style={{
                paddingHorizontal: space.md,
                paddingTop: space.xs,
                paddingBottom: space.xs,
              }}
            >
              {HEADERS[kind]}
            </Text>
            {commands
              .filter((c) => c.kind === kind)
              .map((c) => (
                <Touchable
                  key={c.name}
                  accessibilityLabel={`/${c.name}. ${c.description}`}
                  onPress={() => onPick(c)}
                  style={[
                    {
                      flexDirection: "row",
                      alignItems: "center",
                      gap: space.md,
                      paddingHorizontal: space.md,
                      paddingVertical: space.sm,
                      backgroundColor: c === commands[0] ? t.bg : "transparent",
                    },
                    speakerCorners("edji", radius.control),
                  ]}
                >
                  <View style={{ flex: 1 }}>
                    <Text variant="mono" color="accent">
                      {`/${c.name}${c.arg ? ` ${c.arg}` : ""}`}
                    </Text>
                    <Text variant="caption" color="muted" numberOfLines={2}>
                      {c.description}
                    </Text>
                  </View>
                  <Tag
                    label={originLabel(c)}
                    tone={kind === "action" ? "quiet" : "outline"}
                  />
                </Touchable>
              ))}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
