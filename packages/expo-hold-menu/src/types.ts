import type { CSSProperties, ReactNode, Ref, RefObject } from "react";
import { Children, Fragment, isValidElement } from "react";
import type { ViewProps } from "react-native";
import type { SFSymbol } from "sf-symbols-typescript";
import type { MaterialSymbol } from "./materialSymbolName.js";

export type HoldMenuAlign = "start" | "end";

export interface HoldMenuOpenOptions {
  /**
   * Element to anchor the popover to on Web (for example a hover pill button).
   * Ignored on iOS and Android, where the lifted trigger is always the anchor.
   */
  anchorRef?: RefObject<Element | null> | undefined;
}

export interface HoldMenuHandle {
  /** `true` once the menu is on screen and `onOpenChange(true)` has run; `false` if no menu opens. */
  open: (options?: HoldMenuOpenOptions) => Promise<boolean>;
  /**
   * `true` once the menu is gone and `onOpenChange(false)` has run, after any pick made in it (a close already under
   * way counts); `false` if no menu was on screen.
   */
  close: () => Promise<boolean>;
}

/** What `useHoldMenu()` and the `<HoldMenu.Trigger>` render function receive. */
export interface HoldMenuContextValue extends HoldMenuHandle {
  isOpen: boolean;
}

export type HoldMenuTriggerRenderProps = HoldMenuContextValue;

export interface HoldMenuWebStyleProps {
  /** CSS class name applied on Web. Ignored on iOS and Android. */
  className?: string | undefined;
  /** Inline CSS style applied on Web. Ignored on iOS and Android. */
  style?: CSSProperties | undefined;
}

export interface HoldMenuRootProps {
  /**
   * Optional identity key for virtualized / recycling lists (LegendList, FlashList), typed as
   * `expo-image`'s is. If this changes while pressing or open, the active menu cancels with a fade.
   */
  recyclingKey?: string | null | undefined;
  /** Called with `true` as the menu shows (a keyboard may still be going down) and `false` after it closes. */
  onOpenChange?: ((open: boolean) => void) | undefined;
  /** Imperative ref with `open(options?)` and `close()`. */
  ref?: Ref<HoldMenuHandle> | undefined;
  children: ReactNode;
}

/**
 * A layout wrapper around your message: `style` sizes and places it. Put the bubble's own look
 * (background, border, padding) on your child, the part that's pressed, lifted and captured.
 */
export interface HoldMenuTriggerProps extends Omit<ViewProps, "children"> {
  /**
   * Turns off the user's ways to open the menu: hold, secondary click, `Shift+F10`/`ContextMenu`,
   * the accessibility action, and the press feedback. Your own `open()` still opens it, so a menu
   * opened only from your own button works.
   */
  disabled?: boolean | undefined;
  children: ReactNode | ((props: HoldMenuTriggerRenderProps) => ReactNode);
}

/**
 * The Material 3 colour roles the Android menu and its emoji sheet are drawn in, as colour strings React Native reads. All of them, so
 * a menu is never half yours and half the wallpaper's; a palette with more roles, such as Expo UI's
 * `useMaterialColors()`, can be passed as it is.
 */
export interface HoldMenuMaterialColors {
  /** The action list and the emoji sheet, in light. */
  surfaceContainer: string;
  /** The reaction bar in light; the action list and the emoji sheet in dark. */
  surfaceContainerHigh: string;
  /** The reaction bar, in dark. */
  surfaceContainerHighest: string;
  /** Titles, icons and highlights. */
  onSurface: string;
  /** The emoji button, `disabled` items and the sheet's handle. */
  onSurfaceVariant: string;
  /** Lines between groups. */
  outlineVariant: string;
  /** `destructive` items. */
  error: string;
}

export interface HoldMenuContentProps extends HoldMenuWebStyleProps {
  /** Horizontal alignment relative to the trigger (RTL-aware). Defaults to `"start"`. */
  align?: HoldMenuAlign | undefined;
  /**
   * Your app's own Material colours on Android, for the scheme it's showing now. Without them the menu takes
   * Material You's, from the wallpaper. Ignored on iOS, whose menus are the system's glass, and on Web.
   */
  materialColors?: HoldMenuMaterialColors | undefined;
  testID?: string | undefined;
  children: ReactNode;
}

export interface HoldMenuReactionsProps extends HoldMenuWebStyleProps {
  accessibilityLabel?: string | undefined;
  children: ReactNode;
}

export interface HoldMenuReactionProps extends HoldMenuWebStyleProps {
  emoji: string;
  onSelect: () => void;
  selected?: boolean | undefined;
  /** Defaults to the emoji itself, which screen readers name in the user's language. */
  accessibilityLabel?: string | undefined;
  testID?: string | undefined;
}

/**
 * The emoji button that opens the system emoji picker: the emoji keyboard on iOS, the picker sheet on
 * Android. It ends the bar as each platform's messaging app does, with a grey smiley on iOS and Material's
 * `add_reaction` on Android. Hidden on Web and on an iPhone without the emoji keyboard or with a hardware
 * keyboard, where a sibling `<HoldMenu.MoreReactions>` takes the button instead.
 */
export interface HoldMenuEmojiPickerProps {
  /** Receives the picked emoji after the menu has closed. */
  onSelect: (emoji: string) => void;
  /**
   * What a screen reader says for the button, in the user's language (for example "More emoji").
   * Required because the button shows only an icon, as React Aria requires a label on icon-only buttons.
   */
  accessibilityLabel: string;
  testID?: string | undefined;
}

/**
 * The emoji button that runs your own picker: a grey smiley on iOS, `add_reaction` on Android, `+` on Web.
 * Next to `<HoldMenu.EmojiPicker>` it's the button only where the system picker isn't available (Web, or an
 * iPhone without the emoji keyboard or with a hardware keyboard).
 */
export interface HoldMenuMoreReactionsProps extends HoldMenuWebStyleProps {
  /** Runs after the menu has closed. */
  onSelect: () => void;
  /**
   * What a screen reader says for the button, in the user's language (for example "More emoji").
   * Required because the button shows only an icon, as React Aria requires a label on icon-only buttons.
   */
  accessibilityLabel: string;
  testID?: string | undefined;
}

export interface HoldMenuActionsProps extends HoldMenuWebStyleProps {
  accessibilityLabel?: string | undefined;
  children: ReactNode;
}

export interface HoldMenuGroupProps extends HoldMenuWebStyleProps {
  children: ReactNode;
}

export interface HoldMenuItemProps extends HoldMenuWebStyleProps {
  onSelect: () => void;
  destructive?: boolean | undefined;
  disabled?: boolean | undefined;
  testID?: string | undefined;
  children: ReactNode;
}

/** Plain text (conditional pieces like `{n > 1 && "(n)"}` are fine): iOS and Android draw it natively. */
export type HoldMenuItemTitleText =
  | string
  | number
  | boolean
  | null
  | undefined
  | readonly HoldMenuItemTitleText[];

export interface HoldMenuItemTitleProps extends HoldMenuWebStyleProps {
  children: HoldMenuItemTitleText;
}

export interface HoldMenuItemIconProps extends HoldMenuWebStyleProps {
  /** SF Symbol drawn on iOS. */
  sf?: SFSymbol | undefined;
  /**
   * Material Symbol drawn on Android (requires `expo-symbols` and `expo-font`:
   * `npx expo install expo-symbols expo-font`).
   * Directional symbols such as `reply` flip in right-to-left layouts.
   */
  md?: MaterialSymbol | undefined;
  /** Icon drawn on Web. */
  children?: ReactNode | undefined;
}

export function itemTitleText(children: HoldMenuItemTitleText): string {
  if (typeof children === "string" || typeof children === "number") return String(children);
  if (Array.isArray(children)) return children.map(itemTitleText).join("");
  return "";
}

/** The text of the `title` part among an item's children (through fragments), or `undefined` when it has none. */
export function itemTitleIn(
  children: ReactNode,
  title: (props: HoldMenuItemTitleProps) => ReactNode,
): string | undefined {
  for (const child of Children.toArray(children)) {
    if (!isValidElement<{ children?: ReactNode }>(child)) continue;
    if (child.type === title) return itemTitleText((child.props as HoldMenuItemTitleProps).children);
    if (child.type === Fragment) {
      const text = itemTitleIn(child.props.children, title);
      if (text !== undefined) return text;
    }
  }
  return undefined;
}

let warnedUntitled = false;

/** Warns once, in development, about an item without its title: it would show as a blank row with no name. */
export function warnUntitledItem(): void {
  if (warnedUntitled) return;
  warnedUntitled = true;
  console.warn(
    "[expo-hold-menu] <HoldMenu.Item> has no <HoldMenu.ItemTitle> among its children, so it shows as a blank row " +
      "with no name for screen readers. Put the title directly inside the Item.",
  );
}
