import type { ReactNode, Ref } from "react";
import type { ViewProps } from "react-native";
import { requireNativeViewManager, requireOptionalNativeModule } from "expo-modules-core";
import type { HoldMenuAlign } from "../types.js";

export interface NativeActionItemRecord {
  title: string;
  iosIcon?: string | undefined;
  androidFontFamily?: string | undefined;
  androidGlyph?: string | undefined;
  androidAutoMirrored?: boolean | undefined;
  destructive: boolean;
  disabled: boolean;
  testID?: string | undefined;
}

export interface NativeGroupRecord {
  items: NativeActionItemRecord[];
}

export interface NativeReactionItemRecord {
  emoji: string;
  selected: boolean;
  accessibilityLabel?: string | undefined;
  testID?: string | undefined;
}

export interface NativeReactionsRecord {
  items: NativeReactionItemRecord[];
  accessibilityLabel?: string | undefined;
  /** "native" | "callback" | "none" */
  moreMode: "native" | "callback" | "none";
  hasMoreFallback: boolean;
  moreAccessibilityLabel?: string | undefined;
  moreTestID?: string | undefined;
}

export interface NativeMenuPayload {
  token: number;
  align: HoldMenuAlign;
  testID?: string | undefined;
  actionsAccessibilityLabel?: string | undefined;
  groups: NativeGroupRecord[];
  reactions?: NativeReactionsRecord | null | undefined;
}

export type NativePickEvent =
  | { kind: "reaction"; index: number }
  | { kind: "emoji"; emoji: string }
  | { kind: "action"; index: number }
  | { kind: "more" };

export interface NativeHoldMenuHandle {
  open: () => Promise<boolean>;
  close: () => Promise<boolean>;
  present: (payload: NativeMenuPayload) => Promise<void>;
  cancelHold: (token: number) => Promise<void>;
}

export interface NativeHoldMenuViewProps extends ViewProps {
  recyclingKey?: string | undefined;
  disabled?: boolean | undefined;
  onHoldStart?: (event: { nativeEvent: { token: number } }) => void;
  onOpen?: () => void;
  onPick?: (event: { nativeEvent: NativePickEvent }) => void;
  onClose?: () => void;
  ref?: Ref<NativeHoldMenuHandle>;
  children: ReactNode;
}

interface NativeHoldMenuModule {
  dismiss: () => Promise<boolean>;
}

const nativeModule = requireOptionalNativeModule<NativeHoldMenuModule>("HoldMenu");

export const hasNativeHoldMenu = nativeModule !== null;

let warnedMissingNative = false;

export function warnMissingNativeOnce(): void {
  if (__DEV__ && !warnedMissingNative) {
    warnedMissingNative = true;
    console.warn(
      "[expo-hold-menu] Native module 'HoldMenu' is not linked (for example in Expo Go). " +
        "Children render directly; create a development build to enable native hold menus.",
    );
  }
}

export const NativeHoldMenuView = hasNativeHoldMenu
  ? requireNativeViewManager<NativeHoldMenuViewProps>("HoldMenu")
  : null;

export async function dismissNativeHoldMenu(): Promise<boolean> {
  if (nativeModule === null) return false;
  return nativeModule.dismiss();
}
