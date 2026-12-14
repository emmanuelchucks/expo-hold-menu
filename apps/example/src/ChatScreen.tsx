import type { ComponentRef, ReactNode } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { KeyboardAwareLegendList } from "@legendapp/list/keyboard";
import { LegendList } from "@legendapp/list/react-native";
import { useDark } from "./appearance";
import { HoldMenu, useHoldMenu } from "expo-hold-menu";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import Animated, { FadeIn, LayoutAnimationConfig, LinearTransition } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ChatMessage } from "./data";
import { INITIAL_MESSAGES, SHOWCASE_MESSAGES } from "./data";
import { MessageMenu } from "./MessageMenu";
import { EmojiSheet } from "./EmojiSheet";
import { useCopy } from "./i18n";

const HOVER_PILL_STYLE_ID = "example-chat-hover-pill";

/**
 * Showcase mode (the README clips) animates what a pick or Read more changes, so a reaction or
 * "Pinned" doesn't pop in and jolt the chat: the changed bubble grows, clipped, on the same
 * transition as the rows below glide to their new places (the list's item transition), and what's
 * new fades in. The harness keeps instant updates, which its drivers time against.
 */
const GROW_MS = 240;
const GLIDE = LinearTransition.duration(GROW_MS);
// The list moves the rows below one frame after a row's size changes, so the bubble starts a frame
// later too, or its growing end slides under the next bubble.
const GROW = LinearTransition.duration(GROW_MS).delay(17);
const APPEAR = FadeIn.duration(GROW_MS).delay(17);

function ensureHoverPillStyles(): void {
  if (Platform.OS !== "web" || typeof document === "undefined") return;
  if (document.getElementById(HOVER_PILL_STYLE_ID)) return;
  const styleEl = document.createElement("style");
  styleEl.id = HOVER_PILL_STYLE_ID;
  styleEl.textContent = `
[data-chat-row] [data-testid="web-hover-pill"] {
  opacity: 0;
  transition: opacity 120ms ease;
}
@media (hover: hover) {
  [data-chat-row]:hover [data-testid="web-hover-pill"],
  [data-chat-row]:focus-within [data-testid="web-hover-pill"],
  [data-chat-row] [data-testid="web-hover-pill"][data-open="true"] {
    opacity: 1;
  }
}
`;
  document.head.appendChild(styleEl);
}

function WebHoverPill({ mine, dark }: { mine: boolean; dark: boolean }): ReactNode {
  const { open, isOpen } = useHoldMenu();
  const pillRef = useRef<Element | null>(null);
  if (Platform.OS !== "web") return null;
  return (
    <button
      aria-label="Message actions"
      data-open={isOpen ? "true" : undefined}
      data-testid="web-hover-pill"
      onClick={() => void open(mine ? undefined : { anchorRef: pillRef })}
      ref={(node) => {
        pillRef.current = node;
      }}
      style={{
        alignSelf: "center",
        height: 28,
        padding: "0 8px",
        borderRadius: 99,
        border: `1px solid ${dark ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.10)"}`,
        backgroundColor: dark ? "#24272D" : "#FFFFFF",
        color: dark ? "#D1D5DB" : "#374151",
        cursor: "pointer",
        fontSize: 13,
        order: mine ? -1 : 1,
      }}
      type="button"
    >
      ⋯
    </button>
  );
}

interface MessageRowProps {
  message: ChatMessage;
  onReact: (messageId: string, emoji: string) => void;
  onMorePress: (messageId: string) => void;
  onReply: (message: ChatMessage) => void;
  onCopy: (message: ChatMessage) => void;
  onTogglePin: (messageId: string) => void;
  onEdit: (message: ChatMessage) => void;
  onDelete: (messageId: string) => void;
  onInnerTap: () => void;
  showcase: boolean;
}

function MessageRow({
  message,
  onReact,
  onMorePress,
  onReply,
  onCopy,
  onTogglePin,
  onEdit,
  onDelete,
  onInnerTap,
  showcase,
}: MessageRowProps): ReactNode {
  const dark = useDark();
  const t = useCopy();
  const [expanded, setExpanded] = useState(false);
  const toggleExpanded = () => setExpanded((prev) => !prev);
  const glide = showcase ? { layout: GROW } : {};
  const appear = showcase ? { entering: APPEAR } : {};

  const reactions = Object.entries(message.reactions)
    .filter(([, active]) => active)
    .map(([emoji]) => emoji);

  const bubbleBg = message.mine
    ? dark
      ? "#0A84FF"
      : "#007AFF"
    : dark
      ? "#24262B"
      : "#FFFFFF";
  const textColor = message.mine ? "#FFFFFF" : dark ? "#F3F4F6" : "#111827";
  const linkColor = message.mine ? "#E0F2FE" : dark ? "#60A5FA" : "#007AFF";
  const metaColor = message.mine
    ? "rgba(255,255,255,0.78)"
    : dark
      ? "#9CA3AF"
      : "#6B7280";

  const rowWebProps = Platform.OS === "web" ? ({ dataSet: { chatRow: "" } } as Record<string, unknown>) : {};

  return (
    <View {...rowWebProps} style={[styles.row, message.mine ? styles.rowMine : styles.rowOther]}>
      <HoldMenu.Root recyclingKey={message.id}>
        <View style={[styles.rowInner, message.mine ? styles.rowInnerMine : styles.rowInnerOther]}>
          {/* One element for screen readers, so VoiceOver reads the bubble in one stop and offers
              its actions; links inside it are offered as actions too, since VoiceOver can't reach them. */}
          <HoldMenu.Trigger
            accessibilityActions={[
              { name: "longpress", label: t.showMenu },
              ...(message.collapsible ? [{ name: "expand", label: expanded ? "Show less" : "Read more" }] : []),
              ...(message.id === "msg-1" ? [{ name: "openLink", label: "osu-dinner.example" }] : []),
            ]}
            accessible
            onAccessibilityAction={(event) => {
              if (event.nativeEvent.actionName === "expand") toggleExpanded();
              if (event.nativeEvent.actionName === "openLink") onInnerTap();
            }}
            style={styles.trigger}
            tabIndex={0}
            testID={`bubble-${message.id}`}
          >
            <Animated.View {...glide} style={[styles.bubble, { backgroundColor: bubbleBg }]}>
              <LayoutAnimationConfig skipEntering>
                <Animated.View {...glide} style={showcase && styles.bubbleClip}>
                  {message.pinned && (
                    <Animated.Text {...appear} style={[styles.badge, { color: metaColor }]}>
                      Pinned
                    </Animated.Text>
                  )}
                  {/* The text grows inside a clipping view, so Read more reveals its lines just above the
                      footer as both glide; an animated Text is laid out again at each in-between size, which
                      showed the new lines for a frame without their gaps. */}
                  <Animated.View {...glide} style={showcase && styles.bubbleClip}>
                    <Text
                      numberOfLines={message.collapsible && !expanded ? 14 : undefined}
                      style={[styles.body, { color: textColor }]}
                    >
                      {message.text}
                    </Text>
                  </Animated.View>
                  <Animated.View {...glide} style={styles.footer}>
                    {message.collapsible && (
                      <Pressable
                        onPress={toggleExpanded}
                        style={({ pressed }) => [
                          styles.chipBtn,
                          pressed && styles.chipBtnPressed,
                        ]}
                      >
                        <Text style={[styles.chipText, { color: textColor }]}>
                          {expanded ? "Show less" : "Read more"}
                        </Text>
                      </Pressable>
                    )}
                    {message.id === "msg-1" && (
                      <Pressable
                        onPress={onInnerTap}
                        style={({ pressed }) => [pressed && styles.chipBtnPressed]}
                        testID="inner-pressable"
                      >
                        <Text style={[styles.inlineLink, { color: linkColor }]}>
                          osu-dinner.example
                        </Text>
                      </Pressable>
                    )}
                    <Text style={[styles.time, { color: metaColor }]}>{message.time}</Text>
                  </Animated.View>
                  {reactions.length > 0 && (
                    <Animated.View {...glide} style={styles.reactionsRow}>
                      {reactions.map((emoji) => (
                        <Animated.View
                          key={emoji}
                          {...appear}
                          {...glide}
                          style={[
                            styles.reactionChip,
                            { backgroundColor: dark ? "#1C1E22" : "#F3F4F6" },
                          ]}
                        >
                          <Text style={styles.reactionEmoji}>{emoji}</Text>
                        </Animated.View>
                      ))}
                    </Animated.View>
                  )}
                </Animated.View>
              </LayoutAnimationConfig>
            </Animated.View>
          </HoldMenu.Trigger>
          <WebHoverPill dark={dark} mine={message.mine} />
        </View>
        <MessageMenu
          message={message}
          onCopy={onCopy}
          onDelete={onDelete}
          onEdit={onEdit}
          onMorePress={onMorePress}
          onReact={onReact}
          onReply={onReply}
          onTogglePin={onTogglePin}
        />
      </HoldMenu.Root>
    </View>
  );
}

export function ChatScreen({ showcase = false }: { showcase?: boolean }): ReactNode {
  const dark = useDark();
  const insets = useSafeAreaInsets();
  const [messages, setMessages] = useState<ChatMessage[]>(showcase ? SHOWCASE_MESSAGES : INITIAL_MESSAGES);
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState("Kofi Mensah");
  const [sheetTargetId, setSheetTargetId] = useState<string | null>(null);

  useEffect(() => {
    ensureHoverPillStyles();
  }, []);

  const handleReact = useCallback((messageId: string, emoji: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId
          ? { ...m, reactions: { ...m.reactions, [emoji]: !m.reactions[emoji] } }
          : m,
      ),
    );
    setStatus(`Reacted ${emoji}`);
  }, []);

  const handleMorePress = useCallback((messageId: string) => {
    setSheetTargetId(messageId);
  }, []);

  const composerRef = useRef<ComponentRef<typeof TextInput>>(null);

  const handleReply = useCallback((message: ChatMessage) => {
    setStatus(`Replying to ${message.sender}…`);
    composerRef.current?.focus();
  }, []);

  const handleCopy = useCallback(() => {
    setStatus("Copied message");
  }, []);

  const handleTogglePin = useCallback((messageId: string) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === messageId ? { ...m, pinned: !m.pinned } : m)),
    );
    setStatus("Updated pin");
  }, []);

  const handleEdit = useCallback((message: ChatMessage) => {
    setDraft(message.text);
    setStatus("Editing message");
  }, []);

  const handleDelete = useCallback((messageId: string) => {
    setMessages((prev) => prev.filter((m) => m.id !== messageId));
    setStatus("Deleted message");
  }, []);

  const handleInnerTap = useCallback(() => {
    setStatus("Opened link");
  }, []);

  const sendMessage = useCallback(() => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    setMessages((prev) => [
      ...prev,
      {
        id: `msg-${Date.now()}`,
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

  const ListComponent = Platform.OS === "web" ? LegendList : KeyboardAwareLegendList;

  return (
    <View style={styles.screen}>
      {!showcase && (
        <View
          style={[
            styles.banner,
            {
              backgroundColor: dark ? "#181A1F" : "#F3F4F6",
              borderBottomColor: dark ? "#2A2D34" : "#E5E7EB",
            },
          ]}
        >
          <Text
            numberOfLines={1}
            style={[styles.bannerText, { color: dark ? "#D1D5DB" : "#374151" }]}
            testID="status-banner"
          >
            {status}
          </Text>
        </View>
      )}

      <ListComponent
        contentContainerStyle={styles.listContent}
        data={messages}
        estimatedItemSize={96}
        extraData={dark}
        keyExtractor={(item) => item.id}
        // Showcase rows don't recycle: a recycled bubble would grow on the showcase's transition.
        recycleItems={!showcase}
        renderItem={({ item }) => (
          <MessageRow
            message={item}
            onCopy={handleCopy}
            onDelete={handleDelete}
            onEdit={handleEdit}
            onInnerTap={handleInnerTap}
            onMorePress={handleMorePress}
            onReact={handleReact}
            onReply={handleReply}
            onTogglePin={handleTogglePin}
            showcase={showcase}
          />
        )}
        {...(showcase && Platform.OS !== "web" ? { itemLayoutAnimation: GLIDE } : {})}
      />

      <KeyboardStickyView>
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
            placeholder="Message Kofi…"
            placeholderTextColor={dark ? "#6B7280" : "#9CA3AF"}
            ref={composerRef}
            style={[
              styles.input,
              {
                backgroundColor: dark ? "#24262B" : "#F3F4F6",
                color: dark ? "#F9FAFB" : "#111827",
              },
            ]}
            testID="chat-composer"
            value={draft}
          />
          <Pressable onPress={sendMessage} style={styles.sendBtn}>
            <Text style={styles.sendText}>Send</Text>
          </Pressable>
        </View>
      </KeyboardStickyView>

      <EmojiSheet
        dark={dark}
        onClose={() => setSheetTargetId(null)}
        onPick={(emoji) => {
          if (sheetTargetId !== null) handleReact(sheetTargetId, emoji);
        }}
        open={sheetTargetId !== null}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  banner: { paddingHorizontal: 14, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  bannerText: { fontSize: 12, fontWeight: "500" },
  listContent: { paddingVertical: 14, gap: 10 },
  row: { width: "100%", flexDirection: "row", paddingHorizontal: 12 },
  rowMine: { justifyContent: "flex-end" },
  rowOther: { justifyContent: "flex-start" },
  rowInner: { flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "84%" },
  rowInnerMine: { justifyContent: "flex-end" },
  rowInnerOther: { justifyContent: "flex-start" },
  trigger: { flexShrink: 1, borderRadius: 18 },
  bubbleClip: { overflow: "hidden" },
  bubble: {
    borderRadius: 18,
    paddingHorizontal: 13,
    paddingVertical: 9,
    shadowColor: "#000",
    shadowOpacity: 0.06,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  badge: { fontSize: 11, fontWeight: "600", marginBottom: 3 },
  body: { fontSize: 15, lineHeight: 21 },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 8,
    marginTop: 5,
  },
  chipBtn: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: "rgba(128,128,128,0.18)",
  },
  chipBtnPressed: { opacity: 0.6 },
  chipText: { fontSize: 11, fontWeight: "600" },
  inlineLink: { fontSize: 12, fontWeight: "500", textDecorationLine: "underline" },
  time: { fontSize: 11 },
  reactionsRow: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 6 },
  reactionChip: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 99 },
  reactionEmoji: { fontSize: 14 },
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
