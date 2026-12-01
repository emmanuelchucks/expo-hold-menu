import type { ReactNode } from "react";
import { I18nManager, StyleSheet, View } from "react-native";
import {
  NativeHoldMenuView,
  warnMissingNativeOnce,
} from "./native/HoldMenuNativeView";
import type { HoldSurfaceProps } from "./types";

/**
 * Tier 2 primitive: native long-press, secondary-click, press-shrink, ancestor gesture
 * cancellation, and single-menu coordinator without prescribing the overlay UI.
 */
export function HoldSurface({
  itemKey,
  disabled = false,
  hideSourceWhileHeld = false,
  trackFinger = false,
  style,
  children,
  ref,
  onHoldStart,
  onFingerMove,
  onFingerRelease,
  onClose,
  ...rest
}: HoldSurfaceProps): ReactNode {
  if (__DEV__) {
    const flattened = StyleSheet.flatten(style as never) as { transform?: unknown } | undefined;
    if (flattened?.transform !== undefined) {
      console.warn(
        `[expo-hold-menu] Avoid setting style.transform on <HoldSurface itemKey="${itemKey}">; ` +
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

  return (
    <NativeHoldMenuView
      alignRight={false}
      atRest={false}
      disabled={disabled}
      headless
      hideSourceWhileHeld={hideSourceWhileHeld}
      itemKey={itemKey}
      onClose={({ nativeEvent }) => {
        const reason =
          nativeEvent.reason === "picked" || nativeEvent.reason === "dismissed"
            ? nativeEvent.reason
            : "cancelled";
        onClose?.(reason);
      }}
      onFingerMove={
        trackFinger && onFingerMove !== undefined
          ? ({ nativeEvent }) => {
              onFingerMove(nativeEvent);
            }
          : undefined
      }
      onFingerRelease={
        onFingerRelease !== undefined
          ? ({ nativeEvent }) => {
              onFingerRelease(nativeEvent);
            }
          : undefined
      }
      onHoldStart={({ nativeEvent }) => {
        onHoldStart?.({
          itemKey: nativeEvent.itemKey,
          frame: { x: 0, y: 0, width: 0, height: 0 },
        });
      }}
      ref={ref}
      rtl={I18nManager.isRTL}
      style={style}
      trackFinger={trackFinger}
      {...rest}
    >
      {children}
    </NativeHoldMenuView>
  );
}
