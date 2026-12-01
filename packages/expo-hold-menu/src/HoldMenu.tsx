import type { ReactNode } from "react";
import { I18nManager, StyleSheet, View } from "react-native";
import {
  NativeHoldMenuView,
  warnMissingNativeOnce,
} from "./native/HoldMenuNativeView";
import type { HoldMenuProps } from "./types";

/**
 * Tier 1 plug-and-play hold menu wrapper (M0 thin scaffold; M2–M4 complete full native overlay,
 * two-gate lazy getMenu readiness, compound parts, theming, and keyboard coordination).
 */
export function HoldMenu({
  itemKey,
  alignment = "leading",
  disabled = false,
  style,
  children,
  ref,
  onHoldStart,
  onOpen,
  onClose,
  ...rest
}: HoldMenuProps): ReactNode {
  if (__DEV__) {
    if (itemKey.trim() === "") {
      console.warn("[expo-hold-menu] <HoldMenu> requires a non-empty itemKey for recycling safety.");
    }
    const flattened = StyleSheet.flatten(style as never) as { transform?: unknown } | undefined;
    if (flattened?.transform !== undefined) {
      console.warn(
        `[expo-hold-menu] Avoid setting style.transform on <HoldMenu itemKey="${itemKey}">; ` +
          "the native wrapper owns the press-shrink transform.",
      );
    }
  }

  if (NativeHoldMenuView === null) {
    warnMissingNativeOnce();
    return (
      <View style={style} {...rest}>
        {children}
      </View>
    );
  }

  const rtl = I18nManager.isRTL;
  const alignRight = alignment === "trailing" ? !rtl : rtl;

  return (
    <NativeHoldMenuView
      alignRight={alignRight}
      atRest={false}
      disabled={disabled}
      headless={false}
      hideSourceWhileHeld={false}
      itemKey={itemKey}
      onClose={({ nativeEvent }) => {
        const reason =
          nativeEvent.reason === "picked" || nativeEvent.reason === "dismissed"
            ? nativeEvent.reason
            : "cancelled";
        onClose?.(reason);
      }}
      onHoldStart={() => {
        onHoldStart?.();
      }}
      onOpen={() => {
        onOpen?.();
      }}
      ref={ref}
      rtl={rtl}
      style={style}
      trackFinger={false}
    >
      {children}
    </NativeHoldMenuView>
  );
}
