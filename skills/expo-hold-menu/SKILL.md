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
      <HoldMenu.MoreReactions
        accessibilityLabel={t("moreEmoji")}
        onSelect={(emoji) => toggleReaction(message.id, emoji)}
        onPress={() => openWebOrFallbackPicker(message.id)}
      />
    </HoldMenu.Reactions>

    <HoldMenu.Actions>
      <HoldMenu.Group>
        <HoldMenu.Item onSelect={() => reply(message)}>
          <HoldMenu.ItemTitle>{t("reply")}</HoldMenu.ItemTitle>
          <HoldMenu.ItemIcon
            ios="arrowshape.turn.up.left"
            android={{ fontFamily: "MaterialSymbols", glyph: "reply", autoMirrored: true }}
          >
            <ReplyIcon />
          </HoldMenu.ItemIcon>
        </HoldMenu.Item>
      </HoldMenu.Group>
      <HoldMenu.Group>
        <HoldMenu.Item destructive onSelect={() => remove(message.id)}>
          <HoldMenu.ItemTitle>{t("delete")}</HoldMenu.ItemTitle>
          <HoldMenu.ItemIcon
            ios="trash"
            android={{ fontFamily: "MaterialSymbols", glyph: "delete" }}
          >
            <TrashIcon />
          </HoldMenu.ItemIcon>
        </HoldMenu.Item>
      </HoldMenu.Group>
    </HoldMenu.Actions>
  </HoldMenu.Content>
</HoldMenu.Root>
```

## Rules & gotchas

- iOS VoiceOver's open action is named by the key `"Show Menu"` in the app's `Localizable.strings`; translate it there.

- `HoldMenu.Trigger` is a layout wrapper: give the bubble its background, border and padding on the child, which is what shrinks, lifts and is captured.
- Parts must sit inside their parent (`Item` in `Actions` or `Group`, `Reaction`/`MoreReactions` in `Reactions`, `ItemTitle`/`ItemIcon` in `Item`); a misplaced part throws. `ItemTitle` takes plain text.
- `useHoldMenu()`, the `Trigger` render function and the `Root` ref all give `open` and `close`.

- Pass `recyclingKey={item.id}` on `HoldMenu.Root` inside LegendList, FlashList, or any recycling list so a recycled row cancels an active hold cleanly.
- `HoldMenu.MoreReactions` requires `accessibilityLabel` and at least one of `onSelect` (native iOS emoji keyboard / Android `EmojiPickerView`) or `onPress` (custom picker / Web / iOS hardware-keyboard fallback).
- On Web, attach a hover pill button with `const { open } = useHoldMenu(); open({ anchorRef })`.
- `onSelect` always fires *after* the overlay has fully closed and any keyboard is dismissed, followed by `onOpenChange(false)`.
- Requires React 19.2+, React Native 0.82+, Expo SDK 55+, and a dev build (not Expo Go) on native.
