# expo-hold-menu

The long-press hold menu on a chat message, for React Native and Expo: the message lifts, a reaction bar sits above it and an action list below, and you can slide your finger straight onto a pick. It draws on each platform's own surfaces: **iOS** (UIKit, Liquid Glass on iOS 26+), **Android** (Jetpack Compose with Material 3 and Material You) and **Web** (React Aria). I built it from scratch on public APIs only: no private UIKit, no reflection, no React Native internals.

<table>
  <tr>
    <th>iOS (Liquid Glass)</th>
    <th>Android (Material 3)</th>
  </tr>
  <tr>
    <td><video src="https://github.com/user-attachments/assets/21bb372f-dafe-407c-a168-42ae0a73b04b" width="300" controls muted><a href="https://github.com/emmanuelchucks/expo-hold-menu#readme">Watch the clip on GitHub</a></video></td>
    <td><video src="https://github.com/user-attachments/assets/c271aead-a26d-4a97-9fc8-e77dc1d5f9c4" width="300" controls muted><a href="https://github.com/emmanuelchucks/expo-hold-menu#readme">Watch the clip on GitHub</a></video></td>
  </tr>
</table>

## Why I built this

Every hold-menu library I tried for a chat app broke somewhere: private UIKit APIs, frozen or janky open animations, tall messages running off the screen, LegendList or FlashList recycling a row mid-hold, or keyboard avoidance fighting the emoji keyboard. `expo-hold-menu` owns the gesture, the snapshot, the layout, the keyboard handoff and the animation natively on iOS and Android, and renders real React Aria parts on Web.

### Why not the system context menu (Expo UI, Zeego)?

Expo UI's and Zeego's context menus wrap the system menus: `UIContextMenuInteraction` or SwiftUI's `.contextMenu` on iOS, and an anchored dropdown on Android. On iOS those take a preview and a list of actions, but there's no public way to put a reaction bar beside the lifted preview on the same press, or to choose what the preview looks like while it's lifted; libraries that add one reach into UIKit's private views. Android's menus don't lift a preview at all. So this library draws the whole menu itself, with each platform's own materials and motion.

## Install

```bash
pnpm add expo-hold-menu
```

It needs a development build (not Expo Go) on iOS and Android, React 19.2+, React Native 0.85+ and Expo SDK 56+, and an iOS deployment target of 16.4 or later, which is SDK 56's default (a bare React Native app sets it in its Podfile). CI builds the example on that floor (Expo SDK 56, React Native 0.85, React 19.2) and on Expo SDK 58 (React Native 0.88, React 19.3).

On Web the menu is built on React Aria, so a Web app installs it next to React Native Web. Add `react-aria-components` and `react-aria` together so they stay on the same release:

```bash
npx expo install react-dom react-native-web react-aria-components react-aria
```

An iOS or Android app installs none of these. No provider, no config plugin and no theme setup. The only required peers are React, React Native and `expo`, which a bare React Native app adds with `npx install-expo-modules`. The other optional peer is [`expo-symbols`](https://docs.expo.dev/versions/latest/sdk/symbols/), which draws `md` icons on Android, as it does for Expo Router. Install it with `expo-font`, which it needs and which not every template lists, so both stay on your SDK's versions:

```bash
npx expo install expo-symbols expo-font
```

## Usage

Compose the menu from parts. `<HoldMenu.Content>` mounts its children **only while a hold is live or the menu is open**, so resting list rows cost nothing and components with hooks (like `useTranslation()` or a live permission check) work inside it.

```tsx
import { HoldMenu } from "expo-hold-menu";

function MessageRow({ message, onReact, onReply, onCopy, onDelete }) {
  const { t } = useTranslation();
  return (
    <HoldMenu.Root recyclingKey={message.id}>
      <HoldMenu.Trigger
        accessible
        accessibilityActions={[{ name: "longpress", label: t("Show menu") }]}
        tabIndex={0}
      >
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
            accessibilityLabel={t("More emoji")}
            onSelect={(emoji) => onReact(message.id, emoji)}
          />
          <HoldMenu.MoreReactions
            accessibilityLabel={t("More emoji")}
            onSelect={() => openEmojiSheet(message.id)}
          />
        </HoldMenu.Reactions>

        <HoldMenu.Actions>
          <HoldMenu.Group>
            <HoldMenu.Item onSelect={() => onReply(message)}>
              <HoldMenu.ItemTitle>{t("Reply")}</HoldMenu.ItemTitle>
              <HoldMenu.ItemIcon sf="arrowshape.turn.up.backward" md="reply">
                <ReplySvg />
              </HoldMenu.ItemIcon>
            </HoldMenu.Item>
            <HoldMenu.Item onSelect={() => onCopy(message)}>
              <HoldMenu.ItemTitle>{t("Copy")}</HoldMenu.ItemTitle>
              <HoldMenu.ItemIcon sf="doc.on.doc" md="content_copy">
                <CopySvg />
              </HoldMenu.ItemIcon>
            </HoldMenu.Item>
          </HoldMenu.Group>

          <HoldMenu.Group>
            <HoldMenu.Item destructive onSelect={() => onDelete(message.id)}>
              <HoldMenu.ItemTitle>{t("Delete")}</HoldMenu.ItemTitle>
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

- `HoldMenu`: the parts (`Root`, `Trigger`, `Content`, `Reactions`, `Reaction`, `EmojiPicker`, `MoreReactions`, `Actions`, `Group`, `Item`, `ItemTitle`, `ItemIcon`)
- `useHoldMenu()`: `{ isOpen, open, close }` inside a `HoldMenu.Root` (the `Trigger` render function and the `Root` ref give the same)
- `dismissHoldMenu()`: closes whichever menu is open, and resolves as `close()` does

### Parts

| Part | Props | Notes |
| --- | --- | --- |
| `HoldMenu.Root` | `recyclingKey?`, `onOpenChange?(open)`, `ref?: { open(opts?), close() }` | Renders no view. See `recyclingKey` below. |
| `HoldMenu.Trigger` | `ViewProps`, `disabled?`, `children: ReactNode \| (({ isOpen, open, close }) => ReactNode)` | A layout wrapper: `style` sizes and places it. Give your bubble its own look (background, border, padding) on the child, the part that's pressed, lifted and captured. `disabled` turns off the user's ways to open it (hold, secondary click, `Shift+F10`, the accessibility action) and the press feedback; your own `open()` still works, so a menu can open only from your own button. |
| `HoldMenu.Content` | `align?: "start" \| "end"` (default `"start"`, RTL-aware), `materialColors?` (Android, see [Appearance](#appearance)), `testID?`, `className?`, `style?` | Children mount only while holding or open. Empty content cancels silently. |
| `HoldMenu.Reactions` | `accessibilityLabel?`, `className?`, `style?` | Short of room across the screen, the ends and then the cells close in, down to the platform's least touch target (44 pt, 48 dp, and on Web WCAG's 24 CSS px, or your cells' own size if smaller), staying circles; only then are trailing unselected reactions left out. On Web the bar is measured as you style it, and fitted again when the window resizes, or a reaction or its `selected` changes while the menu is open. |
| `HoldMenu.Reaction` | `emoji`, `onSelect()`, `selected?`, `accessibilityLabel?`, `testID?`, `className?`, `style?` | The label defaults to the emoji, which screen readers name in the user's language. |
| `HoldMenu.EmojiPicker` | `onSelect(emoji)`, `accessibilityLabel`, `testID?` | The emoji button that opens the system emoji picker (see below). |
| `HoldMenu.MoreReactions` | `onSelect()`, `accessibilityLabel`, `testID?`, `className?`, `style?` | The emoji button that opens your own picker (see below). |
| `HoldMenu.Actions` | `accessibilityLabel?`, `className?`, `style?` | Each run of `Item`s placed straight in it is a group of its own. |
| `HoldMenu.Group` | `className?`, `style?` | Each platform draws a line between groups. A group with no items is left out. |
| `HoldMenu.Item` | `onSelect()`, `destructive?`, `disabled?`, `testID?`, `className?`, `style?` | `onSelect` runs after the menu has closed and any keyboard is down, so it can focus a composer. |
| `HoldMenu.ItemTitle` | `children` (text), `className?`, `style?` | Required, directly inside `Item`: it's the row's text, its screen-reader name and, on Web, what typing a letter jumps to. Without it the row is blank and development logs a warning. Plain text, since iOS and Android draw it natively. |
| `HoldMenu.ItemIcon` | `sf?` (SF Symbol), `md?` (Material Symbol), `children?` (Web node), `className?`, `style?` | Each platform draws its own symbol set, tinted to match the row. Directional `md` symbols such as `reply` flip in right-to-left layouts. |

Parts must sit inside their parent (`Item` in `Actions` or `Group`, `Reaction`, `EmojiPicker` and `MoreReactions` in `Reactions`, and so on); a misplaced part throws an error naming where it belongs.

Every pick (`Reaction`, `EmojiPicker`, `MoreReactions`, `Item`) is an `onSelect`, and runs after the menu has closed, followed by `onOpenChange(false)`.

### `recyclingKey`

The same name, type (`string | null`) and job as [`expo-image`'s](https://docs.expo.dev/versions/latest/sdk/image/#recyclingkey): in a list that reuses row views for other items (LegendList, FlashList), pass the item's id. When the row is reused for another item while its menu is pressing or open, the menu closes with a fade, the row shows the new item at once, and a pick made for the old item is dropped rather than sent to the new one.

### The emoji button

`HoldMenu.EmojiPicker` opens the system emoji picker: the emoji keyboard on iOS, the `EmojiPickerView` sheet on Android. `HoldMenu.MoreReactions` runs your own picker. Use either one, or both: the bar ends with a single emoji button, and the system picker wins wherever it exists. The button is what each platform's messaging app ends its reactions with: a grey smiley on iOS, as in Messages; Material's `add_reaction` on Android, as in Google Messages; and a `+` on Web.

| Parts in `Reactions` | iOS with the emoji keyboard | iOS without it (or a hardware keyboard) | Android | Web |
| --- | --- | --- | --- | --- |
| `EmojiPicker` | Emoji keyboard | No button | Picker sheet | No button |
| `MoreReactions` | Your picker | Your picker | Your picker | Your picker |
| Both | Emoji keyboard | Your picker | Picker sheet | Your picker |

Both parts require `accessibilityLabel`: the button shows only an icon, so a screen reader has nothing else to say (React Aria requires a label on icon-only buttons for the same reason).

### Opening it yourself

`useHoldMenu().open()`, the `Trigger` render function's `open` and the `Root` ref's `open()` open the menu from your own button, such as a hover pill. On Web, pass `open({ anchorRef })` to anchor the popover to that button; on iOS and Android `anchorRef` is ignored and the menu lifts the trigger. Add `disabled` to the `Trigger` for a menu that opens only from your button. `open()` resolves `true` once the menu is on screen and `onOpenChange(true)` has run, and `false` if no menu opens: when the trigger's screen isn't the one the user sees (the app is in the background, the screen is off, or a `<Modal>`, an alert, a dialog or the notification shade is over it), when this trigger's menu is already opening or open, or when the hold ends before its menu shows (its `Content` has nothing to show or hasn't mounted within a second, or a touch, Back or another menu ends it). On Web that's a hidden tab, a trigger that isn't drawn (`display: none`, as on a screen that isn't showing), or a modal dialog drawn over the trigger: one marked `aria-modal`, as React Native Web's `<Modal>` marks itself.

`close()` resolves `true` once the menu is gone and `onOpenChange(false)` has run, after a pick already made in it. A close already under way (a tap outside, a pick) counts, and `close()` resolves when it ends. It resolves `false` when no menu was on screen; a hold whose menu hasn't shown yet ends, and its `open()` resolves `false`. `dismissHoldMenu()` does the same for whichever menu is open.

## Behaviour

These follow what the platforms' own menus and the big chat apps do, so the library has no option for them:

- Holding a message while typing opens its menu at once, and the keyboard goes down with it, as with UIKit's own context menu. If that moves your list, the message and its menu move with their row in the same motion. `onOpenChange(true)` comes as the menu shows, while the keyboard is still on its way down. The keyboard stays down after a reaction. A pick runs after the keyboard is down, so Reply can bring it back by focusing your composer in its `onSelect`.
- On iOS and Android, a button or link held inside the message is let go as the hold begins: its `onPress` doesn't run, and the lifted message shows it at rest, with nothing for you to do. That holds for a press drawn from state, as `Pressable`'s and `Text`'s are. `TouchableOpacity` fades back over 250 ms of its own, so it's pictured still faded: use `Pressable` inside a message.
- Reacting to a message whose bottom is off-screen doesn't scroll the list, as in WhatsApp, Telegram, Google Messages and iMessage. If you want the new reaction seen, scroll to it in your `onSelect`.
- Tapping outside the emoji sheet closes the whole menu, on iOS and Android. On Android, Back or dragging the sheet down closes only the sheet, back to the menu, as Android's sheets do.
- A message too tall for the screen with its menu: on iOS it's shown whole, shrunk only as far as it must be to fit below the reactions, with the actions over its end, as UIKit's own context menu shows a tall preview. On Android it's shrunk only if it then fits whole with the menu at 55% of its size or more; otherwise it lifts at its own size, showing its start, faded where it's cut.
- One menu is open at a time. Opening another, from a hold or your own `open()`, ends the open one at once: a pick already made in it runs, its `onOpenChange(false)` fires, then the new menu opens.

## Accessibility

- **Opening the menu:** the `Trigger` handles React Native's own `longpress` accessibility action. Name it in the user's language with `accessibilityActions={[{ name: "longpress", label: t("Show menu") }]}`; your own `onAccessibilityAction` still runs. Unnamed, Android's TalkBack offers its own long-press action in the user's language, and on iOS VoiceOver users open the menu with a double-tap and hold. On Web, the browser's context-menu command opens it (`Shift+F10`, the `ContextMenu` key, or VoiceOver's Control-Option-Shift-M), when the trigger is focusable with `tabIndex={0}`.
- **A chat bubble is one element:** put `accessible` on its `Trigger`, as chat apps do, so VoiceOver and TalkBack read the bubble in one stop and offer its actions (VoiceOver offers a custom action only on an element, not on what's inside one). VoiceOver then can't reach a link inside the bubble, so offer each one ("Read more", a URL) as another entry in the same `accessibilityActions` and handle it in `onAccessibilityAction`; the example's chat does this.
- **A card with its own controls** (a player, a poll, several buttons) leaves `accessible` off, so each control stays reachable. A double-tap and hold anywhere on it still opens the menu with VoiceOver and TalkBack.
- **Labels:** `EmojiPicker` and `MoreReactions` require `accessibilityLabel` (see above). A `Reaction` is announced by its emoji. On `Reactions` and `Actions`, `accessibilityLabel` names the group: VoiceOver reads it as it enters the reaction bar or the action list, and on Web it's the toolbar's and the menu's `aria-label`. TalkBack has no group names, so Android doesn't use it.
- **In the open menu:** VoiceOver and TalkBack start on the first emoji (or, with no emoji, the first action that isn't `disabled`) and move through the emoji, then the actions, in reading order. On Android the dimmed area is read after the last action, as Material's modal sheet reads its scrim, so touching it and double-tapping closes the menu; Back closes it too. Material names its scrims "Close sheet" and the like, but those strings are private to Material, so ours is the platform's public, translated "Cancel". On Android, opening the emoji sheet moves focus into it, and leaving it with Back or a drag down puts focus back on its button. Closing the menu puts focus back on the message, or, on iOS and Android, on the stop inside it that had focus as the hold began. On Android a keyboard's or D-pad's focus goes back there too, and `onSelect` runs after, so a Reply that focuses your composer keeps focus there, inside a `<Modal>` as well.

## Appearance

- **iOS and Android** draw the menu with the system's own materials and follow the app's light or dark, including `Appearance.setColorScheme`. `className` and `style` on menu parts are ignored there.
- **Your own colours on Android:** the menu takes Material You's colours, from the wallpaper, unless you pass your app's own Material 3 ones, for the scheme it's showing now:

  ```tsx
  const dark = useColorScheme() === "dark";
  <HoldMenu.Content materialColors={dark ? darkColors : lightColors}>
  ```

  They're plain JavaScript, so a change ships over the air. Pass all seven roles, each a colour string React Native reads, so the menu is never half yours and half the wallpaper's; if one is missing or isn't a colour, the menu keeps Material You's and development logs a warning. A bigger palette, such as Expo UI's `useMaterialColors({ seedColor })`, can be passed as it is.

  | Role | Light | Dark |
  | --- | --- | --- |
  | `surfaceContainer` | Action list, emoji sheet | |
  | `surfaceContainerHigh` | Reaction bar | Action list, emoji sheet |
  | `surfaceContainerHighest` | | Reaction bar |
  | `onSurface` | Titles, icons, highlights | The same |
  | `onSurfaceVariant` | Emoji button, `disabled` items, the sheet's handle | The same |
  | `outlineVariant` | Lines between groups | The same |
  | `error` | `destructive` items | The same |

  Light or dark here is what your app tells Android: an app with its own theme switch passes it on with `Appearance.setColorScheme`, which the rest of the menu needs too.

  Android's emoji picker, inside the sheet, takes its text from the system theme, light or dark to suit your sheet; with your own colours its picked tab is in that text colour rather than the wallpaper's. iOS has no such prop, since its menus are the system's glass.
- **Web** follows your page's light or dark, read where the trigger sits each time the menu opens: a [`color-scheme`](https://developer.mozilla.org/docs/Web/CSS/color-scheme) of `light` or `dark` you declare wins; then a `dark` or `light` class or `data-theme` on an ancestor, as Tailwind and shadcn apps use; then the OS, so a page that declares none, like a stock Expo Web app, follows the system as React Native Web's `useColorScheme()` does. Every menu part takes `className` and `style`; the defaults sit in `@layer base` under zero-specificity `:where([data-hold-menu-*])` selectors, so Tailwind or plain CSS classes win without `!important`. The `Trigger` is a React Native `View` on Web too, so it takes `style`, not `className`.
- **`className` on the `Trigger`** works once your styling library wraps it, as it does any third-party component: `const Trigger = withUniwind(HoldMenu.Trigger)` with Uniwind, or `cssInterop(HoldMenu.Trigger, { className: "style" })` with NativeWind 4.
- **The open message on Web** has a 2 px ring. While its menu is open the `Trigger` carries `data-hold-menu-open`, and the ring is that element's `::after`, so one rule in your stylesheet changes or removes it:

  ```css
  [data-hold-menu-open]::after { box-shadow: none; }
  ```

  To mark the message your own way instead, on any platform, read `isOpen` from the `Trigger`'s render function.

## Platform details

- **iOS:** 0.4 s / 10 pt hold; from 0.16 s the bubble grows as UIKit's own context menu grows it on that iOS version (a few points on its longest side, so a tall bubble barely moves), with UIKit's soft shadow, and goes back as UIKit's does if you let go or scroll first. Held, it carries on growing as it lifts, to UIKit's lifted size (26 pt longer on its longest side, at most 1.15×), Reduce Motion or not. It grows in place, so until the menu lifts it the next row can cover a few points of its edge, and a row wrapper with `overflow: hidden` clips those points and its shadow; UIKit draws its pressed view above the screen through a private live portal, and the public stand-in, a snapshot, would freeze the bubble (a pressed link, a playing video) on every press. Where your list hides part of a message (its edge, or a row or bar drawn over it), the copy comes back into the list where the message sits, as UIKit's does, so whatever clips the message clips it (a row wrapper with `overflow: hidden` too) and whatever is drawn over it covers it from the first frame, while the part they hide fades out above them; on iOS 26+ it also lifts out of the list that way, fading in. Secondary click on iPad, haptic on lift, slide-to-select with iOS's stretch, Liquid Glass (`UIGlassEffect`) on iOS 26+ and `UIBlurEffect` before, the keyboard going down with the lift, the screen behind frozen while the emoji keyboard is up, VoiceOver escape and focus restore.
- **Android:** the system's long-press timeout and touch slop, no press feedback before the menu lifts (as in Google Messages), Back as a gesture or a key (inside React Native's `<Modal>` too, where Back given up on the nav bar, held down, or taken by Android 16's predictive back never closes the `<Modal>` under the menu; it closes the emoji sheet before the menu), Material 3's 32% scrim and Material You colours on Android 12+ (the Material 3 baseline on API 26–30), Material Symbols drawn by `expo-symbols` (without it, development logs one warning and the icon is left out), strip capture straight into GPU (hardware) bitmaps with `SurfaceView` content drawn in, the keyboard going down with the lift, TalkBack focus on the first item, a dimmed area TalkBack can close, focus restore, and keyboard and D-pad focus only on the menu's items.
- **Web:** React Aria's `useContextMenu` (right-click, Ctrl+click, Ctrl+Enter, `Shift+F10` / `ContextMenu`, mobile long press) on a single React Native Web `View` trigger (keeping its React Native styles, desktop text selection and link clicks), a 150 ms touch-only rest before the press-shrink. A mouse opens the menu at the pointer; a touch, a pen, a key or a screen reader opens it at the message, and a key or a screen reader puts focus in it. A pen holds like a finger wherever the browser fires `contextmenu` for it (Android, Windows); on an iPad, Apple Pencil doesn't open the menu, since Safari fires no `contextmenu` and React Aria's long press takes only touch and mouse. A touch hold moves focus to the message (a `Trigger` with `tabIndex={0}`), or else out of a text field, so the keyboard goes down and stays down after the pick; keyboard and mouse opens hand focus back where it was. The menu sits against the part of the message that can be seen, below the edge of a scrolled list, and is placed again whenever the window or the keyboard resizes the screen; with no room above or below, the message's first 44 px stay in view and the menu covers the rest, its actions scrolling.
- **Web direction and language:** the menu reads the way the trigger renders, by its computed CSS `direction`, which follows `dir` on `<html>` or an ancestor, not by the browser's language. React Native Web doesn't set `dir` from `I18nManager`, so a right-to-left Web app sets `dir="rtl"` itself. The menu keeps your React Aria `I18nProvider`'s language, or else the page's `lang` for the trigger, when that reads the same way. On Metro, import it as `import { I18nProvider } from "react-aria-components/I18nProvider"`: Metro resolves a package root and its subpaths to different builds, so a provider from `react-aria`'s root doesn't reach the menu, and it bundles everything a root re-exports, so import React Aria Components by subpath (`react-aria-components/Menu`), as this library does.
- **How content reaches native:** on iOS and Android, `<HoldMenu.Content>` mounts when a hold starts and each part renders as a native view, so React keeps order, conditional items and `<Suspense>` as written. The menu opens once that content has mounted (after anything suspending inside it resolves) and shows it as it was at that moment. If it hasn't mounted within a second, no menu opens.

## License

MIT
