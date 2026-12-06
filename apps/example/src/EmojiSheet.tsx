import type { ReactNode } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { EXTRA_EMOJIS } from "./data";

export interface EmojiSheetProps {
  open: boolean;
  dark: boolean;
  onPick: (emoji: string) => void;
  onClose: () => void;
}

// The app's own picker, opened by `HoldMenu.MoreReactions` where the phone has no system one.
export function EmojiSheet({ open, dark, onPick, onClose }: EmojiSheetProps): ReactNode {
  const insets = useSafeAreaInsets();
  return (
    <Modal animationType="slide" onRequestClose={onClose} transparent visible={open}>
      <Pressable accessibilityLabel="Close" onPress={onClose} style={styles.backdrop} />
      <View
        accessibilityLabel="Emoji picker"
        style={[
          styles.sheet,
          { paddingBottom: 18 + insets.bottom, backgroundColor: dark ? "#1C1E22" : "#FFFFFF" },
        ]}
      >
        <View style={[styles.grabber, { backgroundColor: dark ? "rgba(255,255,255,0.22)" : "rgba(0,0,0,0.18)" }]} />
        <View style={styles.grid}>
          {EXTRA_EMOJIS.map((emoji) => (
            <Pressable
              accessibilityLabel={emoji}
              accessibilityRole="button"
              key={emoji}
              onPress={() => {
                onPick(emoji);
                onClose();
              }}
              style={[styles.cell, { backgroundColor: dark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.04)" }]}
              testID={`sheet-emoji-${emoji}`}
            >
              <Text style={styles.emoji}>{emoji}</Text>
            </Pressable>
          ))}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.36)" },
  sheet: { borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18 },
  grabber: { width: 36, height: 4, borderRadius: 99, alignSelf: "center", marginBottom: 14 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  cell: { width: "23%", flexGrow: 1, height: 46, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  emoji: { fontSize: 24 },
});
