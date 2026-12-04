import { useCallback, useEffect, useRef, useState } from "react";
import {
  Animated,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { HoldMenu, HoldMenuPressable } from "expo-hold-menu";
import type { HoldMenuConfig } from "expo-hold-menu";
import { INITIAL_MESSAGES, QUICK_EMOJIS } from "./data";
import type { ChatMessage } from "./data";

interface ChatScreenProps {
  dark: boolean;
  headerHeight?: number;
  keyboardPaused?: boolean;
  onLog: (event: string) => void;
}

function ReactionChip({
  emoji,
  animateIn,
  backgroundColor,
}: {
  emoji: string;
  animateIn: boolean;
  backgroundColor: string;
}) {
  const scale = useRef(new Animated.Value(animateIn ? 0.3 : 1)).current;

  useEffect(() => {
    if (!animateIn) return;
    Animated.spring(scale, {
      toValue: 1,
      friction: 6,
      tension: 260,
      useNativeDriver: true,
    }).start();
  }, [animateIn, scale]);

  return (
    <Animated.View style={[styles.reactionChip, { backgroundColor, transform: [{ scale }] }]}>
      <Text style={styles.reactionEmoji}>{emoji}</Text>
    </Animated.View>
  );
}

export function ChatScreen({
  dark,
  headerHeight = 96,
  keyboardPaused = false,
  onLog,
}: ChatScreenProps) {
  const insets = useSafeAreaInsets();
  const [messages, setMessages] = useState<ChatMessage[]>(INITIAL_MESSAGES);
  const [animatedReactions, setAnimatedReactions] = useState<Record<string, boolean>>({});
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [draft, setDraft] = useState("");
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  useEffect(() => {
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const showSub = Keyboard.addListener(showEvent, () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener(hideEvent, () => setKeyboardVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const toggleExpanded = useCallback(
    (msgId: string) => {
      setExpandedIds((prev) => {
        const next = !prev[msgId];
        onLog(`${next ? "Expanded" : "Collapsed"} ${msgId}`);
        return { ...prev, [msgId]: next };
      });
    },
    [onLog],
  );

  const toggleReaction = useCallback(
    (msgId: string, emoji: string) => {
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== msgId) return m;
          const next = { ...m.reactions };
          const adding = !next[emoji];
          if (next[emoji]) {
            delete next[emoji];
          } else {
            next[emoji] = true;
          }
          if (adding) {
            setAnimatedReactions((ar) => ({ ...ar, [`${msgId}:${emoji}`]: true }));
          }
          return { ...m, reactions: next };
        }),
      );
      onLog(`Reacted ${emoji} on ${msgId}`);
    },
    [onLog],
  );

  const togglePin = useCallback(
    (msgId: string) => {
      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, pinned: !m.pinned } : m)),
      );
      onLog(`Toggled pin on ${msgId}`);
    },
    [onLog],
  );

  const deleteMessage = useCallback(
    (msgId: string) => {
      setMessages((prev) => prev.filter((m) => m.id !== msgId));
      onLog(`Deleted ${msgId}`);
    },
    [onLog],
  );

  const sendDraft = useCallback(() => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    const id = `msg-${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      {
        id,
        mine: true,
        sender: "You",
        text: replyingTo ? `↪ ${replyingTo.sender}: ${trimmed}` : trimmed,
        time: "Now",
        reactions: {},
        canEdit: true,
      },
    ]);
    setDraft("");
    setReplyingTo(null);
    onLog(`Sent ${id}`);
  }, [draft, onLog, replyingTo]);

  const buildMenu = useCallback(
    (msg: ChatMessage): HoldMenuConfig => {
      const selected = Object.keys(msg.reactions);
      return {
        reactions: {
          emojis: [...QUICK_EMOJIS],
          selected,
          moreButton: "native",
          onSelect: ({ emoji }) => toggleReaction(msg.id, emoji),
          onMorePress: () => onLog(`More emoji pressed on ${msg.id}`),
        },
        actions: [
          {
            id: "primary",
            items: [
              {
                id: "reply",
                title: "Reply",
                icon: { ios: "arrowshape.turn.up.left", android: "reply", web: "↩" },
                onPress: () => {
                  setReplyingTo(msg);
                  onLog(`Reply to ${msg.id}`);
                },
              },
              {
                id: "copy",
                title: "Copy",
                icon: { ios: "doc.on.doc", android: "copy", web: "⧉" },
                onPress: () => onLog(`Copied ${msg.id}`),
              },
              {
                id: "pin",
                title: msg.pinned ? "Unpin" : "Pin",
                checked: msg.pinned,
                icon: { ios: msg.pinned ? "pin.slash" : "pin", android: msg.pinned ? "unpin" : "pin", web: "📌" },
                onPress: () => togglePin(msg.id),
              },
              ...(msg.canEdit
                ? [
                    {
                      id: "edit",
                      title: "Edit",
                      icon: { ios: "pencil", android: "edit" as const, web: "✎" },
                      onPress: () => onLog(`Edit ${msg.id}`),
                    },
                  ]
                : []),
            ],
          },
          {
            id: "danger",
            items: [
              {
                id: "delete",
                title: "Delete",
                role: "destructive",
                icon: { ios: "trash", android: "delete", web: "🗑" },
                onPress: () => deleteMessage(msg.id),
              },
            ],
          },
        ],
      };
    },
    [deleteMessage, onLog, togglePin, toggleReaction],
  );

  const bg = dark ? "#0D0E12" : "#F2F4F7";
  const incomingBg = dark ? "#1E2028" : "#FFFFFF";
  const incomingText = dark ? "#F3F4F6" : "#111827";
  const outgoingBg = dark ? "#2563EB" : "#007AFF";
  const metaColor = dark ? "#9CA3AF" : "#6B7280";
  const inputBg = dark ? "#181A20" : "#FFFFFF";
  const borderColor = dark ? "#2B2E38" : "#E5E7EB";

  return (
    <KeyboardAvoidingView
      behavior="padding"
      enabled={!keyboardPaused}
      keyboardVerticalOffset={insets.top + headerHeight}
      style={[styles.container, { backgroundColor: bg }]}
    >
      <FlatList
        contentContainerStyle={styles.listContent}
        data={messages}
        keyExtractor={(item) => item.id}
        showsVerticalScrollIndicator={false}
        renderItem={({ item }) => {
          const reactionKeys = Object.keys(item.reactions);
          return (
            <View style={[styles.row, item.mine ? styles.rowMine : styles.rowTheirs]}>
              <HoldMenu
                alignment={item.mine ? "trailing" : "leading"}
                getMenu={() => buildMenu(item)}
                itemKey={item.id}
                onClose={(reason) => onLog(`Closed ${item.id} (${reason})`)}
                onOpen={() => onLog(`Opened ${item.id}`)}
              >
                <HoldMenuPressable
                  onPress={() => onLog(`Tapped ${item.id}`)}
                  style={[
                    styles.bubble,
                    {
                      backgroundColor: item.mine ? outgoingBg : incomingBg,
                    },
                  ]}
                >
                  {!item.mine && (
                    <Text style={[styles.sender, { color: dark ? "#93C5FD" : "#2563EB" }]}>
                      {item.sender}
                    </Text>
                  )}
                  <Text
                    numberOfLines={item.collapsible && !expandedIds[item.id] ? 6 : undefined}
                    style={[styles.body, { color: item.mine ? "#FFFFFF" : incomingText }]}
                  >
                    {item.text}
                  </Text>
                  {item.collapsible && (
                    <HoldMenuPressable
                      hitSlop={6}
                      onPress={() => toggleExpanded(item.id)}
                      style={styles.readMoreBtn}
                    >
                      <Text
                        style={[
                          styles.readMoreText,
                          { color: item.mine ? "#DBEAFE" : dark ? "#93C5FD" : "#2563EB" },
                        ]}
                      >
                        {expandedIds[item.id] ? "Show less" : "Read more"}
                      </Text>
                    </HoldMenuPressable>
                  )}
                  <View style={styles.metaRow}>
                    {item.pinned && (
                      <Text style={[styles.meta, { color: item.mine ? "#DBEAFE" : metaColor }]}>
                        Pinned ·{" "}
                      </Text>
                    )}
                    <Text style={[styles.meta, { color: item.mine ? "#DBEAFE" : metaColor }]}>
                      {item.time}
                    </Text>
                  </View>
                  {reactionKeys.length > 0 && (
                    <View style={styles.reactionRow}>
                      {reactionKeys.map((emoji) => (
                        <ReactionChip
                          animateIn={Boolean(animatedReactions[`${item.id}:${emoji}`])}
                          backgroundColor={dark ? "#2C2F3A" : "#EEF2FF"}
                          emoji={emoji}
                          key={emoji}
                        />
                      ))}
                    </View>
                  )}
                </HoldMenuPressable>
              </HoldMenu>
            </View>
          );
        }}
      />

      {replyingTo && (
        <View style={[styles.replyBar, { backgroundColor: inputBg, borderTopColor: borderColor }]}>
          <Text numberOfLines={1} style={[styles.replyText, { color: incomingText }]}>
            Replying to {replyingTo.sender}: {replyingTo.text}
          </Text>
          <Pressable onPress={() => setReplyingTo(null)}>
            <Text style={styles.replyCancel}>✕</Text>
          </Pressable>
        </View>
      )}

      <View
        style={[
          styles.composer,
          {
            backgroundColor: inputBg,
            borderTopColor: borderColor,
            paddingBottom: keyboardVisible ? 10 : Math.max(10, insets.bottom),
          },
        ]}
      >
        <TextInput
          onChangeText={setDraft}
          onSubmitEditing={sendDraft}
          placeholder="Message"
          placeholderTextColor={metaColor}
          returnKeyType="send"
          style={[styles.input, { color: incomingText, borderColor }]}
          value={draft}
        />
        <Pressable onPress={sendDraft} style={styles.sendBtn}>
          <Text style={styles.sendText}>Send</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  listContent: { padding: 16, gap: 18, paddingBottom: 28 },
  row: { flexDirection: "row" },
  rowMine: { justifyContent: "flex-end" },
  rowTheirs: { justifyContent: "flex-start" },
  bubble: {
    maxWidth: 292,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 10,
    shadowColor: "#000",
    shadowOpacity: 0.06,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  sender: { fontSize: 12, fontWeight: "600", marginBottom: 3 },
  body: { fontSize: 15, lineHeight: 21 },
  readMoreBtn: { alignSelf: "flex-start", paddingVertical: 4 },
  readMoreText: { fontSize: 13, fontWeight: "700" },
  metaRow: { flexDirection: "row", justifyContent: "flex-end", marginTop: 4 },
  meta: { fontSize: 11 },
  reactionRow: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 6 },
  reactionChip: { borderRadius: 12, paddingHorizontal: 7, paddingVertical: 2 },
  reactionEmoji: { fontSize: 14 },
  replyBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  replyText: { fontSize: 13, flex: 1, marginRight: 10 },
  replyCancel: { fontSize: 15, color: "#6B7280", paddingHorizontal: 6 },
  composer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  input: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
    fontSize: 15,
  },
  sendBtn: {
    backgroundColor: "#007AFF",
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  sendText: { color: "#FFFFFF", fontWeight: "600", fontSize: 14 },
});
