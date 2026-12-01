import { useCallback, useRef, useState } from "react";
import { FlatList, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { closeNextHoldMenuAfter, dismissAllHoldMenus, HoldMenu } from "expo-hold-menu";
import { QUICK_EMOJIS } from "./data";

interface StressLabScreenProps {
  dark: boolean;
  onLog: (event: string) => void;
}

const INVERTED_ITEMS = [
  { id: "inv-1", text: "Inverted list row #1 — verify snapshot is upright, never upside-down." },
  { id: "inv-2", text: "Inverted list row #2 — trailing alignment inside inverted FlatList." },
];

export function StressLabScreen({ dark, onLog }: StressLabScreenProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [armed50ms, setArmed50ms] = useState(false);
  const armedRef = useRef(false);

  const handleOpenForRace = useCallback(
    (label: string) => {
      if (!armedRef.current) return;
      armedRef.current = false;
      setArmed50ms(false);
      setTimeout(() => {
        void dismissAllHoldMenus();
        onLog(`50 ms auto-close fired on ${label}`);
      }, 50);
    },
    [onLog],
  );

  const bg = dark ? "#0D0E12" : "#F2F4F7";
  const cardBg = dark ? "#181A20" : "#FFFFFF";
  const text = dark ? "#F3F4F6" : "#111827";
  const subtext = dark ? "#9CA3AF" : "#6B7280";

  const standardActions = (label: string) => [
    { id: "ok", title: `Confirm (${label})`, icon: { ios: "checkmark.circle", android: "check" as const }, onPress: () => onLog(`Picked ${label}`) },
    { id: "del", title: "Delete", role: "destructive" as const, icon: { ios: "trash", android: "delete" as const }, onPress: () => onLog(`Deleted ${label}`) },
  ];

  return (
    <ScrollView contentContainerStyle={styles.content} style={[styles.container, { backgroundColor: bg }]}>
      <Text style={[styles.heading, { color: text }]}>1. Inverted FlatList (ScaleY -1 × -1)</Text>
      <View style={[styles.invertedBox, { backgroundColor: cardBg }]}>
        <FlatList
          data={INVERTED_ITEMS}
          inverted
          keyExtractor={(item) => item.id}
          nestedScrollEnabled
          renderItem={({ item, index }) => (
            <View style={styles.invertedRow}>
              <HoldMenu
                actions={standardActions(item.id)}
                alignment={index === 1 ? "trailing" : "leading"}
                itemKey={item.id}
                onOpen={() => handleOpenForRace(item.id)}
                reactions={{
                  emojis: [...QUICK_EMOJIS],
                  onSelect: ({ emoji }) => onLog(`Inverted ${item.id} reacted ${emoji}`),
                }}
              >
                <View style={[styles.bubble, { backgroundColor: index === 1 ? "#2563EB" : "#374151" }]}>
                  <Text style={styles.bubbleText}>{item.text}</Text>
                </View>
              </HoldMenu>
            </View>
          )}
        />
      </View>

      <Text style={[styles.heading, { color: text }]}>2. React Native Modal Host</Text>
      <Pressable onPress={() => setModalOpen(true)} style={styles.btn}>
        <Text style={styles.btnText}>Open RN Modal with HoldMenu</Text>
      </Pressable>

      <Text style={[styles.heading, { color: text }]}>3. Mid-Open 50 ms Teardown Race</Text>
      <Pressable
        onPress={() => {
          closeNextHoldMenuAfter(50);
          armedRef.current = true;
          setArmed50ms(true);
          onLog("Armed 50 ms auto-close — hold any item below now");
        }}
        style={[styles.btn, { backgroundColor: armed50ms ? "#B45309" : "#D97706" }]}
      >
        <Text style={styles.btnText}>
          {armed50ms ? "Armed! Now hold any item on this tab" : "Arm 50 ms Auto-Close on Next Hold"}
        </Text>
      </Pressable>

      <Text style={[styles.heading, { color: text }]}>4. Null Opt-Out & Disabled</Text>
      <View style={styles.rowPair}>
        <HoldMenu getMenu={() => null} itemKey="stress-null">
          <View style={[styles.smallCard, { backgroundColor: cardBg }]}>
            <Text style={[styles.cardTitle, { color: text }]}>getMenu() → null</Text>
            <Text style={[styles.cardSub, { color: subtext }]}>Must cancel cleanly</Text>
          </View>
        </HoldMenu>
        <HoldMenu actions={standardActions("disabled")} disabled itemKey="stress-disabled">
          <View style={[styles.smallCard, { backgroundColor: cardBg }]}>
            <Text style={[styles.cardTitle, { color: text }]}>disabled=true</Text>
            <Text style={[styles.cardSub, { color: subtext }]}>No lift or overlay</Text>
          </View>
        </HoldMenu>
      </View>

      <Text style={[styles.heading, { color: text }]}>5. Tall Message (Shrink / Cut Placement + Bounded Capture)</Text>
      <HoldMenu
        actions={standardActions("tall")}
        itemKey="stress-tall"
        onOpen={() => handleOpenForRace("tall")}
        reactions={{
          emojis: [...QUICK_EMOJIS],
          onSelect: ({ emoji }) => onLog(`Tall message reacted ${emoji}`),
        }}
      >
        <View style={[styles.tallCard, { backgroundColor: cardBg }]}>
          <Text style={[styles.cardTitle, { color: text }]}>Tall Message (1200 pt)</Text>
          <Text style={[styles.cardSub, { color: subtext }]}>
            Tests bounded strip capture and shrink/cut placement without clipping or OOM.
          </Text>
          {Array.from({ length: 24 }, (_, idx) => (
            <Text key={idx} style={[styles.tallLine, { color: text }]}>
              Line {idx + 1}: Long-press anywhere on this tall card to verify bounded snapshot & placement.
            </Text>
          ))}
        </View>
      </HoldMenu>

      <Modal animationType="slide" onRequestClose={() => setModalOpen(false)} visible={modalOpen}>
        <View style={[styles.modalRoot, { backgroundColor: bg }]}>
          <Text style={[styles.heading, { color: text }]}>Inside React Native Modal</Text>
          <Text style={[styles.cardSub, { color: subtext }]}>
            Hold menu must render ABOVE this modal window, never hidden behind it.
          </Text>
          <HoldMenu
            actions={standardActions("modal")}
            itemKey="stress-modal-item"
            onOpen={() => handleOpenForRace("modal")}
            reactions={{
              emojis: [...QUICK_EMOJIS],
              onSelect: ({ emoji }) => onLog(`Modal reacted ${emoji}`),
            }}
            style={styles.modalBubbleWrapper}
          >
            <View style={[styles.bubble, { backgroundColor: "#007AFF" }]}>
              <Text style={styles.bubbleText}>Long-press me inside Modal!</Text>
            </View>
          </HoldMenu>
          <Pressable onPress={() => setModalOpen(false)} style={styles.btn}>
            <Text style={styles.btnText}>Close Modal</Text>
          </Pressable>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 12, paddingBottom: 40 },
  heading: { fontSize: 15, fontWeight: "700", marginTop: 8 },
  invertedBox: { height: 190, borderRadius: 14, padding: 10 },
  invertedRow: { marginVertical: 6 },
  bubble: { borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10 },
  bubbleText: { color: "#FFFFFF", fontSize: 14, lineHeight: 20 },
  btn: {
    backgroundColor: "#2563EB",
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    alignItems: "center",
  },
  btnText: { color: "#FFFFFF", fontWeight: "600", fontSize: 14 },
  rowPair: { flexDirection: "row", gap: 10 },
  smallCard: { flex: 1, borderRadius: 14, padding: 14, gap: 4 },
  cardTitle: { fontSize: 14, fontWeight: "600" },
  cardSub: { fontSize: 12, lineHeight: 17 },
  tallCard: { borderRadius: 16, padding: 16, gap: 10 },
  tallLine: { fontSize: 13, lineHeight: 20 },
  modalRoot: { flex: 1, paddingTop: 80, paddingHorizontal: 20, gap: 12 },
  modalBubbleWrapper: { marginVertical: 20 },
});
