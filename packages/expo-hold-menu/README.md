# expo-hold-menu

Native iOS (UIKit + Liquid Glass), Android (Jetpack Compose + Material 3), and Web (React Aria) long-press hold menu for React Native and Expo — lifted frozen preview, reaction bar, sectioned action menu, and continuous hold-to-slide gesture, with **zero private platform APIs**.

## Why I built this

Chat apps like iMessage, WhatsApp, and Telegram share a specific long-press interaction: the message shrinks under your thumb, lifts smoothly out of the list over a blurred backdrop with a floating reaction pill and an action list, and lets you slide directly from the hold onto a reaction or action without lifting your finger.

Existing React Native context menu libraries either wrap `UIContextMenuInteraction` (which does not support an auxiliary reaction bar with continuous hold-to-slide without private view-hierarchy hacks), draw the whole overlay in JS (which fights scroll views, modals, and keyboard transitions), or skip Android Material 3 and Web. `expo-hold-menu` keeps every gesture, lift, blur, spring, and hit-test native using only documented public APIs.

## Highlights

- **iOS (UIKit + Liquid Glass):** Native `UIGlassEffect` on iOS 26+ (honoring `UIDesignRequiresCompatibility`), smooth pre-26 blur fallback, rubber-band stretch funnel, magnetic emoji bounce with neighbor nudge, native `+` emoji keyboard with hardware-keyboard/no-emoji fallback, VoiceOver modal focus trap, and dynamic type scaling.
- **Android (Jetpack Compose + Material 3):** Hardware-accelerated `RenderEffect` blur on Android 12+ with clean scrim fallback pre-12, Material 3 dynamic color + light/dark fallbacks, 15 built-in vector icons (plus custom icon font ligatures and Android drawables), native Jetpack `EmojiPickerView` inside a Material 3 `ModalBottomSheet`, RN `<Modal>` Dialog window hosting, and hardware Back interception.
- **Web (React Aria):** Accessible `Popover` + `Menu` triggered by right-click, `Shift+F10` / `ContextMenu` key, or mobile-web touch long-press, with RTL flipping and zero mobile bundle cost.
- **Zero private OS APIs:** Enforced by automated static audit in CI — no `NSSelectorFromString`, no `_` UIKit selectors, no Kotlin reflection on hidden Android APIs, no force-unwraps.
- **Three-tier API:** Plug-and-play data-driven or lazy compound components, lower-level `<HoldSurface>` and scoped controller primitives, and `useHoldMenuState` / `useHoldMenuAccessibilityAction` hooks.
- **Deterministic test IDs:** `holdmenu.backdrop`, `holdmenu.reaction.<emoji>`, `holdmenu.more`, and `holdmenu.action.<id>` across iOS (`accessibilityIdentifier`), Android (`resource-id`), and Web (`data-hold-menu-*`).

## Installation

```bash
pnpm add expo-hold-menu
```

Rebuild your native development client (`npx expo run:ios` / `npx expo run:android`). In Expo Go (where the native module is not linked), `<HoldMenu>` safely renders its children directly and logs a single dev warning.

### Optional: `react-native-keyboard-controller`

If your chat screen uses `react-native-keyboard-controller`, wrap your app with `<HoldMenuProvider>` and pass `useKeyboardControllerAdapter()` so the keyboard dismisses cleanly before lifting and `KeyboardProvider` pauses while the iOS `+` emoji keyboard is open:

```tsx
import { HoldMenuProvider } from "expo-hold-menu";
import { useKeyboardControllerAdapter } from "expo-hold-menu/keyboard-controller";

function ChatProvider({ children }: { children: React.ReactNode }) {
  const keyboardAdapter = useKeyboardControllerAdapter();
  return <HoldMenuProvider keyboardAdapter={keyboardAdapter}>{children}</HoldMenuProvider>;
}
```

## Quick Start

### Data-driven (recommended for chat lists)

Use `getMenu` in virtualized lists (`FlatList`, `FlashList`, `LegendList`) so menus are built lazily only when the user actually long-presses a row. Return `null` to opt a row out dynamically.

```tsx
import { HoldMenu, HoldMenuPressable } from "expo-hold-menu";

function MessageRow({ message, onReact, onReply, onDelete }: Props) {
  return (
    <HoldMenu
      itemKey={message.id}
      alignment={message.mine ? "trailing" : "leading"}
      getMenu={() => ({
        reactions: {
          emojis: ["👍", "❤️", "😂", "😮", "😢", "🙏"],
          selected: message.myReactions,
          moreButton: "native",
          onSelect: ({ emoji }) => onReact(message.id, emoji),
        },
        actions: [
          {
            id: "primary",
            items: [
              {
                id: "reply",
                title: "Reply",
                icon: { ios: "arrowshape.turn.up.left", android: "reply", web: "↩" },
                onPress: () => onReply(message.id),
              },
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
                onPress: () => onDelete(message.id),
              },
            ],
          },
        ],
      })}
    >
      <HoldMenuPressable onPress={() => onTap(message.id)}>
        <MessageBubble message={message} />
      </HoldMenuPressable>
    </HoldMenu>
  );
}
```

### Compound JSX (`HoldMenu.Root`)

For static cards or detail screens where JSX composition reads cleaner. Only `<HoldMenu.Trigger>` mounts at rest; reactions and actions compile lazily on hold start.

```tsx
<HoldMenu.Root itemKey={card.id}>
  <HoldMenu.Trigger>
    <CardView card={card} />
  </HoldMenu.Trigger>
  <HoldMenu.Reactions
    emojis={["👍", "❤️", "🔥"]}
    onSelect={({ emoji }) => onReact(card.id, emoji)}
  />
  <HoldMenu.Actions>
    <HoldMenu.Item
      id="share"
      title="Share"
      icon={{ ios: "square.and.arrow.up", android: "share" }}
      onPress={() => onShare(card.id)}
    />
    <HoldMenu.Section id="manage" title="Manage">
      <HoldMenu.Item
        id="delete"
        title="Delete"
        role="destructive"
        icon={{ ios: "trash", android: "delete" }}
        onPress={() => onDelete(card.id)}
      />
    </HoldMenu.Section>
  </HoldMenu.Actions>
</HoldMenu.Root>
```

## Primitives & Hooks

- **`<HoldSurface>`** (`expo-hold-menu/primitives`): Headless native long-press, press-shrink, ancestor gesture cancellation, `hideSourceWhileHeld`, and opt-in `trackFinger` geometry without prescribing the overlay UI.
- **`useHoldMenuController()` + `<HoldMenuControllerScope>`**: Scoped programmatic control (`controller.open(itemKey)`, `controller.close()`, `controller.getState()`, `controller.subscribe(...)`).
- **`useHoldMenuState()`**: Returns `{ isHolding, isOpen, open }` for the enclosing `<HoldMenu>`.
- **`useHoldMenuAccessibilityAction(label?)`**: Returns `accessibilityActions` and `onAccessibilityAction` props to attach a VoiceOver/TalkBack "More" action to a custom inner focusable element.
- **`expo-hold-menu/layout`**: Pure TypeScript placement and slide-scrubber engine (`unstable_computeHoldMenuPlacement`, `unstable_HoldMenuSlide`) mirrored in Swift and Kotlin.

## Android Gradle Version Overrides

`expo-hold-menu` pins a stable Compose/Material 3 floor (`1.8.3` / `1.4.0` / `emoji2-emojipicker:1.5.0`) compatible with Expo SDK 53+. Host apps can override upward in their root `android/build.gradle`:

```groovy
ext {
  holdMenuComposeVersion = '1.9.0'
  holdMenuMaterial3Version = '1.4.0'
  holdMenuEmojiPickerVersion = '1.5.0'
}
```

## Coding Agent Skill

This repository ships an agent skill at [`skills/expo-hold-menu/SKILL.md`](./skills/expo-hold-menu/SKILL.md) and a compact index at [`llms.txt`](./llms.txt).

## License

MIT © Emmanuel Chucks
