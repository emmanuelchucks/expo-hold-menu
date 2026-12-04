import { useCallback, useMemo, useState } from "react";
import {
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { HoldMenuProvider } from "expo-hold-menu";
import type { HoldMenuKeyboardAdapter } from "expo-hold-menu";
import { ChatScreen } from "./ChatScreen";
import { CUSTOM_THEMES } from "./data";
import { PrimitivesScreen } from "./PrimitivesScreen";
import { StressLabScreen } from "./StressLabScreen";
import { ThemeScreen } from "./ThemeScreen";

type TabId = "chat" | "primitives" | "theme" | "stress";

const TABS: Array<{ id: TabId; label: string }> = [
  { id: "chat", label: "Chat" },
  { id: "primitives", label: "Primitives" },
  { id: "theme", label: "Theme" },
  { id: "stress", label: "Stress Lab" },
];

export function App() {
  return (
    <SafeAreaProvider>
      <AppShell />
    </SafeAreaProvider>
  );
}

function AppShell() {
  const insets = useSafeAreaInsets();
  const systemScheme = useColorScheme();
  const [tab, setTab] = useState<TabId>("chat");
  const [themeKey, setThemeKey] = useState<string>("system");
  const [lastEvent, setLastEvent] = useState<string>("Long-press any bubble to open the menu");
  const [keyboardPaused, setKeyboardPaused] = useState(false);

  const keyboardAdapter = useMemo<HoldMenuKeyboardAdapter>(
    () => ({
      isVisible: () => (typeof Keyboard.isVisible === "function" ? Keyboard.isVisible() : false),
      dismiss: async () => {
        Keyboard.dismiss();
      },
      pauseForEmojiKeyboard: async () => {
        setKeyboardPaused(true);
        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => resolve());
        });
        return () => setKeyboardPaused(false);
      },
    }),
    [],
  );

  const selectedTheme = CUSTOM_THEMES[themeKey]?.theme ?? { colorScheme: "system" as const };
  const dark =
    selectedTheme.colorScheme === "dark" ||
    (selectedTheme.colorScheme !== "light" && systemScheme === "dark");

  const handleLog = useCallback((event: string) => {
    setLastEvent(event);
  }, []);

  const headerBg = dark ? "#14161C" : "#FFFFFF";
  const borderColor = dark ? "#252834" : "#E5E7EB";
  const text = dark ? "#F3F4F6" : "#111827";
  const subtext = dark ? "#9CA3AF" : "#6B7280";

  const [headerHeight, setHeaderHeight] = useState(0);

  const outerBg = dark ? "#08090C" : "#E5E7EB";

  return (
    <HoldMenuProvider keyboardAdapter={keyboardAdapter} theme={selectedTheme}>
      <View style={[styles.webBackdrop, Platform.OS === "web" && { backgroundColor: outerBg }]}>
        <SafeAreaView
          edges={["top", "left", "right"]}
          style={[
            styles.safe,
            { backgroundColor: headerBg },
            Platform.OS === "web" && [styles.webShell, { borderColor }],
          ]}
        >
        <StatusBar style={dark ? "light" : "dark"} />
        <View
          onLayout={(e) => setHeaderHeight(e.nativeEvent.layout.height)}
          style={[styles.header, { backgroundColor: headerBg, borderBottomColor: borderColor }]}
        >
          {tab === "chat" ? (
            <View style={styles.chatTitleRow}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>K</Text>
              </View>
              <View>
                <Text style={[styles.title, { color: text }]}>Kofi</Text>
                <Text numberOfLines={1} style={[styles.status, { color: subtext }]}>
                  Online
                </Text>
              </View>
            </View>
          ) : (
            <>
              <Text style={[styles.title, { color: text }]}>expo-hold-menu</Text>
              <Text numberOfLines={1} style={[styles.status, { color: subtext }]} testID="status-log">
                {lastEvent}
              </Text>
            </>
          )}
          <View style={styles.tabBar}>
            {TABS.map((t) => {
              const active = tab === t.id;
              return (
                <Pressable
                  key={t.id}
                  onPress={() => setTab(t.id)}
                  style={[styles.tab, active && styles.tabActive]}
                  testID={`tab-${t.id}`}
                >
                  <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>
                    {t.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={[styles.body, tab !== "chat" && { paddingBottom: insets.bottom }]}>
          {tab === "chat" && (
            <ChatScreen
              dark={dark}
              headerHeight={headerHeight}
              keyboardPaused={keyboardPaused}
              onLog={handleLog}
            />
          )}
          {tab === "primitives" && <PrimitivesScreen dark={dark} onLog={handleLog} />}
          {tab === "theme" && (
            <ThemeScreen
              dark={dark}
              onLog={handleLog}
              onSelectThemeKey={setThemeKey}
              themeKey={themeKey}
            />
          )}
          {tab === "stress" && <StressLabScreen dark={dark} onLog={handleLog} />}
        </View>
        </SafeAreaView>
      </View>
    </HoldMenuProvider>
  );
}

const styles = StyleSheet.create({
  webBackdrop: {
    flex: 1,
  },
  webShell: {
    width: "100%",
    maxWidth: 680,
    alignSelf: "center",
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  safe: {
    flex: 1,
  },
  header: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  title: { fontSize: 18, fontWeight: "700" },
  status: { fontSize: 12 },
  chatTitleRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#2563EB",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" },
  tabBar: { flexDirection: "row", gap: 6, marginTop: 4 },
  tab: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 10,
    alignItems: "center",
    backgroundColor: "rgba(128, 128, 128, 0.14)",
  },
  tabActive: { backgroundColor: "#2563EB" },
  tabLabel: { fontSize: 12, fontWeight: "600", color: "#6B7280" },
  tabLabelActive: { color: "#FFFFFF" },
  body: { flex: 1 },
});
