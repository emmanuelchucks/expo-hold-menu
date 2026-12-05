import type { ReactNode } from "react";
import { useMemo, useRef, useState } from "react";
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from "react-native";
import { dismissHoldMenu, HoldMenu } from "expo-hold-menu";
import type { HoldMenuHandle } from "expo-hold-menu";
import { Gesture, GestureDetector } from "react-native-gesture-handler";

const ANDROID_FONT = "MaterialSymbols_400Regular";

/**
 * Edge-case verification lab:
 * - HoldMenu inside a React Native <Modal> (Android Back + iOS modal VC)
 * - Trigger with user `style.transform` (Android inner GroupView container)
 * - Programmatic ref `open()` + global `dismissHoldMenu()`
 * - Disabled trigger + empty Content silent cancellation
 * - Inner RNGH Gesture.Tap() coexistence
 */
export function LabScreen(): ReactNode {
  const dark = useColorScheme() === "dark";
  const [modalOpen, setModalOpen] = useState(false);
  const [log, setLog] = useState("Ready");
  const programmaticRef = useRef<HoldMenuHandle>(null);

  const rnghTap = useMemo(
    () =>
      Gesture.Tap()
        .runOnJS(true)
        .onEnd((_e, success) => {
          if (success) setLog("Inner RNGH tap fired");
        }),
    [],
  );

  const cardBg = dark ? "#1C1E22" : "#FFFFFF";
  const textColor = dark ? "#F3F4F6" : "#111827";
  const subColor = dark ? "#9CA3AF" : "#4B5563";

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={[styles.log, { color: subColor }]} testID="lab-log">
        {log}
      </Text>

      <View style={[styles.card, { backgroundColor: cardBg }]}>
        <Text style={[styles.heading, { color: textColor }]}>1. React Native &lt;Modal&gt;</Text>
        <Pressable
          onPress={() => setModalOpen(true)}
          style={styles.button}
          testID="open-modal-btn"
        >
          <Text style={styles.buttonText}>Open Modal with HoldMenu</Text>
        </Pressable>
      </View>

      <View style={[styles.card, { backgroundColor: cardBg }]}>
        <Text style={[styles.heading, { color: textColor }]}>2. User style.transform</Text>
        <HoldMenu.Root onOpenChange={(open) => setLog(`Transformed card open=${open}`)}>
          <HoldMenu.Trigger
            style={{ alignSelf: "flex-start", transform: [{ rotate: "-1.5deg" }] }}
            testID="transformed-trigger"
          >
            <View style={styles.tiltedCard}>
              <Text style={styles.tiltedText}>Hold me (rotated -1.5deg)</Text>
            </View>
          </HoldMenu.Trigger>
          <HoldMenu.Content>
            <HoldMenu.Actions>
              <HoldMenu.Item onSelect={() => setLog("Picked from transformed card")}>
                <HoldMenu.ItemTitle>Confirm</HoldMenu.ItemTitle>
                <HoldMenu.ItemIcon
                  android={{ fontFamily: ANDROID_FONT, glyph: "check_circle" }}
                  ios="checkmark.circle"
                >
                  ✓
                </HoldMenu.ItemIcon>
              </HoldMenu.Item>
            </HoldMenu.Actions>
          </HoldMenu.Content>
        </HoldMenu.Root>
      </View>

      <View style={[styles.card, { backgroundColor: cardBg }]}>
        <Text style={[styles.heading, { color: textColor }]}>3. Ref open &amp; global dismiss</Text>
        <View style={styles.btnRow}>
          <Pressable
            onPress={() => void programmaticRef.current?.open()}
            style={styles.button}
            testID="programmatic-open-btn"
          >
            <Text style={styles.buttonText}>Open via ref</Text>
          </Pressable>
          <Pressable
            onPress={() => void dismissHoldMenu()}
            style={[styles.button, styles.secondaryBtn]}
          >
            <Text style={styles.buttonText}>dismissHoldMenu()</Text>
          </Pressable>
        </View>
        <HoldMenu.Root ref={programmaticRef}>
          <HoldMenu.Trigger>
            {({ isOpen }) => (
              <View style={[styles.pill, { backgroundColor: dark ? "#2C2F36" : "#EEF2FF" }]}>
                <Text style={{ color: textColor }}>
                  Programmatic target (isOpen={String(isOpen)})
                </Text>
              </View>
            )}
          </HoldMenu.Trigger>
          <HoldMenu.Content>
            <HoldMenu.Reactions>
              <HoldMenu.Reaction emoji="🚀" onSelect={() => setLog("Picked 🚀")} />
              <HoldMenu.Reaction emoji="🔥" onSelect={() => setLog("Picked 🔥")} />
            </HoldMenu.Reactions>
            <HoldMenu.Actions>
              <HoldMenu.Item onSelect={() => setLog("Picked Action")}>
                <HoldMenu.ItemTitle>Run action</HoldMenu.ItemTitle>
                <HoldMenu.ItemIcon
                  android={{ fontFamily: ANDROID_FONT, glyph: "play_arrow" }}
                  ios="play.fill"
                >
                  ▶
                </HoldMenu.ItemIcon>
              </HoldMenu.Item>
            </HoldMenu.Actions>
          </HoldMenu.Content>
        </HoldMenu.Root>
      </View>

      <View style={[styles.card, { backgroundColor: cardBg }]}>
        <Text style={[styles.heading, { color: textColor }]}>4. Empty Content (silent cancel)</Text>
        <HoldMenu.Root onOpenChange={(open) => setLog(`BUG: empty opened=${open}`)}>
          <HoldMenu.Trigger>
            <View style={[styles.pill, { backgroundColor: dark ? "#2C2F36" : "#F3F4F6" }]}>
              <Text style={{ color: subColor }}>Hold me — no haptic, no menu</Text>
            </View>
          </HoldMenu.Trigger>
          <HoldMenu.Content>
            <HoldMenu.Actions>{null}</HoldMenu.Actions>
          </HoldMenu.Content>
        </HoldMenu.Root>
      </View>

      {Platform.OS !== "web" && (
        <View style={[styles.card, { backgroundColor: cardBg }]}>
          <Text style={[styles.heading, { color: textColor }]}>5. Inner RNGH Tap</Text>
          <HoldMenu.Root onOpenChange={(open) => setLog(`RNGH card open=${open}`)}>
            <HoldMenu.Trigger testID="rngh-card-trigger">
              <View style={[styles.pill, { backgroundColor: dark ? "#2C2F36" : "#F3F4F6" }]}>
                <GestureDetector gesture={rnghTap}>
                  <View style={styles.button} testID="inner-rngh-tap">
                    <Text style={styles.buttonText}>RNGH Tap (short tap vs hold)</Text>
                  </View>
                </GestureDetector>
              </View>
            </HoldMenu.Trigger>
            <HoldMenu.Content>
              <HoldMenu.Actions>
                <HoldMenu.Item onSelect={() => setLog("Picked from RNGH card")}>
                  <HoldMenu.ItemTitle>Confirm</HoldMenu.ItemTitle>
                  <HoldMenu.ItemIcon
                    android={{ fontFamily: ANDROID_FONT, glyph: "check_circle" }}
                    ios="checkmark.circle"
                  >
                    ✓
                  </HoldMenu.ItemIcon>
                </HoldMenu.Item>
              </HoldMenu.Actions>
            </HoldMenu.Content>
          </HoldMenu.Root>
        </View>
      )}

      <Modal
        animationType="slide"
        onRequestClose={() => setModalOpen(false)}
        visible={modalOpen}
      >
        <View style={[styles.modalBody, { backgroundColor: dark ? "#111317" : "#F9FAFB" }]}>
          <Text style={[styles.heading, { color: textColor }]}>Inside React Native &lt;Modal&gt;</Text>
          <Text style={{ color: subColor, marginBottom: 16 }}>
            {Platform.OS === "android"
              ? "Hold the card below, then press Back — the hold menu closes first, not the modal."
              : "Hold the card below, then tap outside or press Escape — the hold menu closes first, not the modal."}
          </Text>
          <HoldMenu.Root onOpenChange={(open) => setLog(`Modal menu open=${open}`)}>
            <HoldMenu.Trigger testID="modal-hold-trigger">
              <View style={[styles.pill, { backgroundColor: "#007AFF" }]}>
                <Text style={styles.tiltedText}>Hold inside Modal</Text>
              </View>
            </HoldMenu.Trigger>
            <HoldMenu.Content>
              <HoldMenu.Reactions>
                <HoldMenu.Reaction emoji="👍" onSelect={() => setLog("Modal 👍")} />
                <HoldMenu.MoreReactions
                  accessibilityLabel="More emoji"
                  onPress={() => setLog("Modal more emoji fallback")}
                  onSelect={(e) => setLog(`Modal picked ${e}`)}
                />
              </HoldMenu.Reactions>
              <HoldMenu.Actions>
                <HoldMenu.Item onSelect={() => setLog("Modal action picked")}>
                  <HoldMenu.ItemTitle>Modal action</HoldMenu.ItemTitle>
                  <HoldMenu.ItemIcon
                    android={{ fontFamily: ANDROID_FONT, glyph: "auto_awesome" }}
                    ios="sparkles"
                  >
                    ✦
                  </HoldMenu.ItemIcon>
                </HoldMenu.Item>
              </HoldMenu.Actions>
            </HoldMenu.Content>
          </HoldMenu.Root>
          <Pressable
            onPress={() => setModalOpen(false)}
            style={[styles.button, { marginTop: 24 }]}
          >
            <Text style={styles.buttonText}>Close Modal</Text>
          </Pressable>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 14, gap: 12 },
  log: { fontSize: 13, fontWeight: "500" },
  card: { borderRadius: 16, padding: 14, gap: 10 },
  heading: { fontSize: 15, fontWeight: "700" },
  btnRow: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  button: {
    backgroundColor: "#007AFF",
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    alignSelf: "flex-start",
  },
  secondaryBtn: { backgroundColor: "#4B5563" },
  buttonText: { color: "#FFFFFF", fontSize: 13, fontWeight: "600" },
  tiltedCard: {
    backgroundColor: "#4F46E5",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 14,
  },
  tiltedText: { color: "#FFFFFF", fontSize: 15, fontWeight: "600" },
  pill: { paddingHorizontal: 14, paddingVertical: 12, borderRadius: 12 },
  modalBody: { flex: 1, padding: 24, paddingTop: 72 },
});
