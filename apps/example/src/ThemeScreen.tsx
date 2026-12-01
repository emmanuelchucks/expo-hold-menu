import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { HoldMenu } from "expo-hold-menu";
import type { HoldMenuTheme } from "expo-hold-menu";
import { CUSTOM_THEMES, QUICK_EMOJIS } from "./data";

interface ThemeScreenProps {
  dark: boolean;
  themeKey: string;
  onSelectThemeKey: (key: string) => void;
  onLog: (event: string) => void;
}

export function ThemeScreen({ dark, themeKey, onSelectThemeKey, onLog }: ThemeScreenProps) {
  const [backdropKind, setBackdropKind] = useState<"inherit" | "platform" | "blur" | "scrim" | "none">("inherit");
  const [variant, setVariant] = useState<"both" | "actionsOnly" | "reactionsOnly">("both");

  const overrideTheme: Partial<HoldMenuTheme> | undefined =
    backdropKind === "inherit" ? undefined : { backdrop: { kind: backdropKind } };

  const bg = dark ? "#0D0E12" : "#F2F4F7";
  const cardBg = dark ? "#181A20" : "#FFFFFF";
  const text = dark ? "#F3F4F6" : "#111827";
  const subtext = dark ? "#9CA3AF" : "#6B7280";

  return (
    <ScrollView contentContainerStyle={styles.content} style={[styles.container, { backgroundColor: bg }]}>
      <Text style={[styles.heading, { color: text }]}>Provider Theme Preset</Text>
      <View style={styles.pillRow}>
        {Object.entries(CUSTOM_THEMES).map(([key, item]) => (
          <Pressable
            key={key}
            onPress={() => {
              onSelectThemeKey(key);
              onLog(`Theme preset -> ${item.label}`);
            }}
            style={[styles.pill, themeKey === key && styles.pillActive]}
          >
            <Text style={[styles.pillText, themeKey === key && styles.pillTextActive]}>
              {item.label}
            </Text>
          </Pressable>
        ))}
      </View>

      <Text style={[styles.heading, { color: text }]}>Per-Item Backdrop Override</Text>
      <View style={styles.pillRow}>
        {(["inherit", "platform", "blur", "scrim", "none"] as const).map((kind) => (
          <Pressable
            key={kind}
            onPress={() => setBackdropKind(kind)}
            style={[styles.pill, backdropKind === kind && styles.pillActive]}
          >
            <Text style={[styles.pillText, backdropKind === kind && styles.pillTextActive]}>
              {kind}
            </Text>
          </Pressable>
        ))}
      </View>

      <Text style={[styles.heading, { color: text }]}>Menu Composition</Text>
      <View style={styles.pillRow}>
        {(["both", "actionsOnly", "reactionsOnly"] as const).map((v) => (
          <Pressable
            key={v}
            onPress={() => setVariant(v)}
            style={[styles.pill, variant === v && styles.pillActive]}
          >
            <Text style={[styles.pillText, variant === v && styles.pillTextActive]}>{v}</Text>
          </Pressable>
        ))}
      </View>

      <HoldMenu
        actions={
          variant === "reactionsOnly"
            ? []
            : [
                {
                  id: "info",
                  title: "Message Info",
                  subtitle: `Backdrop: ${backdropKind}`,
                  icon: { ios: "info.circle", android: "info", web: "ℹ" },
                  onPress: () => onLog("Theme playground: Info"),
                },
                {
                  id: "forward",
                  title: "Forward",
                  icon: { ios: "arrowshape.turn.up.right", android: "forward", web: "↪" },
                  onPress: () => onLog("Theme playground: Forward"),
                },
                {
                  id: "report",
                  title: "Report",
                  role: "destructive",
                  icon: { ios: "exclamationmark.bubble", android: "report", web: "⚠" },
                  onPress: () => onLog("Theme playground: Report"),
                },
              ]
        }
        itemKey={`theme-preview-${themeKey}-${backdropKind}-${variant}`}
        reactions={
          variant === "actionsOnly"
            ? null
            : {
                emojis: [...QUICK_EMOJIS],
                selected: ["❤️"],
                moreButton: "native",
                onSelect: ({ emoji }) => onLog(`Theme playground reacted ${emoji}`),
              }
        }
        style={styles.previewWrapper}
        theme={overrideTheme}
      >
        <View style={[styles.previewCard, { backgroundColor: cardBg }]}>
          <Text style={[styles.previewTitle, { color: text }]}>Long-press to preview theme</Text>
          <Text style={[styles.previewSub, { color: subtext }]}>
            Preset: {CUSTOM_THEMES[themeKey]?.label} · Backdrop: {backdropKind} · Mode: {variant}
          </Text>
        </View>
      </HoldMenu>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 12 },
  heading: { fontSize: 15, fontWeight: "700", marginTop: 6 },
  pillRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  pill: {
    borderRadius: 18,
    paddingHorizontal: 13,
    paddingVertical: 7,
    backgroundColor: "#E5E7EB",
  },
  pillActive: { backgroundColor: "#2563EB" },
  pillText: { color: "#1F2937", fontSize: 13, fontWeight: "600" },
  pillTextActive: { color: "#FFFFFF" },
  previewWrapper: { marginTop: 12 },
  previewCard: {
    borderRadius: 18,
    padding: 20,
    gap: 6,
    shadowColor: "#000",
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  previewTitle: { fontSize: 17, fontWeight: "600" },
  previewSub: { fontSize: 13 },
});
