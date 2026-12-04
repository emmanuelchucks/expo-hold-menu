import { createElement, useCallback, useEffect, useRef, useState } from "react";
import {
  Animated,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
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

const EXTRA_WEB_EMOJIS = [
  "🔥", "🎉", "🙌", "👏", "💯", "🚀", "🥳", "😎",
  "🤔", "🤯", "😴", "🫶", "✨", "⚡", "🎯", "💡",
  "🌍", "☕", "🍛", "⚽", "🎵", "📸", "🛠️", "🧠",
] as const;

type WebIconName = "reply" | "copy" | "pin" | "unpin" | "edit" | "delete";

const WEB_ICON_PATHS: Record<WebIconName, string[]> = {
  reply: ["M9 17l-5-5 5-5", "M20 18v-2a4 4 0 0 0-4-4H4"],
  copy: [
    "M8 8m0 2a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2z",
    "M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2",
  ],
  pin: ["M12 17v5", "M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16h14v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1h.5a.5.5 0 0 0 .5-.5v-1a.5.5 0 0 0-.5-.5h-9a.5.5 0 0 0-.5.5v1a.5.5 0 0 0 .5.5H8a1 1 0 0 1 1 1z"],
  unpin: ["M12 17v5", "M2 2l20 20", "M9 9v1.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16h11", "M15 9.34V7a1 1 0 0 1 1-1h.5a.5.5 0 0 0 .5-.5v-1a.5.5 0 0 0-.5-.5h-8.17"],
  edit: ["M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"],
  delete: ["M3 6h18", "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6", "M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"],
};

function webActionIcon(name: WebIconName) {
  if (Platform.OS !== "web") return undefined;
  return createElement(
    "svg",
    {
      width: 16,
      height: 16,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 1.85,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      "aria-hidden": true,
    },
    ...WEB_ICON_PATHS[name].map((d, i) => createElement("path", { key: i, d })),
  );
}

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
  const [webEmojiTargetId, setWebEmojiTargetId] = useState<string | null>(null);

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
          onMorePress: () => {
            if (Platform.OS === "web") {
              setWebEmojiTargetId(msg.id);
            }
            onLog(`More emoji pressed on ${msg.id}`);
          },
        },
        actions: [
          {
            id: "primary",
            items: [
              {
                id: "reply",
                title: "Reply",
                icon: { ios: "arrowshape.turn.up.left", android: "reply", web: webActionIcon("reply") },
                onPress: () => {
                  setReplyingTo(msg);
                  onLog(`Reply to ${msg.id}`);
                },
              },
              {
                id: "copy",
                title: "Copy",
                icon: { ios: "doc.on.doc", android: "copy", web: webActionIcon("copy") },
                onPress: () => {
                  if (Platform.OS === "web") {
                    const nav = globalThis.navigator as { clipboard?: { writeText?: (t: string) => Promise<void> } } | undefined;
                    void nav?.clipboard?.writeText?.(msg.text).catch(() => {});
                  }
                  onLog(`Copied ${msg.id}`);
                },
              },
              {
                id: "pin",
                title: msg.pinned ? "Unpin" : "Pin",
                checked: msg.pinned,
                icon: {
                  ios: msg.pinned ? "pin.slash" : "pin",
                  android: msg.pinned ? "unpin" : "pin",
                  web: webActionIcon(msg.pinned ? "unpin" : "pin"),
                },
                onPress: () => togglePin(msg.id),
              },
              ...(msg.canEdit
                ? [
                    {
                      id: "edit",
                      title: "Edit",
                      icon: { ios: "pencil", android: "edit" as const, web: webActionIcon("edit") },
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
                icon: { ios: "trash", android: "delete", web: webActionIcon("delete") },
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

      {Platform.OS === "web" && (
        <Modal
          animationType="fade"
          onRequestClose={() => setWebEmojiTargetId(null)}
          transparent
          visible={webEmojiTargetId !== null}
        >
          <Pressable
            onPress={() => setWebEmojiTargetId(null)}
            style={styles.webEmojiBackdrop}
          >
            <Pressable
              onPress={(e) => e.stopPropagation()}
              style={[
                styles.webEmojiCard,
                { backgroundColor: incomingBg, borderColor },
              ]}
            >
              <View style={styles.webEmojiHeader}>
                <Text style={[styles.webEmojiTitle, { color: incomingText }]}>
                  Pick a reaction
                </Text>
                <Pressable onPress={() => setWebEmojiTargetId(null)}>
                  <Text style={styles.replyCancel}>✕</Text>
                </Pressable>
              </View>
              <View style={styles.webEmojiGrid}>
                {EXTRA_WEB_EMOJIS.map((emoji) => (
                  <Pressable
                    key={emoji}
                    onPress={() => {
                      if (webEmojiTargetId) {
                        toggleReaction(webEmojiTargetId, emoji);
                      }
                      setWebEmojiTargetId(null);
                    }}
                    style={styles.webEmojiCell}
                  >
                    <Text style={styles.webEmojiGlyph}>{emoji}</Text>
                  </Pressable>
                ))}
              </View>
            </Pressable>
          </Pressable>
        </Modal>
      )}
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
  webEmojiBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.36)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  webEmojiCard: {
    width: "100%",
    maxWidth: 320,
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  webEmojiHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  webEmojiTitle: {
    fontSize: 14,
    fontWeight: "600",
  },
  webEmojiGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  webEmojiCell: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  webEmojiGlyph: {
    fontSize: 22,
  },
});
