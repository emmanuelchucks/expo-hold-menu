import type { ReactNode, Ref } from "react";
import type { ViewProps } from "react-native";
import { requireOptionalNativeModule, requireNativeViewManager } from "expo-modules-core";
import type { HoldMenuHandle } from "../types";

export interface NativeHoldMenuViewProps extends ViewProps {
  itemKey: string;
  alignRight: boolean;
  rtl: boolean;
  disabled: boolean;
  headless: boolean;
  hideSourceWhileHeld: boolean;
  trackFinger: boolean;
  atRest: boolean;
  onHoldStart?: (event: { nativeEvent: { itemKey: string } }) => void;
  onOpen?: (event: { nativeEvent: { itemKey: string } }) => void;
  onPick?: (event: {
    nativeEvent:
      | { itemKey: string; kind: "emoji"; emoji: string }
      | { itemKey: string; kind: "action"; id: string }
      | { itemKey: string; kind: "more" };
  }) => void;
  onClose?: (event: { nativeEvent: { itemKey: string; reason: string } }) => void;
  onFingerMove?: (event: { nativeEvent: { x: number; y: number } }) => void;
  onFingerRelease?: (event: { nativeEvent: { x: number | null; y: number | null } }) => void;
  ref?: Ref<HoldMenuHandle>;
  children: ReactNode;
}

const nativeModule = requireOptionalNativeModule("HoldMenu");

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
