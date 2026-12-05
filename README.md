# expo-hold-menu

A standalone native long-press hold menu for React Native and Expo — lifted item preview, reaction bar, and action list on **iOS** (UIKit + Liquid Glass on iOS 26+), **Android** (Jetpack Compose + Material 3 / Material You), and **Web** (React Aria), using zero private OS APIs.

Built for chat apps and rich lists where the menu needs to feel indistinguishable from the platform: single-clock springs, interactive slide-to-select with stretch physics, native keyboard dismissal and emoji picking, and recycling-list safety out of the box.

## Why I built this

Every existing React Native hold-menu library I tried broke on at least one of: private UIKit APIs, frozen or janky open animations, tall messages overflowing the screen, Recycler/LegendList/FlashList recycling mid-hold, or React Native keyboard avoidance fighting the `+` emoji keyboard. `expo-hold-menu` owns the full gesture, snapshot, layout, keyboard handoff, and animation pipeline natively on iOS and Android, and renders real React Aria primitives on Web.

## Install

```bash
pnpm add expo-hold-menu
```

Requires a development build (not Expo Go) on iOS and Android, plus React 19.2+ / React Native 0.82+ / Expo SDK 55+ (tested on Expo SDK 58 / React Native 0.88 / React 19.3).

No provider, no config plugin, no theme setup, and no extra peer dependencies are required.

## Usage

Compose the menu with granular compound parts. `<HoldMenu.Content>` mounts its children **only while the menu is open**, so resting list rows pay zero render cost and wrapper components with hooks (like `useTranslation()` or live permission checks) work naturally.

```tsx
import { HoldMenu } from "expo-hold-menu";

function MessageRow({ message, onReact, onReply, onCopy, onDelete }) {
  return (
    <HoldMenu.Root recyclingKey={message.id}>
      <HoldMenu.Trigger>
        <MessageBubble message={message} />
      </HoldMenu.Trigger>

      <HoldMenu.Content align={message.mine ? "end" : "start"}>
        <HoldMenu.Reactions>
          {["👍", "❤️", "😂", "😮", "😢", "🙏"].map((emoji) => (
            <HoldMenu.Reaction
              key={emoji}
              emoji={emoji}
              selected={message.reactions[emoji]}
              onSelect={() => onReact(message.id, emoji)}
            />
          ))}
          <HoldMenu.MoreReactions
            accessibilityLabel="More emoji"
            onSelect={(emoji) => onReact(message.id, emoji)}
            onPress={() => openCustomEmojiPicker(message.id)}
          />
        </HoldMenu.Reactions>

        <HoldMenu.Actions>
          <HoldMenu.Group>
            <HoldMenu.Item onSelect={() => onReply(message)}>
              <HoldMenu.ItemTitle>Reply</HoldMenu.ItemTitle>
              <HoldMenu.ItemIcon
                ios="arrowshape.turn.up.left"
                android={{ fontFamily: "MaterialSymbols", glyph: "reply", autoMirrored: true }}
              >
                <ReplySvg />
              </HoldMenu.ItemIcon>
            </HoldMenu.Item>
            <HoldMenu.Item onSelect={() => onCopy(message)}>
              <HoldMenu.ItemTitle>Copy</HoldMenu.ItemTitle>
              <HoldMenu.ItemIcon
                ios="doc.on.doc"
                android={{ fontFamily: "MaterialSymbols", glyph: "content_copy" }}
              >
                <CopySvg />
              </HoldMenu.ItemIcon>
            </HoldMenu.Item>
          </HoldMenu.Group>

          <HoldMenu.Group>
            <HoldMenu.Item destructive onSelect={() => onDelete(message.id)}>
              <HoldMenu.ItemTitle>Delete</HoldMenu.ItemTitle>
              <HoldMenu.ItemIcon
                ios="trash"
                android={{ fontFamily: "MaterialSymbols", glyph: "delete" }}
              >
                <TrashSvg />
              </HoldMenu.ItemIcon>
            </HoldMenu.Item>
          </HoldMenu.Group>
        </HoldMenu.Actions>
      </HoldMenu.Content>
    </HoldMenu.Root>
  );
}
```

## API

Single entry point: `expo-hold-menu`.

### Exports

- `HoldMenu` — compound namespace (`Root`, `Trigger`, `Content`, `Reactions`, `Reaction`, `MoreReactions`, `Actions`, `Group`, `Item`, `ItemTitle`, `ItemIcon`)
- `useHoldMenu()` — returns `{ isOpen, open }` inside a `HoldMenu.Root`
- `dismissHoldMenu()` — dismisses whichever menu is currently open

### Parts

| Part | Props | Notes |
| --- | --- | --- |
| `HoldMenu.Root` | `recyclingKey?`, `onOpenChange?(open)`, `ref?: { open(opts?), close() }` | Renders no view. Changing `recyclingKey` while pressing or open cancels with a fade. |
| `HoldMenu.Trigger` | `ViewProps`, `disabled?`, `className?`, `children: ReactNode \| (({ isOpen, open }) => ReactNode)` | Native touch/press container. `disabled` disables press shrink, haptic, and open. |
| `HoldMenu.Content` | `align?: "start" \| "end"` (default `"start"`, RTL-aware), `testID?`, `className?`, `style?` | Children mount only while open. Empty content cancels silently. |
| `HoldMenu.Reactions` | `accessibilityLabel?`, `className?`, `style?` | Overflow drops trailing unselected reactions first. |
| `HoldMenu.Reaction` | `emoji`, `onSelect()`, `selected?`, `accessibilityLabel?`, `testID?`, `className?`, `style?` | Defaults accessibility label to `emoji`. |
| `HoldMenu.MoreReactions` | `onSelect?(emoji)`, `onPress?()` (at least one), `accessibilityLabel`, `testID?`, `className?`, `style?` | See platform matrix below. |
| `HoldMenu.Actions` | `accessibilityLabel?`, `className?`, `style?` | Direct `Item` children coalesce into one group. |
| `HoldMenu.Group` | `className?`, `style?` | Platform draws the separator between groups. |
| `HoldMenu.Item` | `onSelect()`, `destructive?`, `disabled?`, `testID?`, `className?`, `style?` | `onSelect` fires after the menu closes and any keyboard is down. |
| `HoldMenu.ItemTitle` | `children`, `className?`, `style?` | Required inside `Item`. |
| `HoldMenu.ItemIcon` | `ios?` (SF Symbol), `android?: { fontFamily, glyph, autoMirrored? }`, `children?` (Web node), `className?`, `style?` | Platform-native icon per OS. |

On Web, every menu part accepts `className` and `style`. Default styles are injected with zero-specificity `:where([data-hold-menu-*])` selectors following `prefers-color-scheme`, so Tailwind or plain CSS classes override them without `!important`. On iOS and Android, `className` and `style` on menu parts are ignored — the platform renders the menu and inherits appearance from the host window/Activity (including `Appearance.setColorScheme`).

### `HoldMenu.MoreReactions` behavior

| Handlers passed | iOS (emoji keyboard available) | iOS (no emoji keyboard / hardware keyboard) | Android | Web |
| --- | --- | --- | --- | --- |
| `onSelect` only | System emoji keyboard | Hidden | Native `EmojiPickerView` sheet | Hidden |
| `onPress` only | `onPress` | `onPress` | `onPress` | `onPress` |
| Both `onSelect` & `onPress` | System emoji keyboard | `onPress` | Native `EmojiPickerView` sheet | `onPress` |

### Programmatic anchoring on Web (`open({ anchorRef })`)

For desktop hover pills (like Slack/Discord/WhatsApp Web), call `useHoldMenu().open({ anchorRef })` with a ref to the pill button. On native, `anchorRef` is ignored and the menu lifts the trigger.

## Platform behavior

- **iOS:** 0.4 s / 10 pt hold, 150 ms rest-before-shrink delay (size-clamped on tall bubbles), secondary-click touch-down cancellation, haptic on lift, interactive slide-to-select with stretch physics, iOS 26+ Liquid Glass (`UIGlassEffect`) with dim scrim and pre-26 `UIBlurEffect`, native keyboard dismissal before capture, native root-snapshot shield during `+` emoji keyboard, VoiceOver `Show Menu` custom action, escape, and focus restore.
- **Android:** System long-press timeout and touch slop, TalkBack `ACTION_LONG_CLICK` (`Show menu`) and accessibility focus restore, inner container so user `style.transform` never conflicts, native `OnBackPressedCallback` (works inside RN `<Modal>` and dismisses the emoji sheet before the menu), Material 3 scrim (32%) + Material You dynamic colors on Android 12+ (standard M3 baseline on API 26–30), Material Symbols font glyphs (load your icon font with `expo-font` or `ReactFontManager`; unloaded fonts log a warning and are skipped), bounded `HardwareRenderer` strip capture + `SurfaceView` `PixelCopy` compositing, native IME dismissal before capture.
- **Web:** React Aria `useContextMenu` (right-click, Ctrl+click, Ctrl+Enter, `Shift+F10` / `ContextMenu` when the trigger is focusable via `tabIndex={0}`, mobile long press) on a single React Native Web `View` trigger (preserving all RN styles, desktop text selection, and link clicks), 150 ms touch-only rest-before-shrink, zero-specificity `:where()` CSS defaults.
- **Snapshot-at-open semantics:** On iOS and Android, `<HoldMenu.Content>` mounts when a hold starts and sends its menu items to the native overlay once per hold, so menus reflect live state and permissions at the moment the user holds.

## License

MIT
