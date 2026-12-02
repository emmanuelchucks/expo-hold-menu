---
name: expo-hold-menu
description: Integrate and customize expo-hold-menu in React Native and Expo apps (iOS UIKit + Liquid Glass, Android Jetpack Compose + Material 3, Web React Aria). Use when adding a long-press chat message or list-item hold menu with reactions and actions, coordinating with react-native-keyboard-controller, building custom overlays with HoldSurface, or writing E2E tests against holdmenu.* IDs.
---

# expo-hold-menu

Use `expo-hold-menu` for native long-press hold menus (lifted preview, reaction bar, sectioned action menu, hold-to-slide) across iOS, Android, and Web without private platform APIs.

## Choosing the Right Layer

| Need | API |
| --- | --- |
| Virtualized chat list (`FlatList`, `FlashList`, `LegendList`) | `<HoldMenu itemKey={...} getMenu={() => ...}>` (zero per-row allocation at rest; return `null` to opt out) |
| Static card / detail view | `<HoldMenu.Root itemKey={...}>` with `<HoldMenu.Trigger>`, `<HoldMenu.Reactions>`, `<HoldMenu.Actions>`, `<HoldMenu.Section>`, `<HoldMenu.Item>` |
| Inner clickable bubble inside `<HoldMenu>` | `<HoldMenuPressable>` (suppresses pressed visual while holding/open and wires screen-reader custom action) |
| Custom JS overlay with native long-press & gesture cancellation | `<HoldSurface itemKey={...} hideSourceWhileHeld trackFinger>` from `expo-hold-menu/primitives` |
| Programmatic cross-row open/close | `useHoldMenuController()` + `<HoldMenuControllerScope value={controller}>` |

## Required Rules & Common Pitfalls

1. **Always pass a unique, stable `itemKey`.** Required for list recycling safety (`FlashList`, `FlatList`, `LegendList`). Callbacks are frozen at hold start and cleared if `itemKey` changes.
2. **Never put `style.transform` on `<HoldMenu>` or `<HoldSurface>`.** The native wrapper owns the press-shrink transform; style transforms on an inner child `<View>` instead.
3. **Never nest `<Text selectable>` inside `<HoldMenu>`.** Long-press text selection competes with the hold gesture. Expose a `Copy` action instead.
4. **Use semantic `alignment="leading" | "trailing"`.** Do not hardcode left/right; RTL is resolved automatically against `I18nManager.isRTL`.
5. **Pair with `react-native-keyboard-controller` via the subpath adapter:**
   ```tsx
   import { HoldMenuProvider } from "expo-hold-menu";
   import { useKeyboardControllerAdapter } from "expo-hold-menu/keyboard-controller";

   const keyboardAdapter = useKeyboardControllerAdapter();
   <HoldMenuProvider keyboardAdapter={keyboardAdapter}>{children}</HoldMenuProvider>
   ```
   This dismisses the keyboard before snapshot capture and pauses `KeyboardProvider` while the iOS `+` emoji keyboard is open.
6. **Do not wrap `<HoldMenu.Item>` or `<HoldMenu.Section>` in custom components** inside `<HoldMenu.Root>`. Compound parts are compiled lazily by inspecting direct children; use `<HoldMenu getMenu={() => ...}>` for dynamic composition.
7. **Icons:**
   - iOS: SF Symbol name (`icon: { ios: "arrowshape.turn.up.left" }`).
   - Android: built-in vector name (`"reply" | "forward" | "copy" | "edit" | "delete" | "pin" | "unpin" | "share" | "info" | "report" | "save" | "select" | "more" | "add" | "check"`), custom font ligature (`{ symbol: "reply", fontFamily?: "..." }` with optional `androidIconFont` on `<HoldMenuProvider>`), or Android drawable (`{ drawable: "ic_reply" }`).
   - Web: any `ReactNode` (`icon: { web: <ReplyIcon /> }`).
8. **Callback order:** `reactions.onSelect`, `action.onPress`, and `reactions.onMorePress` always fire once the overlay closes and immediately before `onClose("picked")` across iOS, Android, and Web (animate newly added reaction chips in with a short spring rather than expecting layout mutation mid-flight).
9. **Press feedback:** Do not dim non-tappable chat bubbles with `opacity: pressed ? ... : 1` — let `<HoldMenu>`'s native `0.96×` hold-shrink own press feedback so bubbles never dim-then-snap before lifting. Reserve `pressed` styles on `<HoldMenuPressable>` for genuinely tappable controls inside a row.

## Deterministic Test IDs

| Element | iOS `accessibilityIdentifier` | Android `resource-id` | Web selector |
| --- | --- | --- | --- |
| Backdrop | `holdmenu.backdrop` | `holdmenu.backdrop` | Escape / outside click |
| Reaction button | `holdmenu.reaction.<emoji>` | `holdmenu.reaction.<emoji>` | `[data-hold-menu-reaction="<emoji>"]` |
| More emoji (`+`) | `holdmenu.more` | `holdmenu.more` | `[data-hold-menu-more]` |
| Action row | `holdmenu.action.<id>` | `holdmenu.action.<id>` | `[data-hold-menu-action="<id>"]` |

Note: when tapping `holdmenu.backdrop` in coordinate-based UI test drivers, tap near a screen edge/corner rather than the exact center (which may intersect the lifted item or action panel).

## Customizing Themes

Provide defaults once via `<HoldMenuProvider theme={...}>` and override per-item via `<HoldMenu theme={...}>`:

- `colorScheme`: `"system" | "light" | "dark"`
- `androidDynamicColor`: `boolean` (default `true` on Android 12+)
- `colors.light` / `colors.dark`: `surface`, `surfaceBorder`, `text`, `secondaryText`, `destructive`, `highlight`, `reactionSelected`, `separator`, `scrim`
- `backdrop.kind`: `"platform" | "blur" | "scrim" | "none"`
- `radii`: `{ panel?, bar? }`
- `typography`: `{ fontFamily?, titleSize?, subtitleSize?, emojiSize?, maxFontSizeMultiplier? }`
- `haptics`: `{ enabled? }`
