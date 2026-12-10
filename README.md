# expo-hold-menu

A standalone native long-press hold menu for React Native and Expo — lifted item preview, reaction bar, and action list on **iOS** (UIKit + Liquid Glass on iOS 26+), **Android** (Jetpack Compose + Material 3 / Material You), and **Web** (React Aria), using zero private OS APIs.

Built for chat apps and rich lists where the menu needs to feel indistinguishable from the platform: single-clock springs, interactive slide-to-select with stretch physics, native keyboard dismissal and emoji picking, and recycling-list safety out of the box.

## Why I built this

Every existing React Native hold-menu library I tried broke on at least one of: private UIKit APIs, frozen or janky open animations, tall messages overflowing the screen, Recycler/LegendList/FlashList recycling mid-hold, or React Native keyboard avoidance fighting the `+` emoji keyboard. `expo-hold-menu` owns the full gesture, snapshot, layout, keyboard handoff, and animation pipeline natively on iOS and Android, and renders real React Aria primitives on Web.

## Install

```bash
pnpm add expo-hold-menu
```

Requires a development build (not Expo Go) on iOS and Android, plus React 19.2+ / React Native 0.83+ / Expo SDK 55+ (CI builds the example on Expo SDK 55 / React Native 0.83 / React 19.2, the floor, and on Expo SDK 58 / React Native 0.88 / React 19.3). The iOS pod needs iOS 16.4, the default from SDK 56; on SDK 55 (default 15.1) set `ios.deploymentTarget` to `16.4` with `expo-build-properties`, or autolinking leaves the module out without an error.

No provider, no config plugin and no theme setup. The one optional peer is [`expo-symbols`](https://docs.expo.dev/versions/latest/sdk/symbols/), which draws `md` icons on Android, as it does for Expo Router (bare React Native apps without `expo` also need its peer `expo-font`).

## Usage

Compose the menu with granular compound parts. `<HoldMenu.Content>` mounts its children **only while a hold is live or the menu is open**, so resting list rows pay zero render cost and wrapper components with hooks (like `useTranslation()` or live permission checks) work naturally.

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
          <HoldMenu.EmojiPicker
            accessibilityLabel="More emoji"
            onSelect={(emoji) => onReact(message.id, emoji)}
          />
          <HoldMenu.MoreReactions
            accessibilityLabel="More emoji"
            onPress={() => openCustomEmojiPicker(message.id)}
          />
        </HoldMenu.Reactions>

        <HoldMenu.Actions>
          <HoldMenu.Group>
            <HoldMenu.Item onSelect={() => onReply(message)}>
              <HoldMenu.ItemTitle>Reply</HoldMenu.ItemTitle>
              <HoldMenu.ItemIcon sf="arrowshape.turn.up.backward" md="reply">
                <ReplySvg />
              </HoldMenu.ItemIcon>
            </HoldMenu.Item>
            <HoldMenu.Item onSelect={() => onCopy(message)}>
              <HoldMenu.ItemTitle>Copy</HoldMenu.ItemTitle>
              <HoldMenu.ItemIcon sf="doc.on.doc" md="content_copy">
                <CopySvg />
              </HoldMenu.ItemIcon>
            </HoldMenu.Item>
          </HoldMenu.Group>

          <HoldMenu.Group>
            <HoldMenu.Item destructive onSelect={() => onDelete(message.id)}>
              <HoldMenu.ItemTitle>Delete</HoldMenu.ItemTitle>
              <HoldMenu.ItemIcon sf="trash" md="delete">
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

- `HoldMenu` — compound namespace (`Root`, `Trigger`, `Content`, `Reactions`, `Reaction`, `EmojiPicker`, `MoreReactions`, `Actions`, `Group`, `Item`, `ItemTitle`, `ItemIcon`)
- `useHoldMenu()` — returns `{ isOpen, open, close }` inside a `HoldMenu.Root` (the `Trigger` render function and the `Root` ref give the same)
- `dismissHoldMenu()` — dismisses whichever menu is currently open

### Parts

| Part | Props | Notes |
| --- | --- | --- |
| `HoldMenu.Root` | `recyclingKey?`, `onOpenChange?(open)`, `ref?: { open(opts?), close() }` | Renders no view. Changing `recyclingKey` while pressing or open cancels with a fade, and a pick made for the previous item is dropped rather than sent to the new one. |
| `HoldMenu.Trigger` | `ViewProps`, `disabled?`, `children: ReactNode \| (({ isOpen, open, close }) => ReactNode)` | A layout wrapper: `style` sizes and places it. Give your bubble its own look (background, border, padding) on the child, which is what shrinks, lifts and is captured. `disabled` disables press shrink, haptic, and open. |
| `HoldMenu.Content` | `align?: "start" \| "end"` (default `"start"`, RTL-aware), `testID?`, `className?`, `style?` | Children mount only while holding or open. Empty content cancels silently. |
| `HoldMenu.Reactions` | `accessibilityLabel?`, `className?`, `style?` | Overflow drops trailing unselected reactions first. |
| `HoldMenu.Reaction` | `emoji`, `onSelect()`, `selected?`, `accessibilityLabel?`, `testID?`, `className?`, `style?` | Defaults accessibility label to `emoji`. |
| `HoldMenu.EmojiPicker` | `onSelect(emoji)`, `accessibilityLabel`, `testID?` | A `+` that opens the system emoji picker (see below). |
| `HoldMenu.MoreReactions` | `onPress()`, `accessibilityLabel`, `testID?`, `className?`, `style?` | A `+` that opens your own picker (see below). |
| `HoldMenu.Actions` | `accessibilityLabel?`, `className?`, `style?` | Direct `Item` children coalesce into one group. |
| `HoldMenu.Group` | `className?`, `style?` | Platform draws the separator between groups. |
| `HoldMenu.Item` | `onSelect()`, `destructive?`, `disabled?`, `testID?`, `className?`, `style?` | `onSelect` fires after the menu closes and any keyboard is down, so it can focus a composer. |
| `HoldMenu.ItemTitle` | `children` (text), `className?`, `style?` | Required inside `Item`. Plain text, since iOS and Android draw it natively. |
| `HoldMenu.ItemIcon` | `sf?` (SF Symbol), `md?` (Material Symbol), `children?` (Web node), `className?`, `style?` | Each platform draws its own symbol set, tinted to match the row. Directional `md` symbols such as `reply` flip in right-to-left layouts. |

Parts must sit inside their parent (`Item` in `Actions` or `Group`, `Reaction`, `EmojiPicker` and `MoreReactions` in `Reactions`, and so on); a misplaced part throws an error naming where it belongs.

On Web, every menu part accepts `className` and `style`. Default styles are injected with zero-specificity `:where([data-hold-menu-*])` selectors following `prefers-color-scheme`, so Tailwind or plain CSS classes override them without `!important`. On iOS and Android, `className` and `style` on menu parts are ignored — the platform renders the menu and inherits appearance from the host window/Activity (including `Appearance.setColorScheme`).

### The `+` button

`HoldMenu.EmojiPicker` opens the system emoji picker: the emoji keyboard on iOS, the `EmojiPickerView` sheet on Android. `HoldMenu.MoreReactions` runs your own picker. Use either one, or both: the bar shows a single `+`, and the system picker wins wherever it exists.

| Parts in `Reactions` | iOS with the emoji keyboard | iOS without it (or a hardware keyboard) | Android | Web |
| --- | --- | --- | --- | --- |
| `EmojiPicker` | Emoji keyboard | No `+` | Picker sheet | No `+` |
| `MoreReactions` | Your picker | Your picker | Your picker | Your picker |
| Both | Emoji keyboard | Your picker | Picker sheet | Your picker |

### Programmatic anchoring on Web (`open({ anchorRef })`)

For desktop hover pills (like Slack/Discord/WhatsApp Web), call `useHoldMenu().open({ anchorRef })` with a ref to the pill button. On native, `anchorRef` is ignored and the menu lifts the trigger.

## Platform behavior

- **iOS:** 0.4 s / 10 pt hold, 150 ms rest-before-shrink delay (size-clamped on tall bubbles), secondary-click touch-down cancellation, haptic on lift, interactive slide-to-select with stretch physics, iOS 26+ Liquid Glass (`UIGlassEffect`) with dim scrim and pre-26 `UIBlurEffect`, native keyboard dismissal before capture, native root-snapshot shield during `+` emoji keyboard, VoiceOver custom action, escape, and focus restore. The action is named by the key `"Show Menu"` in your app's `Localizable.strings`, so translate it there.
- **Android:** System long-press timeout and touch slop, TalkBack's standard long-press action (announced in the user's language) and accessibility focus restore, inner container so user `style.transform` never conflicts, native `OnBackPressedCallback` (works inside RN `<Modal>` and dismisses the emoji sheet before the menu), Material 3 scrim (32%) + Material You dynamic colors on Android 12+ (standard M3 baseline on API 26–30), Material Symbols drawn by `expo-symbols` (a missing `expo-symbols` logs one warning in development and leaves the icon out), bounded `HardwareRenderer` strip capture + `SurfaceView` `PixelCopy` compositing, native IME dismissal before capture.
- **Web:** React Aria `useContextMenu` (right-click, Ctrl+click, Ctrl+Enter, `Shift+F10` / `ContextMenu` when the trigger is focusable via `tabIndex={0}`, mobile long press) on a single React Native Web `View` trigger (preserving all RN styles, desktop text selection, and link clicks), 150 ms touch-only rest-before-shrink, zero-specificity `:where()` CSS defaults.
- **How content reaches native:** On iOS and Android, `<HoldMenu.Content>` mounts when a hold starts and each part renders as a native view, so React keeps order, conditional items and `<Suspense>` as written. The menu presents once that content has mounted (after anything suspending inside it resolves) and shows it as it was at that moment.

## License

MIT
