import type { ReactNode } from "react";
import { useState } from "react";
import {
  Appearance,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from "react-native";
import { MaterialSymbols_400Regular } from "@expo-google-fonts/material-symbols/400Regular";
import { useFonts } from "expo-font";
import { StatusBar } from "expo-status-bar";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { ChatScreen } from "./ChatScreen";
import type { LocaleCode } from "./i18n";
import { LocaleProvider } from "./i18n";
import { KavFlashScreen } from "./KavFlashScreen";
import { LabScreen } from "./LabScreen";

type TabId = "chat" | "kav" | "lab";
type SchemeChoice = "system" | "light" | "dark";

export function App(): ReactNode {
  useFonts(
    Platform.OS === "android" ? { MaterialSymbols_400Regular } : {},
  );
  const [tab, setTab] = useState<TabId>("chat");
  const [locale, setLocale] = useState<LocaleCode>("en");
  const [schemeChoice, setSchemeChoice] = useState<SchemeChoice>("system");
  const colorScheme = useColorScheme();
  const dark = colorScheme === "dark";

  const cycleScheme = () => {
    const next: SchemeChoice =
      schemeChoice === "system" ? "dark" : schemeChoice === "dark" ? "light" : "system";
    setSchemeChoice(next);
    if (Platform.OS !== "web" && typeof Appearance.setColorScheme === "function") {
      Appearance.setColorScheme(next === "system" ? "unspecified" : next);
    }
  };

  return (
    <GestureHandlerRootView style={styles.root}>
      <KeyboardProvider>
        <SafeAreaProvider>
          <LocaleProvider value={locale}>
            <SafeAreaView
              edges={["top", "bottom"]}
              style={[styles.safe, { backgroundColor: dark ? "#0E1014" : "#F2F4F7" }]}
            >
              <StatusBar style={dark ? "light" : "dark"} />
              <View style={[styles.shell, Platform.OS === "web" && styles.webShell]}>
                <View
                  style={[
                    styles.header,
                    {
                      backgroundColor: dark ? "#16181C" : "#FFFFFF",
                      borderBottomColor: dark ? "#2A2D34" : "#E5E7EB",
                    },
                  ]}
                >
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
                    {Platform.OS !== "web" && (
                      <Pressable
                        onPress={cycleScheme}
                        style={[
                          styles.chip,
                          { backgroundColor: dark ? "#24262B" : "#F3F4F6" },
                        ]}
                        testID="toggle-scheme"
                      >
                        <Text style={[styles.chipText, { color: dark ? "#E5E7EB" : "#374151" }]}>
                          {schemeChoice}
                        </Text>
                      </Pressable>
                    )}
                  </View>
                </View>

                <View style={styles.body}>
                  {tab === "chat" && <ChatScreen />}
                  {tab === "kav" && <KavFlashScreen />}
                  {tab === "lab" && <LabScreen />}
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
  tabs: { flexDirection: "row", gap: 4 },
  tab: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  tabText: { fontSize: 13, fontWeight: "600" },
  controls: { flexDirection: "row", gap: 6 },
  chip: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: 7 },
  chipText: { fontSize: 11, fontWeight: "700" },
  body: { flex: 1 },
});
