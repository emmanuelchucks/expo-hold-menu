import type { ReactNode } from "react";
import { useCallback, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { FlashList } from "@shopify/flash-list";
import { useDark } from "./appearance";
import { HoldMenu } from "expo-hold-menu";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ChatMessage } from "./data";
import { INITIAL_MESSAGES } from "./data";
import { MessageMenu } from "./MessageMenu";
import { EmojiSheet } from "./EmojiSheet";

/**
 * Plain KeyboardAvoidingView + FlashList screen with zero hand-written keyboard adapter.
 * Exercises FlashList recycling (`recyclingKey`), a list that jumps as the keyboard goes down with the lift,
 * and native iOS root-snapshot shield on the emoji button.
 */
export function KavFlashScreen(): ReactNode {
  const dark = useDark();
  const insets = useSafeAreaInsets();
  const [messages, setMessages] = useState<ChatMessage[]>(() => INITIAL_MESSAGES.slice(0, 6));
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState("FlashList + plain KeyboardAvoidingView (no adapter)");
  const [sheetTargetId, setSheetTargetId] = useState<string | null>(null);

  const handleReact = useCallback((messageId: string, emoji: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId
          ? { ...m, reactions: { ...m.reactions, [emoji]: !m.reactions[emoji] } }
          : m,
      ),
    );
    setStatus(`Reacted ${emoji} on ${messageId}`);
  }, []);

  const handleTogglePin = useCallback((messageId: string) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === messageId ? { ...m, pinned: !m.pinned } : m)),
    );
  }, []);

  const handleDelete = useCallback((messageId: string) => {
    setMessages((prev) => prev.filter((m) => m.id !== messageId));
  }, []);

  const sendMessage = useCallback(() => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    setMessages((prev) => [
      ...prev,
      {
        id: `kav-${Date.now()}`,
        mine: true,
        sender: "You",
        text: trimmed,
        time: "Now",
        reactions: {},
        canEdit: true,
      },
    ]);
    setDraft("");
  }, [draft]);

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      keyboardVerticalOffset={Platform.OS === "ios" ? 96 : 0}
      style={styles.screen}
    >
      <View
        style={[
          styles.banner,
          {
            backgroundColor: dark ? "#181A1F" : "#F3F4F6",
            borderBottomColor: dark ? "#2A2D34" : "#E5E7EB",
          },
        ]}
      >
        <Text numberOfLines={1} style={[styles.bannerText, { color: dark ? "#D1D5DB" : "#374151" }]}>
          {status}
        </Text>
      </View>

      <FlashList
        contentContainerStyle={styles.listContent}
        data={messages}
        extraData={dark}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => {
          const reactions = Object.entries(item.reactions)
            .filter(([, active]) => active)
            .map(([emoji]) => emoji);
          return (
            <View style={[styles.row, item.mine ? styles.rowMine : styles.rowOther]}>
              <HoldMenu.Root recyclingKey={item.id}>
                <HoldMenu.Trigger style={styles.trigger}>
                  <View
                    testID={`bubble-${item.id}`}
                    style={[
                      styles.bubble,
                      {
                        backgroundColor: item.mine
                          ? dark
                            ? "#0A84FF"
                            : "#007AFF"
                          : dark
                            ? "#24262B"
                            : "#FFFFFF",
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.body,
                        { color: item.mine ? "#FFFFFF" : dark ? "#F3F4F6" : "#111827" },
                      ]}
                    >
                      {item.text}
                    </Text>
                    {reactions.length > 0 && (
                      <Text style={styles.reactions}>{reactions.join(" ")}</Text>
                    )}
                  </View>
                </HoldMenu.Trigger>
                <MessageMenu
                  message={item}
                  onCopy={(m) => setStatus(`Copied ${m.id}`)}
                  onDelete={handleDelete}
                  onEdit={(m) => setDraft(m.text)}
                  onMorePress={(id) => setSheetTargetId(id)}
                  onReact={handleReact}
                  onReply={(m) => setStatus(`Reply to ${m.sender}`)}
                  onTogglePin={handleTogglePin}
                />
              </HoldMenu.Root>
            </View>
          );
        }}
      />

      <View
        style={[
          styles.composer,
          {
            backgroundColor: dark ? "#16181C" : "#FFFFFF",
            borderTopColor: dark ? "#2A2D34" : "#E5E7EB",
            paddingBottom: Math.max(8, insets.bottom),
          },
        ]}
      >
        <TextInput
          onChangeText={setDraft}
          onSubmitEditing={sendMessage}
          placeholder="Plain KAV input…"
          placeholderTextColor={dark ? "#6B7280" : "#9CA3AF"}
          style={[
            styles.input,
            {
              backgroundColor: dark ? "#24262B" : "#F3F4F6",
              color: dark ? "#F9FAFB" : "#111827",
            },
          ]}
          testID="kav-composer"
          value={draft}
        />
        <Pressable onPress={sendMessage} style={styles.sendBtn}>
          <Text style={styles.sendText}>Send</Text>
        </Pressable>
      </View>

      <EmojiSheet
        dark={dark}
        onClose={() => setSheetTargetId(null)}
        onPick={(emoji) => {
          if (sheetTargetId !== null) handleReact(sheetTargetId, emoji);
        }}
        open={sheetTargetId !== null}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  banner: { paddingHorizontal: 14, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  bannerText: { fontSize: 12, fontWeight: "500" },
  listContent: { paddingHorizontal: 12, paddingVertical: 14 },
  row: { width: "100%", flexDirection: "row", marginBottom: 10 },
  rowMine: { justifyContent: "flex-end" },
  rowOther: { justifyContent: "flex-start" },
  trigger: { maxWidth: "82%" },
  bubble: { borderRadius: 18, paddingHorizontal: 13, paddingVertical: 9 },
  body: { fontSize: 15, lineHeight: 21 },
  reactions: { fontSize: 14, marginTop: 4 },
  composer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  input: { flex: 1, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 9, fontSize: 15 },
  sendBtn: {
    backgroundColor: "#007AFF",
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  sendText: { color: "#FFFFFF", fontSize: 14, fontWeight: "600" },
});
