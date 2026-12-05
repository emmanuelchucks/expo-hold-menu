import type { ReactNode } from "react";
import { HoldMenu } from "expo-hold-menu";
import type { ChatMessage } from "./data";
import { QUICK_EMOJIS } from "./data";
import { useCopy } from "./i18n";

const ANDROID_FONT = "MaterialSymbols_400Regular";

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
        ↩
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
              ⧉
            </HoldMenu.ItemIcon>
          </HoldMenu.Item>
          <HoldMenu.Item onSelect={() => onTogglePin(message.id)} testID="action-pin">
            <HoldMenu.ItemTitle>{message.pinned ? t.unpin : t.pin}</HoldMenu.ItemTitle>
            <HoldMenu.ItemIcon
              android={{ fontFamily: ANDROID_FONT, glyph: message.pinned ? "keep_off" : "keep" }}
              ios={message.pinned ? "pin.slash" : "pin"}
            >
              📌
            </HoldMenu.ItemIcon>
          </HoldMenu.Item>
          {message.canEdit && (
            <HoldMenu.Item onSelect={() => onEdit(message)} testID="action-edit">
              <HoldMenu.ItemTitle>{t.edit}</HoldMenu.ItemTitle>
              <HoldMenu.ItemIcon
                android={{ fontFamily: ANDROID_FONT, glyph: "edit" }}
                ios="pencil"
              >
                ✎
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
              ⌫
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
