import type { ReactNode } from "react";
import { useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import type { SchemeChoice } from "./appearance";
import { setScheme, useDark, useSchemeChoice } from "./appearance";
import { ChatScreen } from "./ChatScreen";
import type { LocaleCode } from "./i18n";
import { LocaleProvider } from "./i18n";
import { KavFlashScreen } from "./KavFlashScreen";
import { LabScreen } from "./LabScreen";
import { useLaunch } from "./launch";

type TabId = "chat" | "kav" | "lab";

const NEXT_SCHEME: Record<SchemeChoice, SchemeChoice> = { system: "dark", dark: "light", light: "system" };

export function App(): ReactNode {
  const [tab, setTab] = useState<TabId>("chat");
  const [locale, setLocale] = useState<LocaleCode>("en");
  const schemeChoice = useSchemeChoice();
  const dark = useDark();
  const launch = useLaunch();
  if (launch === null) return null;
  const headerColors = {
    backgroundColor: dark ? "#16181C" : "#FFFFFF",
    borderBottomColor: dark ? "#2A2D34" : "#E5E7EB",
  };

  return (
    <GestureHandlerRootView style={styles.root}>
      <KeyboardProvider>
        <SafeAreaProvider>
          <LocaleProvider value={locale}>
            <SafeAreaView
              edges={["top"]}
              style={[styles.safe, { backgroundColor: dark ? "#0E1014" : "#F2F4F7" }]}
            >
              <StatusBar style={dark ? "light" : "dark"} />
              <View style={[styles.shell, Platform.OS === "web" && styles.webShell]}>
                {launch.showcase ? (
                  <View style={[styles.header, styles.chatHeader, headerColors]}>
                    <Text style={[styles.chatTitle, { color: dark ? "#F9FAFB" : "#111827" }]}>
                      Kofi Mensah
                    </Text>
                  </View>
                ) : (
                <View style={[styles.header, headerColors]}>
                  <View style={styles.tabs}>
                    {(
                      [
                        ["chat", "Chat"],
                        ["kav", "KAV + Flash"],
                        ["lab", "Lab"],
                      ] as const
                    ).map(([id, label]) => {
                      const active = tab === id;
                      return (
                        <Pressable
                          key={id}
                          onPress={() => setTab(id)}
                          style={[
                            styles.tab,
                            active && { backgroundColor: dark ? "#2C2F36" : "#E5E7EB" },
                          ]}
                          testID={`tab-${id}`}
                        >
                          <Text
                            style={[
                              styles.tabText,
                              { color: active ? (dark ? "#FFFFFF" : "#111827") : "#6B7280" },
                            ]}
                          >
                            {label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <View style={styles.controls}>
                    <Pressable
                      onPress={() => setLocale((l) => (l === "en" ? "fr" : "en"))}
                      style={[
                        styles.chip,
                        { backgroundColor: dark ? "#24262B" : "#F3F4F6" },
                      ]}
                      testID="toggle-locale"
                    >
                      <Text style={[styles.chipText, { color: dark ? "#E5E7EB" : "#374151" }]}>
                        {locale.toUpperCase()}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setScheme(NEXT_SCHEME[schemeChoice])}
                      style={[styles.chip, { backgroundColor: dark ? "#24262B" : "#F3F4F6" }]}
                      testID="toggle-scheme"
                    >
                      <Text style={[styles.chipText, { color: dark ? "#E5E7EB" : "#374151" }]}>
                        {schemeChoice}
                      </Text>
                    </Pressable>
                  </View>
                </View>
                )}

                <View style={styles.body}>
                  {launch.showcase && <ChatScreen showcase />}
                  {!launch.showcase && tab === "chat" && <ChatScreen />}
                  {!launch.showcase && tab === "kav" && <KavFlashScreen />}
                  {!launch.showcase && tab === "lab" && <LabScreen />}
                </View>
              </View>
            </SafeAreaView>
          </LocaleProvider>
        </SafeAreaProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  safe: { flex: 1 },
  shell: { flex: 1, width: "100%" },
  webShell: { maxWidth: 680, alignSelf: "center" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  chatHeader: { justifyContent: "center", paddingVertical: 12 },
  chatTitle: { fontSize: 17, fontWeight: "600" },
  tabs: { flexDirection: "row", gap: 4 },
  tab: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  tabText: { fontSize: 13, fontWeight: "600" },
  controls: { flexDirection: "row", gap: 6 },
  chip: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: 7 },
  chipText: { fontSize: 11, fontWeight: "700" },
  body: { flex: 1 },
});
