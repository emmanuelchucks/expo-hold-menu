import type { ComponentRef, ReactNode } from "react";
import { useMemo, useRef, useState } from "react";
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { dismissHoldMenu, HoldMenu, useHoldMenu } from "expo-hold-menu";
import type { HoldMenuHandle } from "expo-hold-menu";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { useDark } from "./appearance";
import { QUICK_EMOJIS } from "./data";


/**
 * Edge-case verification lab:
 * - HoldMenu inside a React Native <Modal> (Android Back + iOS modal VC), with a Reply that focuses the
 *   modal's composer and a Delete that removes the trigger
 * - Trigger with user `style.transform` (Android inner GroupView container)
 * - Programmatic ref `open()` + global `dismissHoldMenu()`
 * - Empty Content silent cancellation
 * - Inner RNGH Gesture.Tap() coexistence
 * - A menu opened only from its own button (`disabled` trigger + `open()`)
 * - A newer open replacing a menu that's open, or closing with a pick
 * - `disabled` turning on mid-press
 * - A reaction arriving while the menu is open, on a bar whose parts carry the app's class names
 * - An actions-only menu whose first action is unavailable (where screen-reader focus starts)
 */
function MenuButton(): ReactNode {
  const { open } = useHoldMenu();
  return (
    <Pressable
      accessibilityLabel="Message options"
      accessibilityRole="button"
      onPress={() => void open()}
      style={styles.button}
      testID="button-only-open"
    >
      <Text style={styles.buttonText}>⋯</Text>
    </Pressable>
  );
}

export function LabScreen(): ReactNode {
  const dark = useDark();
  const [modalOpen, setModalOpen] = useState(false);
  const [modalCardShown, setModalCardShown] = useState(true);
  const modalComposerRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [log, setLog] = useState("Ready");
  const programmaticRef = useRef<HoldMenuHandle>(null);
  const replaceRefs = { A: useRef<HoldMenuHandle>(null), B: useRef<HoldMenuHandle>(null) };
  const [replaceLog, setReplaceLog] = useState<string[]>([]);
  const noteReplace = (entry: string) => setReplaceLog((prev) => [...prev, entry]);
  const [turnedOff, setTurnedOff] = useState(false);
  const [liveReacted, setLiveReacted] = useState(false);
  const liveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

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
          onPress={() => {
            setModalCardShown(true);
            setModalOpen(true);
          }}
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
                  md="check_circle"
                  sf="checkmark.circle"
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
                  md="play_arrow"
                  sf="play.fill"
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

      <View style={[styles.card, { backgroundColor: cardBg }]}>
        <Text style={[styles.heading, { color: textColor }]}>5. Opens only from its button</Text>
        <HoldMenu.Root>
          <View style={styles.btnRow}>
            <HoldMenu.Trigger disabled testID="button-only-trigger">
              <View style={[styles.pill, { backgroundColor: dark ? "#2C2F36" : "#F3F4F6" }]}>
                <Text style={{ color: subColor }}>Holding me does nothing</Text>
              </View>
            </HoldMenu.Trigger>
            <MenuButton />
          </View>
          <HoldMenu.Content>
            <HoldMenu.Actions>
              <HoldMenu.Item onSelect={() => setLog("Picked from button-only menu")}>
                <HoldMenu.ItemTitle>Forward</HoldMenu.ItemTitle>
                <HoldMenu.ItemIcon md="forward" sf="arrowshape.turn.up.forward">
                  ➜
                </HoldMenu.ItemIcon>
              </HoldMenu.Item>
            </HoldMenu.Actions>
          </HoldMenu.Content>
        </HoldMenu.Root>
      </View>

      <View style={[styles.card, { backgroundColor: cardBg }]}>
        <Text style={[styles.heading, { color: textColor }]}>6. A newer open replaces this one</Text>
        <Pressable
          onPress={() => {
            setReplaceLog([]);
            void replaceRefs.A.current?.open();
            setTimeout(() => void replaceRefs.B.current?.open(), 1500);
          }}
          style={styles.button}
          testID="replace-btn"
        >
          <Text style={styles.buttonText}>Open A, then B 1.5 s later</Text>
        </Pressable>
        <Text style={{ color: subColor }} testID="replace-log">
          {replaceLog.length > 0 ? replaceLog.join(" › ") : "Pick from A just before B opens, or don't"}
        </Text>
        <View style={styles.btnRow}>
          {(["A", "B"] as const).map((name) => (
            <HoldMenu.Root
              key={name}
              onOpenChange={(open) => noteReplace(`${name} ${open ? "open" : "closed"}`)}
              ref={replaceRefs[name]}
            >
              <HoldMenu.Trigger testID={`replace-${name}`}>
                <View style={[styles.pill, { backgroundColor: dark ? "#2C2F36" : "#F3F4F6" }]}>
                  <Text style={{ color: textColor }}>Menu {name}</Text>
                </View>
              </HoldMenu.Trigger>
              <HoldMenu.Content>
                <HoldMenu.Actions>
                  <HoldMenu.Item onSelect={() => noteReplace(`${name} picked`)} testID={`replace-pick-${name}`}>
                    <HoldMenu.ItemTitle>Pick from {name}</HoldMenu.ItemTitle>
                  </HoldMenu.Item>
                </HoldMenu.Actions>
              </HoldMenu.Content>
            </HoldMenu.Root>
          ))}
        </View>
      </View>

      <View style={[styles.card, { backgroundColor: cardBg }]}>
        <Text style={[styles.heading, { color: textColor }]}>7. Turns off 0.25 s into a hold</Text>
        <View style={styles.btnRow}>
          <HoldMenu.Root onOpenChange={(open) => setLog(open ? "BUG: opened after turning off" : "Turned-off card closed")}>
            <HoldMenu.Trigger
              disabled={turnedOff}
              onTouchStart={() => setTimeout(() => setTurnedOff(true), 250)}
              testID="turns-off-trigger"
            >
              <View style={[styles.pill, { backgroundColor: dark ? "#2C2F36" : "#F3F4F6" }]}>
                <Text style={{ color: subColor }}>
                  {turnedOff ? "Off: holding does nothing" : "Hold me: I turn off mid-press"}
                </Text>
              </View>
            </HoldMenu.Trigger>
            <HoldMenu.Content>
              <HoldMenu.Actions>
                <HoldMenu.Item onSelect={() => setLog("BUG: picked from a turned-off card")}>
                  <HoldMenu.ItemTitle>Forward</HoldMenu.ItemTitle>
                </HoldMenu.Item>
              </HoldMenu.Actions>
            </HoldMenu.Content>
          </HoldMenu.Root>
          <Pressable onPress={() => setTurnedOff(false)} style={[styles.button, styles.secondaryBtn]} testID="turns-off-reset">
            <Text style={styles.buttonText}>Turn back on</Text>
          </Pressable>
        </View>
      </View>

      <View style={[styles.card, { backgroundColor: cardBg }]}>
        <Text style={[styles.heading, { color: textColor }]}>8. A friend reacts 🙏 while it's open</Text>
        <HoldMenu.Root
          onOpenChange={(open) => {
            if (liveTimer.current !== null) clearTimeout(liveTimer.current);
            liveTimer.current = open ? setTimeout(() => setLiveReacted(true), 1000) : null;
            if (!open) setLiveReacted(false);
          }}
        >
          <HoldMenu.Trigger tabIndex={0} testID="live-trigger">
            <View style={[styles.pill, { backgroundColor: dark ? "#2C2F36" : "#F3F4F6" }]}>
              <Text style={{ color: textColor }}>Hold me: 🙏 turns on 1 s after I open</Text>
            </View>
          </HoldMenu.Trigger>
          <HoldMenu.Content testID="live-menu">
            {/* Class names the Web tests give a look to, as an app's stylesheet or Tailwind would. */}
            <HoldMenu.Reactions className="lab-bar">
              {QUICK_EMOJIS.map((emoji) => (
                <HoldMenu.Reaction
                  className="lab-cell"
                  emoji={emoji}
                  key={emoji}
                  onSelect={() => setLog(`Live card reacted ${emoji}`)}
                  selected={liveReacted && emoji === "🙏"}
                  testID={`live-${emoji}`}
                />
              ))}
              <HoldMenu.MoreReactions
                accessibilityLabel="More emoji"
                className="lab-cell"
                onSelect={() => setLog("Live card: more emoji")}
                testID="live-more"
              />
            </HoldMenu.Reactions>
            <HoldMenu.Actions>
              <HoldMenu.Item onSelect={() => setLog("Live card replied")}>
                <HoldMenu.ItemTitle>Reply</HoldMenu.ItemTitle>
              </HoldMenu.Item>
            </HoldMenu.Actions>
          </HoldMenu.Content>
        </HoldMenu.Root>
      </View>

      {Platform.OS !== "web" && (
        <View style={[styles.card, { backgroundColor: cardBg }]}>
          <Text style={[styles.heading, { color: textColor }]}>9. Inner RNGH Tap</Text>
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
                    md="check_circle"
                    sf="checkmark.circle"
                  >
                    ✓
                  </HoldMenu.ItemIcon>
                </HoldMenu.Item>
              </HoldMenu.Actions>
            </HoldMenu.Content>
          </HoldMenu.Root>
        </View>
      )}

      <View style={[styles.card, { backgroundColor: cardBg }]}>
        <Text style={[styles.heading, { color: textColor }]}>9. Actions only, the first unavailable</Text>
        <HoldMenu.Root>
          <HoldMenu.Trigger accessible testID="actions-only-trigger">
            <View style={[styles.pill, { backgroundColor: dark ? "#2C2F36" : "#F3F4F6" }]}>
              <Text style={{ color: textColor }}>Hold me: Forward is unavailable</Text>
            </View>
          </HoldMenu.Trigger>
          <HoldMenu.Content>
            <HoldMenu.Actions>
              <HoldMenu.Item disabled onSelect={() => setLog("BUG: picked an unavailable action")} testID="action-forward">
                <HoldMenu.ItemTitle>Forward</HoldMenu.ItemTitle>
                <HoldMenu.ItemIcon md="forward" sf="arrowshape.turn.up.forward">
                  ➜
                </HoldMenu.ItemIcon>
              </HoldMenu.Item>
              <HoldMenu.Item onSelect={() => setLog("Picked Save")} testID="action-save">
                <HoldMenu.ItemTitle>Save</HoldMenu.ItemTitle>
                <HoldMenu.ItemIcon md="bookmark" sf="bookmark">
                  ★
                </HoldMenu.ItemIcon>
              </HoldMenu.Item>
            </HoldMenu.Actions>
          </HoldMenu.Content>
        </HoldMenu.Root>
      </View>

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
          {modalCardShown ? (
            <HoldMenu.Root onOpenChange={(open) => setLog(`Modal menu open=${open}`)}>
              <HoldMenu.Trigger accessible testID="modal-hold-trigger">
                <View style={[styles.pill, { backgroundColor: "#007AFF" }]}>
                  <Text style={styles.tiltedText}>Hold inside Modal</Text>
                </View>
              </HoldMenu.Trigger>
              <HoldMenu.Content>
                <HoldMenu.Reactions>
                  <HoldMenu.Reaction emoji="👍" onSelect={() => setLog("Modal 👍")} />
                  <HoldMenu.EmojiPicker
                    accessibilityLabel="More emoji"
                    onSelect={(e) => setLog(`Modal picked ${e}`)}
                  />
                  <HoldMenu.MoreReactions
                    accessibilityLabel="More emoji"
                    onSelect={() => setLog("Modal more emoji fallback")}
                  />
                </HoldMenu.Reactions>
                <HoldMenu.Actions>
                  <HoldMenu.Item onSelect={() => setLog("Modal action picked")}>
                    <HoldMenu.ItemTitle>Modal action</HoldMenu.ItemTitle>
                    <HoldMenu.ItemIcon
                      md="auto_awesome"
                      sf="sparkles"
                    >
                      ✦
                    </HoldMenu.ItemIcon>
                  </HoldMenu.Item>
                  <HoldMenu.Item onSelect={() => modalComposerRef.current?.focus()} testID="action-modal-reply">
                    <HoldMenu.ItemTitle>Reply</HoldMenu.ItemTitle>
                    <HoldMenu.ItemIcon md="reply" sf="arrowshape.turn.up.backward" />
                  </HoldMenu.Item>
                  <HoldMenu.Item destructive onSelect={() => setModalCardShown(false)} testID="action-modal-delete">
                    <HoldMenu.ItemTitle>Delete</HoldMenu.ItemTitle>
                    <HoldMenu.ItemIcon md="delete" sf="trash" />
                  </HoldMenu.Item>
                </HoldMenu.Actions>
              </HoldMenu.Content>
            </HoldMenu.Root>
          ) : (
            <Pressable
              onPress={() => setModalCardShown(true)}
              style={styles.button}
              testID="modal-restore"
            >
              <Text style={styles.buttonText}>Deleted: put the card back</Text>
            </Pressable>
          )}
          <TextInput
            accessibilityLabel="Reply in modal"
            placeholder="Reply…"
            placeholderTextColor={subColor}
            ref={modalComposerRef}
            style={[styles.modalComposer, { color: textColor, borderColor: subColor }]}
            testID="modal-composer"
          />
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
  btnRow: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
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
  modalComposer: { borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8, marginTop: 24 },
});
