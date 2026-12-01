import type { ReactNode, Ref } from "react";
import type { ColorValue, ViewProps } from "react-native";
import { requireOptionalNativeModule, requireNativeViewManager } from "expo-modules-core";
import type { HoldMenuHandle } from "../types";

export interface NativeColorSet {
  surface?: ColorValue | number | undefined;
  surfaceBorder?: ColorValue | number | undefined;
  text?: ColorValue | number | undefined;
  secondaryText?: ColorValue | number | undefined;
  destructive?: ColorValue | number | undefined;
  highlight?: ColorValue | number | undefined;
  reactionSelected?: ColorValue | number | undefined;
  separator?: ColorValue | number | undefined;
  scrim?: ColorValue | number | undefined;
}

export interface NativeThemeRecord {
  colorScheme?: string | undefined;
  androidDynamicColor?: boolean | undefined;
  lightColors?: NativeColorSet | undefined;
  darkColors?: NativeColorSet | undefined;
  backdropKind?: string | undefined;
  iosBlurStyle?: string | undefined;
  androidBlurRadius?: number | undefined;
  panelRadius?: number | undefined;
  barRadius?: number | undefined;
  fontFamily?: string | undefined;
  titleSize?: number | undefined;
  subtitleSize?: number | undefined;
  emojiSize?: number | undefined;
  maxFontSizeMultiplier?: number | undefined;
  hapticsEnabled?: boolean | undefined;
  openMs?: number | undefined;
  closeMs?: number | undefined;
  touchMs?: number | undefined;
  androidIconFont?: string | undefined;
}

export interface NativeActionItemRecord {
  id: string;
  title: string;
  subtitle?: string | undefined;
  iosIcon?: string | undefined;
  androidIconKind?: "builtin" | "symbol" | "drawable" | undefined;
  androidIconName?: string | undefined;
  androidIconFont?: string | undefined;
  mirrorInRTL?: boolean | undefined;
  destructive: boolean;
  disabled: boolean;
  checked: boolean;
}

export interface NativeSectionRecord {
  id: string;
  title?: string | undefined;
  items: NativeActionItemRecord[];
}

export interface NativeReactionsRecord {
  emojis: string[];
  selected: string[];
  moreButton: "native" | "callback" | "none";
  hasMoreCallback: boolean;
}

export interface NativeLabelsRecord {
  closeMenu: string;
  moreEmoji: string;
  reactWithPrefix: string;
  reactionLabels: string[];
}

export interface NativeMenuPayload {
  token: number;
  sections: NativeSectionRecord[];
  reactions?: NativeReactionsRecord | null | undefined;
  theme?: NativeThemeRecord | undefined;
  labels?: NativeLabelsRecord | undefined;
}

export interface NativeHoldMenuHandle extends HoldMenuHandle {
  cancelHold: () => Promise<void>;
  back?: () => Promise<void>;
  typeEmoji?: () => Promise<void>;
}

export interface NativeHoldMenuViewProps extends ViewProps {
  itemKey: string;
  alignRight: boolean;
  rtl: boolean;
  disabled: boolean;
  lazyMenu: boolean;
  headless: boolean;
  hideSourceWhileHeld: boolean;
  trackFinger: boolean;
  hapticsEnabled: boolean;
  declarativePayload?: NativeMenuPayload | null;
  menuPayload?: NativeMenuPayload | null;
  atRest: boolean;
  onHoldStart?: (event: {
    nativeEvent: {
      itemKey: string;
      token: number;
      frame: { x: number; y: number; width: number; height: number };
    };
  }) => void;
  onOpen?: (event: { nativeEvent: { itemKey: string } }) => void;
  onPick?: (event: {
    nativeEvent:
      | { itemKey: string; kind: "emoji"; emoji: string }
      | { itemKey: string; kind: "action"; id: string }
      | { itemKey: string; kind: "more" };
  }) => void;
  onClose?: (event: { nativeEvent: { itemKey: string; reason: string } }) => void;
  onEmojiKeyboard?: (event: { nativeEvent: { itemKey: string } }) => void;
  onFingerMove?: ((event: { nativeEvent: { x: number; y: number } }) => void) | undefined;
  onFingerRelease?:
    | ((event: { nativeEvent: { x?: number | null; y?: number | null } }) => void)
    | undefined;
  ref?: Ref<NativeHoldMenuHandle>;
  children: ReactNode;
}

interface NativeHoldMenuModule {
  dismissAll: () => Promise<boolean>;
  closeNextAfter: (milliseconds: number) => void;
}

const nativeModule = requireOptionalNativeModule<NativeHoldMenuModule>("HoldMenu");

export const isHoldMenuNativeAvailable = nativeModule !== null;

let warnedMissingNative = false;

export function warnMissingNativeOnce(): void {
  if (__DEV__ && !warnedMissingNative) {
    warnedMissingNative = true;
    console.warn(
      "[expo-hold-menu] Native module 'HoldMenu' is not linked (for example in Expo Go). " +
        "Children are rendered directly; create a development build to enable native hold menus.",
    );
  }
}

export const NativeHoldMenuView = isHoldMenuNativeAvailable
  ? requireNativeViewManager<NativeHoldMenuViewProps>("HoldMenu")
  : null;

export async function dismissAllHoldMenus(): Promise<boolean> {
  if (nativeModule === null) return false;
  return nativeModule.dismissAll();
}

/** Dev/stress-test hook (no-op in release builds): closes the next opened native hold menu after `milliseconds`. */
export function closeNextHoldMenuAfter(milliseconds: number): void {
  if (__DEV__) {
    nativeModule?.closeNextAfter(milliseconds);
  }
}
