import type { CSSProperties, ReactNode, Ref, RefObject } from "react";
import type { ViewProps } from "react-native";

export type HoldMenuAlign = "start" | "end";

export interface HoldMenuOpenOptions {
  /**
   * Element to anchor the popover to on Web (for example a hover pill button).
   * Ignored on iOS and Android, where the lifted trigger is always the anchor.
   */
  anchorRef?: RefObject<Element | null> | undefined;
}

export interface HoldMenuHandle {
  open: (options?: HoldMenuOpenOptions) => Promise<boolean>;
  close: () => Promise<boolean>;
}

/** What `useHoldMenu()` and the `<HoldMenu.Trigger>` render function receive. */
export interface HoldMenuContextValue extends HoldMenuHandle {
  isOpen: boolean;
}

export type HoldMenuTriggerRenderProps = HoldMenuContextValue;

export interface HoldMenuAndroidIcon {
  /** Registered font family name (for example loaded with expo-font). */
  fontFamily: string;
  /** Material Symbols ligature name or glyph string. */
  glyph: string;
  /** Mirror horizontally in RTL layouts (for example reply / forward arrows). */
  autoMirrored?: boolean | undefined;
}

export interface HoldMenuWebStyleProps {
  /** CSS class name applied on Web. Ignored on iOS and Android. */
  className?: string | undefined;
  /** Inline CSS style applied on Web. Ignored on iOS and Android. */
  style?: CSSProperties | undefined;
}

export interface HoldMenuRootProps {
  /**
   * Optional identity key for virtualized / recycling lists (LegendList, FlashList).
   * If this changes while pressing or open, the active menu cancels with a fade.
   */
  recyclingKey?: string | undefined;
  /** Called with `true` when the menu finishes opening and `false` after it closes. */
  onOpenChange?: ((open: boolean) => void) | undefined;
  /** Imperative ref with `open(options?)` and `close()`. */
  ref?: Ref<HoldMenuHandle> | undefined;
  children: ReactNode;
}

/**
 * A layout wrapper around your message: `style` sizes and places it. Put the bubble's own look
 * (background, border, padding) on your child, which is what lifts, shrinks and is captured.
 */
export interface HoldMenuTriggerProps extends Omit<ViewProps, "children"> {
  /** Disables hold gesture, press shrink, haptic, and programmatic open. */
  disabled?: boolean | undefined;
  children: ReactNode | ((props: HoldMenuTriggerRenderProps) => ReactNode);
}

export interface HoldMenuContentProps extends HoldMenuWebStyleProps {
  /** Horizontal alignment relative to the trigger (RTL-aware). Defaults to `"start"`. */
  align?: HoldMenuAlign | undefined;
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
  accessibilityLabel?: string | undefined;
  testID?: string | undefined;
}

interface HoldMenuMoreReactionsBaseProps extends HoldMenuWebStyleProps {
  /** Required localized accessibility label for the "+" button. */
  accessibilityLabel: string;
  testID?: string | undefined;
}

export type HoldMenuMoreReactionsProps =
  | (HoldMenuMoreReactionsBaseProps & {
      /** Receives an emoji picked from the native iOS emoji keyboard or Android picker sheet. */
      onSelect: (emoji: string) => void;
      /** Fallback on Web or iOS without an emoji keyboard; if passed alone, handles "+" everywhere. */
      onPress?: (() => void) | undefined;
    })
  | (HoldMenuMoreReactionsBaseProps & {
      onSelect?: ((emoji: string) => void) | undefined;
      onPress: () => void;
    });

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
  /** SF Symbol name on iOS. */
  ios?: string | undefined;
  /** Font glyph icon on Android. */
  android?: HoldMenuAndroidIcon | undefined;
  /** Icon node rendered on Web. */
  children?: ReactNode | undefined;
}

export function itemTitleText(children: HoldMenuItemTitleText): string {
  if (typeof children === "string" || typeof children === "number") return String(children);
  if (Array.isArray(children)) return children.map(itemTitleText).join("");
  return "";
}
