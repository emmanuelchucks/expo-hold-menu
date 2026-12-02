import type { ComponentRef, ReactNode, Ref, RefObject } from "react";
import type { ColorValue, StyleProp, View, ViewProps, ViewStyle } from "react-native";

export interface HoldMenuColorTokens {
  surface: ColorValue;
  surfaceBorder: ColorValue;
  text: ColorValue;
  secondaryText: ColorValue;
  destructive: ColorValue;
  highlight: ColorValue;
  reactionSelected: ColorValue;
  separator: ColorValue;
  scrim: ColorValue;
}

export interface HoldMenuTheme {
  colorScheme?: "system" | "light" | "dark" | undefined;
  androidDynamicColor?: boolean | undefined;
  colors?:
    | {
        light?: Partial<HoldMenuColorTokens> | undefined;
        dark?: Partial<HoldMenuColorTokens> | undefined;
      }
    | undefined;
  backdrop?:
    | {
        kind?: "platform" | "blur" | "scrim" | "none" | undefined;
        iosBlurStyle?:
          | "systemUltraThinMaterial"
          | "systemThinMaterial"
          | "systemMaterial"
          | "systemThickMaterial"
          | undefined;
        androidBlurRadius?: number | undefined;
      }
    | undefined;
  radii?:
    | {
        panel?: number | undefined;
        bar?: number | undefined;
      }
    | undefined;
  typography?:
    | {
        fontFamily?: string | undefined;
        titleSize?: number | undefined;
        subtitleSize?: number | undefined;
        emojiSize?: number | undefined;
        maxFontSizeMultiplier?: number | undefined;
      }
    | undefined;
  haptics?:
    | {
        enabled?: boolean | undefined;
      }
    | undefined;
}

export type BuiltInAndroidIcon =
  | "reply"
  | "forward"
  | "copy"
  | "edit"
  | "delete"
  | "pin"
  | "unpin"
  | "share"
  | "info"
  | "report"
  | "save"
  | "select"
  | "more"
  | "add"
  | "check";

export type AndroidIcon =
  | BuiltInAndroidIcon
  | { symbol: string; fontFamily?: string; mirrorInRTL?: boolean }
  | { drawable: string; mirrorInRTL?: boolean };

export interface MenuIcon {
  ios?: string;
  android?: AndroidIcon;
  web?: ReactNode;
}

export interface HoldMenuAction {
  id: string;
  title: string;
  subtitle?: string | undefined;
  icon?: MenuIcon | undefined;
  role?: "default" | "destructive" | undefined;
  disabled?: boolean | undefined;
  checked?: boolean | undefined;
  /** Invoked after the overlay closes and immediately before `onClose("picked")`. */
  onPress: () => void;
}

export interface HoldMenuActionSection {
  id: string;
  title?: string | undefined;
  items: readonly HoldMenuAction[];
}

export type HoldMenuActionEntry = HoldMenuAction | HoldMenuActionSection;

export interface HoldMenuReactionSelection {
  kind: "emoji";
  emoji: string;
}

export interface HoldMenuReactionsConfig {
  emojis: readonly string[];
  selected?: readonly string[] | undefined;
  moreButton?: "native" | "callback" | "none" | undefined;
  /** Invoked after the overlay closes and immediately before `onClose("picked")`. */
  onSelect: (selection: HoldMenuReactionSelection) => void;
  /** Invoked after the overlay closes and immediately before `onClose("picked")` when `moreButton="callback"`. */
  onMorePress?: (() => void) | undefined;
}

export interface HoldMenuConfig {
  actions?: readonly HoldMenuActionEntry[] | undefined;
  reactions?: HoldMenuReactionsConfig | null | undefined;
}

export type HoldMenuSource =
  | {
      actions?: readonly HoldMenuActionEntry[] | undefined;
      reactions?: HoldMenuReactionsConfig | null | undefined;
      getMenu?: never;
    }
  | {
      getMenu: () => HoldMenuConfig | null;
      actions?: never;
      reactions?: never;
    };

export type HoldMenuWrapperProps = Omit<ViewProps, "style"> & {
  /** Layout styling on the wrapper; avoid `transform`, which is owned by the native press-shrink. */
  style?: StyleProp<Omit<ViewStyle, "transform">>;
};

export type HoldMenuCloseReason = "picked" | "dismissed" | "cancelled";

export type HoldMenuFocusTarget =
  | RefObject<ComponentRef<typeof View> | null>
  | (() => ComponentRef<typeof View> | null);

export type HoldMenuProps = HoldMenuWrapperProps &
  HoldMenuSource & {
    /** Required unique identity for list recycling safety (FlatList, FlashList, LegendList). */
    itemKey: string;
    /** Semantic horizontal alignment (resolved against I18nManager.isRTL). Default: "leading". */
    alignment?: "leading" | "trailing" | undefined;
    disabled?: boolean | undefined;
    theme?: Partial<HoldMenuTheme> | undefined;
    returnFocusRef?: HoldMenuFocusTarget | undefined;
    onHoldStart?: (() => void) | undefined;
    onOpen?: (() => void) | undefined;
    onClose?: ((reason: HoldMenuCloseReason) => void) | undefined;
    ref?: Ref<HoldMenuHandle> | undefined;
    children: ReactNode;
  };

export interface HoldMenuHandle {
  open: () => Promise<boolean>;
  close: () => Promise<boolean>;
}

export interface HoldMenuKeyboardAdapter {
  isVisible: () => boolean;
  dismiss: () => Promise<void>;
  pauseForEmojiKeyboard?: (() => Promise<() => void | Promise<void>>) | undefined;
}

export interface HoldMenuLabels {
  closeMenu: string;
  moreEmoji: string;
  reactWith: (emoji: string) => string;
  moreAction: string;
}

export interface HoldMenuProviderProps {
  theme?: HoldMenuTheme | undefined;
  keyboardAdapter?: HoldMenuKeyboardAdapter | undefined;
  androidIconFont?: string | undefined;
  labels?: Partial<HoldMenuLabels> | undefined;
  children: ReactNode;
}

export interface HoldSurfaceFrame {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface HoldSurfaceFingerEvent {
  x: number;
  y: number;
}

export interface HoldSurfaceProps extends HoldMenuWrapperProps {
  itemKey: string;
  disabled?: boolean;
  hideSourceWhileHeld?: boolean;
  /** Opt-in: emits finger coordinates while held (1–2 frames JS latency). Default: false. */
  trackFinger?: boolean;
  onHoldStart?: (event: { itemKey: string; frame: HoldSurfaceFrame }) => void;
  onFingerMove?: (event: HoldSurfaceFingerEvent) => void;
  onFingerRelease?: (event: { x: number | null; y: number | null }) => void;
  onClose?: (reason: HoldMenuCloseReason) => void;
  ref?: Ref<HoldMenuHandle>;
  children: ReactNode;
}
