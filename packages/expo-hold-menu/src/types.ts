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
  colorScheme?: "system" | "light" | "dark";
  androidDynamicColor?: boolean;
  colors?: {
    light?: Partial<HoldMenuColorTokens>;
    dark?: Partial<HoldMenuColorTokens>;
  };
  backdrop?: {
    kind?: "platform" | "blur" | "scrim" | "none";
    iosBlurStyle?:
      | "systemUltraThinMaterial"
      | "systemThinMaterial"
      | "systemMaterial"
      | "systemThickMaterial";
    androidBlurRadius?: number;
  };
  radii?: {
    panel?: number;
    bar?: number;
  };
  typography?: {
    fontFamily?: string;
    titleSize?: number;
    subtitleSize?: number;
    emojiSize?: number;
    maxFontSizeMultiplier?: number;
  };
  haptics?: {
    enabled?: boolean;
  };
  motion?: {
    openMs?: number;
    closeMs?: number;
    touchMs?: number;
  };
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
  subtitle?: string;
  icon?: MenuIcon;
  role?: "default" | "destructive";
  disabled?: boolean;
  checked?: boolean;
  onPress: () => void;
}

export interface HoldMenuActionSection {
  id: string;
  title?: string;
  items: readonly HoldMenuAction[];
}

export type HoldMenuActionEntry = HoldMenuAction | HoldMenuActionSection;

export interface HoldMenuReactionSelection {
  kind: "emoji";
  emoji: string;
}

export interface HoldMenuReactionsConfig {
  emojis: readonly string[];
  selected?: readonly string[];
  moreButton?: "native" | "callback" | "none";
  onSelect: (selection: HoldMenuReactionSelection) => void;
  onMorePress?: () => void;
}

export interface HoldMenuConfig {
  actions?: readonly HoldMenuActionEntry[];
  reactions?: HoldMenuReactionsConfig | null;
}

export type HoldMenuSource =
  | {
      actions?: readonly HoldMenuActionEntry[];
      reactions?: HoldMenuReactionsConfig | null;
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

export type HoldMenuProps = HoldMenuWrapperProps &
  HoldMenuSource & {
    /** Required unique identity for list recycling safety (FlatList, FlashList, LegendList). */
    itemKey: string;
    /** Semantic horizontal alignment (resolved against I18nManager.isRTL). Default: "leading". */
    alignment?: "leading" | "trailing";
    disabled?: boolean;
    theme?: Partial<HoldMenuTheme>;
    returnFocusRef?: RefObject<ComponentRef<typeof View> | null>;
    onHoldStart?: () => void;
    onOpen?: () => void;
    onClose?: (reason: HoldMenuCloseReason) => void;
    ref?: Ref<HoldMenuHandle>;
    children: ReactNode;
  };

export interface HoldMenuHandle {
  open: () => Promise<boolean>;
  close: () => Promise<boolean>;
}

export interface HoldMenuKeyboardAdapter {
  isVisible: () => boolean;
  dismiss: () => Promise<void>;
  pauseForEmojiKeyboard?: () => Promise<() => void>;
}

export interface HoldMenuLabels {
  closeMenu: string;
  moreEmoji: string;
  reactWith: (emoji: string) => string;
  moreAction: string;
}

export interface HoldMenuProviderProps {
  theme?: HoldMenuTheme;
  keyboardAdapter?: HoldMenuKeyboardAdapter;
  androidIconFont?: string;
  labels?: Partial<HoldMenuLabels>;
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
