# Charter — `expo-hold-menu`

## What it is

A standalone, MIT-licensed React Native and Expo library (built on Expo Modules API, working in Expo dev builds, bare React Native with `expo-modules-core`, and Web) for the long-press hold menu on chat messages and list items: a lifted frozen preview, a reaction bar, an action list, and continuous hold-to-slide.

"Good enough to replace what teams build today" means matching or exceeding WhatsApp and Apple Messages (iMessage) in tactile feel, animation coherence, accessibility, and list reliability, with zero private Apple or Android OS APIs, and serving both humans and coding agents through a three-tier API (React Aria's model: high-level plug-and-play components, lower-level primitive components, and hooks/engines).

## Size

Open-source library targeting React Native / Expo apps on the New Architecture (Expo SDK 53+ / React Native 0.79+, iOS 16.4+, Android API 26+, evergreen Web browsers). One npm package (`expo-hold-menu`) with clean subpath exports (`/primitives`, `/layout`, `/keyboard-controller`), a bundled agent skill (`skills/expo-hold-menu/SKILL.md`), and an in-repo Example & Stress Lab app.

## Principles (in priority order)

1. **Native feel and single-clock motion first.** All open, slide, stretch, blur/glass, and close animations run on one main-thread platform clock per OS. Never trade OS gesture arbitration or 60/120 fps coherence for cross-platform JS shortcuts.
2. **Zero private Apple or Android OS APIs.** Public platform SDKs only. No private UIKit classes (`_UIContextMenu*`), no base64-encoded selectors, no method swizzling, no `com.android.internal.*` reflection. Enforced by CI.
3. **Invalid states are impossible by construction.** One native single-menu coordinator, strict discriminated-union props, required `itemKey` for recycled lists, two-gate readiness with frozen closures per hold, zero Swift/Kotlin force-unwraps.
4. **Each job has one owner.** Platform or established library before custom code; every non-trivial seam has one writer.
5. **Pit-of-success ergonomics at every tier.** Plug-and-play defaults (`<HoldMenu>`) require 10 lines and zero extra peer dependencies, built directly on composable lower-level primitives (`<HoldSurface>`, `<HoldMenuPressable>`, scoped controller, hooks, and deterministic native accessibility IDs) so developers and agents never hit a wall.
6. **Verified on real hardware and real lists.** Smoothness is proved on real iOS and Android devices; placement and rounding are proved by differential native+TS CI; compatibility is proved against `LegendList`, `FlashList`, `FlatList`, `keyboard-controller`, `RNGH`, `expo-router`, modals, tall messages, RTL, and screen readers.

## Owners

| Job | Owner | Must NOT be |
| --- | --- | --- |
| Long-press, secondary-click, press-shrink, ancestor gesture & JS-touch cancel | Native `HoldMenuView` / `<HoldSurface>` | JS `Pressable` or Reanimated gesture handler |
| Frozen lifted preview (bounded strips + Android `SurfaceView` compositing) | Native snapshot (`resizableSnapshotView` / `HardwareRenderer` + `RenderNode` + `PixelCopy`) | Live React child cloning or view reparenting |
| Placement geometry (`keep → shift → beside → shrink → cut`), `snap()`, slide state machine | Pure `HoldMenuPlacement` + `HoldMenuSlide` (Swift & Kotlin native twins; TS fuzz oracle) | Ad-hoc JS `measureInWindow` arithmetic |
| iOS overlay, Liquid Glass / Blur, tactile stretch & emoji bounce | Swift / UIKit `HoldMenuOverlay` + `HoldMenuStretch` | `UIContextMenuInteraction` private-view hacking |
| Android overlay, Material 3 surfaces, `RenderEffect` blur, `+` sheet | Kotlin / Jetpack Compose + Material 3 | `PopupMenu`, legacy `ContextMenu`, or JS Modal |
| Web context menu, keyboard nav, ARIA & focus restoration | React Aria (`react-aria-components`) in `.web.tsx` | Hand-rolled DOM focus/keyboard manager |
| Keyboard dismissal & iOS `+` background stability | Default RN `Keyboard` + iOS root-snapshot shield; optional `expo-hold-menu/keyboard-controller` | Hard dependency on `react-native-keyboard-controller` |
| Single active menu guarantee | Native `HoldMenuCoordinator` (weak owner + monotonic token) | Uncoordinated per-row state or global JS map |
| Programmatic control & agent/E2E automation | Scoped `HoldMenuController` (`<HoldMenuControllerScope>`) + per-row `ref.open()`; stable `accessibilityIdentifier` / `resource-id` | Global `itemKey` map or JS controller for E2E |

## In, Deferred, Out

- **In v1:**
  - Tier 1: `<HoldMenu>` (data-driven `getMenu` / declarative `actions` & `reactions`) + lazy compound `<HoldMenu.Root>`
  - Tier 2: `<HoldSurface>`, `<HoldMenuPressable>`, `<HoldMenuProvider>` (uniformly optional), `<HoldMenuControllerScope>`
  - Tier 3: `useHoldMenuState`, `useHoldMenuAccessibilityAction`, `useHoldMenuController`, `expo-hold-menu/keyboard-controller`, `expo-hold-menu/layout` (`unstable_`)
  - Native iOS (UIKit, iOS 26 Liquid Glass honoring `UIDesignRequiresCompatibility`, pre-26 blur, tactile stretch & bounce, `EmojiField` with root-snapshot shield + hardware/no-emoji fallback)
  - Native Android (Jetpack Compose + Material 3, `rootView` modal-safe hosting, bounded `HardwareRenderer` strips + `SurfaceView` `PixelCopy`, `RenderEffect` blur, ~15 inline icons + drawables + public `ReactFontManager`, `ModalBottomSheet` + `EmojiPickerView`, deferred detach)
  - Web (`react-aria-components` popover, right-click, `Shift+F10`, mobile long-press)
  - Full `HoldMenuTheme` (light/dark pairs, `PlatformColor`/`DynamicColorIOS`, forced color scheme), RTL, VoiceOver/TalkBack, stable native accessibility IDs, Expo Go passthrough, bundled agent skill (`skills/expo-hold-menu/SKILL.md`) and `llms.txt`
- **Deferred (v1.x):**
  - Custom `{ uri }` / `require()` image icons and image/sticker reactions
  - Nested submenus
  - RTL stretch funnel mirroring on iOS (until empirically measured on RTL iOS)
  - Web `"overlay"` lifted-blur presentation
- **Out:**
  - Private Apple/Android OS APIs
  - Expo Go JS modal fallback (no second menu implementation to maintain)
  - `keyboardBehavior: "keep" | "restore"` (dismiss-on-open only; avoids keyboard window occlusion and bounce latency)
  - `alignment: "auto"` (breaks in split-view/sidebars)

## Decisions

- **2026-12-01:** Native framework is Expo Modules API (`expo-modules-core`), package name `expo-hold-menu` — Nitro `HybridView` blocks React children as of 0.37.2 (`#873`) and per-frame work stays native regardless of JSI speed.
- **2026-12-01:** Android UI uses Jetpack Compose + Material 3 (overridable upward via `rootProject.ext`), matching `@expo/ui`; release APK delta (R8 off) measured in M0.
- **2026-12-01:** Web uses `react-aria-components` (popover only in v1; zero mobile bundle cost).
- **2026-12-01:** API follows React Aria's three-tier layering (plug-and-play components → primitive components → hooks/engines) with deterministic native accessibility IDs and a bundled agent skill.
- **2026-12-01:** Fidelity targets are WhatsApp and Apple Messages (iMessage), verified via cross-family review-panel hill-climbing and physical hardware (iPhone XR, physical Android, plus borrowed physical A13+ iOS 26+ iPhone in M5).
