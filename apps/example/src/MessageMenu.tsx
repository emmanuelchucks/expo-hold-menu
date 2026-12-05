import type { ReactNode } from "react";
import { Platform } from "react-native";
import { HoldMenu } from "expo-hold-menu";
import type { ChatMessage } from "./data";
import { QUICK_EMOJIS } from "./data";
import { useCopy } from "./i18n";

const ANDROID_FONT = "MaterialSymbols_400Regular";

function WebSvgIcon({ paths }: { paths: readonly string[] }): ReactNode {
  if (Platform.OS !== "web") return null;
  return (
    <svg
      aria-hidden="true"
      fill="none"
      height="16"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
      viewBox="0 0 24 24"
      width="16"
    >
      {paths.map((d) => (
        <path d={d} key={d} />
      ))}
    </svg>
  );
}

const ICON_PATHS = {
  reply: ["M9 17 4 12l5-5", "M20 18v-2a4 4 0 0 0-4-4H4"],
  copy: [
    "M8 8m0 2a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2z",
    "M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2",
  ],
  pin: ["M12 17v5", "M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16h14v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"],
  edit: ["M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"],
  trash: [
    "M3 6h18",
    "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6",
    "M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2",
  ],
} as const;

export interface MessageMenuProps {
  message: ChatMessage;
  onReact: (messageId: string, emoji: string) => void;
  onMorePress: (messageId: string) => void;
  onReply: (message: ChatMessage) => void;
  onCopy: (message: ChatMessage) => void;
  onTogglePin: (messageId: string) => void;
  onEdit: (message: ChatMessage) => void;
  onDelete: (messageId: string) => void;
}

/** Custom wrapped item component calling hooks directly inside `<HoldMenu.Group>`. */
function ReplyActionItem({ onSelect }: { onSelect: () => void }): ReactNode {
  const t = useCopy();
  return (
    <HoldMenu.Item onSelect={onSelect} testID="action-reply">
      <HoldMenu.ItemTitle>{t.reply}</HoldMenu.ItemTitle>
      <HoldMenu.ItemIcon
        android={{ fontFamily: ANDROID_FONT, glyph: "reply", autoMirrored: true }}
        ios="arrowshape.turn.up.left"
      >
        <WebSvgIcon paths={ICON_PATHS.reply} />
      </HoldMenu.ItemIcon>
    </HoldMenu.Item>
  );
}

/** Mounted only while the menu is open — hooks inside run strictly on hold. */
function MessageMenuBody({
  message,
  onReact,
  onMorePress,
  onReply,
  onCopy,
  onTogglePin,
  onEdit,
  onDelete,
}: MessageMenuProps): ReactNode {
  const t = useCopy();
  return (
    <>
      <HoldMenu.Reactions>
        {QUICK_EMOJIS.map((emoji) => (
          <HoldMenu.Reaction
            emoji={emoji}
            key={emoji}
            onSelect={() => onReact(message.id, emoji)}
            selected={message.reactions[emoji] === true}
            testID={`reaction-${emoji}`}
          />
        ))}
        <HoldMenu.MoreReactions
          accessibilityLabel={t.moreEmoji}
          onPress={() => onMorePress(message.id)}
          onSelect={(emoji) => onReact(message.id, emoji)}
          testID="reaction-more"
        />
      </HoldMenu.Reactions>
      <HoldMenu.Actions>
        <HoldMenu.Group>
          <ReplyActionItem onSelect={() => onReply(message)} />
          <HoldMenu.Item onSelect={() => onCopy(message)} testID="action-copy">
            <HoldMenu.ItemTitle>{t.copy}</HoldMenu.ItemTitle>
            <HoldMenu.ItemIcon
              android={{ fontFamily: ANDROID_FONT, glyph: "content_copy" }}
              ios="doc.on.doc"
            >
              <WebSvgIcon paths={ICON_PATHS.copy} />
            </HoldMenu.ItemIcon>
          </HoldMenu.Item>
          <HoldMenu.Item onSelect={() => onTogglePin(message.id)} testID="action-pin">
            <HoldMenu.ItemTitle>{message.pinned ? t.unpin : t.pin}</HoldMenu.ItemTitle>
            <HoldMenu.ItemIcon
              android={{ fontFamily: ANDROID_FONT, glyph: message.pinned ? "keep_off" : "keep" }}
              ios={message.pinned ? "pin.slash" : "pin"}
            >
              <WebSvgIcon paths={ICON_PATHS.pin} />
            </HoldMenu.ItemIcon>
          </HoldMenu.Item>
          {message.canEdit && (
            <HoldMenu.Item onSelect={() => onEdit(message)} testID="action-edit">
              <HoldMenu.ItemTitle>{t.edit}</HoldMenu.ItemTitle>
              <HoldMenu.ItemIcon
                android={{ fontFamily: ANDROID_FONT, glyph: "edit" }}
                ios="pencil"
              >
                <WebSvgIcon paths={ICON_PATHS.edit} />
              </HoldMenu.ItemIcon>
            </HoldMenu.Item>
          )}
        </HoldMenu.Group>
        <HoldMenu.Group>
          <HoldMenu.Item
            destructive
            onSelect={() => onDelete(message.id)}
            testID="action-delete"
          >
            <HoldMenu.ItemTitle>{t.delete}</HoldMenu.ItemTitle>
            <HoldMenu.ItemIcon
              android={{ fontFamily: ANDROID_FONT, glyph: "delete" }}
              ios="trash"
            >
              <WebSvgIcon paths={ICON_PATHS.trash} />
            </HoldMenu.ItemIcon>
          </HoldMenu.Item>
        </HoldMenu.Group>
      </HoldMenu.Actions>
    </>
  );
}

export function MessageMenu(props: MessageMenuProps): ReactNode {
  return (
    <HoldMenu.Content
      align={props.message.mine ? "end" : "start"}
      testID={`menu-${props.message.id}`}
    >
      <MessageMenuBody {...props} />
    </HoldMenu.Content>
  );
}
