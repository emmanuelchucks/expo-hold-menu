# expo-hold-menu

Native iOS (UIKit + Liquid Glass), Android (Jetpack Compose + Material 3), and Web (React Aria) long-press hold menu for React Native and Expo — lifted frozen preview, reaction bar, sectioned action menu, and continuous hold-to-slide gesture, with **zero private platform APIs**.

## Why I built this

Modern chat apps share a specific long-press interaction: the message shrinks under your thumb, lifts smoothly out of the list over a blurred backdrop with a floating reaction pill and an action list, and lets you slide directly from the hold onto a reaction or action without lifting your finger.

Existing React Native context menu libraries either wrap `UIContextMenuInteraction` (which does not support an auxiliary reaction bar with continuous hold-to-slide without private view-hierarchy hacks), draw the whole overlay in JS (which fights scroll views, modals, and keyboard transitions), or skip Android Material 3 and Web. `expo-hold-menu` keeps every gesture, lift, blur, spring, and hit-test native using only documented public APIs.

## Platform Support

- **iOS 16.4+** (UIKit): Native `UIGlassEffect` Liquid Glass on iOS 26+ when built with Xcode 26 / Swift 6.2+ (honoring `UIDesignRequiresCompatibility`), smooth pre-26 blur fallback on iOS 16.4–25 or older toolchains, rubber-band stretch funnel, magnetic emoji bounce with neighbor nudge, native `+` emoji keyboard, VoiceOver modal focus trap, and dynamic type scaling.
- **Android API 24+** (Jetpack Compose + Material 3): Hardware-accelerated `RenderEffect` blur on Android 12+ (API 31+) with scrim fallback on API 24–30, `HardwareRenderer` bounded strip capture on API 29+ (`PixelCopy` on API 26–28, software `Canvas` fallback on API 24–25 and modal dialogs), Material 3 dynamic color (API 31+) with neutral light/dark fallbacks, 15 built-in vector icons (plus custom icon font ligatures and Android drawables), Jetpack `EmojiPickerView` inside a draggable Material 3 bottom sheet, RN `<Modal>` Dialog window hosting, and hardware Back interception.
- **Web** (React Aria): Accessible `Popover` + `Toolbar` + `Menu` triggered by right-click, `Shift+F10` / `ContextMenu` key, or mobile-web touch long-press, with RTL flipping and zero mobile bundle cost.
- **Zero private OS APIs:** Enforced by `pnpm audit:native` in CI (`.github/workflows/ci.yml`) — no `NSSelectorFromString`, no `_` UIKit selectors, no Kotlin reflection on hidden Android APIs, no force-unwraps.

## Installation

```bash
pnpm add expo-hold-menu
```

Rebuild your native development client (`npx expo run:ios` / `npx expo run:android`). In Expo Go (where the native module is not linked), `<HoldMenu>` safely renders its children directly and logs a single dev warning.

### Optional: `react-native-keyboard-controller`

If your chat screen uses `react-native-keyboard-controller`, wrap your app with `<HoldMenuProvider>` and pass `useKeyboardControllerAdapter()` so the keyboard dismisses cleanly on hold and `KeyboardProvider` pauses while the iOS `+` emoji keyboard is open:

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

Use `getMenu` in virtualized lists (`FlatList`, `FlashList`, `LegendList`) so menus are built lazily only when the user actually long-presses a row. Return `null` to opt a row out dynamically. `getMenu()` is synchronous and must resolve within 1 s (native cancels the hold if JS stalls past 1 s).

```tsx
import { HoldMenu, HoldMenuPressable } from "expo-hold-menu";

function MessageRow({ message, onReact, onReply, onDelete, onTap }: Props) {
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

## Platform Notes

- **`moreButton: "native"`:**
  - **iOS:** Raises the system emoji keyboard directly; if no emoji keyboard is enabled or a hardware keyboard is connected, falls back to `onMorePress` (or hides `+` when `onMorePress` is omitted).
  - **Android:** Opens a draggable Material 3 bottom sheet hosting Jetpack `EmojiPickerView` and lifts the bubble and reaction bar cleanly above it.
  - **Web:** Renders `+` when `onMorePress` is provided.
- **Theming, Lifecycle & i18n (`<HoldMenuProvider>` / `<HoldMenu theme={...}>`):**
  - `backdrop`: `{ kind: "platform" | "blur" | "scrim" | "none", iosBlurStyle?, androidBlurRadius? }` — `"platform"` uses a clean dim scrim on iOS 26+ Liquid Glass (matching Apple Messages and Photos so glass refracts sharp underlying content), `UIBlurEffect` on pre-26 iOS, `RenderEffect` blur on Android 12+, and scrim on Android < 12; pass `"blur"` to force blur on iOS 26+.
  - `typography`: defaults differ naturally by platform (iOS: `titleSize: 17`, `emojiSize: 28`; Android: `titleSize: 16`, `emojiSize: 26`).
  - `labels`: localize `closeMenu`, `moreEmoji`, `reactWith(emoji)`, and `moreAction` across all platforms.
  - `returnFocusRef`: ref or getter (`() => ref`) restoring screen-reader focus on close.
  - `dismissAllHoldMenus()`: imperative escape hatch closing whichever native menu is currently open.
  - **Callback contract:** `reactions.onSelect`, `action.onPress`, and `reactions.onMorePress` fire after the overlay finishes closing and immediately before `onClose("picked")` across iOS, Android, and Web.
  - **Press feedback:** Keep non-tappable chat bubbles free of `pressed` opacity dims so `<HoldMenu>`'s native `0.96×` squeeze owns the hold feel; use `<HoldMenuPressable>` for genuinely tappable inner controls.

## Primitives & Hooks

- **`<HoldSurface>`** (`expo-hold-menu/primitives`): Headless native long-press, press-shrink, ancestor gesture cancellation, `hideSourceWhileHeld`, and opt-in `trackFinger` geometry without prescribing the overlay UI. Ends on finger lift with `"dismissed"` (designed for peek-while-held interactions or custom portals).
- **`useHoldMenuController()` + `<HoldMenuControllerScope>`**: Scoped programmatic control (`controller.open(itemKey)`, `controller.close()`, `controller.getState()`, `controller.subscribe(...)`).
- **`useHoldMenuState()`**: Returns `{ isHolding, isOpen, open }` for the enclosing `<HoldMenu>`.
- **`useHoldMenuAccessibilityAction(label?)`**: Returns `accessibilityActions` and `onAccessibilityAction` props to attach a VoiceOver/TalkBack custom action to an inner focusable element.
- **`expo-hold-menu/layout`**: Pure TypeScript placement and slide-scrubber engine (`unstable_computeHoldMenuPlacement`, `unstable_createSlideScrubber`) mirrored in Swift and Kotlin.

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

This repository ships an agent skill at [`skills/expo-hold-menu/SKILL.md`](https://github.com/emmanuelchucks/expo-hold-menu/blob/main/skills/expo-hold-menu/SKILL.md) and a compact index at [`llms.txt`](https://github.com/emmanuelchucks/expo-hold-menu/blob/main/llms.txt).

## License

MIT © Emmanuel Chucks
