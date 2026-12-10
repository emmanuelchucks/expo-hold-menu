---
name: expo-hold-menu
description: Use when building, integrating, or troubleshooting long-press hold menus with expo-hold-menu in a React Native, Expo, or React Native Web app.
---

# expo-hold-menu

Standalone native long-press hold menu for iOS (UIKit + Liquid Glass), Android (Jetpack Compose + Material 3), and Web (React Aria) with zero private OS APIs.

## Core model

- **One entry point:** `expo-hold-menu`. No subpaths, no provider, no theme prop, no keyboard adapter.
- **Three exports:** `HoldMenu` (namespace), `useHoldMenu()`, `dismissHoldMenu()`.
- **Lazy mounting:** `<HoldMenu.Content>` mounts its children **only while holding/open**. Never wrap items in a function child — write normal components using hooks (`useTranslation()`, context, live timestamps) directly inside `<HoldMenu.Content>`.
- **Platform appearance:** iOS and Android inherit light/dark mode from the host window/Activity (including `Appearance.setColorScheme`). Web ships zero-specificity `:where([data-hold-menu-*])` CSS defaults following `prefers-color-scheme`; pass `className` or `style` to restyle Web parts.

## Canonical pattern

```tsx
import { HoldMenu, useHoldMenu, dismissHoldMenu } from "expo-hold-menu";

<HoldMenu.Root recyclingKey={message.id} onOpenChange={setOpen}>
  <HoldMenu.Trigger disabled={isSending}>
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

- Name the screen-reader action that opens the menu with RN's own `accessibilityActions={[{ name: "longpress", label: t("showMenu") }]}` on `HoldMenu.Trigger`; the Trigger handles `longpress` itself and still calls your `onAccessibilityAction`.

- `HoldMenu.Trigger` is a layout wrapper: give the bubble its background, border and padding on the child, which is what shrinks, lifts and is captured.
- Parts must sit inside their parent (`Item` in `Actions` or `Group`, `Reaction`/`EmojiPicker`/`MoreReactions` in `Reactions`, `ItemTitle`/`ItemIcon` in `Item`); a misplaced part throws. `ItemTitle` takes plain text.
- `useHoldMenu()`, the `Trigger` render function and the `Root` ref all give `open` and `close`.

- Pass `recyclingKey={item.id}` on `HoldMenu.Root` inside LegendList, FlashList, or any recycling list so a recycled row cancels an active hold cleanly.
- The `+`: `HoldMenu.EmojiPicker` (`onSelect(emoji)`) opens the system emoji picker; `HoldMenu.MoreReactions` (`onSelect()`) opens your own. Both need `accessibilityLabel`. Render both to fall back to yours on Web and on an iPhone without the emoji keyboard or with a hardware keyboard; only one `+` shows.
- `HoldMenu.ItemIcon` takes `sf` (SF Symbol, iOS), `md` (Material Symbol, Android, needs `expo-symbols`) and children (Web). Don't load an icon font yourself.
- On Web, attach a hover pill button with `const { open } = useHoldMenu(); open({ anchorRef })`.
- `onSelect` always fires *after* the overlay has fully closed and any keyboard is dismissed, followed by `onOpenChange(false)`.
- Requires React 19.2+, React Native 0.82+, Expo SDK 55+, and a dev build (not Expo Go) on native.
