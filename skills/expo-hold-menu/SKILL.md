---
name: expo-hold-menu
description: Use when building, integrating, or troubleshooting long-press hold menus with expo-hold-menu in a React Native, Expo, or React Native Web app.
---

# expo-hold-menu

The long-press hold menu on a chat message for iOS (UIKit, Liquid Glass on 26+), Android (Jetpack Compose, Material 3) and Web (React Aria), built from scratch on public APIs.

## Core model

- **One entry point:** `expo-hold-menu`. No subpaths, no provider, no theme object, no keyboard adapter.
- **Three exports:** `HoldMenu` (the parts), `useHoldMenu()`, `dismissHoldMenu()`.
- **Lazy mounting:** `<HoldMenu.Content>` mounts its children **only while holding/open**. Write normal components with hooks (`useTranslation()`, context, live timestamps) directly inside it; never wrap items in a function child.
- **Every pick is `onSelect`** (`Reaction`, `EmojiPicker` with the emoji, `MoreReactions`, `Item`). It runs after the menu has closed and any keyboard is down, then `onOpenChange(false)`.
- **Appearance:** iOS and Android follow the app's light/dark, including `Appearance.setColorScheme`. Web follows the page's declared `color-scheme`, then a `dark`/`light` class or `data-theme`, then the OS; restyle Web menu parts with `className` or `style`. Android uses Material You unless `HoldMenu.Content` gets `materialColors`: all seven Material 3 roles (`surfaceContainer`, `surfaceContainerHigh`, `surfaceContainerHighest`, `onSurface`, `onSurfaceVariant`, `outlineVariant`, `error`) as colour strings, for the scheme showing now (`useColorScheme()`). iOS takes no colours.

## Canonical pattern

```tsx
import { HoldMenu, useHoldMenu, dismissHoldMenu } from "expo-hold-menu";

<HoldMenu.Root recyclingKey={message.id} onOpenChange={setOpen}>
  <HoldMenu.Trigger
    accessible
    accessibilityActions={[{ name: "longpress", label: t("showMenu") }]}
    disabled={isSending}
    tabIndex={0}
  >
    <MessageBubble message={message} />
  </HoldMenu.Trigger>

  <HoldMenu.Content align={message.mine ? "end" : "start"}>
    <HoldMenu.Reactions>
      {EMOJIS.map((emoji) => (
        <HoldMenu.Reaction
          key={emoji}
          emoji={emoji}
          selected={selected.has(emoji)}
          onSelect={() => toggleReaction(message.id, emoji)}
        />
      ))}
      <HoldMenu.EmojiPicker
        accessibilityLabel={t("moreEmoji")}
        onSelect={(emoji) => toggleReaction(message.id, emoji)}
      />
      <HoldMenu.MoreReactions
        accessibilityLabel={t("moreEmoji")}
        onSelect={() => openWebOrFallbackPicker(message.id)}
      />
    </HoldMenu.Reactions>

    <HoldMenu.Actions>
      <HoldMenu.Group>
        <HoldMenu.Item onSelect={() => reply(message)}>
          <HoldMenu.ItemTitle>{t("reply")}</HoldMenu.ItemTitle>
          <HoldMenu.ItemIcon sf="arrowshape.turn.up.backward" md="reply">
            <ReplyIcon />
          </HoldMenu.ItemIcon>
        </HoldMenu.Item>
      </HoldMenu.Group>
      <HoldMenu.Group>
        <HoldMenu.Item destructive onSelect={() => remove(message.id)}>
          <HoldMenu.ItemTitle>{t("delete")}</HoldMenu.ItemTitle>
          <HoldMenu.ItemIcon sf="trash" md="delete">
            <TrashIcon />
          </HoldMenu.ItemIcon>
        </HoldMenu.Item>
      </HoldMenu.Group>
    </HoldMenu.Actions>
  </HoldMenu.Content>
</HoldMenu.Root>
```

## Rules & gotchas

- `HoldMenu.Trigger` is a layout wrapper: give the bubble its background, border and padding on the child, the part that's pressed, lifted and captured.
- Parts must sit inside their parent (`Item` in `Actions` or `Group`, `Reaction`/`EmojiPicker`/`MoreReactions` in `Reactions`, `ItemTitle`/`ItemIcon` in `Item`); a misplaced part throws. `ItemTitle` takes plain text.
- `useHoldMenu()`, the `Trigger` render function and the `Root` ref all give `open` and `close`. On Web, anchor to a hover pill with `open({ anchorRef })`.
- `close()` and `dismissHoldMenu()` resolve `true` once the menu is gone and `onOpenChange(false)` has run (after a pick made in it; a close already under way counts), `false` if no menu was on screen. Await it before navigating away or focusing something the menu covered.
- `open()` resolves `true` once the menu is on screen and `onOpenChange(true)` has run, and `false` if none opens (the trigger's screen isn't the user's, its menu is already opening or open, or the hold ends first, including `Content` not mounted within 1 s). Branch on that answer rather than on a timer or `onOpenChange`. On Web, a hidden tab, a trigger that isn't drawn, or an `aria-modal` dialog (React Native Web's `<Modal>` is one) drawn over the trigger counts as not the user's screen; a custom Web modal should set `aria-modal="true"`.
- Name the reaction bar and the action list with `accessibilityLabel` on `Reactions` and `Actions` (VoiceOver group names, Web `aria-label`; unused on Android).
- `disabled` on the Trigger turns off the user's ways to open (hold, secondary click, `Shift+F10`, the accessibility action, press feedback) but not `open()`: add it for a menu that opens only from your own button.
- Pass `recyclingKey={item.id}` on `HoldMenu.Root` in LegendList, FlashList or any recycling list (same name, `string | null` type and job as `expo-image`'s): a reused row closes its menu and drops a pick made for the old item.
- The emoji button (a grey smiley on iOS, `add_reaction` on Android, `+` on Web): `HoldMenu.EmojiPicker` opens the system emoji picker; `HoldMenu.MoreReactions` opens your own. Both require `accessibilityLabel` because the button shows only an icon. Render both to fall back to yours on Web and on an iPhone without the emoji keyboard or with a hardware keyboard; only one button shows.
- Name the screen-reader open action with React Native's own `accessibilityActions={[{ name: "longpress", label }]}` on the Trigger; the Trigger opens the menu on it and still calls your `onAccessibilityAction`. Don't add a Localizable.strings key or a native action yourself.
- A chat bubble's Trigger takes `accessible` (one stop for screen readers; VoiceOver offers actions only on an element). Put links inside the bubble ("Read more", a URL) in the same `accessibilityActions` and handle them in `onAccessibilityAction`, since VoiceOver can't reach them then. A card with its own controls (player, poll, buttons) leaves `accessible` off.
- On Web, pass `tabIndex={0}` on the Trigger: `Shift+F10` and the `ContextMenu` key open the menu only from a focusable Trigger, and a touch hold moves focus there so the keyboard stays down after the pick.
- On Web, the menu's direction is the trigger's computed CSS `direction`, which follows `dir` on `<html>` or an ancestor; React Native Web doesn't set `dir` from `I18nManager`, so set `dir="rtl"` yourself. An app's own React Aria `I18nProvider` reaches the menu when imported from `react-aria-components/I18nProvider` (not `react-aria`'s root, which Metro resolves to a separate build). Import React Aria Components by subpath on Metro, which bundles everything a root re-exports.
- Don't size the Web reaction bar for narrow screens yourself: short of room it fits itself as native does (ends close in, cells narrow to WCAG's 24 px or your own smaller size, then trailing unselected emoji drop), from the sizes your `className`s give it, and again when the window resizes or a `selected` changes while open.
- `HoldMenu.ItemIcon` takes `sf` (SF Symbol, iOS), `md` (Material Symbol, Android, needs `expo-symbols`, installed with `expo-font`: `npx expo install expo-symbols expo-font`) and children (Web). Don't load an icon font yourself.
- Don't build what the library decides: the keyboard stays down after a reaction (focus your composer in Reply's `onSelect`), an off-screen reaction isn't scrolled to (scroll in `onSelect` if you want it seen), tapping outside the emoji sheet closes the whole menu, and Android Back closes only the sheet.
- On Web, light/dark is read each time the menu opens: a declared `color-scheme` of `light` or `dark`, then a `dark`/`light` class or `data-theme` on an ancestor, then the OS. There's no `colorScheme` prop. The open message's 2 px ring is `[data-hold-menu-open]::after`: change its `box-shadow` in a stylesheet.
- The Trigger takes `style`, not `className`; wrap it first: `withUniwind(HoldMenu.Trigger)`, or NativeWind 4's `cssInterop(HoldMenu.Trigger, { className: "style" })`.
- Inside a message use `Pressable` (or `Text` with `onPress`), not `TouchableOpacity`: on iOS and Android the hold cancels the press and pictures it at rest, but `TouchableOpacity`'s own 250 ms fade is pictured part-way. Don't track the hold's start to un-press things yourself.
- Only one menu is open at a time; opening another ends the open one at once (its pick and `onOpenChange(false)` first). Don't track or close the previous menu yourself.
- Don't reach for Expo UI's or Zeego's context menu for this: the system menus they wrap can't put a reaction bar beside a lifted custom preview on one press without private APIs.
- Requires React 19.2+, React Native 0.85+, Expo SDK 56+, iOS 16.4+ (SDK 56's default), and a dev build (not Expo Go) on native.
- On Web, install `react-aria-components` and `react-aria` together with `react-dom` and `react-native-web` (`npx expo install react-dom react-native-web react-aria-components react-aria`); iOS and Android apps don't need them.
